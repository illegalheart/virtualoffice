// Only the summary crosses the sandbox boundary. The optional question stays in the frame.
function offerShare(button,result){
 button.disabled=false
 button.onclick=()=>{
  const group=me().g,dialog=document.createElement('dialog')
  dialog.innerHTML='<h2>占い結果を共有</h2><p>「'+esc(groups[group])+'」のグループチャットに履歴が残ります。</p><p class="quote chatBody">'+esc(result)+'</p><div class=row><button>キャンセル</button><button class=primary>投稿する</button></div>'
  const [cancel,send]=dialog.querySelectorAll('button')
  dialog.onclose=()=>dialog.remove()
  cancel.onclick=()=>dialog.close()
  send.onclick=()=>opRun(async()=>{
   await update('group',{group,text:result})
   dialog.close()
   toast('グループに投稿しました')
  },send)
  document.body.append(dialog);dialog.showModal()
 }
}
async function fortuneUI(mode='spread'){
 const theme=$('deckStyle')?.value||'tarot'
 const res=await api('fortune',{mode,theme})
 modal('✦　タロット占い',`<section id=fortunePanel><nav>${Object.entries({spread:'カードを引く',archive:'履歴'}).map(([k,v])=>'<button data-mode="'+k+'" aria-pressed="'+(mode===k)+'">'+v+'</button>').join('')}</nav>
 <div class=fortuneHead><small>${esc(res.day)}　日本時間 朝5時更新</small>
 <select id=deckStyle aria-label="カードの絵柄" ${res.html?'':'hidden'}><option value=tarot>伝統タロット</option><option value=classic>クラシック</option><option value=business>ビジネス</option></select></div>
 <div id=fortuneBody></div><div class=fortuneHead><small id=privacy>自分だけに表示</small><button id=offerShare disabled>グループに共有</button></div></section>`)
 const root=$('fortunePanel'),body=$('fortuneBody'),share=$('offerShare')
 root.querySelectorAll('[data-mode]').forEach(btn=>btn.onclick=()=>opRun(()=>fortuneUI(btn.dataset.mode),btn))
 $('deckStyle').value=theme
 $('deckStyle').onchange=()=>opRun(()=>fortuneUI(mode))
 if(mode==='archive'){
  share.hidden=true
  body.innerHTML='<p>自分だけのタロット履歴（最新20件）</p>'+opEntries(res.history,r=>'<article class=chatBody><small>'+esc(r.day)+'</small><br>'+esc(r.result)+'</article>')+'<button id=forgetReadings>履歴を消す</button>'
  $('forgetReadings').onclick=()=>opRun(async()=>{if(confirm('自分のタロット履歴を消しますか？')){await api('fortune',{clear:true});await fortuneUI(mode)}})
 }else{
  const frame=document.createElement('iframe')
  frame.title='タロット占い';frame.setAttribute('sandbox','allow-scripts')
  frame.srcdoc=res.html.replaceAll('@@day@@',res.day).replaceAll('@@user@@',String(uid)).replaceAll('@@card@@',res.card).replaceAll('@@reverse@@',String(res.reverse)).replace(/@@img(\d+)@@/g,(_,i)=>res.images[i])
  body.append(frame)
  $('privacy').textContent='質問は保存・共有されません'
  const listener=async e=>{
   if(!frame.isConnected||e.source!==frame.contentWindow||!box.open)return
   if(e.data?.type==='clear'){share.disabled=true;return}
   if(e.data?.type!=='reading'||typeof e.data.text!=='string')return
   const result=e.data.text.slice(0,460)
   offerShare(share,'✦ '+res.day+'　'+result)
   try{await api('fortune',{day:res.day,result})}
   catch(err){if(root.isConnected)$('privacy').textContent='履歴未保存　'+err.message}
  }
  window.addEventListener('message',listener)
  const observer=new MutationObserver(()=>{if(!root.isConnected||!box.open){window.removeEventListener('message',listener);observer.disconnect()}})
  observer.observe(box,{attributes:true,childList:true})
 }
}

// Each completed stroke, text block or note is an independent, versioned object.
function receiveDrawing(m){
 const host=$('inkRoom')
 if(!box.open||host?.dataset.room!==m.room)return
 if(m.reset)host.refresh()
 else if(m.items)m.items.forEach(host.accept)
 else host.accept(m.item)
}
function syncDrawing(){
 if(box.open&&$('inkRoom')){$('inkRoom').refresh();$('inkRoom').loadChat()}
}
function boardCanvas(rows,scale=2.5){
 const colors=['#1d3557','#007765','#bc3853','#255dcb','#7c3bab'],paper=['#fff1a4','#b9f6da','#ffd0db','#c4e6ff','#e3d3ff']
  const c=document.createElement('canvas'),ctx=c.getContext('2d')
  c.width=1000*scale;c.height=600*scale;ctx.scale(scale,scale)
  ctx.fillStyle='#f9fcff';ctx.fillRect(0,0,1000,600)
  ctx.fillStyle='#cedcf0'
  for(let x=10;x<1000;x+=20)for(let y=10;y<600;y+=20)ctx.fillRect(x-1,y-1,2,2)
  ctx.lineWidth=4;ctx.lineCap=ctx.lineJoin='round'
  for(const b of rows){
   if(b.type==='pen'){
    ctx.strokeStyle=colors[b.color];ctx.beginPath()
    for(let i=0;i<b.points.length;i+=2)ctx.lineTo(b.points[i],b.points[i+1])
    ctx.stroke()
   }else{
    ctx.save();ctx.translate(b.x+100,b.y+70);ctx.rotate((b.angle||0)*Math.PI/180);ctx.scale(b.scale||1,b.scale||1)
    paintLabel(ctx,b,-100,-70);ctx.restore()
   }
  }
  return c
}
 function paintLabel(ctx,b,x,y){
 const colors=['#1d3557','#007765','#bc3853','#255dcb','#7c3bab'],paper=['#fff1a4','#b9f6da','#ffd0db','#c4e6ff','#e3d3ff']
  ctx.save();ctx.translate(x,y)
  if(b.type==='note'){
   ctx.fillStyle=paper[b.color];ctx.fillRect(0,0,200,140)
   ctx.fillStyle='#0001';ctx.fillRect(0,0,200,7)
  }
  ctx.fillStyle=colors[b.type==='note'?0:b.color];ctx.textBaseline='top'
  let lines,size
  for(size=18;size>=8;size--){
   ctx.font='bold '+size+'px sans-serif'
   lines=['']
   for(const c of b.text){
    if(c==='\n'||ctx.measureText(lines.at(-1)+c).width>182)lines.push('')
    if(c!=='\n')lines[lines.length-1]+=c
   }
   if(lines.length*size*1.25<=116||size===8)break
  }
  ctx.scale(1,Math.min(1,116/(lines.length*size*1.25)))
  lines.forEach((l,i)=>ctx.fillText(l,9,13+i*size*1.25))
  ctx.restore()
 }

