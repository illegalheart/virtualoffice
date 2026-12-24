// Never change person.name or person.nick. Those are shared profile fields.
function myLabel(x){return x&&x.id!==uid&&!x.deleted?data.myNames?.[x.id]||'':''}
function memberLabel(x){return myLabel(x)||x?.name}
function editMyLabel(id){
 const x=person(id)
 if(!x||id===uid||x.deleted)return
 modal('表示名の変更',`<form id=myLabelForm class=ops>
  <div class=quote>本人の名前　${esc(x.name)}${x.nick?'（'+esc(x.nick)+'）':''}</div>
  <label>自分だけの表示名<input type=text id=myLabelInput autocomplete=off maxlength=32 placeholder="表示したい名前を入力"></label>
  <small>自分の画面だけに表示されます。相手には通知されません。<span id=myLabelCount></span></small>
  <button class=primary>保存</button>
  <button type=button id=resetMyLabel>元の表示に戻す</button>
 </form>`)
 const input=$('myLabelInput'),form=$('myLabelForm')
 input.value=myLabel(x)
 input.oninput=()=>{$('myLabelCount').textContent=input.value.length+'/32'}
 input.oninput()
 input.focus()
 input.select()
 $('resetMyLabel').onclick=()=>{input.value='';form.requestSubmit()}
 form.onsubmit=e=>{
  e.preventDefault()
  const value=input.value.trim()
  opRun(async()=>{
   await update('myLabel',{target:id,value})
   if(!form.isConnected)return
   box.close()
   toast(value?'自分だけの表示名を保存しました':'元の表示に戻しました')
  },e.submitter)
 }
}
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
 const visit=person(id)?.deskPublished&&!person(id)?.suspended?opBtn('🪴 デスクを見る','openDesktop('+id+')'):''
 return '<button class=wide onclick="editMyLabel('+id+')">表示名を変更（自分だけ）</button>'+visit+'<div class="together"><button onclick="inviteForm('+id+')">🚶 一緒に移動</button><button onclick="noteForm('+id+')">📌 付箋を残す</button></div>'
}
function colleague(id){return esc(memberLabel(person(id))||'退職者')}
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
 const peers=data.people.filter(x=>!x.deleted&&!x.suspended&&x.id!==uid)
 if(!peers.length)return toast('招待できるメンバーがいません')
 modal('🚶 一緒に移動',`<label>行き先<select class=wide id=travelRoom ${key?'disabled':''}>${options}</select></label>
 <input class=wide type=search id=peerFilter placeholder="名前・部署で絞り込み">
 <div class=row><button id=peerAll>表示中を選択</button><button id=peerNone>選択を解除</button><strong id=peerCount></strong></div>
 <div id=travelPeers>${peers.map(x=>`<label><input type=checkbox value="${x.id}" ${x.id===id?'checked':''}> <span>${esc(memberLabel(x))}<small>${esc(groups[x.g])}</small></span>${status(x)}</label>`).join('')}</div>
 <p>最大40人まで。あなたは送信時に移動し、相手は各自の承諾後に移動します。10分後またはあなたの退出時に終了します。</p>
 <button class="wide primary" id=inviteSelected>移動して誘う</button>`)
 const boxes=[...$('travelPeers').querySelectorAll('input')]
 const chosen=()=>boxes.filter(el=>el.checked).map(el=>+el.value)
 function redraw(){
  for(const el of boxes){
   const p=person(+el.value)
   el.disabled=spotKey(p)===$('travelRoom').value
   if(el.disabled)el.checked=false
   el.parentElement.hidden=!norm(myLabel(p)+' '+p.name+' '+groups[p.g]+' '+(p.nick||'')).includes(norm($('peerFilter').value))
  }
  const n=chosen().length
  $('peerCount').textContent=n+'人選択'
  $('inviteSelected').disabled=!n||n>40
 }
 $('peerAll').onclick=()=>{for(const el of boxes)if(!el.disabled&&!el.parentElement.hidden&&chosen().length<40)el.checked=true;redraw()}
 $('peerNone').onclick=()=>{boxes.forEach(el=>el.checked=false);redraw()}
 $('peerFilter').oninput=$('travelRoom').onchange=$('travelPeers').onchange=redraw
 $('inviteSelected').onclick=e=>opRun(()=>collab('invite',{targets:chosen(),room:$('travelRoom').value}),e.currentTarget)
 redraw()
}

