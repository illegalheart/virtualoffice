function opBtn(text,js,primary=false){
 return '<button type=button '+(primary?'class=primary ':'')+'onclick="opRun(async()=>{await '+esc(js)+'},this)">'+esc(text)+'</button>'
}
async function opRun(fn,el){
 if(el)el.disabled=true
 try{await fn()}catch(e){alert(e.message)}finally{if(el)el.disabled=false}
}
function opPage(title,content,back='operations()'){
 modal(title,'<section class=ops>'+(back?'<div>'+opBtn('‹ 戻る',back)+'</div>':'')+content+'</section>')
}
const opTime=t=>t?new Date(t).toLocaleString('ja-JP'):'記録なし'
function opField(label,id,type='text',value=''){
 return '<label>'+esc(label)+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'"></label>'
}
function opSecret(value){return '<input readonly aria-label="選択してコピー" onclick="this.select()" value="'+esc(value)+'">'}
function opEntries(a,fn){return '<div class=entries>'+(a.map(fn).join('')||'<small>該当する項目はありません</small>')+'</div>'}
function operations(){
 const master=me().role==='master'
 opPage('運用管理・セキュリティ','<div class=opsGrid>'+
 opBtn('🔑 社員招待コード','ticketsUI()')+opBtn('🎫 外部ゲスト','visitsUI()')+
 opBtn('💻 ログイン端末','deviceUI()')+opBtn('📜 操作履歴','eventsUI()')+
 opBtn('生成AIチャット設定','aiSettings()')+
 opBtn('📊 サーバー使用状況','usageUI()')+
 (master?opBtn('📨 メール配信設定','relayPanel()')+opBtn('🏷 部署別管理者','delegateUI()')+opBtn('📥 CSV一括登録','csvUI()')+opBtn('💾 バックアップ・復元','vaultUI()'):'')+'</div>','admin()')
}
async function deviceUI(ref){
 if(ref&&!confirm('この端末をログアウトしますか？'))return
 const a=await api('devices',{ref})
 opPage('ログイン端末','<small>最終アクセスは接続中の通信を含みます。端末名はブラウザの申告情報です。</small>'+opEntries(a,d=>
 '<article><b>'+colleague(d.uid)+(d.current?' ・ この端末':'')+'</b><small>'+esc(d.agent)+'</small>最終アクセス '+opTime(d.last)+'<small>期限 '+opTime(d.exp)+'</small>'+(d.current?'':opBtn('ログアウト',"deviceUI('"+d.ref+"')"))+'</article>'),canManage()?'operations()':'settings()')
}
async function eventsUI(){
 const a=await api('events')
 opPage('管理者操作履歴','<small>導入後の直近90日間、最新200件</small>'+opEntries(a,e=>'<article><small>'+opTime(e.at)+' ・ '+colleague(e.actor)+'</small>'+esc(e.detail)+'</article>'))
}
async function usageUI(){
 const u=await api('usage')
 if(u.runtime==='node')return opPage('サーバー使用状況',
  '<b>Node.js ・ SQLite</b><p>接続中 '+u.online+' 件　DB容量 '+(u.storage/1048576).toFixed(2)+' MB</p>'+
  '<small>オフィスへの API・接続開始の概算（UTC）</small>'+
  u.days.map(d=>'<article>'+esc(d.date)+'　'+d.hits.toLocaleString()+' 件</article>').join(''))
 const summary=u.account&&!u.account.error?'<article><b>アカウント全体 ・ 本日（UTC）</b><p>'+u.account.requests.toLocaleString()+' / 100,000 件</p><progress max=100000 value="'+u.account.requests+'"></progress><small>Analytics 集計値 ・ '+opTime(u.account.at)+' 取得</small></article>':'<small>'+(u.account?'Analytics を取得できませんでした':'アカウント全体の Analytics 連携は未設定です')+'</small>'
 opPage('Cloudflare 使用状況',summary+'<b>オフィスのサーバー到達数（UTC）</b><small>Workers 無料枠はアカウント全体で1日10万リクエストです。この表示は導入後の API・接続開始などの概算です。画像や画面配信、他のアプリなどは含みません。</small>'+
 u.days.map(d=>'<article>'+esc(d.date)+'　'+d.hits.toLocaleString()+' 件 ・ '+(d.hits/1000).toFixed(2)+'% 相当<progress max=100000 value="'+d.hits+'"></progress></article>').join('')+
 '<p>接続中 '+u.online+' 件　DB容量 '+(u.storage?(u.storage/1048576).toFixed(2)+' MB':'未取得')+'</p><a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noopener">Cloudflare でアカウント全体の実績を確認 ↗</a>')
}
async function ticketsUI(group=data.teamScope??me().g,id){
 if(id&&!confirm('このコードを失効させますか？'))return
 const a=await api('tickets',{g:group,id})
 opPage('社員招待コード','<label>対象部署<select id=opGroup '+(canManage()?'':'disabled')+' onchange="opRun(()=>ticketsUI(+this.value))">'+opts(groups,group)+'</select></label>'+
 '<div class=row>'+opField('有効時間（1〜168）','opHours','number',24)+opField('使用回数（1〜40）','opQuota','number',1)+'</div>'+
 opBtn('コードを発行','newTicket('+group+')',true)+opEntries(a,t=>'<article><b>#'+t.id+' ・ '+(t.code?'有効':t.uses>=t.quota?'使用済み':t.exp<=Date.now()?'期限切れ':'失効')+'　'+t.uses+' / '+t.quota+'回</b><small>'+colleague(t.issuer)+' ・ '+opTime(t.issued)+' 発行<br>'+opTime(t.exp)+' まで</small>'+(t.code?opSecret(t.code)+opBtn('失効','ticketsUI('+group+','+t.id+')'):'末尾 '+esc(t.suffix))+'</article>'),canManage()?'operations()':'teamUI()')
}
async function newTicket(g){
 const t=await api('invite',{g,hours:+$('opHours').value,quota:+$('opQuota').value})
 opPage('社員招待コード',opSecret(t.code)+'<small>'+opTime(t.exp)+' まで</small>','ticketsUI('+g+')')
}
async function delegateUI(){
 const a=await api('delegates')
 opPage('部署別管理者','<small>一般社員1名につき1部署。社員招待、一般社員の氏名・座席と内装の変更ができます。担当変更時に本人が発行した社員招待コードは失効します。</small>'+
 opEntries(data.people.filter(p=>!p.deleted&&!p.suspended&&p.role==='member'),p=>{
 const team=a.find(x=>x.uid===p.id)?.g
 return '<article>'+esc(p.name)+' ・ '+esc(groups[p.g])+'<select id="team'+p.id+'"><option value="-1">権限なし</option>'+opts(groups,team??-1)+'</select>'+opBtn('反映','setDelegate('+p.id+')')+'</article>'
 }))
}
async function setDelegate(target){
 const g=+$('team'+target).value
 if(!confirm('部署別の権限を変更しますか？'))return
 await api('delegate',{target,g:g<0?null:g});await delegateUI()
}
async function teamUI(){
 const i=data.teamScope,rev=data.rev||0
 if(i==null)return box.close()
 opPage(esc(groups[i])+' の管理',opBtn('社員招待コード','ticketsUI('+i+')')+
 '<label>内装テーマ<select id=teamStyle>'+opts(interiors.slice(0,data.sizes[i]===4?4:15),data.themes[i])+'</select></label>'+
 opBtn('内装を更新',"editDept('themeTeam',"+i+","+rev+")")+
 opEntries(data.people.filter(p=>p.g===i&&!p.deleted&&p.role==='member'),p=>'<article>'+opField('氏名','name'+p.id,'text',p.name)+opField('席番号','seat'+p.id,'number',p.seat+1)+opBtn('保存',"editDept('editTeam',"+i+","+rev+","+p.id+")")+'</article>'),'')
}
async function editDept(op,g,rev,target){
 await api(op,{g,rev,target,theme:+$('teamStyle').value,name:$('name'+target)?.value,seat:+$('seat'+target)?.value-1})
 await update();await teamUI();toast('更新しました')
}
function exportFile(name,text){
 const el=document.createElement('a')
 el.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}))
 el.download=name;el.click();setTimeout(()=>URL.revokeObjectURL(el.href),5000)
}
function parseStaff(text){
 const rows=[]
 let field='',row=[],quote=false
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n'
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='"'){
   if(quote&&text[i+1]==='"'){field+='"';i++}
   else quote=!quote
  }else if(!quote&&(c===','||c==='\n')){
   row.push(field.trim());field=''
   if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
  }else field+=c
 }
 if(quote||rows.shift()?.join(',')!=='氏名,メールアドレス,部署'||rows.some(r=>r.length!==3))throw Error('UTF-8形式のテンプレートを確認してください')
 return rows.map(([name,email,group])=>({name,email,group}))
}
function csvUI(){
 opPage('社員CSV一括登録','<small>UTF-8・100名まで。メール一致で一般社員の氏名と部署を更新します。新規社員は空席に割り当てます。登録後に発行する初期コードで外部ログインを連携できます。Googleを使う方は認証に使うアドレスを登録してください。</small>'+
 opBtn('ひな形をダウンロード',"exportFile('staff.csv','\\uFEFF氏名,メールアドレス,部署\\r\\n')")+
 '<input type=file accept=".csv" id=staffFile>'+opBtn('内容を確認','previewStaff()',true))
}
async function previewStaff(){
 const file=$('staffFile').files[0]
 if(!file||file.size>90000)throw Error('90KB以内のCSVを選択してください')
 const rows=parseStaff(await file.text()),rev=data.rev||0,v=await api('csv',{rows,rev})
 opPage('登録内容の確認','新規 '+v.created.length+' 名 ・ 更新 '+v.updated.length+' 名'+opEntries([...v.created,...v.updated],p=>'<article>'+esc(p.from?p.from+' → ':'新規 ・ ')+esc(p.name+' / '+p.group)+'<small>'+esc(p.email)+'</small></article>')+'<button id=staffApply class=primary>この内容で反映</button>','csvUI()')
 $('staffApply').onclick=e=>opRun(async()=>{
  const out=await api('csv',{rows,rev,apply:true})
  opPage('登録完了','<p>更新 '+out.updated.length+' 名 ・ 新規 '+out.created.length+' 名</p>'+(out.created.length?'<p class=warn>初期コードは24時間有効・1回限りです。再表示できないため本人に個別に渡してください。外部ログイン後に「社員用の初期コードで連携する」を選択します。パスワードのみで開始する場合はパスワード再設定を使います。</p>'+opEntries(out.created,p=>'<article>'+esc(p.name+' ・ '+p.email)+opSecret(p.code)+'</article>'):''))
 },e.currentTarget)
}
function vaultUI(){
 opPage('暗号化バックアップ','<small>対象は部署・座席・氏名・内装・お知らせ・個別とグループの会話・付箋・ホワイトボード・議事録です。認証情報、個人設定、管理者権限、操作履歴は対象外。元の環境と同じ社員構成でのみ復元できます。暗号化前5MBまで。</small>'+
 opField('マスターのパスワード','vaultPassword','password')+opBtn('バックアップを保存','saveVault()',true)+
 '<hr><label>復元するファイル<input type=file id=vaultFile accept=".json"></label>'+opBtn('復元内容を確認','restoreVault()'))
}
async function saveVault(){
 const file=await api('backup',{confirm:$('vaultPassword').value})
 $('vaultPassword').value=''
 exportFile('office-'+Date.now()+'.json',JSON.stringify(file))
}
async function restoreVault(){
 const f=$('vaultFile').files[0]
 if(!f||f.size>7000000)throw Error('バックアップファイルを確認してください')
 const file=JSON.parse(await f.text()),password=$('vaultPassword').value
 const {at,count,groups,rev}=await api('restore',{file,confirm:password,preview:true})
 if(!confirm(opTime(at)+' の状態に戻します（'+groups+'部署・'+count+'名）。対象データは上書きされ、全員が退室します。部署別管理権限・招待・施錠・来客会話も解除または削除されます。現在のバックアップを保存済みですか？'))return
 await api('restore',{file,confirm:password,at,rev});location.reload()
}
function roomTools(){
 return '<button class=wide onclick="shareRoom()">招待・共有</button><div class=together>'+opBtn('📋 ホワイトボード','drawingUI()')+opBtn('🎫 来客窓口','receptionUI()')+'</div>'
}
function roomUpdate(m){
 if(m.room!==areaKey()&&(!box.open||$('inkRoom')?.dataset.room!==m.room))return
 if(m.type==='meetingChat'){if(box.open&&$('inkRoom')?.dataset.room===m.room)$('inkRoom').addChat?.(m.message);return}
 if(m.type==='drawing'){receiveDrawing(m);return}
 if(m.type==='boardUpdate'&&box.open&&$('boardText')){
  if($('boardText').value!==$('boardText').defaultValue)$('boardWarn').hidden=false
  else opRun(()=>boardUI(true))
 }
 if(m.type==='visitorUpdate'&&box.open&&$('visitorText')){const n=$('guestNotice');if(n)n.hidden=false}
 else if(m.type==='visitorUpdate')toast('来客窓口に更新があります',()=>opRun(()=>receptionUI()),'確認')
}
async function boardUI(auto=false){
 const room=areaKey(),v=await api('board',{room})
 if(areaKey()!==room||(auto&&(!box.open||!$('boardText'))))return
 if(auto&&$('boardText').value!==$('boardText').defaultValue){$('boardWarn').hidden=false;return}
 opPage('📋 '+esc(roomTitle(room)),'<div data-room="'+room+'" id=boardRoom><small>同じ会議室の参加者と共有します。'+(v.at?'最終保存 '+colleague(v.author)+' ・ '+opTime(v.at):'')+'</small>'+
 '<p id=boardWarn hidden class=warn>他の参加者が更新しました。下書きをコピーしてから最新版を開いてください。</p>'+
 '<textarea maxlength=6000 rows=10 id=boardText placeholder="共同メモ（6000文字まで）">'+esc(v.body)+'</textarea></div>'+
 '<div class=row>'+opBtn('共有保存','saveBoard('+v.version+',false)',true)+opBtn('議事録として保存','saveBoard('+v.version+',true)')+opBtn('最新版を開く','boardUI()')+'</div>'+
 '<b>議事録 ・ 最新30件</b>'+opEntries(v.minutes,x=>'<details><summary>'+opTime(x.at)+'　'+colleague(x.author)+'</summary><pre>'+esc(x.body)+'</pre></details>'),'drawingUI()')
}
async function saveBoard(version,archive){
 const room=$('boardRoom').dataset.room
 await api('board',{room,body:$('boardText').value,version,archive})
 if(box.open&&$('boardRoom')?.dataset.room===room){await boardUI();toast('保存しました')}
}
async function visitsUI(id){
 if(id&&!confirm('この招待を失効し、来客会話を消去しますか？'))return
 const a=await api('visits',{id})
 opPage('外部ゲスト',areaKey().includes(':m')?opBtn('この会議室に招待','guestForm()'):'<small>招待は会議室に入り、会話画面の「来客窓口」から発行してください。</small>',
 'operations()')
 box.querySelector('.ops').insertAdjacentHTML('beforeend',opEntries(a,v=>'<article>'+esc(v.label)+' ・ '+esc(roomTitle(v.room))+'<small>'+colleague(v.issuer)+' が招待 ・ '+opTime(v.exp)+' まで</small>'+(v.revoked?'失効':v.exp<=Date.now()?'期限切れ':(v.joined?'入室済み ':'未使用 ')+opBtn('失効','visitsUI('+v.id+')'))+'</article>'))
}
function guestForm(){
 const room=areaKey()
 opPage('来客の招待 ・ '+esc(roomTitle(room)),'<small>有効時間は5〜1440分。招待者が在室し、解錠中の間だけ会話できます。ゲストは専用ページで個別に参加します。</small>'+
 opField('来客名','visitorName')+opField('有効時間（分）','visitMinutes','number',60)+opBtn('招待URLを発行',"createGuest('"+room+"')",true),'receptionUI()')
}
async function createGuest(room){
 const v=await api('newVisit',{room,label:$('visitorName').value,minutes:+$('visitMinutes').value})
 opPage('招待URL','<p>このURLを来客本人だけにお渡しください。初回入室のみ有効で、URLの再表示はできません。共有パスワードは不要です。</p>'+opSecret(location.origin+'/visit#'+v.pass)+'<small>'+opTime(v.exp)+' まで</small>','receptionUI()')
}
async function receptionUI(){
 const room=areaKey(),a=await api('roomGuests',{room})
 if(areaKey()!==room)return
 opPage('🎫 来客窓口','<div data-room="'+room+'" id=guestRoom>会議室の社員とゲストごとの会話です。</div>'+
 (canManage()?opBtn('ゲストを招待','guestForm()')+opBtn('招待履歴・失効','visitsUI()'):'')+opBtn('更新','receptionUI()')+
 opEntries(a,v=>'<article>'+esc(v.label)+' ・ '+opTime(v.exp)+' まで '+(v.joined?opBtn('会話を開く','visitorUI('+v.id+')'):'未入室')+'</article>'),'openArea()')
}
async function visitorUI(id,text){
 const draft=$('visitorText')?.value||'',v=await api('visitorChat',{id,text})
 opPage('来客 ・ '+esc(v.label),'<div id=guestRoom data-room="'+areaKey()+'">有効期限 '+opTime(v.exp)+'</div>'+
 opEntries(v.lines,x=>'<article><small>'+opTime(x.at)+' ・ '+esc(x.speaker)+'</small>'+esc(x.body)+'</article>')+
 '<small hidden id=guestNotice>新しい発言があります。「更新」で確認できます。</small><input maxlength=400 id=visitorText placeholder="ゲストにも表示されます" value="'+(text?'':esc(draft))+'"><div class=row>'+opBtn('送信',"visitorUI("+id+",$('visitorText').value)",true)+opBtn('更新','visitorUI('+id+')')+'</div>','receptionUI()')
 const el=box.querySelector('.entries');el.scrollTop=el.scrollHeight
}
