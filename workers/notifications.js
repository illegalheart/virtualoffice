// Keep destinations on the notification itself, even if selection changes.
function toast(text,open,label,thread,id){
 const host=$('toast')
 host.hidden=false
 host.setAttribute('aria-live','polite')
 const item=document.createElement(open?'button':'span')
 item.textContent=text
 if(thread)item.readAlert={thread,id,dismiss}
 let timeout
 function dismiss(){
  clearTimeout(timeout)
  item.remove()
  host.hidden=!host.childElementCount
 }
 function arm(){clearTimeout(timeout);timeout=setTimeout(dismiss,open?8500:3400)}
 if(open){
  item.type='button'
  item.title=label
  item.setAttribute('aria-label',text+'。'+label)
  item.onclick=()=>{dismiss();open()}
  item.onpointerenter=item.onfocus=()=>clearTimeout(timeout)
  item.onpointerleave=item.onblur=arm
  item.onkeydown=e=>{if(e.key==='Escape')dismiss()}
 }
 host.append(item)
 while(host.childElementCount>4)host.firstElementChild.remove()
 arm()
}
function jumpToPost(feed,id){
 const post=$(feed)?.querySelector('[data-post="'+Number(id)+'"]')
 if(!post)return
 post.tabIndex=-1
 post.focus({preventScroll:true})
 post.scrollIntoView({block:'center',inline:'nearest'})
 post.classList.add('linkedPost')
 setTimeout(()=>post.classList.remove('linkedPost'),3000)
}
function openDirect(sender,id){
 chat(sender)
 if(id)jumpToPost('thread',id)
}
function openGroupPost(group,id){
 if(group!==me().g){toast('所属グループが変わりました');return}
 openRoomChat()
 jumpToPost('groupFeed',id)
}
async function ping(w){
 const to=pick,kind=w?'wave':'poke'
 if(!await action('send',{to,kind,text:w?'👋 手を振りました':'少しお話できますか？'}))return
 const sent=data.messages.findLast(m=>m.src===uid&&m.dst===to&&m.kind===kind)
 toast(w?'手を振りました':'肩ポンを送りました',()=>openDirect(to,sent?.id),memberLabel(person(to))+' さんとの会話を開く')
}
function setupAccountTools(){
 const account=document.getElementById('account')
 const tools=document.createElement('div')
 tools.className='accountTools'
 const bell=document.createElement('button')
 bell.id='unreadBell'
 bell.hidden=true
 bell.type='button'
 bell.onclick=openUnread
 bell.innerHTML='<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4a2 2 0 0 1 4 0 7 7 0 0 1 5 6.7V14l2 3v1H3v-1l2-3v-3.3A7 7 0 0 1 10 4M9 20h6a3 3 0 0 1-6 0"/></svg><span></span>'
 account.before(tools)
 tools.append(account,bell,document.getElementById('manage'))
}
setupAccountTools()
// Only the authenticated viewer receives these cursors. Merge monotonically
// so a delayed snapshot cannot resurrect a badge on a second device.
const localReads=new Map()
let readTimer,readSending=false
function readPosition(thread){
 return Math.max(data.readThrough?.[thread]||0,localReads.get(uid+':'+thread)||0)
}
function rememberRead(thread,id){
 if(id>readPosition(thread))localReads.set(uid+':'+thread,id)
}
function markGroup(group){
 const last=groupItems().findLast(m=>m.src!==uid)
 if(last)saveLocalRead('g'+group,last.id,chatKey()+'-read-'+uid)
}
function saveLocalRead(thread,id,key){
 if(id<=readPosition(thread))return
 rememberRead(thread,id)
 localStorage.setItem(key,String(id))
}
function pendingReads(){
 const pending={}
 for(const [key,id] of localReads){
  if(!key.startsWith(uid+':'))continue
  const thread=key.split(':')[1]
  if(thread.startsWith('g')&&thread!=='g'+me().g)continue
  if(id<=(data.readThrough?.[thread]||0))continue
  if(thread.startsWith('g')&&!groupItems().some(m=>m.id===id))continue
  pending[thread]=id
  if(Object.keys(pending).length>=101)break
 }
 return pending
}
async function pushReads(){
 readTimer=null
 if(readSending||!data?.people)return
 const marks=pendingReads()
 if(!Object.keys(marks).length)return
 readSending=true
 let retry=false
 try{
  const r=await api('markRead',{marks})
  mergeReads(r.readThrough)
 }catch{retry=true}
 finally{
  readSending=false
  if(Object.keys(pendingReads()).length)readTimer=setTimeout(pushReads,retry?15000:500)
 }
}
function mergeReads(marks){
 for(const [thread,id] of Object.entries(marks||{})){
  const key=uid+':'+thread
  localReads.set(key,Math.max(localReads.get(key)||0,id))
 }
 data.readThrough={...data.readThrough,...marks}
}
function syncReads(){
 mergeReads(data.readThrough)
 // Import the old browser-only markers, bounded by actual incoming messages.
 const seen=Number(localStorage.getItem('dotRead'+uid)||0)
 const senders=new Map()
 for(const m of data.messages){
  if(m.dst!==uid)continue
  if(!senders.has(m.src))senders.set(m.src,Math.max(seen,Number(localStorage.getItem('dotReadFrom:'+uid+':'+m.src)||0)))
  if(m.id<=senders.get(m.src))rememberRead('d'+m.src,m.id)
 }
 const old=Number(localStorage.getItem(chatKey()+'-read-'+uid)||0)
 const last=groupItems().findLast(m=>m.src!==uid&&m.id<=old)
 if(last)rememberRead('g'+me().g,last.id)
 if(!readTimer&&!readSending&&Object.keys(pendingReads()).length)readTimer=setTimeout(pushReads,120)
}
function unreadMessages(){
 const direct=data.messages.filter(m=>m.dst===uid&&m.id>readPosition('d'+m.src))
 const group=groupItems().filter(m=>m.src!==uid&&m.id>readPosition('g'+me().g))
 return {direct,group}
}
function refreshUnread(){
 syncReads()
 const {direct,group}=unreadMessages()
 for(const el of Array.from($('toast').children)){
  const a=el.readAlert
  if(a&&readPosition(a.thread)>=a.id)a.dismiss()
 }
 checkChimes(direct,group)
 const count=direct.length+group.length,bell=$('unreadBell')
 $('inbox').textContent='受信箱'+(count?' ●':'')
 if(box.open&&$('mailList'))renderMail()
 if(box.open&&$('unreadList'))renderUnread()
 bell.hidden=!count
 bell.lastElementChild.textContent=count>99?'99+':count
 bell.title='未読メッセージ '+count+'件'
 bell.setAttribute('aria-label',bell.title+'を開く')
}
function openUnread(){
 modal('未読メッセージ','<div id=unreadList></div>')
 renderUnread()
}
function renderUnread(){
 const {direct,group}=unreadMessages()
 const items=direct.map(m=>'<button class="wide mail" onclick="openDirect('+m.src+','+m.id+')">'+message(m)+'</button>')
 if(group.length)items.push('<button class="wide mail" onclick="openGroupPost('+me().g+','+group.at(-1).id+')">グループチャット　'+esc(groups[me().g])+'（'+group.length+'件）</button>')
 $('unreadList').innerHTML=items.reverse().join('')||'未読はありません'
}
window.addEventListener('storage',e=>{
 if(data?.people && (e.key?.startsWith('dotRead')||e.key===chatKey()+'-read-'+uid))refreshUnread()
})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden||!data?.people||!box.open)return
 if($('thread'))markConversation(chatId)
 if($('groupFeed'))updateBar()
})
function markConversation(sender){
 if(document.hidden)return
 const last=data.messages.findLast(m=>m.dst===uid&&m.src===sender)
 if(last)saveLocalRead('d'+sender,last.id,'dotReadFrom:'+uid+':'+sender)
 refreshUnread()
}

