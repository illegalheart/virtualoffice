const speechDuration=60000
let floorLive=null
const held=new Set()
function unmountSpace(){
 if(!floorLive)return
 const f=floorLive
 cancelAnimationFrame(f.frame)
 f.text=$('speech')?.value||''
 f.focus=document.activeElement===$('speech')
 f.profileFocus=f.profileForm?.contains(document.activeElement)?document.activeElement:null
 if(f.profileFocus?.id==='quickNote')f.profileSelection=[f.profileFocus.selectionStart,f.profileFocus.selectionEnd]
 f.near=$('nearby')?.checked
 f.active=false
 held.clear()
 if(f.office?g<0||!f.room.startsWith('g'+g+':'):SHARED[g-100]?.id!==f.room)floorLive=null
}
function sendSpace(type,fields={}){
 if(!floorLive?.joined||!floorLive.active)return false
 if(liveSocket?.readyState!==1){toast('接続を待っています');return false}
 liveSocket.send(JSON.stringify({type,room:floorLive.room,...fields}))
 return true
}
function syncSpace(){
 if(!floorLive?.office&&floorLive?.joined&&liveSocket?.readyState===1)sendSpace('arrive',{probe:performance.now()})
}
// Estimate server time using a round trip; local wall clocks may differ.
function spaceTime(f){return performance.now()+f.offset}
function setJourney(a,pos,route){
 if(!a)return
 a.dest=pos
 a.route=route
 a.seat=pos.seat
}
// Browsers can fire focus and visibilitychange for the same tab return.
let lastResume=-Infinity
function resumeSpace(){
 const t=performance.now()
 if(!document.hidden && t-lastResume>250){lastResume=t;syncSpace()}
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)held.clear()
 else resumeSpace()
})
window.addEventListener('focus',resumeSpace)
function spacePacket(m){
 const f=floorLive
 if(!f?.active||!f.joined)return
 if(m.type==='slow')return toast('少し待ってからお試しください')
 if(m.room!==f.room)return
 if(m.type==='meeting')return showMeeting(m)
 if(m.type==='busy')return toast('この席は使用中です')
 if(!f.office&&Number.isFinite(m.now)){
  const t=performance.now()
  if(Number.isFinite(m.probe)){
   const rtt=t-m.probe
   if(rtt>=0&&(rtt<=f.best+10||t-f.sample>30000)){
    f.offset=m.now+rtt/2-t;f.best=rtt;f.sample=t
   }
  }else if(!Number.isFinite(f.best))f.offset=m.now-t
 }
 if(m.type==='positions'){
  for(const [id,p] of m.items){
   const a=f.avatars.get(id)
   setJourney(a,p,m.routes?.[id])
  }
 }
 if(m.type==='walk')setJourney(f.avatars.get(m.id),m.pos,m.route)
 if(m.type==='eraseSpeech'){
  const a=f.avatars.get(m.id)
  if(a)clearWords(a)
  document.querySelectorAll('[data-speaker]').forEach(row=>{if(row.dataset.speaker===String(m.id))row.remove()})
  if(m.id===uid)toast('自分の発言を消しました')
  return
 }
 if(m.type==='say'){
  const a=f.avatars.get(m.id)
  const text=(m.near?'近く · ':'')+m.text
  if(f.office)areaLine(m.id,text,speechDuration)
  if(a)showWords(a,{text,until:performance.now()+speechDuration})
  else if(person(m.id)){
   const bar=room.querySelector('.talkBar')
   const line=document.createElement('div')
   line.dataset.speaker=m.id
   renderSpeech(line,text,display(person(m.id))+'　')
   bar?.prepend(line)
   setTimeout(()=>line.remove(),speechDuration)
  }
 }
}
// Ephemeral speech is never included in profile, chat state or browser storage.
// Keep the label and message together, including during avatar movement.
let bubbleFrame
function arrangeWords(){
 if(bubbleFrame)return
 bubbleFrame=requestAnimationFrame(()=>{
  bubbleFrame=0
  const stage=$('stage')
  if(!stage)return
  const rect=stage.getBoundingClientRect(),taken=[]
  const labels=[...stage.querySelectorAll('.talking .bubble')]
  const boxes=labels.map(el=>{
   const b=el.getBoundingClientRect()
   return {el,x:b.left-(el._x||0),y:b.top-(el._y||0),w:b.width,h:b.height}
  })
  for(const {el,x,y,w,h} of boxes.sort((a,b)=>a.x-b.x)){
   const left=Math.max(rect.left+3,Math.min(x,rect.right-w-3))
   let top=Math.max(rect.top+3,Math.min(y,rect.bottom-h-3))
   for(const other of taken){
    if(left<other.right+4&&left+w>other.left-4&&top+h>other.top-4&&top<other.bottom+4){
     top=other.top-h-5>=rect.top?other.top-h-5:Math.min(rect.bottom-h-3,other.bottom+5)
    }
   }
   taken.push({left,top,right:left+w,bottom:top+h})
   el._x=left-x;el._y=top-y
   el.style.translate=el._x+'px '+el._y+'px'
  }
 })
}
window.addEventListener('resize',arrangeWords)

