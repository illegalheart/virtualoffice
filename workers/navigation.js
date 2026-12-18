// Keep a normalized focal point when state pushes replace the map DOM.
function mapViewpoint(){
 const stage=document.querySelector('#stage.large')
 if(!stage)return
 const view=stage.parentElement
 return {group:view.dataset.group,x:(view.scrollLeft+view.clientWidth/2)/stage.offsetWidth,
  y:(view.scrollTop+view.clientHeight/2)/stage.offsetHeight}
}
function centerFloor(stage,x,y){
 const view=stage.parentElement
 view.scrollLeft=stage.offsetWidth*x-view.clientWidth/2
 view.scrollTop=stage.offsetHeight*y-view.clientHeight/2
}
function mountFloor(previous){
 const stage=$('stage')
 const view=stage.parentElement
 view.dataset.group=g
 view.className='floorScroll'
 view.tabIndex=0
 view.setAttribute('aria-label','大型オフィス。ドラッグまたは矢印キーで移動')
 const tools=view.previousElementSibling
 tools.classList.add('floorTools')
 tools.insertAdjacentHTML('afterbegin','<button class=primary onclick="go(uid)">現在地</button><button onclick="searchPeople()">人を探す</button><strong>'+officeZoom+'%</strong>')
 if(previous?.group===String(g)&&officeZoom>100)centerFloor(stage,previous.x,previous.y)
 const active=$('p'+pick)
 if(!previous&&active&&officeZoom>100)
  centerFloor(stage,parseFloat(active.style.left)/100,parseFloat(active.style.top)/100)
 for(const avatar of stage.querySelectorAll('.person')){
  const x=parseFloat(avatar.style.left)
  if(x<10)avatar.classList.add('edgeLeft')
  if(x>90)avatar.classList.add('edgeRight')
 }
 view.onpointerdown=e=>{
  if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('button'))return
  view.setPointerCapture(e.pointerId)
  const left=view.scrollLeft,top=view.scrollTop
  view.onpointermove=m=>{
   view.scrollLeft=left+e.clientX-m.clientX
   view.scrollTop=top+e.clientY-m.clientY
  }
  view.onlostpointercapture=()=>{view.onpointermove=null}
 }
}
function go(i){
 box.close()
 const x=person(i),key=visible(x)?spotKey(x):"",dest=/^g(\d+):([mr]\d)$/.exec(key)
 const shared=SHARED.findIndex(s=>key==='s:'+s.id)
 g=shared>=0?100+shared:dest?Number(dest[1]):x.g
 pick=i
 render()
 const stage=document.querySelector('#stage.large')
 let target=$('p'+i)||(shared>=0&&floorLive?.avatars.get(i)?.el)
 if(!target&&dest){
  openSpot(dest[2])
  target=box.querySelector('canvas[data-id="'+i+'"]')?.closest('button')
 }
 if(!target&&!visible(x))target=$('desk'+i)
 if(!target)return
 if(stage&&stage.contains(target))centerFloor(stage,parseFloat(target.style.left)/100,parseFloat(target.style.top)/100)
 target.classList.add('located')
 target.scrollIntoView({block:'nearest',inline:'nearest'})
 setTimeout(()=>target.classList.remove('located'),3200)
}

// Merge only into the last confirmed response, never into an unsaved form.
function applyPresence(m){
 if(m.uid!==uid||!raw||inFlight)return
 const last=JSON.parse(raw)
 if(last.people.length!==m.presence.length||last.people.some((p,i)=>p.id!==m.presence[i].id)){
  update().catch(()=>{})
  return
 }
 last.people.forEach((p,i)=>Object.assign(p,m.presence[i]))
 last.source=m.source
 last.dmReady=m.dmReady
 applyResult(last)
}
