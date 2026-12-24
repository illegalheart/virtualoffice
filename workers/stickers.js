// Persist only a readable reference. Images are fetched once per versioned pack.
const stickerCatalog=/*STICKERS*/{}
const stickerItems=new Map()
for(const pack of stickerCatalog.packs){
 pack.items=(pack.labels||stickerCatalog.labels).map((label,index)=>{
  const text='[スタンプ:'+pack.id+':'+(index+1)+'] '+label
  stickerItems.set(text,{pack,index,label})
  return text
 })
}
function stickerMarkup(text){
 const item=stickerItems.get(text)
 if(!item)return esc(text)
 const {pack,index,label}=item
 return '<span class="stampArt" role="img" aria-label="'+esc(pack.name+'・'+label)+'" style="background-image:url(/stickers/'+pack.id+'.webp?v='+pack.version+');background-position:'+index%4*100/3+'% '+Math.floor(index/4)*100/3+'%"></span>'
}
function renderSpeech(line,text,prefix=''){
 const near=text.startsWith('近く · ')?'近く · ':''
 const body=text.slice(near.length)
 line.textContent=prefix+near
 if(stickerItems.has(body))line.insertAdjacentHTML('beforeend',stickerMarkup(body))
 else line.append(body)
}
let currentStickerPack=stickerCatalog.packs[0]
function addStickerButton(menu,field,customSend){
 const button=document.createElement('button')
 button.type='button'
 button.className='stampOpen'
 button.textContent='スタンプ'
 button.setAttribute('aria-haspopup','dialog')
 menu.after(button)
 button.onclick=()=>{
  const to=chatId,group=me().g,room=floorLive?.room,near=field.id==='speech'&&!!$('nearby')?.checked
  openStickerPicker(async text=>{
   if(!field.isConnected||field.closest('dialog:not([open])'))throw Error('会話を開き直してください')
   if(customSend)return customSend(text)
   if(field.id==='msg'&&to===chatId)return action('send',{to,kind:'chat',text},false)
   if(field.id==='roomText'&&group===me().g)return action('group',{group,text},false)
   if((field.id==='speech'||field.form?.id==='areaSend')&&room&&room===floorLive?.room&&floorLive.joined)
    return sendSpace('say',{text,near})
   throw Error('送信先を確認してもう一度お試しください')
  },near)
 }
}
function openStickerPicker(send,near){
 const picker=document.createElement('dialog')
 picker.className='stampPicker'
 picker.setAttribute('aria-label','スタンプを選択')
 picker.innerHTML='<div class="stampHead"><strong>スタンプ'+(near?'・近くの人だけ':'')+'</strong><button aria-label="閉じる">×</button></div><div class="stampGrid"></div><nav aria-label="スタンプの種類"></nav><div class="stampFoot"><span aria-live="polite">スタンプを選択</span><button class="primary" disabled>送信</button></div>'
 const grid=picker.querySelector('.stampGrid'),tabs=picker.querySelector('nav'),status=picker.querySelector('.stampFoot span'),submit=picker.querySelector('.stampFoot button')
 let selected='',sending=false
 function switchPack(pack){
  currentStickerPack=pack
  selected=''
  status.textContent='スタンプを選択'
  submit.disabled=true
  Array.from(tabs.children).forEach((tab,i)=>tab.setAttribute('aria-pressed',String(stickerCatalog.packs[i]===pack)))
  grid.innerHTML=pack.items.map(text=>'<button aria-pressed="false">'+stickerMarkup(text)+'</button>').join('')
  grid.scrollTop=0
  Array.from(grid.children).forEach((cell,i)=>cell.onclick=()=>{
   if(sending)return
   selected=pack.items[i]
   for(const b of grid.children)b.setAttribute('aria-pressed',String(b===cell))
   status.textContent=pack.name+'・'+stickerItems.get(selected).label
   submit.disabled=false
  })
 }
 for(const pack of stickerCatalog.packs){
  const tab=document.createElement('button')
  tab.textContent=pack.name
  tab.onclick=()=>{if(!sending)switchPack(pack)}
  tabs.append(tab)
 }
 switchPack(currentStickerPack)
 picker.querySelector('.stampHead button').onclick=()=>picker.close()
 picker.onclose=()=>picker.remove()
 picker.onkeydown=e=>e.stopPropagation()
 submit.onclick=async()=>{
  if(sending||!selected)return
  sending=submit.disabled=true
  try{
   if(await send(selected))picker.close()
   else status.textContent='送信できませんでした'
  }catch(e){status.textContent=e.message}
  finally{sending=submit.disabled=false}
 }
 document.body.append(picker)
 picker.showModal()
 tabs.querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest',inline:'nearest'})
}