function clearWords(a){
 const bubble=a.el.querySelector('.bubble')
 if(bubble){bubble.style.translate='';bubble._x=bubble._y=0}
 arrangeWords()
 clearTimeout(a.expire)
 a.el.classList.remove('talking')
 a.el.querySelector('.speech')?.remove()
 delete a.message
}
function showWords(a,message){
 clearWords(a)
 const left=message.until-performance.now()
 if(left<=0)return
 const line=document.createElement('span')
 line.className='speech'
 renderSpeech(line,message.text)
 a.el.querySelector('.bubble').append(line)
 a.el.classList.add('talking')
 a.message=message
 a.expire=setTimeout(()=>clearWords(a),left)
}
function officeChat(large){
 const stage=$('stage'),key=spotKey(me())||'g'+me().g+':desk'
 if(!visible(me())||!key.startsWith('g'+g+':'))return
 const last=floorLive?.room===key?floorLive:null
 const f=floorLive={room:key,office:true,joined:true,active:true,avatars:new Map(),stage}
 for(const el of stage.querySelectorAll('.person')){
  const id=Number(el.id.slice(1)),a={el}
  f.avatars.set(id,a)
  const msg=last?.avatars.get(id)?.message
  if(msg)showWords(a,msg)
 }
 const spot=key.split(':')[1]
 const label=spot==='desk'?'同じフロアの席':spotLabel(spot)
 mountTalk(large?stage.parentElement:stage,last,label,spot==='desk')
}

