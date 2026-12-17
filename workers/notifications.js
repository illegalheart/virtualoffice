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
function refreshUnread(){
 const seen=Number(localStorage.getItem('dotRead'+uid)||0)
 const unread=data.messages.some(m=>m.dst===uid&&m.id>seen&&m.id>Number(localStorage.getItem('dotReadFrom:'+uid+':'+m.src)||0))
 $('inbox').textContent='受信箱'+(unread?' ●':'')
}
function markConversation(sender){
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
