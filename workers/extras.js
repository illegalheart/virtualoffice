// Only the summary crosses the sandbox boundary. The optional question stays in the frame.
const signs='♈ おひつじ座,♉ おうし座,♊ ふたご座,♋ かに座,♌ しし座,♍ おとめ座,♎ てんびん座,♏ さそり座,♐ いて座,♑ やぎ座,♒ みずがめ座,♓ うお座'.split(',')
function starsOf(day,zodiac){
 return signs.map((name,i)=>{
  let h=12345
  for(const c of i+'-'+day)h=Math.imul(h^c.charCodeAt(0),16777619)
  const rand=n=>{h=Math.imul(h^(h>>>16),0x45d9f3b);return (h>>>0)%n}
  return {i,name,score:60+rand(41),tips:zodiac.map(a=>a[rand(a.length)])}
 }).sort((a,b)=>b.score-a.score||a.i-b.i)
}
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
async function fortuneUI(mode='stars'){
 const theme=$('deckStyle')?.value||'tarot'
 const res=await api('fortune',{mode,theme})
 modal('✦　占い',`<section id=fortunePanel><nav>${Object.entries({stars:'星座占い',daily:'今日の1枚',spread:'本格タロット',archive:'履歴'}).map(([k,v])=>'<button data-mode="'+k+'" aria-pressed="'+(mode===k)+'">'+v+'</button>').join('')}</nav>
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
 }else if(mode==='stars'){
  const list=starsOf(res.day,res.zodiac)
  body.innerHTML='<small>星座を選ぶと、次回もその星座を表示します。</small><section id=starResult></section><h3>今日の星座ランキング</h3><div class=starList>'+list.map((s,j)=>'<button data-star="'+s.i+'"><small>'+(j+1)+'位</small> '+s.name+' <b>'+s.score+'</b></button>').join('')+'</div>'
  const show=i=>{
   const item=list.find(s=>s.i===i),[work,people,act,lucky,color]=item.tips
   const title=item.name+'　'+(list.indexOf(item)+1)+'位　'+item.score+'点'
   $('starResult').innerHTML='<strong>'+title+'</strong><p>仕事運　'+esc(work)+'</p><p>対人運　'+esc(people)+'</p><p>今日の一歩　'+esc(act)+'</p><small>ラッキーアイテム　'+esc(lucky)+'　／　'+esc(color)+'</small>'
   root.querySelectorAll('[data-star]').forEach(btn=>btn.setAttribute('aria-pressed',+btn.dataset.star===i))
   offerShare(share,'✦ '+res.day+'　'+title+'\n'+act+'\nラッキーアイテム　'+lucky+' ／ '+color)
  }
  show(res.sign)
  root.querySelectorAll('[data-star]').forEach(btn=>btn.onclick=()=>opRun(async()=>{
   show(+btn.dataset.star);await api('fortune',{sign:+btn.dataset.star})
  }))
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
 if(box.open&&host?.dataset.room===m.room)host.accept(m.item)
}
function syncDrawing(){
 if(box.open&&$('inkRoom'))$('inkRoom').refresh()
}
function drawingUI(){
 const room=areaKey()
 modal('📋 '+esc(roomTitle(room)),`<section id=inkRoom>
  <div class=inkBar>${opBtn('‹ 戻る','openArea()')}${opBtn('共同メモ・議事録','boardUI()')}<small id=inkStatus role=status>読込中…</small></div>
  <nav class=inkBar>${['手書き','テキスト','付箋','移動・編集','消しゴム','スクロール'].map((l,i)=>'<button data-tool="'+i+'">'+l+'</button>').join('')}
  <select id=inkColor aria-label="色"><option value=0>紺 ／ 黄</option><option value=1>緑 ／ ミント</option><option value=2>赤 ／ ピンク</option><option value=3>青 ／ 水色</option><option value=4>紫 ／ ラベンダー</option></select></nav>
  <form id=inkForm hidden><textarea maxlength=120 rows=2 aria-label="ボードの文字" placeholder="120文字まで" required></textarea><button class=primary>保存</button><button type=button>キャンセル</button></form>
  <small id=inkHint></small><div class=inkScroll><svg id=ink viewBox="0 0 1000 600" xmlns="http://www.w3.org/2000/svg" aria-label="共有ホワイトボード"></svg></div>
  <small>同じ会議室の参加者と共有します。操作ごとに自動保存。議事録には共同メモの本文を保存します。</small>
 </section>`)
 const host=$('inkRoom'),svg=$('ink'),form=$('inkForm'),status=$('inkStatus'),field=form.querySelector('textarea')
 host.dataset.room=room
 const colors=['#1d3557','#007765','#bc3853','#255dcb','#7c3bab'],paper=['#fff1a4','#b9f6da','#ffd0db','#c4e6ff','#e3d3ff']
 const items=new Map(),revs=new Map(),nodes=new Map()
 let tool=0,drag=null,draft=null,loading=false,queued=[],pending=0,ready=false
 const make=(tag,attrs)=>{const n=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n}
 const color=()=>+$('inkColor').value
 function render(item){
  const {k,body:b}=item
  if(!b){nodes.get(k)?.remove();nodes.delete(k);items.delete(k);return}
  items.set(k,item)
  let node
  if(b.type==='pen'){
   node=make('polyline',{points:b.points.join(' '),fill:'none',stroke:colors[b.color],'stroke-width':4,'stroke-linecap':'round','stroke-linejoin':'round'})
  }else{
   node=make('foreignObject',{x:b.x,y:b.y,width:200,height:140})
   const text=document.createElement('div')
   text.className='inkLabel '+b.type;text.textContent=b.text
   text.style.background=b.type==='note'?paper[b.color]:'transparent'
   text.style.color=b.type==='note'?colors[0]:colors[b.color]
   node.append(text)
  }
  node.dataset.key=k
  if(nodes.has(k))nodes.get(k).replaceWith(node);else svg.append(node)
  nodes.set(k,node)
 }
 function apply(item){
  if((revs.get(item.k)||0)>=item.revision)return
  revs.set(item.k,item.revision);render(item)
 }
 host.accept=item=>loading?queued.push(item):apply(item)
 host.refresh=async()=>{
  if(loading)return
  loading=true
  try{
   const r=await api('drawing',{room})
   svg.replaceChildren();items.clear();nodes.clear();revs.clear()
   r.items.forEach(apply);ready=true;status.textContent='共有中'
  }catch(e){ready=false;status.textContent=e.message}
  finally{loading=false;queued.forEach(apply);queued=[]}
 }
 host.refresh()
 async function save(body,old){
  const change={body,k:old?.k||Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join(''),revision:old?.revision||0}
  status.textContent='保存中…';pending++
  try{
   const r=await api('drawing',{room,change})
   host.accept(r.item)
   if(pending===1)status.textContent='保存済み'
   return true
  }catch(e){await host.refresh();status.textContent=e.message;return false}
  finally{pending--}
 }
 function setTool(n){
  tool=n
  host.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.tool===n))
  $('inkHint').textContent=['ドラッグして描きます。','置く場所を押して文字を入力します。','置く場所を押して付箋を書きます。','ドラッグで移動。文字や付箋は押すと編集できます。','消す線や付箋、文字を押してください。','指でボードをスクロールできます。'][n]
  svg.style.touchAction=n===5?'auto':'none'
  svg.style.cursor=n===3?'move':n===4?'pointer':'crosshair'
 }
 host.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(+b.dataset.tool))
 setTool(0)
 function edit(body,old){
  draft={body,old};field.value=body.text||'';form.hidden=false;$('inkColor').value=body.color;field.focus()
 }
 form.querySelector('button[type=button]').onclick=()=>{draft=null;form.hidden=true}
 form.onsubmit=async e=>{
  e.preventDefault()
  const btn=form.querySelector('button'),text=field.value.trim(),d=draft
  if(!text||!d||btn.disabled)return
  btn.disabled=true
  if(await save({...d.body,text,color:color()},d.old)&&draft===d){draft=null;form.hidden=true}
  btn.disabled=false
 }
 const clamp=(n,max)=>Math.min(max,Math.max(0,Math.round(n)))
 function point(e){
  const r=svg.getBoundingClientRect()
  return [clamp((e.clientX-r.left)*1000/r.width,1000),clamp((e.clientY-r.top)*600/r.height,600)]
 }
 svg.onpointerdown=e=>{
  if(loading||tool===5||!ready||drag||draft||e.button!==0)return
  const old=items.get(e.target.closest('[data-key]')?.dataset.key),[x,y]=point(e)
  if(tool===4){if(old)save(null,old);return}
  if(tool===1||tool===2)return edit({type:tool===1?'text':'note',x:clamp(x,800),y:clamp(y,460),color:color()})
  if(tool===3&&!old)return
  svg.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x,y,old:tool===3?old:null}
  if(!drag.old){
   drag.line=make('polyline',{fill:'none',stroke:colors[color()],'stroke-width':4,'stroke-linecap':'round'})
   drag.points=[x,y];svg.append(drag.line)
  }
 }
 svg.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return
  const [x,y]=point(e),d=drag
  if(d.line){
   if(d.points.length<800)d.points.push(x,y)
   else d.points.splice(-2,2,x,y)
   d.line.setAttribute('points',d.points.join(' '))
  }else nodes.get(d.old.k)?.setAttribute('transform','translate('+(x-d.x)+' '+(y-d.y)+')')
 }
 svg.onpointercancel=e=>{
  if(drag?.id!==e.pointerId)return
  drag.line?.remove();nodes.get(drag.old?.k)?.removeAttribute('transform');drag=null
 }
 svg.onpointerup=async e=>{
  if(drag?.id!==e.pointerId)return
  const d=drag,[x,y]=point(e),dx=x-d.x,dy=y-d.y
  drag=null
  if(d.line){
   if(d.points.length===2)d.points.push(x,y)
   await save({type:'pen',points:d.points,color:color()});d.line.remove();return
  }
  nodes.get(d.old.k)?.removeAttribute('transform')
  const b={...d.old.body}
  if(Math.abs(dx)+Math.abs(dy)<4){if(b.type!=='pen')edit(b,d.old);return}
  if(b.points){
   const xs=b.points.filter((_,i)=>i%2===0),ys=b.points.filter((_,i)=>i%2)
   const mx=Math.max(-Math.min(...xs),Math.min(dx,1000-Math.max(...xs))),my=Math.max(-Math.min(...ys),Math.min(dy,600-Math.max(...ys)))
   b.points=b.points.map((v,i)=>v+(i%2?my:mx))
  }else{b.x=clamp(b.x+dx,800);b.y=clamp(b.y+dy,460)}
  await save(b,d.old)
 }
}