function mountTalk(anchor,last,hint,allowNear){
  const bar=document.createElement('div')
  bar.className='talkBar'
  bar.innerHTML='<div class="row quick">'+['👍','👏','😂','❤️','🙋','☕','👋','💡'].map(e=>'<button type=button>'+e+'</button>').join('')+'<label><input type=checkbox id=nearby>近くの人だけ</label></div><form class=row><input id=speech autocomplete=off maxlength=100 aria-label="その場で発言" placeholder="簡易チャットを入力"><button class=primary>送信</button></form><small></small>'
  anchor.after(bar)
  const clear=document.createElement('button')
  clear.type='button'
  clear.className='eraseSpeech'
  clear.textContent='発言を消す'
  clear.title='この場所で表示中の自分の簡易チャットを全員の画面から消します'
  clear.onclick=()=>sendSpace('eraseSpeech')
  bar.querySelector('form').append(clear)
  if(!allowNear)bar.querySelector('label').remove()
  bar.querySelector('small').textContent=hint+'　・　最後の発言から1分間表示、履歴に残りません'
  bar.querySelector('form').setAttribute('aria-label','簡易チャット')
  mountQuickProfile(bar,last)
  const input=$('speech')
  input.value=last?.text||''
  if(allowNear)$('nearby').checked=!!last?.near
  if(last?.focus)input.focus({preventScroll:true})
  const say=text=>text&&sendSpace('say',{text,near:!!$('nearby')?.checked})
  bar.querySelectorAll('.quick button:not(.stampOpen)').forEach(btn=>btn.onclick=()=>say(btn.textContent))
  if(!allowNear&&areaKey()){
   const btn=document.createElement('button')
   btn.className='areaButton';btn.type='button'
   btn.textContent=hint+' の会話'+(areaKey().includes(':m')?'・会議リンク':'')
   btn.onclick=openArea
   bar.querySelector('.quick').prepend(btn)
  }
  let composing=false
  input.oncompositionstart=()=>{composing=true}
  input.oncompositionend=()=>{composing=false}
  input.onkeydown=e=>{if(e.key==='Escape')input.blur()}
  bar.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   if(!composing&&say(input.value.trim())){input.value='';input.blur()}
  }
}
function mountSpace(sh,joined,occ){
 const stage=$('stage'),s=spaces[sh.id]
 const last=floorLive?.room===sh.id&&floorLive.joined===joined?floorLive:null
 const f=floorLive={room:sh.id,active:true,s,joined,avatars:new Map(),stage,offset:last?.offset??0,best:last?.best??Infinity,sample:last?.sample??0}
 stage.classList.add('playSpace')
 stage.dataset.space=sh.id
 if(sh.id==='rooftop'){
  const h=Number(new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Tokyo'}).format(new Date()))
  stage.dataset.light=h>=19||h<5?'night':h>=16||h<7?'sunset':'day'
 }
 stage.querySelectorAll('.person').forEach((el,i)=>{
  const id=occ[i].id
  const a={...spawnPoint(s,id),dest:spawnPoint(s,id),...last?.avatars.get(id),el,key:null}
  f.avatars.set(id,a)
  el.classList.toggle('localAvatar',id===uid)
  if(a.message)showWords(a,a.message)
 })
 if(joined){
  mountTalk(stage,last,'行き先をタップ・矢印キー・WASDで移動　Shiftで早歩き　'+(s.chairs.length?'丸印で着席':''),true)
  const walk=(x,y,seat,fast)=>{
   const self=f.avatars.get(uid)
   if(!self)return
   if(self.dest.x===x&&self.dest.y===y)return
   sendSpace('walk',{x,y,seat,fast})
  }
  s.chairs.forEach(([x,y],seat)=>{
   const btn=document.createElement('button')
   btn.className='chair';btn.title='座る '+(seat+1);btn.setAttribute('aria-label',btn.title)
   btn.style.left=x+'%';btn.style.top=y*2+'%'
   btn.onclick=()=>walk(x,y,seat,false)
   stage.append(btn)
  })
  // On mobile, compatibility clicks can snap from the floor to a nearby button.
  let touchTime=-1000
  stage.onpointerdown=()=>{touchTime=-1000}
  stage.onpointerup=e=>{
   if(e.pointerType==='touch'&&e.target===stage){
    touchTime=performance.now()
    selectFloor(e)
   }
  }
  stage.addEventListener('click',e=>{
   if(performance.now()-touchTime<450){e.stopPropagation();e.preventDefault();return}
   selectFloor(e)
  },true)
  function selectFloor(e){
   if(e.target!==stage)return
   const rect=stage.getBoundingClientRect()
   const x=Math.round((e.clientX-rect.left)*100/rect.width),y=Math.round((e.clientY-rect.top)*50/rect.height)
   walk(Math.min(97,Math.max(3,x)),Math.min(49,Math.max(7,y)),undefined,e.shiftKey)
  }
  // Chat and profile updates redraw the DOM, but already have the live routes.
  const sameRoster=last && last.avatars.size===occ.length && occ.every(p=>last.avatars.has(p.id))
  if(!sameRoster)syncSpace()
 }
 f.frame=requestAnimationFrame(drawSpace)
}
const walkingKeys={arrowleft:[-1,0],a:[-1,0],arrowright:[1,0],d:[1,0],arrowup:[0,-1],w:[0,-1],arrowdown:[0,1],s:[0,1]}
document.addEventListener('keydown',e=>{
 if(!floorLive?.active||!floorLive.joined||box.open||document.querySelector('.stampPicker[open]')||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return
 const k=e.key.toLowerCase()
 if(k==='enter'&&!e.repeat&&!e.target.closest('button,a')){e.preventDefault();$('speech').focus();return}
 if(floorLive.office)return
 if(Object.hasOwn(walkingKeys,k)||k==='shift'){
  e.preventDefault();held.add(k)
  if(!e.repeat)stepSpace(floorLive,performance.now())
 }
})
document.addEventListener('keyup',e=>held.delete(e.key.toLowerCase()))
window.addEventListener('blur',()=>held.clear())
document.addEventListener('focusin',()=>held.clear())
function stepSpace(f,t){
 const a=f.avatars.get(uid),k=[...held].reverse().find(k=>walkingKeys[k])
 if(!a||!k||t<(f.next||0)||box.open)return
 const [dx,dy]=walkingKeys[k],fast=held.has('shift')
 const end=Math.hypot(a.dest.x-a.x,a.dest.y-a.y)<=4?a.dest:a
 let x=Math.round(end.x),y=Math.round(end.y)
 for(let i=0;i<(fast?4:2)&&canStand(f.s,x+dx,y+dy);i++){x+=dx;y+=dy}
 f.next=t+140
 if(x!==Math.round(end.x)||y!==Math.round(end.y))sendSpace('walk',{x,y,fast})
}
function drawSpace(t){
 const f=floorLive
 if(!f?.active)return
 const now=spaceTime(f)
 if(held.size)stepSpace(f,t)
 let seatsChanged=false
 for(const a of f.avatars.values()){
  const p=routePoint(a.dest,a.route,now)
  if(a.message)arrangeWords()
  if(p.dx)a.el.classList.toggle('leftward',p.dx<0)
  a.x=p.x;a.y=p.y
  const walking=!!p.walking
  const key=[a.x,a.y,walking,a.seat].join('/')
  if(key===a.key)continue
  const first=a.key===null
  a.key=key
  a.el.style.left=a.x+'%';a.el.style.top=a.y*2+'%'
  a.el.style.zIndex=Math.round(a.y*2)
  a.el.classList.toggle('walking',walking)
  const seat=walking?undefined:a.seat
  if(seat!==a.drawnSeat||first){
   seatsChanged=true
   a.drawnSeat=seat
  }
  a.el.classList.toggle('sitting',seat!==undefined)
  a.el.style.setProperty('--shift',Math.max(0,15-a.x)+Math.min(0,85-a.x)+'cqw')
  a.el.classList.toggle('lowSpeech',a.y<22)
 }
 if(seatsChanged&&f.room==='rooftop'&&f.joined){
  const occupied=new Set([...f.avatars.values()].map(a=>a.drawnSeat))
  f.stage.querySelectorAll('.chair').forEach((button,i)=>{button.hidden=occupied.has(i)})
 }
 f.frame=requestAnimationFrame(drawSpace)
}
function areaKey(){
 const k=spotKey(me())
 return /^g\d+:[mr]\d$/.test(k)&&k===floorLive?.room&&visible(me())?k:''
}
function openArea(){
 const key=areaKey()
 if(!key)return
 const meeting=key.includes(':m')
 modal(spotLabel(key.split(':')[1])+' の会話',`
 <small>同じエリアの人だけに表示されます。発言は1分で消えます。</small>
 <div id="areaFeed" aria-live="polite"></div>
 <form class="row areaInput" id="areaSend"><input autocomplete="off" required maxlength="100" placeholder="ひとこと入力"><button class="primary">送信</button><button type="button" class="eraseSpeech">発言を消す</button></form>
 ${meeting?'<hr><b>オンライン会議</b><div id="areaLink"></div><form class="row areaInput" id="shareMeet"><input type="url" autocomplete="off" maxlength="1500" required placeholder="Teams・Meet などの https://…"><button>共有</button></form><small>共有者が退出するとリンクは消えます。開く前に接続先をご確認ください。</small>':''}`)
 $('areaFeed').dataset.key=key
 const bind=(form,type)=>form.onsubmit=e=>{
  e.preventDefault()
  if(key!==areaKey()){box.close();return}
  const field=form.elements[0],text=field.value.trim()
  if(!text)return
  if(type==='meeting'){
   try{const u=new URL(text);if(u.protocol!=='https:'||u.username||u.password)throw Error()}catch{alert('HTTPSの会議URLを入力してください');return}
  }
  if(sendSpace(type,{text})){field.value='';field.focus()}
 }
 bind($('areaSend'),'say')
 $('areaSend').querySelector('.eraseSpeech').onclick=()=>{if(areaKey()===key)sendSpace('eraseSpeech')}
 if(meeting){bind($('shareMeet'),'meeting');sendSpace('meeting')}
 $('areaSend').elements[0].focus()
 for(const [id,a] of floorLive.avatars)if(a.message)areaLine(id,a.message.text,a.message.until-performance.now())
}
function areaLine(id,text,ms){
 const feed=$('areaFeed')
 if(!box.open||!feed||feed.dataset.key!==areaKey()||ms<=0)return
 const row=document.createElement('div')
 row.dataset.speaker=id
 renderSpeech(row,text,display(person(id))+'　')
 feed.append(row)
 feed.scrollTop=feed.scrollHeight
 setTimeout(()=>row.remove(),ms)
}
function showMeeting(m){
 const out=$('areaLink')
 if(!out||!box.open||m.room!==areaKey()||$('areaFeed').dataset.key!==m.room)return
 out.replaceChildren()
 if(!m.url)return
 const u=new URL(m.url)
 if(u.protocol!=='https:')return
 const a=document.createElement('a')
 a.href=u.href;a.target='_blank';a.rel='noopener noreferrer'
 a.textContent=display(person(m.id))+' さんの会議を開く ↗ '+u.host
 out.append(a)
 if(m.id===uid){
  const clear=document.createElement('button')
  clear.textContent='共有解除';clear.onclick=()=>sendSpace('meeting',{text:''})
  out.append(clear)
 }
}
// Human input only; coalesce events and send the last interaction over the live socket.
let lastInput=0,activityTimer
function reportInput(){
 if(!lastInput||typeof liveSocket==='undefined'||liveSocket?.readyState!==1)return
 liveSocket.send(JSON.stringify({type:'activity',at:lastInput}))
 lastInput=0
}
for(const ev of ['pointerdown','keydown','wheel','touchstart','pointermove'])window.addEventListener(ev,e=>{
 if(!e.isTrusted||document.hidden||!document.querySelector('body:not(.locked)'))return
 lastInput=Date.now()
 if(!activityTimer)activityTimer=setTimeout(()=>{activityTimer=0;reportInput()},30000)
},{passive:true})
window.addEventListener('pagehide',reportInput)

function localReturnTime(t){
 return t?new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16):''
}
function mountQuickProfile(bar,last){
 const old=last?.profileForm
 const form=old||document.createElement('form')
 floorLive.profileForm=form
 if(!old){
  form.className='quickProfile'
  form.setAttribute('aria-label','ひとこと・戻り予定の編集')
  form.innerHTML=`<label>ひとこと（60文字まで）<input name="note" id="quickNote" maxlength="60" autocomplete="off" placeholder="メンバーに表示するひとこと"></label>
   <label>戻り予定（任意）<input name="until" id="quickUntil" type="datetime-local"></label>
   <button type="button" class="removeReturn">予定を削除</button>
   <button type="submit" class="primary">保存</button>`
 }
 bar.append(form)
 const note=form.elements.note,until=form.elements.until,clear=form.querySelector('.removeReturn')
 const save=form.querySelector('[type=submit]')
 function sync(force=false){
  for(const [field,value] of [[note,me().note||''],[until,localReturnTime(me().until)]]){
   if(force||field.value===field.defaultValue||field.value===value){
    field.defaultValue=value
    if(field.value!==value)field.value=value
   }
  }
  clear.disabled=form.busy||(!until.value&&!me().until)
 }
 sync()
 if(last?.profileFocus&&form.contains(last.profileFocus)){
  last.profileFocus.focus({preventScroll:true})
  if(last.profileFocus===note)note.setSelectionRange(...last.profileSelection)
 }
 form.oninput=()=>{clear.disabled=form.busy||(!until.value&&!me().until)}
 async function commit(patch){
  if(form.busy)return
  form.busy=true
  save.disabled=clear.disabled=note.readOnly=until.readOnly=true
  try{
   await update('quickProfile',patch)
   if('note' in patch||patch.until)sync(true)
   else until.value=until.defaultValue=''
   if(form.dataset.folding)form.querySelector('.closeProfile')?.click()
   toast('note' in patch||patch.until?'ひとこと・戻り予定を保存しました':'戻り予定を削除しました')
  }catch(e){alert(e.message)}
  finally{form.busy=save.disabled=note.readOnly=until.readOnly=false;sync()}
 }
 clear.onclick=()=>{
  if(me().until)commit({until:0})
  else{until.value='';form.oninput()}
 }
 form.onsubmit=e=>{
  e.preventDefault()
  const t=until.value?new Date(until.value).getTime():0
  if(until.value&&(!(t>Date.now())||t>Date.now()+365*86400000)){
   alert('1年以内の未来の日時を指定してください');until.focus();return
  }
  const patch={}
  if(note.value!==note.defaultValue)patch.note=note.value.trim()
  if(until.value!==until.defaultValue)patch.until=t
  if(Object.keys(patch).length===0)return toast('変更はありません')
  commit(patch)
 }
}