function notice(text,open){
 const n=$('notice')
 n.textContent=text+(open?'  ›':'  ×')
 n.hidden=false
 n.onclick=()=>{n.hidden=true;open?.()}
}
function showAvailable(ids){
 const people=ids.map(person).filter(p=>p&&!p.deleted)
 if(people.length===1)go(people[0].id)
 else modal('連絡できるメンバー',rows(people))
}
function inbox(kind='all',query='',scroll=0){
 modal('受信箱',`<input id=mailQuery type=search aria-label="会話を検索" placeholder="名前・グループ名・本文で検索" autocomplete=off>
 <div class=mailTabs role=group aria-label="会話の絞り込み">
  <button id=allTab>すべて</button><button id=unreadTab>未読</button>
  <button id=directTab>個人</button><button id=groupTab>グループ</button>
 </div>
 <div id=mailList aria-label="会話一覧"></div>`)
 const list=$('mailList'),field=$('mailQuery')
 field.value=query
 field.oninput=()=>{renderMail();list.scrollTop=0}
 for(const type of ['all','unread','direct','group'])$(type+'Tab').onclick=()=>{
  renderMail(type);list.scrollTop=0
 }
 renderMail(kind)
 list.scrollTop=scroll
}
function mailTime(time){
 const date=new Date(time),now=new Date()
 if(date.toDateString()===now.toDateString())return date.toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})
 return date.toLocaleDateString('ja-JP',{year:date.getFullYear()===now.getFullYear()?undefined:'numeric',month:'numeric',day:'numeric'})
}
function renderMail(kind=$('mailList')?.dataset.kind){
 const list=$('mailList')
 if(!list||!box.open)return
 list.dataset.kind=kind
 const query=$('mailQuery').value,q=norm(query)
 const {direct,group}=unreadMessages()
 const threads=new Map()
 function collect(m,id,label,isGroup){
  const sender=person(m.src),peer=isGroup?null:person(id)
  if(q&&![label,peer?.name,peer?.nick,myLabel(sender),sender?.name,sender?.nick,m.deleted?'':m.body].some(s=>norm(s).includes(q)))return
  const key=(isGroup?'g':'d')+id
  const item=threads.get(key)
  if(item){item.matches++;return}
  threads.set(key,{id,label,isGroup,m,matches:1,unread:isGroup?group.length:direct.filter(v=>v.src===id).length})
 }
 for(const m of [...data.messages].reverse()){
  const id=m.src===uid?m.dst:m.src,p=person(id)
  collect(m,id,myLabel(p)||(p?.nick?p.nick+'（'+p.name+'）':p?.name||'削除済み'),false)
 }
 for(const m of [...groupItems()].reverse())collect(m,me().g,groups[me().g],true)
 const all=[...threads.values()].sort((a,b)=>b.m.t-a.m.t)
 const unreadCount=all.reduce((n,t)=>n+t.unread,0)
 $('unreadTab').textContent='未読'+(unreadCount?' '+unreadCount:'')
 for(const type of ['all','unread','direct','group'])$(type+'Tab').setAttribute('aria-pressed',kind===type)
 const scroll=list.scrollTop,active=list.contains(document.activeElement)?document.activeElement.dataset.key:null
 const rows=document.createDocumentFragment()
 for(const {id,label,m,isGroup,unread,matches} of all){
  if(kind==='unread'?!unread:kind!=='all'&&isGroup!==(kind==='group'))continue
  const row=document.createElement('button')
  row.dataset.key=(isGroup?'g':'d')+id
  row.className='conversation'+(unread?' hasUnread':'')
  const peer=isGroup?null:person(id)
  const author=m.src===uid?'自分：':isGroup&&person(m.src)?display(person(m.src))+'：':''
  const preview=stickerItems.has(m.body)&&!m.deleted?'スタンプ・'+stickerItems.get(m.body).label:m.deleted?'削除済みのメッセージ':m.kind?.startsWith('image:')?'ボード画像':(m.kind==='note'?'📌 ':'')+m.body
  const icon=isGroup?skinGlyph('people'):peer&&!peer.deleted?sprite(peer):skinGlyph('mail')
  row.innerHTML='<span class="mailAvatar'+(isGroup?' mailGroup':'')+'" aria-hidden=true>'+icon+'</span>'+
   '<strong>'+esc(label)+'</strong><time>'+mailTime(m.t)+'</time>'+
   '<span class=mailPreview>'+esc(author+preview)+'</span><span class=mailCounts>'+
   (q&&matches>1?matches+'件 ':'')+(unread?'<b aria-label="未読'+unread+'件">'+unread+'</b>':'')+'</span>'
  if(row.querySelector('canvas'))draw(row.querySelector('canvas'),peer)
  row.onclick=()=>{
   const position=list.scrollTop
   if(isGroup)openGroupPost(id,m.id)
   else openDirect(id,m.id)
   const back=document.createElement('button')
   back.className='mailBack'
   back.textContent='‹ 受信箱'
   back.onclick=()=>inbox(kind,query,position)
   box.querySelector('.row').prepend(back)
  }
  rows.append(row)
 }
 list.replaceChildren(rows)
 if(!list.childElementCount){
  const empty=document.createElement('p')
  empty.textContent=q?'一致する会話がありません':kind==='unread'?'未読の会話はありません':'まだ会話がありません'
  list.append(empty)
 }
 if(active)list.querySelector('[data-key="'+active+'"]')?.focus({preventScroll:true})
 list.scrollTop=scroll
}