// Direct room invitations extend the existing office offer list.
const shareLabels={join:'会議室に招待',view:'ボード閲覧',edit:'ボード共同編集',chat:'チャットのみ',image:'ボード画像を送信',forward:'発言を転送'}
function shareOffer(o){
 const incoming=o.dst===uid
 const button=(act,text)=>'<button onclick="shareReply(\''+act+'\',\''+o.id+'\')">'+text+'</button>'
 return '<article class=travelCard><strong>'+colleague(incoming?o.src:o.dst)+(incoming?' さんから':' さんへ')+' ・ '+esc(roomTitle(o.room))+'</strong><p>'+
 shareLabels[o.active||o.share]+(o.chat&&o.share!=='chat'?' ＋ チャット':'')+'　'+new Date(o.exp).toLocaleTimeString('ja-JP')+'まで</p>'+
 (o.note?'<p class=quote>'+esc(o.note)+'</p>':'')+
 (incoming?(o.active?button('open','自席から開く')+button('decline','共有終了'):
 (o.share==='join'?button('accept','参加する'):'')+button('remote',o.share==='join'?'閲覧だけ':'自席から参加')+button('later','あとで')+button('decline','断る')):
 button('cancel',o.active?'共有を解除':'取り消す'))+'</article>'
}
function showInvitation(o){
 const card=document.createElement('aside')
 card.className='shareAlert'
 card.dataset.offer=o.id
 card.setAttribute('aria-live','polite')
 card.innerHTML=shareOffer(o)
 const parent=box.open?box:document.body
 parent.querySelector('.shareAlert')?.remove()
 parent.append(card)
 setTimeout(()=>card.remove(),30000)
}
async function shareReply(act,id){
 const alertCard=document.querySelector('.shareAlert')
 const popup=alertCard?.dataset.offer===id
 if(popup)alertCard.remove()
 if(popup&&act==='later')return
 if(popup&&box.open&&!['decline','later'].includes(act)&&!confirm('現在の画面を閉じて招待を開きますか？'))return
 if(act==='later'){box.close();return}
 if(act!=='open'&&!await action('collaborate',{action:act,id},false))return
 if(act==='accept'){box.close();go(uid);return}
 if(act==='remote'||act==='open'){
  const grant=data.offers.find(o=>o.dst===uid&&o.id===id&&o.active&&o.exp>Date.now())
  if(grant)drawingUI(grant)
  else toast('共有が終了しました')
 }else if(!popup)openOffers()
}
function refreshShares(){
 for(const card of document.querySelectorAll('.shareAlert')){
  if(!data.offers.some(o=>o.id===card.dataset.offer&&!o.active&&o.exp>Date.now()))card.remove()
 }
 const host=$('inkRoom')
 if(host?.dataset.grant&&box.open&&!data.offers.some(o=>o.id===host.dataset.grant&&o.dst===uid&&o.active&&o.exp>Date.now())){
  box.close();toast('会議室の共有が終了しました')
 }
 const list=$('shareRoster')
 const current=(data.viewers||[]).filter(o=>o.exp>Date.now())
 if($('inkPeople')&&!host?.dataset.grant)$('inkPeople').textContent=current.length?'自席から参加中　'+current.map(o=>memberLabel(person(o.dst))+'（'+shareLabels[o.active]+(o.chat&&o.active!=='chat'?'＋チャット':'')+'）').join('、'):''
 if(!list)return
 if(list.dataset.room!==areaKey()){$('shareDialog').close();return}
 list.replaceChildren()
 for(const o of data.offers.filter(o=>o.src===uid&&o.share&&o.room===areaKey()&&o.exp>Date.now())){
  const row=document.createElement('div'),btn=document.createElement('button')
  row.className='row'
  row.append(memberLabel(person(o.dst))+' ・ '+shareLabels[o.active||o.share]+(o.active?' 共有中':' 招待中')+' '+new Date(o.exp).toLocaleTimeString('ja-JP'))
  btn.textContent=o.active?'解除':'取消'
  btn.onclick=()=>action('collaborate',{action:'cancel',id:o.id},false)
  row.append(btn);list.append(row)
 }
}
function shareRoom(message){
 const room=areaKey()
 if(!room||!room.includes(':m')||$('shareDialog'))return
 if(data.locks[room]&&data.locks[room].owner!==uid)return alert('施錠中は施錠した人だけが招待・共有できます')
 const dialog=document.createElement('dialog')
 dialog.id='shareDialog'
 const peers=data.people.filter(p=>p.id!==uid&&!p.deleted&&!p.suspended)
 dialog.innerHTML=`<div class=row><h2>招待・共有</h2><button class=x aria-label="閉じる">×</button></div>
 <strong>${esc(roomTitle(room))}</strong>
 <label>共有方法<select id=shareMode>${Object.entries(shareLabels).filter(([k])=>message?k==='forward':k!=='forward').map(([k,l])=>'<option value="'+k+'">'+l+'</option>').join('')}</select></label>
 ${message?'<div class=quote>'+colleague(message.author)+'　'+esc(message.body)+'</div>':''}
 <div id=shareLive><label>有効期限<select id=shareTime><option value=10>10分</option><option value=30>30分</option><option value=60>1時間</option></select></label>
 <label id=shareWithChat><input type=checkbox id=shareChat> 今後の会議室チャットも共有</label>
 <label>メッセージ（任意）<input maxlength=120 id=shareNote placeholder="この図を確認してください"></label></div>
 <small id=shareExplain></small>
 <input type=search id=shareSearch class=wide placeholder="名前・部署で検索">
 <div id=sharePeers>${peers.map(p=>'<label><input type=checkbox value="'+p.id+'"> '+colleague(p.id)+'　<small>'+esc(groups[p.g])+'</small></label>').join('')}</div>
 <button class="primary wide" id=shareGo></button>
 <div id=shareRoster></div>`
 box.append(dialog)
 dialog.onclose=()=>dialog.remove()
 dialog.querySelector('.x').onclick=()=>dialog.close()
 $('shareRoster').dataset.room=room
 const mode=$('shareMode'),go=$('shareGo'),inputs=[...dialog.querySelectorAll('#sharePeers input')]
 const chosen=()=>inputs.filter(i=>i.checked).map(i=>+i.value)
 function redraw(){
  const copy=['image','forward'].includes(mode.value)
  $('shareLive').hidden=copy
  $('shareWithChat').hidden=!['edit','view'].includes(mode.value)
  $('shareExplain').textContent=copy?'個人チャットにコピーが残ります。期限や共有解除の対象外です。':
   (mode.value==='join'?'相手は入室または閲覧だけを選べます。':'相手は自席のまま参加できます。過去の発言は共有しません。')+' 送信者の退出でも終了します。再送すると自分からの同じ部屋の共有を更新します。'
  for(const i of inputs){
   const p=person(+i.value)
   i.disabled=!copy&&spotKey(p)===room
   if(i.disabled)i.checked=false
   i.parentElement.hidden=!norm([memberLabel(p),p.name,p.nick,groups[p.g]].join(' ')).includes(norm($('shareSearch').value))
  }
  go.disabled=!chosen().length||chosen().length>40
  go.textContent=(copy?'個人チャットに送信':'招待を送信')+'（'+chosen().length+' / 40人）'
 }
 mode.onchange=$('shareSearch').oninput=$('sharePeers').onchange=redraw
 go.onclick=async()=>{
  const share=mode.value,targets=chosen()
  if(['image','forward'].includes(share)&&!confirm(targets.map(id=>memberLabel(person(id))).join('、')+' さんの個人チャットに送信しますか？'))return
  go.disabled=true
  let png
  if(share==='image'){
   try{
    const {items}=await api('drawing',{room})
    if(!items.length)throw Error('ボードが空です')
    const rows=items.map(item=>item.body).sort((a,b)=>(a.z||0)-(b.z||0))
    png=boardCanvas(rows,1.25).toDataURL('image/png').split(',')[1]
    if(png.length>900000)throw Error('画像が大きいためPNG保存をご利用ください')
   }catch(e){alert(e.message);redraw();return}
   if(!dialog.open)return
  }
  if(await action('collaborate',{action:'share',room,targets,share,png,minutes:+$('shareTime').value,chat:$('shareChat').checked,note:$('shareNote').value,message:message?.id},false)){
   dialog.close();toast(targets.length+'人に送信しました')
  }else if(dialog.open)redraw()
 }
 redraw();refreshShares();dialog.showModal()
}


