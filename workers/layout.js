// The opt-in shell wraps existing controls. Classic leaves their DOM intact.
const officeSkins={
 navy:['ミッドナイトネイビー','#152c4c','#2460cc'],
 teal:['オーシャンティール','#d8f6ee','#007568'],
 clay:['テラコッタ','#fff1e4','#ac4023'],
 night:['グラファイトダーク','#202535','#7754ca'],
 iris:['インディゴ','#eff2ff','#4848bf']
}
function layoutKey(){return 'office-layout-v1:'+uid}
function chooseLayout(name){
 try{
  if(name==='classic')localStorage.removeItem(layoutKey())
  else localStorage.setItem(layoutKey(),name)
 }catch{toast('ブラウザーの保存設定を確認してください');return}
 location.reload()
}
function layoutSettings(){
 const active=document.body.dataset.skin||'classic'
 modal('画面デザイン',`<p>このブラウザーの自分の画面に適用します。切り替えるとページを再読み込みします。</p>
 <button class="wide" id=backClassic onclick="chooseLayout('classic')">↶ クラシックに戻す ${active==='classic'?'✓':''}</button>
 <h3>新しいレイアウト</h3>
 ${Object.entries(officeSkins).map(([key,[name,base,accent]])=>`<button class="wide skinChoice" data-choice="${key}" aria-pressed="${active===key}" onclick="chooseLayout('${key}')"><i style="background:linear-gradient(110deg,${base} 50%,${accent} 50%)"></i>${name}${active===key?' ✓':''}</button>`).join('')}
 <small>座席・アバター・チャットの履歴はそのままです。未送信の入力は切り替える前に保存してください。</small>`)
}
function skinGlyph(name){
 const paths={
  home:'M3 21V4h12v17M15 10h6v11M7 8h1m3 0h1M7 12h1m3 0h1M8 21v-5h3v5M2 21h20',
  mail:'M2 5h20v14H2z M2 6l10 7L22 6',
  chat:'M4 4h16v13H9l-5 4z M8 9h8m-8 4h5',
  people:'M15 20v-2a6 5 0 0 0-12 0v2 M9 4a3.5 3.5 0 1 0 .01 0 M16 5q6 3 0 6m2 3q4 0 4 6',
  more:'M4 12h1m6 0h1m6 0h1',
  room:'M3 6h7l2 2h9v12H3z',
  palette:'M12 2a10 10 0 1 0 0 20c5 0-3-7 4-7 9 0 6-13-4-13M7 10h1m3-4h1m4 3h1',
  menu:'M3 6h18M3 12h18M3 18h18'
 }
 return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
}
function setupLayout(){
 const url=new URL(location.href)
 let skin
 try{
  if(url.searchParams.get('ui')==='classic'){
   localStorage.removeItem(layoutKey())
   url.searchParams.delete('ui')
   history.replaceState(null,'',url)
   return
  }
  skin=localStorage.getItem(layoutKey())
 }catch{return}
 if(!Object.hasOwn(officeSkins,skin))return
 const body=document.body,tools=$('tools'),room=$('room'),head=document.querySelector('header')
 const button=(id,name,icon,fn)=>{
  const b=document.createElement('button')
  b.id=id;b.title=name;b.setAttribute('aria-label',name)
  b.innerHTML=skinGlyph(icon)+'<span>'+esc(name)+'</span>'
  b.onclick=fn;return b
 }
 const close=()=>body.classList.remove('drawerOpen','detailOpen')
 const openView=index=>{close();g=index;pick=-1;filter=-1;render()}
 const rail=document.createElement('div')
 rail.id='spaceRail'
 const home=button('layoutHome','オフィス','home',()=>openView(me().g))
 const find=button('layoutFind','メンバー','people',searchPeople)
 tools.prepend(home,$('inbox'),$('roomChat'),find,rail)
 tools.insertBefore($('pinsBtn'),rail)
 const bar=document.createElement('div')
 bar.id='layoutBar'
 bar.innerHTML='<small id=layoutOnline></small>'
 bar.prepend($('group'))
 const labelButton=document.createElement('button')
 labelButton.id='layoutLabels';labelButton.onclick=toggleLabels
 bar.append(labelButton,$('seatBtn'),button('layoutOptions','画面デザイン','palette',layoutSettings))
 const center=document.createElement('div')
 center.id='layoutCenter'
 room.before(center);center.append(bar,room)
 const dock=document.createElement('nav')
 dock.id='layoutDock'
 dock.append(button('dockHome','オフィス','home',()=>openView(me().g)),button('dockMail','受信箱','mail',inbox.bind(null,'direct','')),button('dockPeople','メンバー','people',searchPeople),button('dockMore','その他','menu',()=>{
  body.classList.remove('detailOpen');body.classList.toggle('drawerOpen')
 }))
 body.append(dock)
 const toggle=button('layoutMenu','メニュー','menu',()=>body.classList.toggle('drawerOpen'))
 head.prepend(toggle)
 const states=document.createElement('details')
 states.id='layoutStatus'
 states.innerHTML='<summary id=layoutMode></summary>'
 $('states').before(states);states.append($('states'))
 document.addEventListener('click',e=>{
  if(e.target.closest('#dockMore'))states.open=false
  if(!states.contains(e.target)||e.target.closest('#states button'))states.open=false
  if(!e.target.closest('#layoutMenu,#dockMore'))body.classList.remove('drawerOpen')
  if(!e.target.closest('#side,.person')||e.target.closest('#side .x'))body.classList.remove('detailOpen')
 },true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.open){close();states.open=false}})
 const overview=button('layoutInfo','お知らせ・お気に入り','more',()=>{
  mapView()
  layoutDetail()
 })
 tools.append(overview)
 tools.append(button('layoutBack','クラシックに戻す','palette',layoutSettings))
 body.dataset.skin=skin
 layoutRender()
}
function layoutRender(){
 if(!document.body.dataset.skin)return
 queueMicrotask(()=>{
  const talk=$('side').querySelector('button[onclick="chat(pick)"]')
  const wave=$('side').querySelector('button[onclick="ping(0)"]')?.parentElement
  if(talk&&wave)talk.after(wave)
 })
 const rail=$('spaceRail')
 const html='<small>スペース</small>'+[...groups.map((label,i)=>[label,i]),...SHARED.map((x,i)=>[x.label,100+i])].map(([label,i])=>'<button data-space-index="'+i+'" aria-pressed="'+(i===g)+'">'+skinGlyph(i<100?'room':'home')+'<span>'+esc(label)+'</span></button>').join('')
 if(rail.dataset.view!==html){rail.innerHTML=html;rail.dataset.view=html}
 rail.onclick=e=>{
  const b=e.target.closest('[data-space-index]')
  if(!b)return
  g=+b.dataset.spaceIndex;pick=-1;filter=-1;render()
 }
 $('layoutLabels').hidden=g<0||g>=100||data.sizes?.[g]===4
 $('layoutLabels').textContent=labelsOff?'ラベル表示':'ラベル非表示'
 $('layoutOnline').textContent=g>=0&&g<100?'● '+data.people.filter(x=>!x.deleted&&x.g===g&&visible(x)).length+'人オンライン':''
 $('layoutMode').textContent=(statuses[st(me())]||'自動')+' ▾'
 $('layoutMode').style.setProperty('--dot',colors[st(me())]||'#8096b3')
 if($('tools').lastElementChild!==$('layoutBack'))$('tools').append($('layoutBack'))
 if(pick<0&&g!==-1)document.body.classList.remove('detailOpen')
 $('layoutMode').title='ステータスの変更'
 $('layoutMode').setAttribute('aria-label','ステータスの変更 '+statuses[st(me())])
}
function layoutDetail(){
 if(document.body.dataset.skin&&matchMedia('(max-width: 960px)').matches){document.body.classList.add('detailOpen');$('side').scrollTop=0}
}
