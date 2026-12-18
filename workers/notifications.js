// Keep destinations on the notification itself, even if selection changes.
function toast(text,open,label){
 const host=$('toast')
 host.hidden=false
 host.setAttribute('aria-live','polite')
 const item=document.createElement(open?'button':'span')
 item.textContent=text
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
function unreadMessages(){
 const seen=Number(localStorage.getItem('dotRead'+uid)||0)
 const direct=data.messages.filter(m=>m.dst===uid&&m.id>seen&&m.id>Number(localStorage.getItem('dotReadFrom:'+uid+':'+m.src)||0))
 const read=Number(localStorage.getItem(chatKey()+'-read-'+uid)||0)
 const group=groupItems().filter(m=>m.src!==uid&&m.id>read)
 return {direct,group}
}
function refreshUnread(){
 const {direct,group}=unreadMessages()
 const count=direct.length+group.length,bell=$('unreadBell')
 $('inbox').textContent='受信箱'+(direct.length?' ●':'')
 if(box.open&&$('mailList'))renderMail()
 bell.hidden=!count
 bell.lastElementChild.textContent=count>99?'99+':count
 bell.title='未読メッセージ '+count+'件'
 bell.setAttribute('aria-label',bell.title+'を開く')
}
function openUnread(){
 const {direct,group}=unreadMessages()
 const items=direct.map(m=>'<button class="wide mail" onclick="openDirect('+m.src+','+m.id+')">'+message(m)+'</button>')
 if(group.length)items.push('<button class="wide mail" onclick="openGroupPost('+me().g+','+group.at(-1).id+')">グループチャット　'+esc(groups[me().g])+'（'+group.length+'件）</button>')
 modal('未読メッセージ',items.reverse().join('')||'未読はありません')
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
 if(last)localStorage.setItem('dotReadFrom:'+uid+':'+sender,last.id)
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
function inbox(kind='direct',query=''){
 modal('受信箱',`<div class="mailTabs"><button id=directTab>個人</button><button id=groupTab>グループ</button></div>
 <input class=wide id=mailQuery type=search aria-label="会話を検索" placeholder="名前・グループ名・本文で検索">
 <div id=mailList></div><small>個人と所属グループの直近各100件を検索できます。</small>`)
 $('mailQuery').value=query
 $('mailQuery').oninput=()=>renderMail()
 $('directTab').onclick=()=>renderMail('direct')
 $('groupTab').onclick=()=>renderMail('group')
 renderMail(kind)
}
function renderMail(kind=$('mailList')?.dataset.kind){
 const list=$('mailList')
 if(!list||!box.open)return
 list.dataset.kind=kind
 const query=$('mailQuery').value,q=norm(query)
 const {direct,group}=unreadMessages()
 const threads=new Map()
 function collect(m,id,label,isGroup){
  const sender=person(m.src)
  if(q&&![label,myLabel(sender),sender?.name,sender?.nick,m.deleted?'':m.body].some(s=>norm(s).includes(q)))return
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
 const all=[...threads.values()]
 for(const [type,name] of [['direct','個人'],['group','グループ']]){
  const tab=$(type+'Tab')
  tab.textContent=name+' ('+all.filter(t=>t.isGroup===(type==='group')).length+')'
  tab.setAttribute('aria-pressed',kind===type)
 }
 list.replaceChildren()
 for(const {id,label,m,isGroup,unread,matches} of all){
  if(isGroup!==(kind==='group'))continue
  const row=document.createElement('button')
  row.className='wide mail conversation'
  const author=m.src===uid?'自分：':isGroup?display(person(m.src))+'：':''
  row.innerHTML='<strong>'+esc(label)+'</strong><small>'+new Date(m.t).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</small><span>'+esc(author+(m.deleted?'（削除済み）':m.body))+'</span><div>'+(q?matches+'件 ':'')+(unread?'<b>'+unread+' 未読</b>':'')+'</div>'
  row.onclick=()=>{
   if(isGroup)openGroupPost(id,m.id)
   else openDirect(id,m.id)
   const back=document.createElement('button')
   back.textContent='‹ 受信箱'
   back.onclick=()=>inbox(kind,query)
   box.querySelector('.row').prepend(back)
  }
  list.append(row)
 }
 if(!list.childElementCount)list.textContent=q?'一致する会話がありません':'まだ会話がありません'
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
