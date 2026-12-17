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
 toast(w?'手を振りました':'肩ポンを送りました',()=>openDirect(to,sent?.id),person(to).name+' さんとの会話を開く')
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