// Keep the editor outside the periodically refreshed message list.
function editMsg(kind,id){
 const group=kind==='group'
 const current=()=> (group?data.groupMessages:data.messages)?.find(m=>m.id===id&&m.src===uid&&!m.deleted)
 const original=current()
 if(!original)return toast('このメッセージは編集できません')
 const dialog=document.createElement('dialog')
 dialog.setAttribute('aria-labelledby','chatEditTitle')
 dialog.innerHTML='<form class="chatEdit"><h2 id=chatEditTitle>メッセージを編集</h2>'+
  '<textarea aria-label="メッセージ本文" rows=6 maxlength=500 required autofocus></textarea>'+
  '<small>Enter で改行 ・ 500文字まで</small><div role=alert></div>'+
  '<div class=row><button type=button>キャンセル</button><button class=primary type=submit>保存</button></div></form>'
 const form=dialog.querySelector('form'),field=form.querySelector('textarea'),error=form.querySelector('[role=alert]')
 const [cancel,save]=form.querySelectorAll('button')
 field.value=original.body
 field.oninput=()=>{save.disabled=!field.value.trim()||field.value.trim()===original.body;error.textContent=''}
 field.oninput()
 cancel.onclick=()=>dialog.close()
 dialog.oncancel=e=>{if(field.readOnly)e.preventDefault()}
 dialog.onclose=()=>dialog.remove()
 form.onsubmit=async e=>{
  e.preventDefault()
  const text=field.value.trim()
  if(!text||save.disabled)return
  if(current()?.body!==original.body){
   error.textContent='元のメッセージが変更されました。内容を確認してから開き直してください。'
   return
  }
  field.readOnly=cancel.disabled=save.disabled=true
  try{
   await update(group?'editGroup':'editMessage',{id,text})
   dialog.close()
  }catch(err){
   error.textContent=err.message||'保存できませんでした。もう一度お試しください。'
   field.readOnly=cancel.disabled=save.disabled=false
  }
 }
 document.body.append(dialog)
 dialog.showModal()
 field.setSelectionRange(field.value.length,field.value.length)
}

