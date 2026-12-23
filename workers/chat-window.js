// Each dialog starts expanded. Resizing keeps the current form and scroll position.
function chatWindow(){
 const feed=box.querySelector('#thread,#groupFeed,#aiThread,#mailList')
 if(!feed)return
 const title=box.firstElementChild
 const size=document.createElement('button')
 size.type='button'
 size.className='chatSize'
 function setSize(full){
  size.setAttribute('aria-pressed',String(full))
  size.textContent=full?'小窓':'全画面'
  size.title=full?'小窓に戻す':'全画面で表示'
 }
 setSize(true)
 title.querySelector('.x').before(size)
 size.onclick=()=>{
  const bottom=feed.scrollHeight-feed.clientHeight-feed.scrollTop<36
  setSize(size.getAttribute('aria-pressed')!=='true')
  if(bottom)feed.scrollTop=feed.scrollHeight
 }
 syncChatViewport()
 if(feed.id==='mailList')return
 const input=box.querySelector('#msg,#roomText,#aiPrompt')
 if(feed.id==='thread'){
  const composer=document.createElement('div')
  composer.className='dmComposer'
  const actions=input.nextElementSibling
  input.before(composer)
  composer.append(input,actions)
 }
 input.rows=1
 const fit=()=>{
  input.style.height='auto'
  input.style.height=Math.max(40,input.scrollHeight+2)+'px'
 }
 input.addEventListener('input',fit)
 input.addEventListener('focus',fit)
}
function syncChatViewport(){
 const viewport=window.visualViewport
 if(!viewport||viewport.scale!==1||!box.open||!box.querySelector('.chatSize'))return
 box.style.setProperty('--chatHeight',viewport.height+'px')
 box.style.setProperty('--chatOffset',viewport.offsetTop+'px')
}
window.visualViewport?.addEventListener('resize',syncChatViewport)
window.visualViewport?.addEventListener('scroll',syncChatViewport)
