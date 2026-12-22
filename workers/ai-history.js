// Render only Markdown tokens. Never load remote images or interpret provider HTML.
function aiMarkdown(){
 const md=window.markdownit({html:false,breaks:true,linkify:false,maxNesting:20}).disable('image')
 md.validateLink=url=>/^https?:\/\//i.test(url)
 return md
}
function aiAction(label,run){
 const button=document.createElement('button')
 button.type='button'
 button.textContent=label
 button.onclick=async()=>{
  try{await run(button)}catch(e){toast(e.message)}
 }
 return button
}
function aiCopy(label,value){
 return aiAction(label,async button=>{
  const text=value()
  try{await navigator.clipboard.writeText(text)}
  catch{
   const field=document.createElement('textarea')
   field.value=text;button.after(field);field.select()
   if(!document.execCommand('copy')){toast('選択した文章をコピーしてください');return}
   field.remove()
  }
  button.textContent='✓ コピー済み'
  setTimeout(()=>button.textContent=label,1600)
 })
}
function aiRenderAnswer(md,content,text){
 content.className='aiMarkdown'
 try{content.innerHTML=md.render(text)}catch{content.textContent=text;content.style.whiteSpace='pre-wrap'}
 for(const a of content.querySelectorAll('a')){
  a.target='_blank';a.rel='noopener noreferrer nofollow'
 }
 for(const table of content.querySelectorAll('table')){
  const scroll=document.createElement('div')
  scroll.className='aiTable';table.replaceWith(scroll);scroll.append(table)
 }
 for(const code of content.querySelectorAll('pre code')){
  const bar=document.createElement('div')
  bar.className='aiCodeBar'
  bar.textContent=code.className.replace(/^language-/,'')||'コード'
  bar.append(aiCopy('コードをコピー',()=>code.textContent))
  code.parentNode.before(bar)
 }
}
function aiPlain(content){
 const copy=content.cloneNode(true)
 copy.querySelectorAll('.aiCodeBar').forEach(el=>el.remove())
 // innerText on a detached node loses paragraph and table boundaries.
 copy.style.cssText='position:absolute;left:-9999px;top:0;width:640px'
 content.after(copy)
 const result=copy.innerText
 copy.remove()
 return result
}
function aiDownload(turns,label){
 const md=turns.map((s,i)=>'## '+(i%2?label:'自分')+'\n\n'+s).join('\n\n')
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([md+'\n'],{type:'text/markdown;charset=utf-8'}))
 link.download='ドットオフィス-'+new Date().toISOString().slice(0,10)+'.md'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
function aiArchive(panel,cfg,open,deleted){
 const drawer=panel.querySelector('#aiArchive'),list=drawer.querySelector('section'),search=drawer.querySelector('input')
 let request=0,timer
 function close(){
  request++;clearTimeout(timer);drawer.hidden=true;panel.classList.remove('aiBrowsing')
 }
 drawer.querySelector('button').onclick=close
 async function refresh(){
  const seq=++request
  const {items}=await api('aiHistory',{action:'list',q:search.value})
  if(seq!==request||!panel.isConnected)return
  list.textContent=items.length?'':search.value?'一致する会話がありません':'保存した会話はありません'
  for(const item of items){
   const {id,title,model,version,pinned}=item
   const row=document.createElement('div'),m=cfg.models.find(x=>x.id===model)
   const view=aiAction((pinned?'★ ':'')+title,async()=>{
    const data=await api('aiHistory',{action:'open',id})
    if(seq===request&&panel.isConnected&&open(data,m))close()
   })
   const sub=document.createElement('small')
   sub.textContent=(m?.label||model+'（閲覧のみ）')+' ・ '+new Date(item.updated).toLocaleString('ja-JP')+' ・ '+version+'往復'
   view.append(sub)
   const change=async(action,extra)=>{
    await api('aiHistory',{action,id,version,...extra})
    if(action==='delete')deleted(id)
    await refresh()
   }
   row.append(view,aiAction(pinned?'固定解除':'固定',()=>change('pin',{pinned:!pinned})),
    aiAction('名前変更',()=>{
     const name=prompt('会話名（60文字以内）',title)?.trim()
     if(name&&name!==title)return change('rename',{title:name})
    }),aiAction('削除',()=>{
     if(confirm('「'+title+'」を削除しますか？元に戻せません。'))return change('delete')
    }))
   list.append(row)
  }
 }
 search.oninput=()=>{
  request++;clearTimeout(timer);timer=setTimeout(()=>refresh().catch(e=>toast(e.message)),300)
 }
 panel.querySelector('#aiHistory').onclick=()=>{
  drawer.hidden=false;panel.classList.add('aiBrowsing');search.value=''
  list.textContent='読み込み中…'
  refresh().catch(e=>list.textContent=e.message)
 }
}
