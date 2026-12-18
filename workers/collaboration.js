function roomTitle(key){
 const shared=SHARED.find(s=>key==='s:'+s.id)
 if(shared)return shared.label
 const m=/^g(\d+):([mr])(\d)$/.exec(key)
 return m?groups[+m[1]]+' ・ '+(m[2]==='m'?'会議室':'休憩')+(+m[3]+1):''
}
function whereabouts(x){
 return (visible(x)&&roomTitle(spotKey(x)))||groups[x.g]+' ・ 席 '+(x.seat+1)+(visible(x)?'':'（登録席）')
}
function collabButtons(id){
 return '<div class="together"><button onclick="inviteForm('+id+')">🚶 一緒に移動</button><button onclick="noteForm('+id+')">📌 付箋を残す</button></div>'
}
function noteForm(id){
 modal('📌 '+esc(person(id).name)+' さんのデスク','<p>本人だけが読めます。剥がすまで残ります。</p><textarea class=wide rows=4 maxlength=200 id=stickyText placeholder="伝言を入力（200文字まで）"></textarea><button class="wide primary" onclick="collab(\'pin\',{to:'+id+',text:$(\'stickyText\').value})">付箋を貼る</button>')
 $('stickyText').focus()
}
function colleague(id){return esc(person(id)?.name||'退職者')}
function openPins(){
 modal('📌 自分の付箋','<div id=pinList>'+(data.pins.map(p=>`<article class="stickyPaper"><strong>${colleague(p.src)}</strong>　<small>${new Date(p.at).toLocaleString('ja-JP')}</small><p>${esc(p.body)}</p><button onclick="collab('removePin',{id:${p.id}})">剥がす</button></article>`).join('')||'付箋はありません')+'</div>')
}
function inviteForm(id,key=''){
 const rooms=SHARED.map(s=>'s:'+s.id)
 groups.forEach((name,i)=>{
  for(const kind of ['m','r']){
   const n=data.sizes?.[i]===4?(kind==='m'?10:4):1
   for(let j=0;j<n;j++)rooms.push('g'+i+':'+kind+j)
  }
 })
 const selected=key||spotKey(me())
 const options=rooms.filter(k=>!data.locks[k]||data.locks[k].owner===uid).map(k=>`<option value="${k}" ${k===selected?'selected':''}>${data.locks[k]?'🔒 ':''}${esc(roomTitle(k))}</option>`).join('')
 const peers=data.people.filter(x=>!x.deleted&&!x.suspended&&x.id!==uid&&(id==null||x.id===id))
 if(!peers.length)return toast('招待できるメンバーがいません')
 modal('🚶 一緒に移動',`<label>誘う相手<select class=wide id=travelPeer>${peers.map(x=>`<option value="${x.id}">${esc(x.name)} ・ ${esc(groups[x.g])}</option>`).join('')}</select></label>
 <label>行き先<select class=wide id=travelRoom ${key?'disabled':''}>${options}</select></label>
 <p>あなたは送信時に移動し、相手は承諾すると移動します。お誘いは10分後、またはあなたが退出すると終了します。</p>
 <button class="wide primary" onclick="collab('invite',{to:+$('travelPeer').value,room:$('travelRoom').value})">移動して誘う</button>`)
}
function offerCard(o){
 const incoming=o.dst===uid
 const button=(act,label)=>`<button onclick="collab('${act}',{id:'${o.id}'})">${label}</button>`
 return `<article class=travelCard><strong>${colleague(incoming?o.src:o.dst)} さん${incoming?'から':'へ'}の${o.request?'入室申請':'お誘い'}</strong><p>${esc(roomTitle(o.room))}　<small>${new Date(o.exp).toLocaleTimeString('ja-JP')} まで</small></p>
 ${incoming?((o.request?button('approve','承認して招待'):button('accept','承諾して移動'))+' '+button('decline','断る')):button('cancel','取り消す')}</article>`
}
function openOffers(){
 const active=data.offers.filter(o=>o.exp>Date.now()).sort((a,b)=>(b.dst===uid)-(a.dst===uid))
 modal('お誘い・入室申請','<div id=travelList>'+(active.map(offerCard).join('')||'現在のお誘いはありません')+'</div><button class=wide onclick="inviteForm()">＋ 一緒に移動</button>')
}
let previousCollab,offerTimer
function refreshCollab(){
 const activeRoom=box.querySelector('[data-room]')?.dataset.room
 if(box.open&&activeRoom&&activeRoom!==areaKey())box.close()
 if(!$('deptBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=deptBtn onclick="teamUI()">部署管理</button>')
 $('deptBtn').hidden=data.teamScope==null
 if(!$('travelBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=travelBtn onclick="openOffers()"></button><button id=pinsBtn onclick="openPins()"></button>')
 const active=(data.offers||[]).filter(o=>o.exp>Date.now()),incoming=active.filter(o=>o.dst===uid),pins=data.pins||[]
 function count(el,label,n){
  el.textContent=label+(n?' ('+n+')':'')
  el.classList.toggle('hasItems',!!n)
 }
 count($('travelBtn'),'🚶 お誘い',incoming.length)
 count($('pinsBtn'),'📌 付箋',pins.length)
 if(previousCollab?.uid===uid){
  const next=incoming.find(o=>!previousCollab.offers.has(o.id))
  if(next)toast(next.request?'入室申請が届きました':'お誘いが届きました',openOffers,'確認')
  else if(pins.some(p=>!previousCollab.pins.has(p.id)))toast('デスクに付箋が届きました',openPins,'読む')
 }
 previousCollab={uid,offers:new Set(incoming.map(o=>o.id)),pins:new Set(pins.map(p=>p.id))}
 clearTimeout(offerTimer)
 if(active.length)offerTimer=setTimeout(refreshCollab,Math.max(1,Math.min(...active.map(o=>o.exp))-Date.now()+1))
 if(box.open&&$('travelList'))openOffers()
 if(box.open&&$('pinList'))openPins()
}
async function collab(kind,params){
 if(!await action('collaborate',{action:kind,...params},false))return
 box.close()
 if(kind==='invite'||kind==='accept')go(uid)
 if(kind==='removePin'&&data.pins.length)openPins()
 const text={pin:'付箋を貼りました',invite:'お誘いを送りました',knock:'入室を申請しました',approve:'承認して招待しました',lock:'施錠しました',unlock:'解錠しました'}[kind]
 if(text)toast(text)
}
function areaControls(sp,joined){
 const key='g'+g+':'+sp,lock=data.locks[key]
 const control=(act,label)=>`<button class=wide onclick="collab('${act}',{room:'${key}'})">${label}</button>`
 let html=lock?'<p>🔒 施錠中 ・ '+colleague(lock.owner)+' さん</p>':''
 if(joined){
  if(!lock||lock.owner===uid)html+=`<button class=wide onclick="inviteForm(null,'${key}')">🚶 ここに誘う</button>`
  if(!lock&&sp.startsWith('m'))html+=control('lock','🔒 施錠する（退出時に自動解錠）')
  html+='<button class="wide primary" onclick="leaveSpot()">この場所を出る</button>'
 }else if(lock){
  const pending=data.offers.find(o=>o.exp>Date.now()&&o.room===key&&(o.request?o.src:o.dst)===uid)
  html+=pending?offerCard(pending):control('knock','入室を申請')
 }else html+=`<button class="wide primary" onclick="joinSpot('${sp}')">この場所に入る</button>`
 if(lock&&(lock.owner===uid||canManage()))html+=control('unlock','🔓 解錠する')
 return html
}
