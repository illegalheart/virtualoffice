function aiNumber(v){return v.toLocaleString('ja-JP')}
function aiCapability(model,images){
 if(model.generate)return '画像生成 ・ 文章から画像'
 return !model.vision?'テキスト専用':images?'マルチモーダル ・ 画像＋文字':'画像対応 ・ 組織で画像OFF'
}
function aiBudgetUpdate({rev,budget}){
 for(const meter of document.querySelectorAll('.aiProviderMeter')){
  if(+meter.dataset.rev!==rev)continue
  meter.latest=budget
  const picture=meter.dataset.mode==='image',provider=meter.dataset.provider
  const pool=picture?budget.pics:budget.pools?.[provider]
  if(!pool)continue
  const {org,mine,daily,personal,estimate}=pool
  const {date}=budget
  function line(label,used,limit){
   return '<div><span>'+label+' 残り</span><strong>'+aiNumber(Math.max(0,limit-used))+'</strong> / '+aiNumber(limit)+
    '<progress value="'+Math.max(0,limit-used)+'" max="'+limit+'" aria-label="'+label+'の残り"></progress></div>'
  }
  meter.innerHTML=line('組織共通',org,daily)+line('自分',mine,personal)+
   '<small>'+esc(provider)+' ・ '+esc(date)+' ・ '+(picture?'枚／日':'トークン／日')+'（日本時間0時更新）'+(!picture&&estimate?' ・ 組織の予約／概算 '+aiNumber(estimate):'')+(!picture&&budget.legacy?.org?' ・ 本日限り切替前の共通使用分を含みます':'')+'</small>'
 }
}
async function aiSettings(){
 const cfg=await api('aiInfo',{admin:true})
 const providers=[...new Set(cfg.catalog.map(m=>m.provider))]
 const hasKey=p=>cfg.environment.includes(p)||cfg.keys.includes(p)
 const badge=p=>['Ollama','Cloudflare'].includes(p)?'追加キー不要':hasKey(p)?'キー登録済み':'APIキーが必要'
 const active=p=>cfg.catalog.some(m=>m.provider===p&&cfg.models.includes(m.id))
 const keyFields=providers.filter(p=>!['Ollama','Cloudflare'].includes(p)).map(name=>`<div><label>${name} APIキー <small>${cfg.environment.includes(name)?'環境変数で登録済み':cfg.keys.includes(name)?'登録済み':'未登録'}</small>
  <input type=password autocomplete=new-password data-key-provider="${name}" maxlength=512 ${cfg.environment.includes(name)?'disabled':''} placeholder="空欄なら変更なし"></label>
  ${cfg.keys.includes(name)?'<label><input type=checkbox data-remove="'+name+'"> 登録を削除</label>':''}</div>`).join('')
 modal('生成AIチャット設定',`<form id=aiSettings>
  <label class=aiToggle><input type=checkbox id=aiEnabled ${cfg.enabled?'checked':''}> 組織でAIチャットを使う</label>
  <p>OFFにするとメニューを非表示にし、新規の送信を停止します。送信済みの処理は取り消せません。</p>
  <h3>許可するAI</h3>
  ${cfg.catalog.some(m=>m.provider==='Cloudflare')?'<button type=button id=aiQuick>Workers AI の会話モデルを選択</button>':''}
  <small>${cfg.catalog.some(m=>m.provider==='Cloudflare')?'Workers AI 接続済み。Cloudflare のモデルはキー不要です。無料枠を超えた場合の扱いは契約プランによります。':cfg.catalog.some(m=>m.provider==='Ollama')?'Ollama 設定済み。サーバーで指定したモデルはキー不要です。':'利用する提供元のキーを下で登録できます。'}</small>
  ${cfg.catalog.map(m=>'<label class=aiChoice><input type=checkbox data-model="'+m.id+'" '+(cfg.models.includes(m.id)?'checked':'')+'><span>'+esc(m.label)+' <b class=aiKeyBadge>'+badge(m.provider)+'</b><small>'+m.provider+' ・ '+aiCapability(m,true)+'</small></span></label>').join('')}
  <label><input type=checkbox id=aiImages ${cfg.images?'checked':''}> 対応モデルで画像の送信を許可</label>
  <details><summary>外部AIのAPIキー設定</summary>
  <small>組織のAPIキーを登録します。登録後にキーの再表示はできません。各社のAPI利用料が発生する場合があります。</small>
  <div class=aiKeys>${keyFields}</div></details>
  <h3>提供元別の1日枠（トークン）</h3>
  <small>ドットオフィス内の上限です。同じ提供元の会話モデルで入力と出力を合算し、日本時間0時に更新します。初期値は各社とも組織100,000、1人20,000です。提供元の請求上限は別途設定してください。</small>
  ${providers.map(p=>{
    const pool=cfg.budget.pools[p]
    return `<details data-pool="${p}" ${p==='Cloudflare'||active(p)||hasKey(p)?'open':''}>
    <summary>${p==='Cloudflare'?'Cloudflare Workers AI（標準）':p} ・ ${badge(p)}</summary>
    ${p==='Cloudflare'?'<small>Cloudflareの無料枠はアカウント全体で1日10,000 Neurons（日本時間9時更新）。画像生成も消費します。固定のトークン数には換算できません。</small>':''}
    <div class=aiPair><label>組織共通<input type=number name=daily required min=1000 max=1000000000 value="${pool.daily}"></label>
    <label>1人あたり<input type=number name=personal required min=1000 max=1000000000 value="${pool.personal}"></label></div>
    <div class=aiProviderMeter data-provider="${p}" data-rev="${cfg.rev}"></div></details>`
  }).join('')}
  ${cfg.catalog.some(m=>m.generate)?`<h3>Cloudflare ・ FLUX 画像生成の1日枠（枚）</h3>
  <div class=aiPair><label>組織共通<input type=number id=aiPicDaily required min=0 max=100000 value="${cfg.picDaily}"></label>
  <label>1人あたり<input type=number id=aiPicPersonal required min=0 max=100000 value="${cfg.picPersonal}"></label></div>
  <div class=aiProviderMeter data-mode=image data-provider=Cloudflare data-rev="${cfg.rev}"></div>`:''}
  <div class=row><button type=button onclick="operations()">戻る</button><button class=primary>設定を保存</button></div>
 </form>`)
 aiBudgetUpdate(cfg)
 if($('aiQuick'))$('aiQuick').onclick=()=>{
  for(const m of cfg.catalog)if(m.provider==='Cloudflare'&&!m.generate)
   $('aiSettings').querySelector('[data-model="'+m.id+'"]').checked=true
 }
 const settingsForm=$('aiSettings')
 settingsForm.addEventListener('invalid',e=>{
  const details=e.target.closest('details')
  if(details)details.open=true
 },true)
 box.addEventListener('close',()=>settingsForm.querySelectorAll('input[type=password]').forEach(el=>el.value=''),{once:true})
 $('aiSettings').onsubmit=e=>{
  e.preventDefault()
  const form=e.currentTarget
  const values=(selector,attr)=>[...form.querySelectorAll(selector)].map(el=>el.dataset[attr])
  const b={rev:cfg.rev,picDaily:Number($('aiPicDaily')?.value??20),picPersonal:Number($('aiPicPersonal')?.value??3),enabled:$('aiEnabled').checked,images:$('aiImages').checked,limits:Object.fromEntries([...form.querySelectorAll('[data-pool]')].map(el=>[el.dataset.pool,{daily:+el.querySelector('[name=daily]').value,personal:+el.querySelector('[name=personal]').value}])),
   models:values('[data-model]:checked','model'),remove:values('[data-remove]:checked','remove'),
   keys:Object.fromEntries([...form.querySelectorAll('[data-key-provider]')].map(el=>[el.dataset.keyProvider,el.value.trim()]))}
  opRun(async()=>{
   await api('aiSave',b)
   form.querySelectorAll('input[type=password]').forEach(el=>el.value='')
   if(form.isConnected){box.close();toast('生成AI設定を保存しました')}
   await update()
  },e.submitter)
 }
}
async function aiPhoto(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10485760)throw Error('10MB以内のJPEG・PNG・WebPを選択してください')
 const img=await createImageBitmap(file)
 try{
  const canvas=document.createElement('canvas'),scale=Math.min(1,768/Math.max(img.width,img.height))
  canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const url=canvas.toDataURL('image/jpeg',.8)
  if(url.length>650000)throw Error('画像を小さくしてください')
  return url
 }finally{img.close()}
}
async function openAIChat(){
 const cfg=await api('aiInfo')
 const hasPictures=cfg.models.some(m=>m.generate),hasChat=cfg.models.some(m=>!m.generate)
 modal('✦ AIチャット',`<section id=aiPanel data-rev="${cfg.rev}">
  <button id=aiCompact aria-expanded=false aria-controls=aiOptions></button>
  <div id=aiOptions>
  ${hasPictures&&hasChat?'<div class=aiModes><button id=aiTalk>チャット</button><button id=aiDraw>画像を作成</button></div>':''}
  <div class=aiHeader><select id=aiModel aria-label="利用するAI">${cfg.models.map(m=>'<option value="'+m.id+'" '+(m.id===cfg.choice?'selected':'')+'>'+esc(m.provider+' / '+m.label)+'</option>').join('')}</select>
   <button id=aiClear>新しい会話</button></div>
  <div id=aiCapability></div><div id=aiMeter class=aiProviderMeter data-rev="${cfg.rev}"></div>
  </div><div id=aiThread role=log></div>
  <small id=aiNotice></small>
  <form id=aiSend><div id=aiPreview hidden><img alt="送信予定の画像"><button type=button>画像を外す</button></div>
   <textarea rows=2 maxlength=4000 id=aiPrompt required aria-label="質問" placeholder="質問を入力（Ctrl＋Enterで送信）"></textarea>
   <div class=aiHeader><button type=button id=aiAttach>＋ 画像</button><input hidden type=file accept="image/png,image/jpeg,image/webp" id=aiFile>
    <small role=status id=aiStatus></small><button class=primary>送信</button></div>
  </form></section>`)
 const panel=$('aiPanel'),select=$('aiModel'),thread=$('aiThread'),form=$('aiSend'),input=$('aiPrompt'),status=$('aiStatus'),preview=$('aiPreview'),photo=$('aiFile'),attach=$('aiAttach'),clear=$('aiClear')
 const compact=$('aiCompact')
 compact.onclick=()=>compact.setAttribute('aria-expanded',compact.getAttribute('aria-expanded')!=='true')
 const model=()=>cfg.models.find(m=>m.id===select.value)
 const updateBudget=async()=>{
  if(!box.open||!panel.isConnected)return
  try{
   const fresh=await api('aiInfo')
   if(box.open&&panel.isConnected)aiBudgetUpdate(fresh)
  }catch{}
 }
 const midnight=setTimeout(updateBudget,86400000-(Date.now()+9*3600000)%86400000+1000)
 window.addEventListener('online',updateBudget)
 let turns=[],image='',current=select.value
 aiBudgetUpdate(cfg)
 function removePhoto(){image='';preview.hidden=true;preview.querySelector('img').removeAttribute('src');photo.value=''}
 function reset(){
  removePhoto();turns=[];input.value='';status.textContent=''
  const m=model()
  const picture=!!m.generate
  for(const option of select.options)option.hidden=!!cfg.models.find(item=>item.id===option.value).generate!==picture
  $('aiTalk')?.setAttribute('aria-pressed',!picture)
  $('aiDraw')?.setAttribute('aria-pressed',picture)
  const meter=$('aiMeter')
  compact.textContent=m.provider+' / '+m.label
  meter.dataset.provider=m.provider
  meter.dataset.mode=picture?'image':'chat'
  aiBudgetUpdate({rev:cfg.rev,budget:meter.latest})
  input.maxLength=picture?1000:4000
  input.placeholder=picture?'作成したい画像の内容、雰囲気、配色を入力':'質問を入力（Ctrl＋Enterで送信）'
  form.querySelector('.primary').textContent=picture?'1枚生成':'送信'
  attach.hidden=!cfg.images||!m.vision
  photo.disabled=attach.hidden
  $('aiCapability').textContent=m.provider+' ・ '+aiCapability(m,cfg.images)+(picture?'':m.context?' ｜ モデル上限 '+aiNumber(m.context)+' トークン':' ｜ 上限はサーバー設定によります')
  $('aiNotice').textContent=picture?'今回の指示だけをCloudflareに送信します。閉じる前に画像を保存してください。':m.provider+' に直近6往復のテキスト、質問、今回の添付だけを送信します。機密情報は入力しないでください。'
  thread.innerHTML=picture?'<div class=aiWelcome><strong>どんな画像を作りますか？</strong><p>イメージを文章で伝えると、1回につき1枚生成します。</p></div>':'<div class=aiWelcome><strong>何をお手伝いしましょうか？</strong><p>この会話は自分だけに表示されます。閉じると消えます。</p><small>残り枠は組織が設定した本日の利用枠です。提供元の契約残高とは異なります。</small></div>'
  const ideas=picture?['オフィスのドット絵','新製品のポスター','資料の背景']:['文章を整える','アイデアを出す','会議メモを要約']
  const prompts=picture?['朝日が差す観葉植物のあるオフィスを精細なドット絵で描いてください。','新製品のポスターを作成。商品は','青と白を基調に、会議資料の背景に使える控えめな抽象画。文字なし。']:['以下の文章を丁寧で簡潔なビジネス文に整えてください。\n','次のテーマで、すぐ試せるアイデアを5つ提案してください。\n','以下の会議メモから決定事項、担当者、次の作業を整理してください。\n']
  ideas.forEach((label,i)=>{
   const button=document.createElement('button')
   button.textContent=label
   button.onclick=()=>{input.value=prompts[i]+input.value;input.focus()}
   thread.firstChild.append(button)
  })
 }
 reset()
 for(const btn of [$('aiTalk'),$('aiDraw')])if(btn)btn.onclick=()=>{
  if(btn.getAttribute('aria-pressed')==='true')return
  select.value=cfg.models.find(m=>!!m.generate===(btn.id==='aiDraw')).id
  select.onchange()
 }
 clear.onclick=()=>{if(!turns.length&&!image&&!input.value||confirm('現在の会話を消去しますか？'))reset()}
 select.onchange=()=>{
  if((turns.length||image||input.value)&&!confirm('AIを変更すると現在の会話を消去します。変更しますか？')){select.value=current;return}
  current=select.value;reset()
 }
 preview.querySelector('button').onclick=removePhoto
 attach.onclick=()=>photo.click()
 function busy(state){
  for(const el of [select,clear,...form.elements,...panel.querySelectorAll('.aiModes button')])el.disabled=state
 }
 photo.onchange=async()=>{
  const file=photo.files[0]
  if(!file||attach.hidden)return
  busy(true);removePhoto()
  try{image=await aiPhoto(file);preview.querySelector('img').src=image;preview.hidden=false;status.textContent=''}
  catch(e){status.textContent=e.message}
  finally{busy(false)}
 }
 function bubble(who,text,mine){
  const el=document.createElement('article'),label=document.createElement('b'),content=document.createElement('div')
  if(mine)el.className='aiMine'
  label.textContent=who;content.textContent=text
  el.append(label,content);thread.append(el)
  thread.scrollTop=thread.scrollHeight
  return el
 }
 input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  const q=input.value.trim()
  if(!q||input.disabled)return
  busy(true)
  if(!turns.length)thread.replaceChildren()
  const mine=bubble('自分',q,true)
  if(image)mine.append(preview.querySelector('img').cloneNode())
  status.textContent=model().generate?'画像を生成中…':'回答を作成中…'
  const history=turns.slice(-12)
  while(history.length&&new TextEncoder().encode(history.join('')+q).length>31000)history.splice(0,2)
  try{
   const r=await api('aiAsk',{rev:cfg.rev,model:current,turns:model().generate?[q]:[...history,q],image:image.split(',')[1]})
   if(!box.open||!panel.isConnected)return
   if(r.image){
    turns=[q];input.value=''
    const el=bubble(model().label,'',false),pic=new Image(),link=document.createElement('a')
    pic.alt=q;pic.className='aiOutput'
    pic.onload=()=>thread.scrollTop=el.offsetTop-thread.offsetTop
    pic.src='data:image/jpeg;base64,'+r.image
    link.href=pic.src;link.download='office-'+Date.now()+'.jpg';link.textContent='↓ 画像を保存'
    el.append(pic,link)
    status.textContent='1枚生成しました'
    aiBudgetUpdate({rev:cfg.rev,budget:r.budget});return
   }
   turns=[...history,q,r.answer];input.value='';removePhoto()
   bubble(model().label,r.answer,false)
   status.textContent='今回 '+(r.estimated?'概算 ':'')+aiNumber(r.used)+' トークン'
   aiBudgetUpdate({rev:cfg.rev,budget:r.budget})
  }catch(err){
   mine.remove();status.textContent=err.message
   if(panel.isConnected&&box.open)try{aiBudgetUpdate(await api('aiInfo'))}catch{}
  }finally{busy(false)}
 }
 box.addEventListener('close',()=>{clearTimeout(midnight);window.removeEventListener('online',updateBudget);turns=[];removePhoto();panel.replaceChildren()},{once:true})
}