function offerCard(o){
 if(o.share)return shareOffer(o)
 const incoming=o.dst===uid
 const button=(act,label)=>`<button onclick="collab('${act}',{id:'${o.id}'})">${label}</button>`
 return `<article class=travelCard><strong>${colleague(incoming?o.src:o.dst)} さん${incoming?'から':'へ'}の${o.request?'入室申請':'お誘い'}</strong><p>${esc(roomTitle(o.room))}　<small>${new Date(o.exp).toLocaleTimeString('ja-JP')} まで</small></p>
 ${incoming?((o.request?button('approve','承認して招待'):button('accept','承諾して移動'))+' '+button('decline','断る')):button('cancel','取り消す')}</article>`
}
function openOffers(){
 document.querySelectorAll('.shareAlert').forEach(card=>card.remove())
 const active=data.offers.filter(o=>o.exp>Date.now()).sort((a,b)=>(b.dst===uid)-(a.dst===uid))
 modal('お誘い・入室申請','<div id=travelList>'+(active.map(offerCard).join('')||'現在のお誘いはありません')+'</div><button class=wide onclick="inviteForm()">＋ 一緒に移動</button>')
}
let previousCollab,offerTimer
function refreshCollab(){
 const visiting=$('desktopStudio')?.dataset.visiting
 if(box.open&&visiting!==undefined){
  const owner=person(+visiting)
  if(!owner?.deskPublished||owner.deleted||owner.suspended){box.close();toast('デスクの公開が終了しました')}
 }
 const activeRoom=box.querySelector('[data-room]')?.dataset.room
 if(box.open&&activeRoom&&activeRoom!==areaKey()&&!$('inkRoom')?.dataset.grant)box.close()
 refreshShares()
 if(!$('deptBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=deptBtn onclick="teamUI()">部署管理</button>')
 $('deptBtn').hidden=data.teamScope==null
 if(!$('travelBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=travelBtn onclick="openOffers()"></button><button id=pinsBtn onclick="openPins()"></button>')
 const active=(data.offers||[]).filter(o=>o.exp>Date.now()),incoming=active.filter(o=>o.dst===uid),pins=data.pins||[]
 function count(el,label,n){
  el.textContent=label+(n?' ('+n+')':'')
  el.classList.toggle('hasItems',!!n)
 }
 count($('travelBtn'),'🚶 お誘い',incoming.length)
 count($('pinsBtn'),'📌 付箋',pins.filter(p=>!p.seen).length)
 if(previousCollab?.uid===uid){
  const next=incoming.find(o=>!previousCollab.offers.has(o.id))
  if(next)ringOffice('invite',next.id)
  const pin=pins.find(p=>!previousCollab.pins.has(p.id))
  if(!next&&pin)ringOffice('note',pin.id)
  if(next?.share)showInvitation(next)
  else if(next)toast(next.request?'入室申請が届きました':'お誘いが届きました',openOffers,'確認')
  else if(pin)toast('デスクに付箋が届きました',openPins,'読む')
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
 const text={pin:'付箋を貼りました',invite:params.targets?.length+'人にお誘いを送りました',knock:'入室を申請しました',approve:'承認して招待しました',lock:'施錠しました',unlock:'解錠しました'}[kind]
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

function watchButton(x){
 if(x.id===uid||!x.allowWatch||x.suspended)return ''
 const w=data.waiting?.find(w=>w.target===x.id)
 if(!w&&available(x))return ''
 return '<button class=wide id=watch onclick="toggleWatch('+x.id+','+!w+')">'+(w?(w.ready?'空き待ち通知を確認済みにする':'空き待ちを解除'):'🔔 連絡可能になったら通知')+'</button>'
}
async function toggleWatch(to,enable){
 if(await action('collaborate',{action:'watch',to,enable},false)){
  toast(enable?'24時間以内に連絡可能になったらお知らせします':'空き待ち一覧から削除しました')
  if(box.open&&$('waitingList'))watchList()
 }
}
let announcedWait,announcedFor
function checkWatch(){
 if(!$('fortuneBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=fortuneBtn onclick="opRun(()=>fortuneUI())">✦ タロット占い</button>')
 if(!$('waitingBtn'))$('tools').insertAdjacentHTML('beforeend','<button id=waitingBtn onclick="watchList()"></button>')
 const localKey='wait-notices-'+uid
 if(announcedFor!==uid){
  announcedFor=uid
  announcedWait=new Set()
  try{announcedWait=new Set(JSON.parse(sessionStorage.getItem(localKey)||'[]'))}catch{}
 }
 const list=data.waiting||[],ready=list.filter(w=>w.ready)
 const btn=$('waitingBtn')
 btn.textContent='🔔 空き待ち'+(ready.length?' 新着 '+ready.length:list.length?' ('+list.length+')':'')
 btn.classList.toggle('hasItems',!!ready.length)
 if(!focused(me())){
  const fresh=ready.filter(w=>!announcedWait.has(w.ready+'-'+w.target))
  announcedWait=new Set(ready.map(w=>w.ready+'-'+w.target))
  try{sessionStorage.setItem(localKey,JSON.stringify([...announcedWait]))}catch{}
  if(fresh.length)toast((fresh.length===1?memberLabel(person(fresh[0].target))+' さん':fresh.length+'人')+'が連絡可能になりました',watchList,'空き待ちを確認')
 }
 if(box.open&&$('waitingList'))watchList()
}
function watchList(){
 const list=[...(data.waiting||[])].sort((a,b)=>b.ready-a.ready)
 opPage('🔔 空き待ち','<div id=waitingList><small>相手が通知を許可しているときに、メンバー詳細から登録できます。登録から24時間以内に連絡可能または仕事中に戻ると一度お知らせします。</small></div>'+
 opEntries(list,w=>'<article><b>'+colleague(w.target)+'</b>　'+status(person(w.target))+'<small>'+(w.ready?'連絡可能になった時刻 '+opTime(w.ready):'待機中 ・ '+opTime(w.expires)+' まで')+'</small><div class=row>'+opBtn('居場所を見る','go('+w.target+')')+opBtn('個別チャット','chat('+w.target+')')+opBtn(w.ready?'確認済み':'解除','toggleWatch('+w.target+',false)')+'</div></article>')+
 opBtn('自分の通知許可を設定','settings()'),'')
}
function phraseMenu(field,anchor){
 const sel=document.createElement('select')
 sel.className='phraseMenu'
 sel.setAttribute('aria-label','定型文を挿入')
 sel.add(new Option('💬 定型文',''))
 for(const t of data.phrases||[])sel.add(new Option(t,t))
 sel.add(new Option('＋ 入力中の文を登録',''))
 sel.onchange=async()=>{
  const add=sel.selectedIndex===sel.options.length-1,text=sel.value
  sel.selectedIndex=0
  if(add){
   const next=field.value.trim()
   if(!next||next.length>100||/[\r\n]/.test(next))return toast('入力欄に100文字以内の1行を入力してください')
   if(await savePhrases([...(data.phrases||[]),next])&&sel.isConnected)sel.add(new Option(next,next),sel.options.length-1)
   return
  }
  if(!text)return
  const a=field.selectionStart,b=field.selectionEnd
  if(field.value.length-(b-a)+text.length>field.maxLength)return toast('入力できる文字数を超えています')
  field.setRangeText(text,a,b,'end')
  field.dispatchEvent(new Event('input',{bubbles:true}))
  field.focus()
 }
 if(anchor)anchor.append(sel)
 else field.before(sel)
 if(['msg','roomText','speech'].includes(field.id)||field.form?.id==='areaSend')addStickerButton(sel,field)
}
async function savePhrases(items){
 if(items.length>30||new Set(items).size!==items.length){toast('重複または件数を確認してください');return false}
 if(await action('collaborate',{action:'phrases',items},false)){
  toast('定型文を保存しました')
  return true
 }
 return false
}
function phraseEditor(){
 opPage('💬 定型文の管理','<small>1行につき1件、各100文字まで。最大30件をこのアカウントで共有します。行を消すと削除できます。</small><textarea id=phraseText rows=10 placeholder="承知しました。&#10;5分後に伺います。"></textarea>'+opBtn('定型文を保存','savePhraseEditor()',true),'settings()')
 $('phraseText').value=(data.phrases||[]).join('\n')
}
async function savePhraseEditor(){
 const items=$('phraseText').value.split('\n').map(s=>s.trim()).filter(Boolean)
 if(await savePhrases(items))box.close()
}
const paperColors=['黄色','ピンク','ミント','水色','ラベンダー'],paperLevels=['通常','重要','至急']
function noteForm(id,reply=null){
 const parent=data.pins.find(p=>p.id===reply)
 opPage('📌 '+colleague(id)+' さんのデスク',(parent?'<small>付箋 #'+reply+' への返信</small>':'')+
 '<div class=row><label>色<select id=pinShade onchange="paperPreview()">'+opts(paperColors,parent?.shade||0)+'</select></label><label>重要度<select id=pinPriority>'+opts(paperLevels,0)+'</select></label></div>'+
 '<textarea rows=5 maxlength=200 id=stickyText placeholder="伝言を入力（200文字まで）"></textarea><small>本文は受取人だけが閲覧できます。開くと送信者に既読時刻が伝わります。</small>'+
 opBtn(reply?'返信を貼る':'付箋を貼る','sendPaper('+id+','+reply+')',true),reply?'openPins()':'')
 paperPreview()
 $('stickyText').focus()
}
function paperPreview(){$('stickyText').className='paper'+$('pinShade').value}
async function sendPaper(to,reply){
 await collab('pin',{to,reply,shade:+$('pinShade').value,priority:+$('pinPriority').value,text:$('stickyText').value})
}
function paperMeta(p){
 return '<small>#'+p.id+' ・ '+opTime(p.at)+(p.reply?' ・ #'+p.reply+' への返信':'')+'</small><strong>'+paperLevels[p.priority]+'</strong>　'
}
function openPins(){
 opPage('📌 自分の付箋','<div id=pinList>'+opBtn('送信履歴・既読確認','sentPapers()')+'</div><small>開くと既読時刻が相手に伝わります。重要度順に表示します。</small>'+
 opEntries(data.pins,p=>'<article class="stickyPaper paper'+p.shade+'">'+paperMeta(p)+colleague(p.src)+'　'+opBtn(p.seen?'開く':'未読 ・ 開く','readPaper('+p.id+')')+'</article>'),'')
}
async function readPaper(id){
 const p=data.pins.find(p=>p.id===id)
 if(!p)return openPins()
 opPage('📌 受け取った付箋','<article class="stickyPaper paper'+p.shade+'">'+paperMeta(p)+colleague(p.src)+'<p>'+esc(p.body)+'</p></article><div class=row>'+
 (person(p.src)&&!person(p.src).deleted&&!person(p.src).suspended?opBtn('返信','noteForm('+p.src+','+id+')',true):'')+
 opBtn('剥がす',"collab('removePin',{id:"+id+"})")+'</div>','openPins()')
 if(!p.seen)await action('collaborate',{action:'readPin',id},false)
}
async function sentPapers(){
 const items=await api('sentPins')
 opPage('付箋の送信履歴','<small>最新100件 ・ 既読時刻を確認するには更新してください。</small>'+opBtn('更新','sentPapers()')+
 opEntries(items,p=>'<article class="stickyPaper paper'+p.shade+'">'+paperMeta(p)+colleague(p.dst)+' さんへ<small>'+(p.seen?'既読 '+opTime(p.seen):'未読')+'</small></article>'),'openPins()')
}
