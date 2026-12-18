async function openDesktop(target=uid){
 const viewing=target!==uid
 const saved=await (viewing?api('viewDesktop',{target}):api('desktop'))
 const {names,groups:categories,woods}=tabletopArt
 let icons
 const available=k=>Number.isInteger(k)&&k>=0&&k<names.length&&icons?.[k]?.width>0&&icons[k].height>0
 for(const retry of [false,true]){
  try{
   icons=await tabletopArt.images(retry)
   if(names.every((_,k)=>available(k)))break
  }catch{
   if(retry){
    modal('マイデスク','<p>小物画像を読み込めませんでした。保存済みの配置はそのままです。</p><button class="primary wide" onclick="location.reload()">画面を更新する</button>')
    return
   }
  }
 }
 if(viewing&&!person(target)?.deskPublished)return
 const sample=(kind,x,y,size=1)=>({kind,x,y,size})
 let layout=saved.layout??{wood:0,items:[
  sample(0,750,2400,2),sample(13,2590,2800),sample(20,5010,1050,2),
  sample(19,7300,2500),sample(8,8870,3300,1),sample(16,1290,8150),
  sample(22,4900,8080,2),sample(4,7610,8150)]}
 let rev=saved.rev,original=JSON.stringify(layout),selection=-1,drag=null,category=0,busy=false
 const history=[],W=336,H=144,resolution=3
 const share=saved.shared===true
 // Unknown items can come from a newer editor. Never save an incomplete layout.
 const incomplete=layout.items.some(p=>!available(p?.kind))||!woods[layout.wood]
 modal(viewing?colleague(target)+' さんのデスク':'マイデスク',`<section id="desktopStudio">
  <label class="deskShare"><input type="checkbox" id="shareLayout" ${share?'checked':''}> 保存した配置を社員に公開する</label>
  <div class="woodBar"><span>天板</span>${woods.map(([name,col],i)=>`<button data-wood="${i}" title="${name}"><i style="background:${col}"></i>${name}</button>`).join('')}</div>
  <canvas width="${W*resolution}" height="${H*resolution}" id="worktop" tabindex="0" aria-label="天板。小物をドラッグ、または選択して矢印キーで移動"></canvas>
  <div class="objectBar">
   <select id="placedObjects" aria-label="配置済みの小物"></select>
   <div><button id="shrink" aria-label="縮小">−</button><button id="grow" aria-label="拡大">＋</button></div>
   <div><button id="deskBack">背面へ</button><button id="deskFront">前面へ</button></div>
   <button id="removePiece">削除</button>
  </div>
  <div class="collectionBar">
   <select aria-label="小物カテゴリー" id="deskCategory">${categories.map((t,i)=>`<option value="${i}">${t}</option>`).join('')}<option value="-2">新着24種</option><option value="-1">すべて</option></select>
   <input type="search" id="deskSearch" placeholder="全${names.length}種類から探す" aria-label="小物を検索">
   <small id="pieceCount"></small>
  </div>
  <div id="deskShelf"></div>
  <small>小物をタップして追加。天板の上でドラッグするか、選んでから置きたい場所をタップします。</small>
  <div class="deskActions"><button id="undoPiece">↶ 元に戻す</button><button id="clearPieces">全て外す</button>
   <small id="layoutStatus" role="status"></small><button class="primary" id="saveLayout">配置を保存</button>
  </div>
 </section>`)
 const studio=$('desktopStudio'),canvas=$('worktop'),ctx=canvas.getContext('2d'),list=$('placedObjects')
 ctx.scale(resolution,resolution)
 ctx.imageSmoothingQuality="high"
 ctx.imageSmoothingEnabled=false
 const clamp=(v,max)=>Math.min(max,Math.max(0,Math.round(v)))
 const current=()=>layout.items[selection]
 function wood(){
  const [,base,light,shine,grain,side,dark]=woods[layout.wood]||woods[0]
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  let seed=82
  const rnd=n=>{seed=(seed*16807)%2147483647;return seed%n}
  rect(0,0,W,H,dark)
  rect(1,1,W-2,H-2,side)
  for(let y=2;y<135;y+=22){
   rect(2,y,W-4,22,base)
   rect(2,y,W-4,1,light)
   for(let j=0;j<55;j++){
    const x=rnd(W-5)+2,v=rnd(19)+y+2,w=Math.min(3+rnd(30),W-x-2)
    rect(x,v,w,1,j%5?light:grain)
    if(j%8===1)rect(x+1,v+1,Math.floor(w*.5),1,light)
   }
   rect(2,y+21,W-4,1,grain)
  }
  rect(2,2,2,132,shine);rect(W-4,2,2,132,grain)
  rect(2,2,W-4,1,shine);rect(2,133,W-4,2,shine)
  rect(1,135,W-2,2,grain);rect(1,137,W-2,1,dark)
  rect(1,138,W-2,1,grain);rect(2,142,W-4,1,dark)
 }
 function bounds(p){
  const icon=icons[p.kind],scale=[0.85,1.25,1.8][p.size]
  const w=Math.round((icon.layoutW)*scale),h=Math.round((icon.layoutH)*scale)
  const dx=W-w-12,dy=H-h-21
  return {w,h,dx,dy,x:6+Math.round(dx*p.x/10000),y:6+Math.round(dy*p.y/10000)}
 }
 function draw(){
  wood()
  layout.items.forEach(p=>{
   if(!available(p?.kind))return
   const {x,y,w,h}=bounds(p)
   const icon=icons[p.kind],fit=Math.min(w/icon.width,h/icon.height)
   const dw=icon.width*fit,dh=icon.height*fit
   const foot=x+w/2
   ctx.fillStyle='#3416383d'
   ctx.beginPath();ctx.ellipse(foot+1,y+h,dw*.49,Math.min(2.3,dh*.09),0,0,2*Math.PI);ctx.fill()
   ctx.fillStyle='#34163844'
   ctx.beginPath();ctx.ellipse(foot,y+h-.4,dw*.34,1.1,0,0,2*Math.PI);ctx.fill()
   ctx.imageSmoothingEnabled=true
   ctx.drawImage(icon,foot-dw/2,y+h-dh,dw,dh)
  })
  if(current()){
   const {x,y,w,h}=bounds(current())
   for(const col of ['#fff','#413bbb']){
    ctx.strokeStyle=col;ctx.lineWidth=col==='#fff'?2:1
    ctx.strokeRect(x-2.5,y-2.5,w+5,h+5)
   }
  }
 }
 if(viewing||incomplete){
  if(viewing)studio.dataset.visiting=target
  canvas.removeAttribute('tabindex')
  canvas.setAttribute('aria-label','公開中のデスク')
  const label=document.createElement('small')
  label.textContent='閲覧専用 ・ 小物 '+layout.items.length+'個'
  studio.replaceChildren(canvas,label)
  if(incomplete){
   label.textContent='一部の小物や天板を表示できないため、閲覧専用で開きました。配置は保存されたままです。'
   const reload=document.createElement('button')
   reload.textContent='最新版に更新する'
   reload.onclick=()=>location.reload()
   studio.append(reload)
  }
  draw()
  return
 }
 const changed=()=>JSON.stringify(layout)!==original||$('shareLayout').checked!==saved.shared
 $('shareLayout').onchange=refresh
 function refresh(){
  draw()
  list.replaceChildren(new Option('配置済み '+layout.items.length+'/40',-1))
  layout.items.forEach((p,i)=>list.add(new Option((i+1)+' ・ '+names[p.kind],i)))
  list.value=selection
  for(const el of studio.querySelectorAll('[data-wood]'))el.setAttribute('aria-pressed',+el.dataset.wood===layout.wood)
  const p=current()
  $('shrink').disabled=!p||p.size===0
  $('grow').disabled=!p||p.size===2
  $('deskBack').disabled=!p||selection===0
  $('deskFront').disabled=!p||selection===layout.items.length-1
  $('removePiece').disabled=!p
  $('clearPieces').disabled=!layout.items.length
  $('undoPiece').disabled=!history.length
  const dirty=changed()
  $('layoutStatus').textContent=busy?'保存中…':dirty?'未保存':rev?'保存済み':'配置例'
  $('saveLayout').disabled=busy||(!dirty&&rev>0)
 }
 function checkpoint(){
  history.push({layout:structuredClone(layout),selection})
  if(history.length>60)history.shift()
 }
 function place(x,y){
  const p=current(),{dx,dy}=bounds(p)
  p.x=clamp((x-6)*10000/dx,10000)
  p.y=clamp((y-6)*10000/dy,10000)
 }
 function shelf(i){
  category=i
  const clean=t=>t.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).trim()
  const query=clean($('deskSearch').value)
  const matches=names.map((_,k)=>k).filter(available).filter(k=>query?clean(names[k]+' '+categories[tabletopArt.category(k)]).includes(query):i===-2?k>=96:i===-1||tabletopArt.category(k)===i)
  $('pieceCount').textContent=matches.length+'件'
  const tray=$('deskShelf')
  tray.replaceChildren()
  tray.scrollTop=0
  if(!matches.length)tray.innerHTML='<small>一致する小物がありません</small>'
  for(const k of matches){
   const btn=document.createElement('button'),preview=document.createElement('canvas')
   preview.width=144;preview.height=120
   const icon=icons[k],pen=preview.getContext('2d')
   pen.imageSmoothingEnabled=false
   pen.drawImage(icon,Math.floor((144-icon.width)/2),Math.floor((120-icon.height)/2),icon.width,icon.height)
   btn.append(preview,names[k])
   btn.onclick=()=>{
    if(layout.items.length>=40){$('layoutStatus').textContent='40個までです';return}
    checkpoint()
    let pos=[5000,5000],best=-1
    for(const x of [5000,3000,7000,1000,9000])for(const y of [5000,1500,8500]){
     const dist=Math.min(...layout.items.map(p=>Math.hypot(2*(p.x-x),p.y-y)))
     if(dist>best){best=dist;pos=[x,y]}
    }
    selection=layout.items.push(sample(k,...pos))-1
    refresh()
   }
   tray.append(btn)
  }
 }
 $('deskCategory').onchange=e=>{$('deskSearch').value='';shelf(+e.target.value)}
 $('deskSearch').oninput=e=>{$('deskCategory').value=e.target.value.trim()?-1:category;shelf(category)}
 for(const btn of studio.querySelectorAll('[data-wood]'))btn.onclick=()=>{
  if(layout.wood!==+btn.dataset.wood){checkpoint();layout.wood=+btn.dataset.wood;refresh()}
 }
 list.onchange=()=>{selection=+list.value;refresh();canvas.focus({preventScroll:true})}
 function reorder(front){
  if(!current())return
  checkpoint()
  const [p]=layout.items.splice(selection,1)
  selection=front?layout.items.length:0
  layout.items.splice(selection,0,p);refresh()
 }
 $('deskFront').onclick=()=>reorder(true)
 $('deskBack').onclick=()=>reorder(false)
 $('shrink').onclick=()=>{checkpoint();current().size--;refresh()}
 $('grow').onclick=()=>{checkpoint();current().size++;refresh()}
 $('removePiece').onclick=()=>{checkpoint();layout.items.splice(selection,1);selection=-1;refresh()}
 $('clearPieces').onclick=()=>{checkpoint();layout.items=[];selection=-1;refresh()}
 $('undoPiece').onclick=()=>{const old=history.pop();layout=old.layout;selection=old.selection;refresh()}
 function point(e){
  const rect=canvas.getBoundingClientRect()
  return {x:(e.clientX-rect.left)*W/rect.width,y:(e.clientY-rect.top)*H/rect.height}
 }
 canvas.onpointerdown=e=>{
  if(drag||e.button!==0||!e.isPrimary||busy)return
  const {x,y}=point(e)
  const hit=layout.items.findLastIndex(p=>{
   const b=bounds(p)
   return x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h
  })
  if(hit>=0)selection=hit
  if(!current())return
  const b=bounds(current())
  drag={id:e.pointerId,x:hit>=0?x-b.x:b.w/2,y:hit>=0?y-b.y:b.h/2,moved:hit<0}
  canvas.setPointerCapture(e.pointerId)
  if(hit<0){checkpoint();place(x-drag.x,y-drag.y)}
  refresh()
 }
 canvas.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id||!current())return
  const {x,y}=point(e)
  if(!drag.moved){checkpoint();drag.moved=true}
  place(x-drag.x,y-drag.y);draw()
 }
 canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>{
  if(e.pointerId===drag?.id){drag=null;refresh()}
 }
 canvas.onkeydown=e=>{
  if(e.key==='Escape'&&current()){e.preventDefault();selection=-1;refresh();return}
  if(!current())return
  if(e.key==='Delete'){e.preventDefault();$('removePiece').click();return}
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
  if(!delta)return
  e.preventDefault()
  if(!e.repeat)checkpoint()
  const {x,y}=bounds(current()),step=e.shiftKey?5:1
  place(x+delta[0]*step,y+delta[1]*step);refresh()
 }
 $('saveLayout').onclick=async()=>{
  busy=true;studio.inert=true;refresh()
  try{
   const v=await api('saveDesktop',{layout,rev,shared:$('shareLayout').checked})
   saved.shared=v.shared;rev=v.rev;original=JSON.stringify(v.layout);selection=-1
  }catch(e){alert(e.message)}
  finally{busy=false;studio.inert=false;if(studio.isConnected)refresh()}
 }
 function canClose(){return !busy&&(!changed()||confirm('未保存の変更を破棄しますか？'))}
 box.querySelector('.x').onclick=()=>{if(canClose())box.close()}
 box.oncancel=e=>{if(studio.isConnected&&!canClose())e.preventDefault()}
 box.addEventListener('close',()=>{box.oncancel=null},{once:true})
 shelf(0);refresh()
}
