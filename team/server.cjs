const fs=require('node:fs'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite')
process.chdir(__dirname)
const cfg=fs.existsSync('config.json')?JSON.parse(fs.readFileSync('config.json')):{}
const port=cfg.port||5197,tls=!!cfg.cert,origin=cfg.origin||'http://127.0.0.1:'+port
if(!tls&&cfg.host&&cfg.host!=='127.0.0.1')throw Error('LAN利用にはHTTPSを設定してください')
const db=new DatabaseSync('office.sqlite')
db.exec(`CREATE TABLE IF NOT EXISTS group_chat(id INTEGER PRIMARY KEY,g INTEGER,src INTEGER,body TEXT,t INTEGER);
CREATE INDEX IF NOT EXISTS group_idx ON group_chat(g,id);
CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY,body TEXT);
CREATE TABLE IF NOT EXISTS auth(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash TEXT);
CREATE TABLE IF NOT EXISTS links(id INTEGER,provider TEXT,sub TEXT,UNIQUE(provider,sub),UNIQUE(id,provider));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,src INTEGER,dst INTEGER,kind TEXT,body TEXT,t INTEGER);
CREATE INDEX IF NOT EXISTS inbox ON messages(dst,id);`)
const one=(q,...a)=>db.prepare(q).get(...a),run=(q,...a)=>db.prepare(q).run(...a)
// The original owner is seeded only when no master exists. New registrations are members.
db.exec(`CREATE TABLE IF NOT EXISTS office_roles(
 uid INTEGER PRIMARY KEY REFERENCES auth(id), role TEXT NOT NULL CHECK(role IN ('master','admin'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_office_master ON office_roles(role) WHERE role='master';
CREATE TABLE IF NOT EXISTS role_changes(
 id INTEGER PRIMARY KEY,actor INTEGER NOT NULL,target INTEGER NOT NULL,role TEXT NOT NULL,at INTEGER NOT NULL
);`)
function seedMaster(){
 run("INSERT OR IGNORE INTO office_roles(uid,role) SELECT id,'master' FROM auth WHERE id=0 AND NOT EXISTS(SELECT 1 FROM office_roles WHERE role='master')")
}
seedMaster()
const roleOf=id=>one('SELECT role FROM office_roles WHERE uid=?',id)?.role||'member'
const elevated=r=>r==='master'||r==='admin'
function changeRole(actor,b){
 check(roleOf(actor)==='master','マスターのみ変更できます')
 const id=num(b.target,data.people.length),old=roleOf(id)
 check(id!==actor&&old!=='master'&&one('SELECT id FROM auth WHERE id=?',id),'マスターの権限は変更できません')
 check(['admin','member'].includes(b.role)&&old!==b.role&&old===b.previous,'権限が変更されています。最新の一覧で確認してください')
 db.exec('BEGIN IMMEDIATE')
 try{
  if(b.role==='admin')run("INSERT INTO office_roles VALUES(?,'admin')",id)
  else run("DELETE FROM office_roles WHERE uid=? AND role='admin'",id)
  run('INSERT INTO role_changes(actor,target,role,at) VALUES(?,?,?,?)',actor,id,b.role,Date.now())
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 if(b.role==='member')for(const [k,v] of invites)if(v.issuer===id)invites.delete(k)
}

let data=JSON.parse(one('SELECT body FROM state WHERE id=1')?.body||'null')||{names:['営業チーム','開発チーム'],themes:[0,1],posts:[],people:[]}
const persist=()=>run('INSERT OR REPLACE INTO state VALUES(1,?)',JSON.stringify(data))
const token=()=>crypto.randomBytes(32).toString('base64url'),digest=s=>crypto.createHash('sha256').update(s).digest('base64url')
const sessions=new Map(),seen=new Map(),invites=new Map(),rates=new Map(),oauth=new Map(),sources=new Map()
const fail=(s='入力内容を確認してください')=>{throw new Error(s)},check=(v,s)=>{if(!v)fail(s)},str=(v,n)=>{check(typeof v==='string'&&v.length<=n);return v.trim()},num=(v,n)=>{check(Number.isInteger(v)&&v>=0&&v<n);return v}
const day=()=>new Date(Date.now()+32400000).toISOString().slice(0,10)
const cookie=(name,v,seconds)=>name+'='+v+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+seconds+(tls?'; Secure':'')
const providers={
 google:['https://accounts.google.com/o/oauth2/v2/auth','https://oauth2.googleapis.com/token','https://openidconnect.googleapis.com/v1/userinfo','https://www.googleapis.com/auth/chat.users.availability.readonly','https://chat.googleapis.com/v1/users/me/availability'],
 microsoft:['https://login.microsoftonline.com/common/oauth2/v2.0/authorize','https://login.microsoftonline.com/common/oauth2/v2.0/token','https://graph.microsoft.com/oidc/userinfo','https://graph.microsoft.com/Presence.Read','https://graph.microsoft.com/v1.0/me/presence']}
const platforms={microsoft:'Teams 法人',personal:'Teams 個人',gmail:'Google 個人',google:'Google Workspace',works:'LINE WORKS',line:'LINE 個人'}
const endpoints={microsoft:['teams.microsoft.com','teams.cloud.microsoft'],personal:['teams.live.com','teams.microsoft.com','teams.microsoft.us'],google:['chat.google.com','mail.google.com'],gmail:['chat.google.com','mail.google.com'],works:['works.do','talk.worksmobile.com','line-works.com','talk.line-works.com'],line:['line.me','lin.ee']}
function contactType(p,val){
 if(!Object.hasOwn(platforms,p)||typeof val!=='string'||val.length>512)return ''
 if(!['works','line'].includes(p)&&/^[^\s@:/?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(val))return 'email'
 try{let u=new URL(val);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&endpoints[p].includes(u.hostname)&&u.pathname.length>1)return 'link'}catch{}
 return ''
}

const chatTokens=new Map()
providers.personal=providers.microsoft.map(v=>v.replace('/common/','/consumers/'))
providers.gmail=providers.google
providers.works=['https://auth.worksmobile.com/oauth2/v2.0/authorize','https://auth.worksmobile.com/oauth2/v2.0/token','https://www.worksapis.com/v1.0/users/me','user.read','https://www.worksapis.com/v1.0/users/me/user-profile-statuses']
providers.line=['https://access.line.me/oauth2/v2.1/authorize','https://api.line.me/oauth2/v2.1/token','https://api.line.me/v2/profile','','']
cfg.gmail??=cfg.google;cfg.personal??=cfg.microsoft
const googleChatScope='https://www.googleapis.com/auth/chat.spaces.create'
const isG=p=>p==='google'||p==='gmail'
function worksState(v){
 let current=(v.userProfileStatuses||[]).find(o=>(!o.startTime||Date.parse(o.startTime)<=Date.now())&&(!o.endTime||Date.parse(o.endTime)>Date.now()))
 return current?({BUSY:5,AWAY:7,LEAVE_OFFICE:4,ABSENCE:7})[current.profileStatusId]??9:9
}
async function googleDM(id,email){
 const a=chatTokens.get(id)
 if(!a||a.exp<=Date.now())return ''
 const resp=await fetch('https://chat.googleapis.com/v1/spaces:setup',{method:'POST',headers:{Authorization:'Bearer '+a.token,'Content-Type':'application/json'},body:JSON.stringify({space:{spaceType:'DIRECT_MESSAGE'},memberships:[{member:{name:'users/'+email,type:'HUMAN'}}]}),signal:AbortSignal.timeout(8500)})
 if(!resp.ok)return ''
 const v=await resp.json()
 return contactType('google',v.spaceUri)==='link'?v.spaceUri:''
}

const enabled=Object.keys(providers).filter(p=>cfg[p]?.id&&cfg[p]?.secret)
async function getJSON(url,t){const r=await fetch(url,{headers:{Authorization:'Bearer '+t},signal:AbortSignal.timeout(9000)});if(!r.ok)fail('連携先の権限を確認してください');return r.json()}
async function refresh(s){
 if(s.busy||s.exp<Date.now())return
 s.busy=true
 try{let v=await getJSON(providers[s.p][4],s.token)
 if(s.p==='works'){s.auto=worksState(v);return}
 s.auto=({ACTIVE:0,IDLE:7,AWAY:7,DO_NOT_DISTURB:5,Available:0,Busy:5,DoNotDisturb:5,Away:7,BeRightBack:7,Offline:8,InAMeeting:2,InACall:6,InAConferenceCall:6,Presenting:5})[v.state||(['InAMeeting','InACall','InAConferenceCall','Presenting'].includes(v.activity)?v.activity:v.availability)]??9
 }catch{s.auto=9}finally{s.busy=false}
}
setInterval(()=>{let now=Date.now();for(let m of [sessions,oauth,invites,rates,sources,chatTokens])for(let [k,v] of m)if(v.exp<now)m.delete(k);for(let s of sources.values())refresh(s)},60000)
function throttle(k,limit,ms){let r=rates.get(k);if(!r||r.exp<Date.now())rates.set(k,r={exp:Date.now()+ms,n:0});check(++r.n<=limit,'しばらく待って再試行してください')}
const hash=(pw,salt)=>crypto.scryptSync(pw,salt,32).toString('hex')
async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer')
 const url=new URL(req.url,origin),path=url.pathname,now=Date.now(),cookies=Object.fromEntries((req.headers.cookie||'').split('; ').map(c=>c.split('=')))
 const sid=cookies.dotSession,ss=sessions.get(sid),uid=ss?.exp>now?ss.id:null,x=data.people[uid],local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
 const json=(obj)=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(obj))}
 const login=id=>{let k=token();sessions.delete(sid);sessions.set(k,{id,exp:Date.now()+86400000});res.setHeader('Set-Cookie',cookie('dotSession',k,86400));seen.set(id,Date.now())}
 const redirect=to=>{res.writeHead(303,{Location:to});res.end()}
 try{
 check(req.headers.host===new URL(origin).host,'指定のURLから開いてください')
 if(['/','/app.js','/style.css','/0.png','/1.png'].includes(path)){let file=path==='/'?'index.html':path.slice(1);res.setHeader('Content-Type',({js:'text/javascript',css:'text/css',html:'text/html',png:'image/png'})[file.split('.')[1]]);return fs.createReadStream(file).pipe(res)}
 if(path.startsWith('/callback/')){
 let state=url.searchParams.get('state'),a=oauth.get(state);oauth.delete(state)
 check(a&&a.exp>now&&cookies.dotFlow===state&&path==='/callback/'+a.p&&a.uid===uid,'認証期限切れ')
 const p=a.p,[,endpoint,info]=providers[p],r=await fetch(endpoint,{method:'POST',body:new URLSearchParams({client_id:cfg[p].id,client_secret:cfg[p].secret,code:url.searchParams.get('code'),grant_type:'authorization_code',redirect_uri:origin+path,...(p==='works'?{}:{code_verifier:a.verifier})}),signal:AbortSignal.timeout(12000)})
 check(r.ok,'認証できませんでした');let t=await r.json(),user=await getJSON(info,t.access_token);user.sub=user.sub||user.userId;check(typeof user.sub==='string'&&user.sub.length)
 let id=one('SELECT id FROM links WHERE provider=? AND sub=?',p,user.sub)?.id
 if(x){check(sessions.has(sid));if(a.dm||a.sync){const previous=one("SELECT sub FROM links WHERE id=? AND provider=?",uid,p);check(!previous||previous.sub===user.sub,"先に連携済みの本人アカウントを選択してください")};check(id===undefined||id===uid,'別の社員に登録済みです');run('INSERT OR REPLACE INTO links VALUES(?,?,?)',uid,p,user.sub);id=uid}
 check(id!==undefined,'未登録です。先に招待で参加し、本人設定から連携してください。')
 const owner=data.people[id]
 if(sources.get(id)?.p===p&&(!a.dm||id!==uid))sources.delete(id)
 if(chatTokens.get(id)?.p===p&&(!a.sync||id!==uid))chatTokens.delete(id)
 if(x){
 let hint=user.email||''
 if(p==='works'){let link=await getJSON('https://www.worksapis.com/v1.0/users/me/link-url',t.access_token).catch(()=>null);hint=link?.linkUrl||''}
 owner.suggest??={}
 owner.suggest[p]=contactType(p,hint)?hint:''
 persist()
 }
 login(id)
 if(a.dm)chatTokens.set(id,{p,token:t.access_token,exp:Date.now()+Number(t.expires_in||3600)*1000})
 if(a.sync){owner.mode=-1;persist();let s={p,token:t.access_token,auto:9,exp:Date.now()+Number(t.expires_in||3600)*1000};sources.set(id,s);await refresh(s)}
 return redirect('/')
 }
 if(path!=='/api'){res.writeHead(404);return res.end()}
 check(req.method==='POST'&&req.headers.origin===origin&&req.headers['content-type']==='application/json')
 let body='';req.setEncoding('utf8');for await(let part of req){body+=part;check(body.length<100000)}
 let b=JSON.parse(body),op=b.op
 if(op==='init')return json({first:!data.people.length,local,enabled,uid,role:roleOf(uid)})
 if(op==='oauth'){let p=b.provider;check(enabled.includes(p));let state=token(),verifier=token(),sync=!!(x&&b.sync&&p!=='personal'&&providers[p][4]),dm=!!(x&&b.dm&&isG(p))
 oauth.set(state,{uid,p,verifier,sync,dm,exp:now+300000});res.setHeader('Set-Cookie',cookie('dotFlow',state,300))
 return json({url:providers[p][0]+'?'+new URLSearchParams({client_id:cfg[p].id,redirect_uri:origin+'/callback/'+p,response_type:'code',scope:p==='works'?'user.read':p==='line'?'profile':'openid profile email'+(sync?' '+providers[p][3]:'')+(dm?' '+googleChatScope:''),state,...(p==='works'?{}:{code_challenge:digest(verifier),code_challenge_method:'S256'}),...(['line','works'].includes(p)?{}:{prompt:'select_account'})})})}
 if(op==='login'||op==='register'){
 throttle(req.socket.remoteAddress,20,60000)
 let email=str(b.email,160).toLowerCase(),pw=str(b.password,150),u=one('SELECT * FROM auth WHERE email=?',email)
 if(op==='login'){let h=hash(pw,u?.salt||'none');check(u&&crypto.timingSafeEqual(Buffer.from(h),Buffer.from(u.hash)),'メールアドレスまたはパスワードが違います');login(u.id)}
 else{
 let id=data.people.length,invite=invites.get(b.code);check(id===0?local:invite?.exp>now,'有効な招待コードが必要です')
 let name=str(b.name,120);check(name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&pw.length>=10&&!u,'氏名、メールの形式・重複、パスワード（10文字以上）を確認してください')
 let g=invite?.g||0,seat=0;while(data.people.some(y=>y.g===g&&y.seat===seat))seat++;check(seat<10,'満席です')
 let salt=token();run('INSERT INTO auth VALUES(?,?,?,?)',id,email,salt,hash(pw,salt))
 data.people.push({id,g,seat,name,hair:id%3,tint:id%6,shirt:id%6,glasses:false,mode:-1,place:'未設定',pref:'通常',note:'',fav:[]});persist();if(id===0)seedMaster();invites.delete(b.code);login(id)
 }return json({ok:true})
 }
 if(!x){res.statusCode=401;return json({error:'ログインしてください'})}
 seen.set(uid,now)
 const role=roleOf(uid),manager=elevated(role)
 if(op==='roleDirectory'){
  check(role==='master','マスターのみアクセスできます')
  const users=db.prepare("SELECT a.id,a.email,coalesce(r.role,'member') AS role FROM auth a LEFT JOIN office_roles r ON a.id=r.uid ORDER BY CASE r.role WHEN 'master' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,a.id").all().map(u=>({...u,name:data.people[u.id].name,g:data.people[u.id].g}))
  return json({users,history:db.prepare('SELECT * FROM role_changes ORDER BY id DESC LIMIT 50').all()})
 }
 if(op==='roleChange'){changeRole(uid,b);return json({ok:true})}
 if(op==='logout'){chatTokens.delete(uid);sessions.delete(sid);sources.delete(uid);seen.delete(uid);res.setHeader('Set-Cookie',cookie('dotSession','',0));return json({})}
 if(op==='unlink'){check(enabled.includes(b.provider));run('DELETE FROM links WHERE id=? AND provider=?',uid,b.provider);if(sources.get(uid)?.p===b.provider)sources.delete(uid);if(chatTokens.get(uid)?.p===b.provider)chatTokens.delete(uid);if(x.suggest){delete x.suggest[b.provider];persist()}}
 if(op==='contacts'){
 let p=b.channel;check(!p||Object.hasOwn(platforms,p))
 let contacts={}
 for(let k of Object.keys(platforms)){
 let value=str(b.values[k]||'',512)
 if(value){check(contactType(k,value),'連絡先の形式を確認してください');contacts[k]=value}
 }
 check(!p||contacts[p],'優先チャットの連絡先が必要です')
 x.contacts=contacts;x.channel=p;persist()
}
if(op==='route'){
 let y=data.people[num(b.to,data.people.length)],p=y.channel,value=y.contacts?.[p],type=contactType(p,value)
 check(y!==x&&p===b.channel&&type,'連絡先が変更されました。プロフィールを開き直してください')
 if(type==='link')return json({url:value})
 if(p==='microsoft')return json({url:'https://teams.microsoft.com/l/chat/0/0?users='+encodeURIComponent(value)})
 if(isG(p)&&b.create){throttle('dm'+uid,15,60000);const url=await googleDM(uid,value).catch(()=>'');if(url)return json({url})}
 return json({email:value,url:isG(p)?'https://chat.google.com/':'https://teams.live.com/'})
}

if(op==='stop')sources.delete(uid)
 if(op==='invite'){check(manager,'管理者のみ招待できます');let code=token().slice(0,16);invites.set(code,{issuer:uid,g:num(b.g,data.names.length),exp:now+86400000});return json({code})}
 if(op==='seat'){
 let seat=num(b.seat,10)
 check(x.g===b.group&&!data.people.some(y=>y.g===x.g&&y.seat===seat),'選択した席は使用中です。別の席を選んでください')
 x.seat=seat;data.rev=(data.rev||0)+1;persist()
 }
 if(op==='profile'){
 let z=b.value
 check([-1,0,1,2,3,4,5,6,7].includes(z.mode)&&Array.isArray(z.fav)&&z.fav.every(i=>data.people[i]))
 let until=Number(z.until||0);check(!until||(until>now&&until<=now+365*86400000))
 Object.assign(x,{allowWatch:z.allowWatch===true,hair:num(z.hair,24),tint:num(z.tint,26),shirt:num(z.shirt,26),glasses:num(+z.glasses,23),beard:num(z.beard??0,22),head:num(z.head??0,46),hand:num(z.hand??0,25),neck:num(z.neck??0,25),shoes:num(z.shoes??0,25),face:num(z.face??0,22),skin:num(z.skin??0,21),nick:str(z.nick??"",32),place:str(z.place,15),pref:str(z.pref,12),mode:z.mode,day:day(),note:str(z.note,60),until,fav:[...new Set(z.fav)]});persist()
 }
 if(op==='manage'){
 check(manager,'管理者のみ操作できます')
 let {names,themes,posts,people}=b.value
 check(b.rev===(data.rev||0)&&people.length===data.people.length,'他の変更があります。再読み込みしてください')
 check(names.length>=data.names.length&&names.length<=100&&names.length===themes.length&&posts.length<=60)
 names=names.map(n=>{let s=str(n,20);check(s&&!/[<>&"']/.test(s));return s})
 let used=new Set()
 let users=data.people.map((u,i)=>{let v=people[i],g=num(v.g,names.length),seat=num(v.seat,10),n=str(v.name,120);check(role==='master'||u.name===n||roleOf(i)!=='master','マスターの氏名は本人だけが変更できます');check(n&&!used.has(g*10+seat));used.add(g*10+seat);return {...u,name:n,g,seat}})
 data={names,themes:themes.map(t=>num(t,2)),posts:posts.map(v=>({title:str(v.title,60),body:str(v.body,350),g:v.g===-1?-1:num(v.g,names.length)})),people:users,rev:b.rev+1};persist()
 }
 if(op==='focus'){
 let n=num(b.minutes,181)
 x.focusEnd=n?now+60000*n:0;persist()
 }
 if(op==='group'){
 check(b.group===x.g,'所属グループが変わりました。開き直してください')
 let text=str(b.text,500);check(text)
 throttle('group'+uid,40,60000)
 run('INSERT INTO group_chat(g,src,body,t) VALUES(?,?,?,?)',x.g,uid,text,now)
 run('DELETE FROM group_chat WHERE g=? AND id NOT IN (SELECT id FROM group_chat WHERE g=? ORDER BY id DESC LIMIT 100)',x.g,x.g)
 }
 if(op==='send'){
 let y=data.people[b.to],msg=str(b.text,500);check(y&&y!==x&&msg&&['chat','note','poke','wave','reply'].includes(b.kind));throttle('msg'+uid,40,60000)
 if(['poke','wave'].includes(b.kind)){check(!(y.focusEnd>now)&&now-seen.get(y.id)<15000&&y.pref!=='集中中'&&y.place!=='休暇'&&![2,4,6,8,9].includes(y.mode<0?sources.get(y.id)?.auto:y.mode),'現在は声かけできません');if(b.kind==='poke')throttle('poke'+uid+':'+y.id,1,300000)}
 run('INSERT INTO messages(src,dst,kind,body,t) VALUES(?,?,?,?,?)',uid,y.id,b.kind,msg,now)
 }
 const roles=new Map(db.prepare('SELECT * FROM office_roles').all().map(r=>[r.uid,r.role]))
 let people=data.people.map(y=>{
 let source=sources.get(y.id),online=now-seen.get(y.id)<15000
 return {...y,role:roles.get(y.id)||'member',suggest:undefined,contacts:y.id===uid?y.contacts:undefined,mode:y.day===day()?y.mode:-1,auto:!online?8:source?.auto??0,fav:y.id===uid?y.fav:[],...(y.until&&y.until<=now?{note:'',until:0,place:['出張中','外出中'].includes(y.place)?'未設定':y.place}:{})}
 })
 const messages=db.prepare('SELECT * FROM messages WHERE src=? OR dst=? ORDER BY id DESC LIMIT 100').all(uid,uid).reverse()
 const groupMessages=db.prepare('SELECT id,src,body,t FROM group_chat WHERE g=? ORDER BY id DESC LIMIT 100').all(x.g).reverse()
 json({uid,people,dmReady:chatTokens.get(uid)?.exp>now,suggest:x.suggest,groupMessages,names:data.names,themes:data.themes,posts:data.posts.filter(p=>manager||p.g<0||p.g===x.g),rev:data.rev||0,messages,links:db.prepare('SELECT provider FROM links WHERE id=?').all(uid).map(y=>y.provider),source:sources.get(uid)?.p||''})
 }catch(e){res.statusCode=400;json({error:/^[ぁ-龥]/.test(e.message)?e.message:'処理できませんでした。設定と入力を確認してください'})}
}
const srv=tls?require('https').createServer({cert:fs.readFileSync(cfg.cert),key:fs.readFileSync(cfg.key)},handler):require('http').createServer(handler)
srv.listen(port,cfg.host||'127.0.0.1',()=>console.log(origin))