// Browser-local settings. Audio is unlocked only by a user gesture.
const officeTones={
 poke:['肩ポン',[587,880,0,587,880]],
 direct:['個別チャット・伝言',[659,988]],
 group:['グループチャット',[523,659]],
 wave:['手を振る',[784,988,1175]],
 invite:['お誘い・入室申請',[784,587,784]],
 note:['付箋',[880,659]]
}
let chimeContext,chimeCursor,chimeLast=-Infinity
function chimeKey(){return 'dot:tones:'+uid}
function chimePrefs(){
 try{return JSON.parse(localStorage.getItem(chimeKey()))||{}}catch{return {}}
}
function unlockChimes(){
 try{
  const Audio=window.AudioContext||window.webkitAudioContext
  if(!Audio)return
  chimeContext??=new Audio()
  if(chimeContext.state!=='running')chimeContext.resume().catch(()=>{})
 }catch{}
}
function armChimes(){
 if(typeof uid==='number'&&uid>=0&&chimePrefs().enabled!==false&&chimeContext?.state!=='running')unlockChimes()
}
for(const event of ['click','keydown','touchend'])document.addEventListener(event,armChimes,true)
function playChime(kind,volume){
 const ctx=chimeContext
 if(!ctx||ctx.state!=='running'||!volume)return false
 officeTones[kind][1].forEach((hz,i)=>{
  if(!hz)return
  const start=ctx.currentTime+0.01+i*0.145
  const osc=ctx.createOscillator(),amp=ctx.createGain()
  osc.frequency.value=hz
  amp.gain.setValueAtTime(0,start)
  amp.gain.linearRampToValueAtTime(0.0025*volume,start+0.012)
  amp.gain.exponentialRampToValueAtTime(0.0001,start+0.34)
  osc.connect(amp).connect(ctx.destination)
  osc.start(start);osc.stop(start+0.35)
 })
 return true
}
function soundPanel(){
 const prefs=chimePrefs()
 modal('通知音',`<section id="soundPanel">
 <label><input type=checkbox id=tonesEnabled> 通知音を鳴らす</label>
 <label>音量 <output id=toneValue></output><input id=toneVolume type=range min=1 max=100 aria-label="通知音量"></label>
 ${Object.entries(officeTones).map(([key,[label]])=>'<div class=row><label><input type=checkbox data-tone="'+key+'"> '+label+'</label><button data-listen="'+key+'" aria-label="'+label+'を試聴">試聴</button></div>').join('')}
 <small id=toneInfo role=status>このブラウザで自分だけに自動保存。集中中は通知音を停止します。試聴はオフでも鳴ります。</small>
 <button class=wide onclick="settings()">自分の設定に戻る</button></section>`)
 const panel=$('soundPanel'),vol=$('toneVolume'),enabled=$('tonesEnabled')
 enabled.checked=prefs.enabled!==false
 vol.value=prefs.volume??30
 const checks=panel.querySelectorAll('[data-tone]')
 checks.forEach(c=>c.checked=prefs[c.dataset.tone]!==false)
 function show(){
  $('toneValue').textContent=vol.value+'%'
  checks.forEach(c=>c.disabled=!enabled.checked)
 }
 show()
 panel.oninput=()=>{
  show()
  const next={enabled:enabled.checked,volume:+vol.value}
  checks.forEach(c=>next[c.dataset.tone]=c.checked)
  try{localStorage.setItem(chimeKey(),JSON.stringify(next))}catch{$('toneInfo').textContent='設定を保存できませんでした'}
  if(enabled.checked)unlockChimes()
 }
 panel.querySelectorAll('[data-listen]').forEach(b=>b.onclick=()=>{
  unlockChimes()
  setTimeout(()=>{if(panel.isConnected&&!playChime(b.dataset.listen,+vol.value))$('toneInfo').textContent='ブラウザの音声再生設定を確認してください。'},80)
 })
}
function ringOffice(kind,id){
 if(focused(me())||chimeContext?.state!=='running')return
 const prefs=chimePrefs(),now=performance.now()
 if(prefs.enabled===false||prefs[kind]===false||now-chimeLast<1000&&kind!=='poke')return
 const key=chimeKey()+':last:'+kind
 const play=()=>{
  try{
   if(localStorage.getItem(key)===String(id))return
   localStorage.setItem(key,String(id))
  }catch{}
  if(playChime(kind,prefs.volume??30))chimeLast=now
 }
 if(navigator.locks)navigator.locks.request(key,play).catch(()=>{})
 else play()
}
function checkChimes(direct,group){
 const before=chimeCursor
 const cursor=chimeCursor={uid,g:me().g,dm:Math.max(0,...data.messages.map(m=>m.id)),post:Math.max(0,...groupItems().map(m=>m.id))}
 if(before?.uid!==uid)return
 cursor.dm=Math.max(cursor.dm,before.dm)
 if(before.g===cursor.g)cursor.post=Math.max(cursor.post,before.post)
 const fresh=m=>m.src!==uid&&!m.deleted&&Date.now()-m.t<60000
 const messages=direct.filter(m=>m.id>before.dm&&fresh(m)&&!(box.open&&$('thread')&&chatId===m.src&&!document.hidden))
 const dm=messages.findLast(m=>m.kind==='poke')||messages.at(-1)
 const post=before.g===cursor.g&&group.findLast(m=>m.id>before.post&&fresh(m))
 if(dm)ringOffice(['wave','poke'].includes(dm.kind)?dm.kind:'direct',dm.id)
 else if(post)ringOffice('group',post.id)
}
