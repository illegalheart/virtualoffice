let floorLive=null
const held=new Set()
function unmountSpace(){
 if(!floorLive)return
 const f=floorLive
 cancelAnimationFrame(f.frame)
 f.text=$('speech')?.value||''
 f.focus=document.activeElement===$('speech')
 f.near=$('nearby')?.checked
 f.active=false
 held.clear()
 if(g<100 || SHARED[g-100]?.id!==f.room)floorLive=null
}
function sendSpace(type,fields={}){
 if(!floorLive?.joined||!floorLive.active)return false
 if(liveSocket?.readyState!==1){toast('接続を待っています');return false}
 liveSocket.send(JSON.stringify({type,room:floorLive.room,...fields}))
 return true
}
function syncSpace(){
 if(floorLive?.joined&&liveSocket?.readyState===1)sendSpace('arrive')
}
function pathTo(s,a,b){
 // Find a shortest walk around furniture; chairs can only be endpoints.
 const key=(x,y)=>y*100+x, start=key(Math.round(a.x),Math.round(a.y)),dest=key(b.x,b.y)
 const prev=new Map([[start,null]]),queue=[start]
 for(let i=0;i<queue.length&&!prev.has(dest);i++){
  const p=queue[i],x=p%100,y=Math.floor(p/100)
  for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
   const n=key(nx,ny)
   if(prev.has(n)||(!canStand(s,nx,ny)&&n!==dest))continue
   prev.set(n,p);queue.push(n)
  }
 }
 if(!prev.has(dest))return []
 const path=[]
 for(let v=dest;v!==start;v=prev.get(v))path.push({x:v%100,y:Math.floor(v/100)})
 return path.reverse()
}
function moveAvatar(f,id,pos,fast){
 const a=f.avatars.get(id)
 if(!a)return
 a.path=pathTo(f.s,a,pos)
 a.seat=pos.seat
 a.fast=fast
 if(!a.path.length)Object.assign(a,pos)
}
function spacePacket(m){
 const f=floorLive
 if(!f?.active||!f.joined)return
 if(m.type==='slow')return toast('少し待ってからお試しください')
 if(m.room!==f.room)return
 if(m.type==='busy')return toast('この席は使用中です')
 if(m.type==='positions'){
  for(const [id,p] of m.items){
   const a=f.avatars.get(id)
   if(a&&!a.path.length)Object.assign(a,p,{seat:p.seat})
  }
 }
 if(m.type==='walk')moveAvatar(f,m.id,m.pos,m.fast)
 if(m.type==='say'){
  const a=f.avatars.get(m.id)
  if(a){a.words=(m.near?'近く · ':'')+m.text;a.until=Date.now()+10000}
 }
}
function mountSpace(sh,joined,occ){
 const stage=$('stage'),s=spaces[sh.id]
 const last=floorLive?.room===sh.id&&floorLive.joined===joined?floorLive:null
 const f=floorLive={room:sh.id,active:true,s,joined,avatars:new Map(),stage,prev:performance.now()}
 stage.classList.add('playSpace')
 if(sh.id==='rooftop'){
  const h=Number(new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Tokyo'}).format(new Date()))
  stage.dataset.light=h>=19||h<5?'night':h>=16||h<7?'sunset':'day'
 }
 stage.querySelectorAll('.person').forEach((el,i)=>{
  const id=occ[i].id
  const a={...spawnPoint(s,id),path:[],...last?.avatars.get(id),el,key:null}
  f.avatars.set(id,a)
  el.classList.toggle('mine',id===uid)
  const speech=document.createElement('span')
  speech.className='speech';speech.hidden=true;el.append(speech)
  a.speech=speech
 })
 if(joined){
  const bar=document.createElement('div')
  bar.className='talkBar'
  bar.innerHTML='<div class="row quick">'+['👍','👏','😂','❤️','🙋','☕','👋','💡'].map(e=>'<button type=button>'+e+'</button>').join('')+'<label><input type=checkbox id=nearby>近くの人だけ</label></div><form class=row><input id=speech autocomplete=off maxlength=100 aria-label="その場で発言" placeholder="Enter で発言・10秒間表示"><button class=primary>送信</button></form><small>床をタップ・矢印キー・WASDで移動　Shiftで早歩き　'+(s.chairs.length?'丸印で着席':'')+'</small>'
  stage.after(bar)
  const input=$('speech')
  input.value=last?.text||''
  $('nearby').checked=!!last?.near
  if(last?.focus)input.focus({preventScroll:true})
  const say=text=>text&&sendSpace('say',{text,near:$('nearby').checked})
  bar.querySelectorAll('.quick button').forEach(btn=>btn.onclick=()=>say(btn.textContent))
  let composing=false
  input.oncompositionstart=()=>{composing=true}
  input.oncompositionend=()=>{composing=false}
  input.onkeydown=e=>{if(e.key==='Escape')input.blur()}
  bar.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   if(!composing&&say(input.value.trim())){input.value='';input.blur()}
  }
  const walk=(x,y,seat,fast)=>{
   const self=f.avatars.get(uid)
   if(!self)return
   if(!pathTo(s,self,{x,y}).length)return toast('通路を選んでください')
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
   if(!canStand(s,x,y))return toast('家具のない通路を選んでください')
   walk(x,y,undefined,e.shiftKey)
  }
  syncSpace()
 }
 f.frame=requestAnimationFrame(drawSpace)
}
const walkingKeys={arrowleft:[-1,0],a:[-1,0],arrowright:[1,0],d:[1,0],arrowup:[0,-1],w:[0,-1],arrowdown:[0,1],s:[0,1]}
document.addEventListener('keydown',e=>{
 if(!floorLive?.active||!floorLive.joined||box.open||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return
 const k=e.key.toLowerCase()
 if(k==='enter'&&!e.repeat){e.preventDefault();$('speech').focus();return}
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
 if(a.path.length>4)a.path=[];const end=a.path.at(-1)||a
 let x=Math.round(end.x),y=Math.round(end.y)
 for(let i=0;i<(fast?4:2)&&canStand(f.s,x+dx,y+dy);i++){x+=dx;y+=dy}
 f.next=t+140
 if(x!==Math.round(end.x)||y!==Math.round(end.y))sendSpace('walk',{x,y,fast})
}
function drawSpace(t){
 const f=floorLive
 if(!f?.active)return
 const dt=Math.min(100,t-f.prev)/1000;f.prev=t
 if(held.size)stepSpace(f,t)
 for(const a of f.avatars.values()){
  let amount=dt*(a.fast?30:15)
  while(a.path.length&&amount>0){
   const p=a.path[0],dx=p.x-a.x,dy=p.y-a.y,d=Math.hypot(dx,dy)
   if(dx)a.el.classList.toggle('leftward',dx<0)
   if(d<=amount){a.x=p.x;a.y=p.y;a.path.shift();amount-=d}
   else{a.x+=amount*dx/d;a.y+=amount*dy/d;break}
  }
  const talk=a.until>Date.now()
  const key=[a.x,a.y,a.path.length>0,a.seat,talk?a.words:''].join('/')
  if(key===a.key)continue
  a.key=key
  a.el.style.left=a.x+'%';a.el.style.top=a.y*2+'%'
  a.el.style.zIndex=talk?500:Math.round(a.y*2)
  a.el.classList.toggle('walking',a.path.length>0)
  a.el.classList.toggle('sitting',!a.path.length&&a.seat!==undefined)
  a.el.classList.toggle('talking',talk)
  a.el.style.setProperty('--shift',Math.max(0,15-a.x)+Math.min(0,85-a.x)+'cqw')
  a.el.classList.toggle('lowSpeech',a.y<22);a.speech.hidden=!talk
  if(talk)a.speech.textContent=a.words
 }
 f.frame=requestAnimationFrame(drawSpace)
}