async function showBoardImage(id){
 const r=await api('boardImage',{id})
 const dialog=document.createElement('dialog')
 dialog.id='boardPreview'
 dialog.innerHTML='<div class=row><h2>共有時のボード画像</h2><button class=x>×</button></div>'
 const image=new Image()
 image.alt='共有時のホワイトボード'
 image.style.width='100%'
 image.src='data:image/png;base64,'+r.png
 const link=document.createElement('a')
 link.download='whiteboard.png';link.href=image.src;link.textContent='PNGを保存'
 dialog.append(image,link)
 box.append(dialog)
 dialog.onclose=()=>dialog.remove()
 dialog.querySelector('button').onclick=()=>dialog.close()
 dialog.showModal()
}
function drawingUI(grant=null){
 const room=grant?.room||areaKey(),canDraw=!grant||grant.active==='edit',canChat=!grant||grant.chat
 if(!room)return
 const icons=['M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4','M4 7V4h16v3M12 4v16m-4 0h8','M4 4h16v11l-5 5H4zM15 20v-5h5','M5 3l15 10-7 1-4 6z','M3 14 14 3l7 7-10 10H9zM8 9l7 7m-4 4h10','M7 12V6a1.5 1.5 0 013 0v5-7a1.5 1.5 0 013 0v7-5a1.5 1.5 0 013 0v6-3a1.5 1.5 0 013 0v6q0 6-6 6h-1q-3 0-5-3l-4-6q0-3 4 0z']
 icons.push('M3 3h10v10H3zM21 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0')
 const icon=path=>'<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'
 modal(esc(roomTitle(room)),`<section id=inkRoom>
  <div class=inkTop><button onclick="${grant?'openOffers()':'openArea()'}">‹ 戻る</button><small id=inkStatus role=status>読込中…</small>
  <button id=inkShare onclick="shareRoom()">招待・共有</button>
  <button id=inkMinutes onclick="opRun(boardUI)" aria-label="共同メモ・議事録">議事録</button>
  <button id=inkMore aria-label="ファイルと全消去" aria-expanded=false>•••</button>
  <div id=inkFiles hidden><button data-export="png">PNG保存</button><button data-export="pdf">PDF保存</button><button data-export="json">JSON保存</button><button id=inkImport>JSON読み込み</button><input hidden type=file id=inkFile accept=".json,application/json"><button id=inkClear>全消去</button></div>
  <button id=inkMax aria-label="最大化" title="最大化">${icon('M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6')}</button></div>
  <small id=inkPeople></small>
  <div class=inkWorkspace>
  <nav aria-label="描画ツール">${['手書き','テキスト','付箋','移動・編集','消しゴム','スクロール','図形'].map((l,i)=>'<button title="'+l+'" aria-label="'+l+'" data-tool="'+i+'">'+icon(icons[i])+'<span>'+['ペン','文字','付箋','移動','消す','手のひら','図形'][i]+'</span></button>').join('')}</nav>
  <div class=inkPage>
  <div class=inkOptions><div id=inkColor role=group aria-label="色"></div><small id=inkHint></small>
  <div class=inkScale><button data-zoom="0.8" aria-label="縮小">−</button><button id=inkZoom data-zoom="0" title="原寸に戻す">100%</button><button data-zoom="1.25" aria-label="拡大">＋</button></div></div>
  <div id=inkActions hidden>
   <div id=inkErase hidden><button data-erase="part">部分消し</button><button data-erase="whole">丸ごと消す</button></div>
   <select id=inkShape aria-label="図形の種類" hidden><option value="arrow">→ 矢印</option><option value="both">↔ 両矢印</option><option value="line">／ 直線</option><option value="rect">□ 四角形</option><option value="oval">○ 楕円</option><option value="triangle">△ 三角形</option><option value="diamond">◇ ひし形</option></select>
   <div id=inkTransform hidden>
    <button data-op="smaller" title="縮小" aria-label="縮小する">−</button><button data-op="larger" title="拡大" aria-label="拡大する">＋</button>
    <button data-op="left" title="左に15度回転" aria-label="左に15度回転">↶</button><button data-op="right" title="右に15度回転" aria-label="右に15度回転">↷</button>
    <button data-op="back" title="一つ後ろへ">背面へ</button><button data-op="front" title="一つ前へ">前面へ</button>
   </div>
   <small id=inkHelp></small><button id=inkEdit hidden>編集</button><button id=inkDelete hidden>削除</button>
  </div>
  <form id=inkForm hidden><textarea maxlength=120 rows=2 aria-label="ボードの文字" placeholder="120文字まで" required></textarea><button class=primary>保存</button><button type=button>キャンセル</button><button id=inkDrop type=button>削除</button></form>
  <div class=inkScroll><svg id=ink viewBox="0 0 1000 600" xmlns="http://www.w3.org/2000/svg" aria-label="共有ホワイトボード"></svg></div>
  </div></div>
  <section id=inkChat><div class=inkChatTitle><b>会議室チャット</b><small>参加者と共有中・履歴あり</small><button id=inkHistory aria-expanded=false>履歴を開く ⌃</button></div>
  <div id=inkLog role=log aria-label="会議室の履歴"></div>
  <form id=inkSend><input id=inkMessage maxlength=500 autocomplete=off required aria-label="会議室チャット" placeholder="会議室にメッセージ"><button class=primary>送信</button></form></section>
 </section>`)

 const host=$('inkRoom'),svg=$('ink'),form=$('inkForm'),status=$('inkStatus'),field=form.querySelector('textarea')
 host.dataset.room=room
 const colors=['#1d3557','#007765','#bc3853','#255dcb','#7c3bab'],paper=['#fff1a4','#b9f6da','#ffd0db','#c4e6ff','#e3d3ff']
 const top=host.querySelector('.inkTop'),max=$('inkMax'),more=$('inkMore'),files=$('inkFiles')
 box.firstElementChild.querySelector('h2').after(top)
 if(grant){
  host.dataset.grant=grant.id
  const end=document.createElement('button')
  end.textContent='共有終了'
  end.onclick=()=>action('collaborate',{action:'decline',id:grant.id},false)
  top.insertBefore(end,max)
  host.dataset.access=grant.active
  for(const id of ['inkShare','inkMinutes','inkMore'])$(id).remove()
  $('inkPeople').textContent='自席から参加 ・ '+shareLabels[grant.active]+(grant.chat&&grant.active!=='chat'?'＋チャット':'')+' ・ '+new Date(grant.exp).toLocaleTimeString('ja-JP')+'まで'
  if(!canChat)$('inkChat').hidden=true
  if(grant.active==='chat')status.textContent='共有中'
 }else refreshShares()
 max.onclick=()=>{
  const full=host.classList.toggle('expanded')
  max.title=full?'元のサイズに戻す':'最大化'
  max.setAttribute('aria-label',max.title)
  max.innerHTML=icon(full?'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6')
 }
 function showFiles(show){files.hidden=!show;more.setAttribute('aria-expanded',show)}
 more.onclick=()=>showFiles(files.hidden)
 files.onclick=e=>{if(e.target.closest('button'))showFiles(false)}
 host.onpointerdown=()=>showFiles(false)
 const palette=$('inkColor')
 function chooseColor(i){
  palette.value=i
  Array.from(palette.children).forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
 }
 ;['紺／黄','緑／ミント','赤／ピンク','青／水色','紫／ラベンダー'].forEach((name,i)=>{
  const b=document.createElement('button')
  b.title=name;b.setAttribute('aria-label',name);b.style.background='linear-gradient(135deg,'+colors[i]+' 52%,'+paper[i]+' 52%)'
  b.onclick=()=>chooseColor(i);palette.append(b)
 })
 chooseColor(0)
 const log=$('inkLog'),history=$('inkHistory'),send=$('inkSend'),message=$('inkMessage')
 phraseMenu(message)
 addStickerButton(send.querySelector('.phraseMenu'),message,async body=>{
  const r=await api('meetingChat',{room,body})
  host.addChat(r.message)
  log.scrollTop=log.scrollHeight
  return true
 })
 const chat=new Map()
 function showChat(bottom=false){
  const follow=bottom||!host.classList.contains('history')||log.scrollHeight-log.clientHeight-log.scrollTop<12
  const sorted=Array.from(chat.values()).sort((a,b)=>a.id-b.id)
  for(const row of sorted.slice(0,-100))chat.delete(row.id)
  log.innerHTML=sorted.slice(-100).map(m=>'<div><time title="'+opTime(m.at)+'">'+new Date(m.at).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+'</time><b>'+colleague(m.author)+'</b><span>'+stickerMarkup(m.body)+'</span>'+(!grant?'<button data-forward="'+m.id+'">転送</button>':'')+'</div>').join('')||'<small>まだ発言はありません</small>'
  if(follow)log.scrollTop=log.scrollHeight
 }
 log.onclick=e=>{const m=chat.get(+e.target.dataset.forward);if(m&&!grant)shareRoom(m)}
 host.addChat=m=>{if(canChat&&!chat.has(m.id)){chat.set(m.id,m);showChat()}}
 host.loadChat=async()=>{
  if(!canChat)return
  const latest=Math.max(0,...chat.keys())
  try{
   const {messages}=await api('meetingChat',{room})
   for(const id of chat.keys())if(id<=latest)chat.delete(id)
   for(const m of messages)chat.set(m.id,m)
   showChat(true)
  }catch(e){log.textContent=e.message}
 }
 host.loadChat()
 history.onclick=()=>{
  const open=host.classList.toggle('history')
  history.setAttribute('aria-expanded',open)
  history.textContent=open?'折りたたむ ⌄':'履歴を開く ⌃'
  showChat(true)
 }
 send.onsubmit=async e=>{
  e.preventDefault()
  const btn=send.querySelector('.primary'),body=message.value
  if(btn.disabled||!body.trim())return
  await opRun(async()=>{
   const r=await api('meetingChat',{room,body})
   host.addChat(r.message)
   if(message.value===body)message.value=''
   log.scrollTop=log.scrollHeight
   message.focus()
  },btn)
 }

 const items=new Map(),revs=new Map(),nodes=new Map()
 let tool=0,drag=null,draft=null,loading=false,queued=[],pending=0,ready=false
 const make=(tag,attrs)=>{const n=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n}
 const color=()=>+$('inkColor').value
 const scroller=host.querySelector('.inkScroll')
 let zoom=1,gesture=null,epoch='',busy=false,again=false
 const touches=new Map()
 function zoomAt(z,x,y,dx=0,dy=0){
  const r=svg.getBoundingClientRect(),left=(x-r.left)/r.width,top=(y-r.top)/r.height
  zoom=Math.min(4,Math.max(1,z))
  svg.style.width=(Math.max(700,scroller.clientWidth)*zoom)+'px'
  const resized=svg.getBoundingClientRect()
  scroller.scrollLeft+=left*(resized.width-r.width)-dx
  scroller.scrollTop+=top*(resized.height-r.height)-dy
  $('inkZoom').textContent=Math.round(zoom*100)+'%'
 }
 for(const b of host.querySelectorAll('[data-zoom]'))b.onclick=()=>{
  const r=scroller.getBoundingClientRect()
  zoomAt(+b.dataset.zoom?zoom*(+b.dataset.zoom):1,r.left+r.width/2,r.top+r.height/2)
 }
 const viewport=window.visualViewport
 function adjustKeyboard(){
  if(!host.isConnected||!box.open)return
  const typing=host.contains(document.activeElement)&&document.activeElement.matches('input,textarea')
  const raised=typing&&viewport&&viewport.scale===1&&innerHeight-viewport.height>100
  host.classList.toggle('typing',!!raised)
  if(raised){
   box.style.setProperty('--board-height',viewport.height+'px')
   box.style.setProperty('--board-top',viewport.offsetTop+'px')
  }
 }
 host.onfocusin=adjustKeyboard
 host.onfocusout=()=>requestAnimationFrame(adjustKeyboard)
 viewport?.addEventListener('resize',adjustKeyboard)
 viewport?.addEventListener('scroll',adjustKeyboard)
 const observer=new ResizeObserver(()=>{
  if(!host.isConnected||!box.open){
   viewport?.removeEventListener('resize',adjustKeyboard)
   viewport?.removeEventListener('scroll',adjustKeyboard)
   observer.disconnect();return
  }
  svg.style.width=(Math.max(700,scroller.clientWidth)*zoom)+'px'
  if(!host.classList.contains('history'))log.scrollTop=log.scrollHeight
 })
 observer.observe(scroller)
 function center(){
  const [a,b=a]=touches.values()
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
 }
 function cancelDrag(){
  drag?.line?.remove()
  for(const row of drag?.rows||[])previewShift(row,0,0)
  drag=null
 }
 function finishPointer(e){
  touches.delete(e.pointerId)
  if(gesture){gesture=touches.size?center():null;return true}
  return false
 }
 function saveFile(blob,ext){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download='whiteboard-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+ext
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }
 function current(){
  if(!ready||pending||drag||loading||draft||busy)throw Error('編集中の操作や保存が終わってから実行してください')
  return ordered().map(i=>i.body)
 }
 function exportBoard(format){
  const rows=current()
  if(format==='json'){
   saveFile(new Blob([JSON.stringify({format:'office-board-v1',items:rows})],{type:'application/json'}),'json')
   return
  }
  const c=boardCanvas(rows)
  c.toBlob(async blob=>{
   if(!blob){status.textContent='画像化できませんでした';return}
   if(format==='png')saveFile(blob,'png')
   else saveFile(inkPdf(new Uint8Array(await blob.arrayBuffer())),'pdf')
  },format==='png'?'image/png':'image/jpeg',0.97)
 }
 async function replaceAll(rows){
  if(!host.isConnected||!box.open)return
  const count=current().length
  const msg=rows.length?'ファイルの'+rows.length+'件で置き換えます。':'すべて消去します。'
  if(!confirm('この会議室のボード全体（'+count+'件）を'+msg+'全員に反映され、元に戻せません。必要なら先にJSONを保存してください。'))return
  const base=Array.from(items.values(),i=>i.k+':'+i.revision)
  busy=true;status.textContent='反映中…'
  try{await api('drawing',{room,epoch,base,replace:rows})}
  finally{busy=false;await host.refresh()}
 }
 files.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>opRun(()=>exportBoard(b.dataset.export),b))
 $('inkClear').onclick=()=>opRun(()=>replaceAll([]))
 const file=$('inkFile')
 $('inkImport').onclick=()=>file.click()
 file.onchange=()=>opRun(async()=>{
  const f=file.files[0];file.value=''
  if(!f)return
  const invalid=Error('このボードから保存したJSON（500件、4MB以内）を選んでください')
  if(f.size>4000000)throw invalid
  let data
  try{data=JSON.parse(await f.text())}catch{throw invalid}
  if(data?.format!=='office-board-v1'||!Array.isArray(data.items)||data.items.length>500)throw invalid
  await replaceAll(data.items)
 })
 function render(item){
  const {k,body:b}=item
  if(!b){nodes.get(k)?.remove();nodes.delete(k);items.delete(k);selected.delete(k);actions();return}
  items.set(k,item)
  let node
  if(b.type==='pen'){
   node=make('polyline',{points:b.points.join(' '),fill:'none',stroke:colors[b.color],'stroke-width':4,'stroke-linecap':'round','stroke-linejoin':'round'})
  }else{
   node=make('foreignObject',{x:b.x,y:b.y,width:200,height:140})
   const text=document.createElement('canvas')
   text.className='inkLabel '+b.type;text.setAttribute('aria-label',b.text)
   text.width=300;text.height=210
   const ctx=text.getContext('2d');ctx.scale(1.5,1.5);paintLabel(ctx,b,0,0)
   node.append(text)
  }
  node.dataset.key=k
  if(nodes.has(k))nodes.get(k).replaceWith(node);else svg.append(node)
  nodes.set(k,node)
  if(!b.points){
   const cx=b.x+100,cy=b.y+70
   node.dataset.base='translate('+cx+' '+cy+') rotate('+(b.angle||0)+') scale('+(b.scale||1)+') translate('+(-cx)+' '+(-cy)+')'
   node.setAttribute('transform',node.dataset.base)
  }
  queueOrder()
  node.classList.toggle('picked',selected.has(k))
 }
 function apply(item){
  if(!item||item.epoch!==undefined&&item.epoch!==epoch)return
  if((revs.get(item.k)||0)>=item.revision)return
  revs.set(item.k,item.revision);render(item)
 }
 host.accept=item=>loading?queued.push(item):apply(item)
 host.refresh=async()=>{
  if(grant?.active==='chat')return
  if(loading){again=true;return}
  loading=true
  try{
   const r=await api('drawing',{room})
   if(epoch!==r.epoch){cancelDrag();draft=null;form.hidden=true}
   epoch=r.epoch
   selected.clear();actions();svg.replaceChildren();items.clear();nodes.clear();revs.clear()
   r.items.forEach(apply);ready=true;status.textContent='共有中'
  }catch(e){ready=false;status.textContent=e.message}
  finally{loading=false;queued.forEach(apply);queued=[];if(again){again=false;host.refresh()}}
 }
 const selected=new Set()
 host.refresh()
 async function save(body,old){
  if(body&&!old)body={...body,z:(ordered().at(-1)?.body.z||0)+1}
  const change={body,k:old?.k||Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join(''),revision:old?.revision||0}
  status.textContent='保存中…';pending++
  try{
   const r=await api('drawing',{room,change,epoch})
   host.accept(r.item)
   if(pending===1)status.textContent='保存済み'
   return true
  }catch(e){await host.refresh();status.textContent=e.message;alert(e.message);return false}
  finally{pending--}
 }
 let erase='part'
 const actionsBar=$('inkActions'),help=$('inkHelp'),editButton=$('inkEdit'),deleteButton=$('inkDelete'),drop=$('inkDrop')
 function rows(){return Array.from(selected,k=>items.get(k)).filter(Boolean)}
 function actions(){
  const list=rows()
  actionsBar.hidden=!!draft||tool===0||tool===5
  $('inkErase').hidden=tool!==4
  $('inkShape').hidden=tool!==6
  $('inkTransform').hidden=!list.length
  help.hidden=!!list.length
  editButton.hidden=list.length!==1||list[0].body.type==='pen'
  deleteButton.hidden=!list.length
  help.textContent=tool===6?'ドラッグで作成':tool===4?(erase==='part'?'線をなぞって消す':'対象をタップ') :
   list.length?list.length+'件選択中 ・ ドラッグで移動':tool===3?'タップで選択 ・ ドラッグで移動 ・ 囲んで複数選択':'空白に追加 ・ タップで編集 ・ ドラッグで移動'
  host.querySelectorAll('[data-erase]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.erase===erase))
 }
 function selectRows(list){
  for(const k of selected)nodes.get(k)?.classList.remove('picked')
  selected.clear()
  for(const row of list){selected.add(row.k);nodes.get(row.k)?.classList.add('picked')}
  actions()
 }
 async function batch(edits){
  if(!edits.length)return
  busy=true;status.textContent='保存中…'
  actionsBar.inert=true
  try{
   const r=await api('drawing',{room,epoch,edits})
   r.items.forEach(host.accept);status.textContent='保存済み'
  }catch(e){await host.refresh();alert(e.message)}
  finally{busy=false;actionsBar.inert=false;actions()}
 }
 deleteButton.onclick=()=>batch(rows().map(({k,revision})=>({k,revision,parts:[]})))
 editButton.onclick=()=>{const [row]=rows();if(row)edit(row.body,row)}
 host.querySelectorAll('[data-erase]').forEach(b=>b.onclick=()=>{erase=b.dataset.erase;actions()})
 function closeEdit(){
  draft=null;form.hidden=true;actions()
 }
 function setTool(n){
  if(draft){
   if(field.value!==(draft.body.text||'')&&!confirm('入力中の変更を破棄してツールを切り替えますか？'))return
   closeEdit()
  }
  cancelDrag();tool=n;selectRows([])
  host.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.tool===n))
  $('inkHint').textContent=['ドラッグして描きます。','文字をタップで編集、ドラッグで移動。','付箋をタップで編集、ドラッグで移動。','線や図形も移動できます。','消し方を選んでください。','ドラッグでスクロールできます。','種類を選び、始点から終点までドラッグします。'][n]
  svg.style.touchAction='none'
  svg.style.cursor=n===5?'grab':n===3?'move':n===4?'pointer':'crosshair'
 }
 host.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(+b.dataset.tool))
 setTool(canDraw?0:5)
 function edit(body,old){
  draft={body,old};field.value=body.text||'';form.hidden=false;chooseColor(body.color);drop.hidden=!old
  actions();field.focus()
 }
 form.querySelector('button[type=button]').onclick=closeEdit
 drop.onclick=async()=>{
  const d=draft
  if(!busy&&d?.old&&await save(null,d.old)&&draft===d)closeEdit()
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  const btn=form.querySelector('button'),text=field.value.trim(),d=draft
  if(!text||!d||btn.disabled||busy)return
  btn.disabled=drop.disabled=true
  if(await save({...d.body,text,color:color()},d.old)&&draft===d)closeEdit()
  btn.disabled=drop.disabled=false
 }
 const clamp=(n,max)=>Math.min(max,Math.max(0,Math.round(n)))
 function point(e){
  const r=svg.getBoundingClientRect()
  return [clamp((e.clientX-r.left)*1000/r.width,1000),clamp((e.clientY-r.top)*600/r.height,600)]
 }
 function shapePath(d,x,y){
  const a=d.x,b=d.y,m=(a+x)/2,n=(b+y)/2,p=[]
  switch(d.shape){
   case 'rect':return [a,b,x,b,x,y,a,y,a,b]
   case 'triangle':return [m,b,x,y,a,y,m,b]
   case 'diamond':return [m,b,x,n,m,y,a,n,m,b]
   case 'oval':
    for(let i=0;i<=80;i++)p.push(m+(x-m)*Math.cos(i*Math.PI/40),n+(y-n)*Math.sin(i*Math.PI/40))
    break
   default:{
    const angle=Math.atan2(y-b,x-a),size=Math.min(22,Math.hypot(x-a,y-b)*.3)
    function tip(u,v,t){
     for(const offset of [-.5,.5])p.push(u-size*Math.cos(t+offset),v-size*Math.sin(t+offset),u,v)
    }
    p.push(a,b)
    if(d.shape==='both')tip(a,b,angle+Math.PI)
    p.push(x,y)
    if(d.shape!=='line')tip(x,y,angle)
   }
  }
  return p.map((v,i)=>Math.min(i%2?600:1000,Math.max(0,v)))
 }
 function inLabel(b,x,y){
  const a=(b.angle||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),k=b.scale||1
  const dx=x-b.x-100,dy=y-b.y-70
  return Math.abs(dx*c+dy*s)<=100*k&&Math.abs(dy*c-dx*s)<=70*k
 }
 function previewShift(row,x,y){
  const n=nodes.get(row.k)
  if(n)n.setAttribute('transform','translate('+x+' '+y+') '+(n.dataset.base||''))
 }
 function ordered(){
  return [...items.values()].sort((a,b)=>(a.body.z||0)-(b.body.z||0))
 }
 let sorting=false
 function queueOrder(){
  if(sorting)return
  sorting=true
  queueMicrotask(()=>{
   sorting=false
   let before=svg.firstElementChild
   for(const row of ordered()){
    const node=nodes.get(row.k)
    if(node!==before)svg.insertBefore(node,before)
    before=node.nextElementSibling
   }
  })
 }
 function layer(direction){
  const stack=ordered()
  if(direction>0)stack.reverse()
  let changed=false
  for(let i=1;i<stack.length;i++){
   if(selected.has(stack[i].k)&&!selected.has(stack[i-1].k)){
    const row=stack[i];stack[i]=stack[i-1];stack[i-1]=row;changed=true
   }
  }
  if(!changed)return
  if(direction>0)stack.reverse()
  const edits=[]
  stack.forEach(({k,body,revision},i)=>{
   if((body.z||0)!==i)edits.push({k,revision,z:i,parts:[null]})
  })
  return batch(edits)
 }
 function extent(list){
  const corners=list.map(bounds)
  return [Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),
   Math.max(...corners.map(p=>p[2])),Math.max(...corners.map(p=>p[3]))]
 }
 function transformSelection(op){
  if(busy||pending||drag||loading||draft||!selected.size)return
  if(op==='back'||op==='front')return layer(op==='front'?1:-1)
  const list=rows(),[left,top,right,bottom]=extent(list)
  const x=(left+right)/2,y=(top+bottom)/2
  const factor=op==='larger'?1.2:op==='smaller'?1/1.2:1
  const angle=op==='left'?-15:op==='right'?15:0
  const s=Math.sin(angle*Math.PI/180)*factor,c=Math.cos(angle*Math.PI/180)*factor
  const rotate=(u,v)=>[x+(u-x)*c-(v-y)*s,y+(u-x)*s+(v-y)*c]
  const edits=[]
  for(const {k,revision,body} of list){
   const b={...body}
   if(b.points){
    b.points=[]
    for(let i=0;i<body.points.length;i+=2)b.points.push(...rotate(body.points[i],body.points[i+1]))
   }else{
    const [cx,cy]=rotate(body.x+100,body.y+70)
    b.x=cx-100;b.y=cy-70;b.angle=((b.angle||0)+angle+360)%360
    b.scale=Math.round((b.scale||1)*factor*1000000)/1000000
    if(b.scale<.2||b.scale>4)return alert('文字と付箋の倍率は20〜400%です')
   }
   edits.push({k,revision,body:b,parts:[b]})
  }
  const [l,t,r,bottomEdge]=extent(edits)
  if(r-l>1000||bottomEdge-t>600)return alert('ボードに収まるように少し縮小してください')
  if(factor<1&&Math.max(r-l,bottomEdge-t)<5)return
  const dx=Math.max(-l,Math.min(0,1000-r)),dy=Math.max(-t,Math.min(0,600-bottomEdge))
  for(const {body:b} of edits){
   if(b.points)b.points=b.points.map((v,i)=>Math.max(0,Math.min(i%2?600:1000,v+(i%2?dy:dx))))
   else{b.x+=dx;b.y+=dy}
  }
  return batch(edits.map(({k,revision,parts})=>({k,revision,parts})))
 }
 host.querySelectorAll('[data-op]').forEach(b=>b.onclick=()=>transformSelection(b.dataset.op))

 function bounds({body:b}){
  if(!b.points){
   const a=(b.angle||0)*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a))
   const w=(100*c+70*s)*(b.scale||1),h=(70*c+100*s)*(b.scale||1)
   return [b.x+100-w,b.y+70-h,b.x+100+w,b.y+70+h]
  }
  const xs=b.points.filter((_,i)=>!(i%2)),ys=b.points.filter((_,i)=>i%2)
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]
 }
 function hit(x,y,r){
  let inner=null,best=null,dist=r
  for(const row of ordered().reverse()){
   const b=row.body,p=b.points
   if(!p){
    if(inLabel(b,x,y))return best||row
    continue
   }
   let inside=false
   for(let i=2;i<p.length;i+=2){
    const a=p[i-2],c=p[i-1],dx=p[i]-a,dy=p[i+1]-c
    const t=Math.max(0,Math.min(1,((x-a)*dx+(y-c)*dy)/(dx*dx+dy*dy||1)))
    const d=Math.hypot(x-a-t*dx,y-c-t*dy)
    if(d<dist){best=row;dist=d}
    if((c>y)!==(p[i+1]>y)&&x<a+(y-c)*dx/dy)inside=!inside
   }
   if(!inner&&inside&&Math.hypot(p[0]-p.at(-2),p[1]-p.at(-1))<25)inner=row
  }
  return best||inner
 }
 function shift(list,dx,dy){
  let left=1000,top=600,right=0,bottom=0
  for(const row of list){
   const [a,b,c,d]=bounds(row)
   left=Math.min(left,a);top=Math.min(top,b);right=Math.max(right,c);bottom=Math.max(bottom,d)
  }
  return [Math.max(-left,Math.min(dx,1000-right)),Math.max(-top,Math.min(dy,600-bottom))]
 }
 // Clip each segment against overlapping circles along the eraser path.
 // Keep disjoint fragments independent, including on sparse two-point lines.
 function cutStroke(p,brush,r){
  const parts=[]
  let run=null,changed=false
  for(let i=2;i<p.length;i+=2){
   const x=p[i-2],y=p[i-1],dx=p[i]-x,dy=p[i+1]-y,len=dx*dx+dy*dy
   const holes=[]
   for(const [a,b] of brush){
    if(a<Math.min(x,x+dx)-r||a>Math.max(x,x+dx)+r||b<Math.min(y,y+dy)-r||b>Math.max(y,y+dy)+r)continue
    const u=a-x,v=b-y
    if(!len){if(u*u+v*v<=r*r)holes.push([0,1]);continue}
    const t=(u*dx+v*dy)/len,h=r*r-(u*dy-v*dx)**2/len
    if(h<=0)continue
    const w=Math.sqrt(h/len)
    if(t+w>0&&t-w<1)holes.push([Math.max(0,t-w),Math.min(1,t+w)])
   }
   function keep(a,b){
    if(!run){run=[Math.round(x+a*dx),Math.round(y+a*dy)];parts.push(run)}
    run.push(Math.round(x+b*dx),Math.round(y+b*dy))
   }
   let start=0
   for(const [a,b] of holes.sort((a,b)=>a[0]-b[0])){
    changed=true
    if(a>start)keep(start,a)
    run=null;start=Math.max(start,b)
   }
   if(start<1)keep(start,1)
  }
  return changed?parts:null
 }
 function erasePath(d){
  const edits=[]
  for(const row of items.values()){
   if(row.body.type!=='pen')continue
   const parts=cutStroke(row.body.points,d.brush,d.radius)
   if(parts)edits.push({k:row.k,revision:row.revision,parts:parts.map(points=>({...row.body,points}))})
  }
  return batch(edits)
 }
 function brushTo(d,x,y){
  const [a,b]=d.brush.at(-1),n=Math.ceil(Math.hypot(x-a,y-b)/(d.radius*.65))
  for(let i=1;i<=n;i++)d.brush.push([a+(x-a)*i/n,b+(y-b)*i/n])
  d.line.setAttribute('points',d.brush.join(' '))
 }

 svg.onpointerdown=e=>{
  if(e.button!==0||busy||loading||!ready||(!canDraw&&tool!==5))return
  if(draft){
   const [x,y]=point(e),old=draft.old
   if(old&&!drag&&inLabel(old.body,x,y)){
    svg.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x,y,old,rows:[old],editing:draft,startX:e.clientX,startY:e.clientY}
    return
   }
   if(field.value!==(draft.body.text||'')){field.focus();return}
   closeEdit();return
  }
  if(e.pointerType==='touch'||tool===5){
   svg.setPointerCapture(e.pointerId)
   touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(touches.size>1||tool===5){cancelDrag();gesture=center();return}
  }
  if(drag)return
  const [x,y]=point(e),radius=Math.max(5,(e.pointerType==='touch'?17:11)*1000/svg.getBoundingClientRect().width)
  const old=tool===0?null:hit(x,y,radius)
  svg.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x,y,old,radius,startX:e.clientX,startY:e.clientY}
  if(tool===4){
   if(erase==='whole'){drag.tap=4;return}
   drag.brush=[[x,y],[x,y]]
   drag.line=make('polyline',{fill:'none',stroke:'#fb7185',opacity:.55,'stroke-width':radius*2,'stroke-linecap':'round','stroke-linejoin':'round'})
   svg.append(drag.line);brushTo(drag,x,y);return
  }
  if(tool===3&&!old){
   selectRows([])
   drag.box=true
   drag.line=make('rect',{x,y,fill:'#2563eb18',stroke:'#2563eb','stroke-dasharray':'5 3'})
   svg.append(drag.line);return
  }
  if(tool===3||tool===2&&old?.body.type==='note'||tool===1&&old?.body.type==='text'){
   if(!selected.has(old.k))selectRows([old])
   drag.rows=rows()
   return
  }
  if(tool===6)drag.shape=$('inkShape').value
  else if(tool!==0){drag.tap=tool;return}
  drag.line=make('polyline',{fill:'none',stroke:colors[color()],'stroke-width':4,'stroke-linecap':'round'})
  drag.points=[x,y];svg.append(drag.line)
 }
 svg.onpointermove=e=>{
  if(touches.has(e.pointerId)){
   touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(gesture){
    const a=gesture,b=center()
    zoomAt(zoom*b.d/a.d,a.x,a.y,b.x-a.x,b.y-a.y);gesture=b;return
   }
  }
  if(drag?.id!==e.pointerId||drag.tap)return
  const [x,y]=point(e),d=drag
  if(d.brush)return brushTo(d,x,y)
  if(d.box){
   for(const [name,v] of Object.entries({x:Math.min(d.x,x),y:Math.min(d.y,y),width:Math.abs(x-d.x),height:Math.abs(y-d.y)}))d.line.setAttribute(name,v)
  }else if(d.line){
   if(d.shape)d.points=shapePath(d,x,y)
   else if(d.points.length<800)d.points.push(x,y)
   else d.points.splice(-2,2,x,y)
   d.line.setAttribute('points',d.points.join(' '))
  }else{
   const [dx,dy]=shift(d.rows,x-d.x,y-d.y)
   for(const row of d.rows)previewShift(row,dx,dy)
  }
 }
 svg.onpointercancel=e=>{
  finishPointer(e)
  if(drag?.id===e.pointerId)cancelDrag()
 }
 svg.onpointerup=async e=>{
  if(finishPointer(e)||drag?.id!==e.pointerId)return
  const d=drag,[x,y]=point(e)
  drag=null
  if(d.brush){
   brushTo(d,x,y);d.line.remove();return erasePath(d)
  }
  if(d.box){
   d.line.remove()
   selectRows([...items.values()].filter(row=>{
    const [a,b,c,f]=bounds(row)
    return a>=Math.min(d.x,x)&&b>=Math.min(d.y,y)&&c<=Math.max(d.x,x)&&f<=Math.max(d.y,y)
   }))
   return
  }
  if(d.tap){
   if(d.tap===4){if(d.old)save(null,d.old);return}
   selectRows([])
   return edit({type:d.tap===1?'text':'note',x:clamp(x,800),y:clamp(y,460),color:color()})
  }
  if(d.line){
   if(d.shape){
    if(Math.hypot(x-d.x,y-d.y)<5){d.line.remove();return}
    d.points=shapePath(d,x,y)
   }else if(d.points.length===2)d.points.push(x,y)
   await save({type:'pen',points:d.points,color:color()});d.line.remove();return
  }
  for(const row of d.rows)previewShift(row,0,0)
  if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<5){
   if(tool!==3&&!d.editing&&d.rows.length===1&&d.old.body.type!=='pen')edit(d.old.body,d.old)
   return
  }
  const [dx,dy]=shift(d.rows,x-d.x,y-d.y)
  if(!dx&&!dy)return
  const edits=d.rows.map(({k,revision,body})=>{
   const b={...body}
   if(b.points)b.points=b.points.map((v,i)=>v+(i%2?dy:dx))
   else{b.x+=dx;b.y+=dy}
   return {k,revision,parts:[b]}
  })
  if(d.editing){
   const body=edits[0].parts[0]
   busy=true
   try{
    if(await save(body,d.old)&&draft===d.editing){
     draft.old={...d.old,revision:d.old.revision+1,body}
     draft.body=body
    }
   }finally{busy=false}
  }else if(edits.length===1)await save(edits[0].parts[0],d.old)
  else await batch(edits)
 }
}

// One landscape page. The JPEG contains the same Japanese glyphs as the PNG.
function inkPdf(jpeg){
 const parts=[],offsets=[]
 let length=0
 function append(data){parts.push(data);length+=data.length}
 function obj(n,body){
  offsets.push(String(length).padStart(10,'0')+' 00000 n \n')
  append(n+' 0 obj\n'+body)
 }
 append('%PDF-1.4\n')
 obj(1,'<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
 obj(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n')
 obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Board 4 0 R >> >> /Contents 5 0 R >>\nendobj\n')
 obj(4,'<< /Type /XObject /Subtype /Image /Width 2500 /Height 1500 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n')
 append(jpeg);append('\nendstream\nendobj\n')
 const draw='q 800 0 0 480 21 57 cm /Board Do Q\n'
 obj(5,'<< /Length '+draw.length+' >>\nstream\n'+draw+'endstream\nendobj\n')
 const start=length
 append('xref\n0 6\n0000000000 65535 f \n'+offsets.join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n')
 return new Blob(parts,{type:'application/pdf'})
}
