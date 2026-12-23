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
  const admin=!!meter.closest('#aiSettings'),show=k=>admin||budget.display?.[k]!==false
  const held=pool.held||{org:0,mine:0,count:0,myCount:0}
  const org=pool.org-held.org,mine=pool.mine-held.mine,estimate=pool.estimate-held.org
  const q=pool.requests,date=q?.date||budget.date
  let low=1,html=''
  function line(label,used,limit){
   if(!limit)return '<div>'+label+' '+aiNumber(used)+'回 ・ 制限なし</div>'
   low=Math.min(low,1-used/limit)
   const left=Math.max(0,limit-used)
   return '<div><span>'+label+' 残り</span><strong>'+aiNumber(left)+'</strong> / '+aiNumber(limit)+
    '<progress value="'+left+'" max="'+limit+'" aria-label="'+label+'の残り"></progress></div>'
  }
  function group(title,first,second){
   if(!first&&!second)return
   html+='<small>'+title+'</small><section class="aiQuotaRow">'+first+second+'</section>'
  }
  if(picture){
   if(show('pictures'))group('画像生成 ・ 枚／日',line('組織共通',org,pool.daily),line('自分',mine,pool.personal))
  }else{
   group('トークン／日'+(estimate&&show('orgTokens')?' ・ 組織の概算分 '+aiNumber(estimate):''),
    show('orgTokens')?line('組織共通',org,pool.daily):'',show('myTokens')?line('自分',mine,pool.personal):'')
   if(q)group('質問回数／日'+(q.plan==='free'&&!q.rpd&&show('orgRequests')?'（組織は暫定）':''),
    show('orgRequests')?line('組織の回数',q.org-held.count,q.cap):'',
    show('myRequests')?line('自分の回数',q.mine-held.myCount,q.perUser):'')
  }
  if(html){
   const plan=q?(q.plan==='free'?'無料設定 ・ ':'カスタム ・ '):''
   html+='<small>'+esc(provider)+' ・ '+plan+esc(date)+(q?'（米国太平洋時間0時更新）':'（日本時間0時更新）')+'</small>'
   if(held.count)html+='<small>回答を処理中です。終了後に残量を更新します。</small>'
   if(!picture&&budget.legacy?.org)html+='<small>本日限り切替前の共通使用分を含みます</small>'
   if(low<=0.200001)html+='<small class=aiQuotaAlert>'+(low<=0?'本日の上限に達しました。':'残り20％以下の枠があります。')+
    (q&&low<=0&&[...($('aiModel')?.options||[])].some(o=>o.value.startsWith('@cf/')&&!o.hidden)?'モデル選択からCloudflareに切り替えられます。':'')+'</small>'
  }
  meter.innerHTML=html
  meter.hidden=!html
 }
}
function geminiFields(q){
 return `<div class=geminiPlan>
 <label>Gemini の利用設定<select id=gemPlan><option value=free ${q.plan==='free'?'selected':''}>無料（標準）</option><option value=custom ${q.plan==='custom'?'selected':''}>有料・カスタム</option></select></label>
 <small>ドットオフィス内の制限です。Googleの契約や課金設定は変わりません。</small>
 <div class=aiPair><label><span id=gemLabel></span><input type=number min=1 max=100000000 id=gemRpd value="${q.rpd||''}"></label>
 <label>1人の質問数／日<input type=number id=gemPersonal min=1 max=100000000 value="${q.perUser||''}"></label></div>
 <small id=gemHelp></small>
 <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer">AI StudioでRPDを確認 ↗</a>
 <button id=gemDefault type=button>無料の推奨値を適用</button>
 </div><strong>トークン数／日</strong>`
}
async function aiSettings(){
 const cfg=await api('aiInfo',{admin:true})
 const providers=[...new Set(cfg.catalog.map(m=>m.provider))]
 const hasKey=p=>cfg.environment.includes(p)||cfg.keys.includes(p)
 const badge=p=>['Ollama','Cloudflare'].includes(p)?'追加キー不要':hasKey(p)?'キー登録済み':'APIキーが必要'
 const active=p=>cfg.catalog.some(m=>m.provider===p&&cfg.models.includes(m.id))
 const external=providers.filter(p=>!['Ollama','Cloudflare'].includes(p))
 const keyField=name=>`<div><label>${name} APIキー <small>${cfg.environment.includes(name)?'環境変数で登録済み':cfg.keys.includes(name)?'登録済み':'未登録'}</small>
  <input type=password autocomplete=new-password data-key-provider="${name}" maxlength=512 ${cfg.environment.includes(name)?'disabled':''} placeholder="${hasKey(name)?'空欄なら変更なし':'APIキーを貼り付け'}"></label>
  ${cfg.keys.includes(name)?'<label><input type=checkbox data-remove="'+name+'"> 登録を削除</label>':''}</div>`
 modal('生成AIチャット設定',`<form id=aiSettings>
  <label class=aiToggle><input type=checkbox id=aiEnabled ${cfg.enabled?'checked':''}> 組織でAIチャットを使う</label>
  <p>OFFにするとメニューを非表示にし、新規の送信を停止します。送信済みの処理は取り消せません。</p>
  <h3>APIキーの登録・変更</h3>
  <div class=aiJumps>${external.map(p=>'<button type=button data-jump="'+p+'">'+p+' '+(hasKey(p)?'✓':'＋')+'</button>').join('')}</div>
  <small>提供元を押すとキー入力欄に移動します。利用するモデルを選び、最後に「設定を保存」を押してください。</small>
  <h3>チャットに表示する残り枠</h3>
  <div class=aiDisplay>${Object.entries({orgTokens:'組織のトークン',myTokens:'個人のトークン',orgRequests:'組織の質問回数',myRequests:'個人の質問回数',pictures:'画像生成の枚数'}).map(([k,label])=>
    '<label><input type=checkbox data-ai-show="'+k+'" '+(cfg.budget.display[k]?'checked':'')+'>'+label+'</label>').join('')}</div>
  <small>非表示でも上限は有効です。管理画面にはすべて表示します。質問回数はGemini 3.1と3.5で共通です。</small>
  <h3>許可するAI</h3>
  ${cfg.catalog.some(m=>m.provider==='Cloudflare')?'<button type=button id=aiQuick>Workers AI の会話モデルを選択</button>':''}
  <small>${cfg.catalog.some(m=>m.provider==='Cloudflare')?'Workers AI 接続済み。Cloudflare のモデルはキー不要です。無料枠を超えた場合の扱いは契約プランによります。':cfg.catalog.some(m=>m.provider==='Ollama')?'Ollama 設定済み。サーバーで指定したモデルはキー不要です。':'利用する提供元のキーを下で登録できます。'}</small>
  ${cfg.catalog.map(m=>'<label class=aiChoice><input type=checkbox data-model="'+m.id+'" '+(cfg.models.includes(m.id)?'checked':'')+'><span>'+esc(m.label)+' <b class=aiKeyBadge>'+badge(m.provider)+'</b><small>'+m.provider+' ・ '+aiCapability(m,true)+'</small></span></label>').join('')}
  <label>最初に使うモデル<select id=aiDefault></select></label>
  <small>初回と、前回使用したモデルが利用できなくなった場合に適用します。自動では許可された先頭の会話モデルを優先します。</small>
  <label><input type=checkbox id=aiImages ${cfg.images?'checked':''}> 対応モデルで画像の送信を許可</label>
  <h3>提供元別のAPIキーと1日枠（トークン）</h3>
  <small>組織のAPIキーを登録します。登録後にキーの再表示はできません。各社のAPI利用料が発生する場合があります。</small>
  <br>
  <small>ドットオフィス内の上限です。同じ提供元の会話モデルで入力と出力を合算し、Googleは米国太平洋時間0時、他は日本時間0時に更新します。提供元の請求上限は別途設定してください。</small>
  ${providers.map(p=>{
    const pool=cfg.budget.pools[p]
    return `<details data-pool="${p}" ${p==='Cloudflare'||active(p)||hasKey(p)?'open':''}>
    <summary>${p==='Cloudflare'?'Cloudflare Workers AI（標準）':p} ・ ${badge(p)}</summary>
    ${external.includes(p)?keyField(p):''}
    ${p==='Google'?geminiFields(pool.requests):''}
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
  refreshDefault()

 }
 const settingsForm=$('aiSettings')
 const preferred=$('aiDefault')
 function refreshDefault(id=preferred.value){
  const allowed=new Set([...settingsForm.querySelectorAll('[data-model]:checked')].map(el=>el.dataset.model))
  preferred.replaceChildren(new Option('自動',''))
  for(const m of cfg.catalog)if(allowed.has(m.id))preferred.add(new Option(m.provider+' / '+m.label,m.id))
  preferred.value=allowed.has(id)?id:''
 }
 refreshDefault(cfg.defaultModel)
 settingsForm.addEventListener('change',e=>{if(e.target.matches('[data-model]'))refreshDefault()})
 const gem=$('gemPlan'),rpd=$('gemRpd'),per=$('gemPersonal')
 const google=gem.closest('details')
 const plans={}
 let selected=gem.value
 function showPlan(){
  const free=gem.value==='free'
  per.required=free
  $('gemDefault').hidden=!free
  $('gemLabel').textContent=free?'Google の上限（RPD）':'組織の質問数／日'
  rpd.placeholder=free?'未入力は暫定20回':'空欄は制限なし'
  per.placeholder=free?'20':'空欄は制限なし'
  $('gemHelp').textContent=free?
   (rpd.value?'組織は上限の90％（切り捨て、最低1回）で1日'+aiNumber(Math.max(1,Math.floor(+rpd.value*9/10)))+'回まで。':'RPD未入力の間は組織全体で暫定20回／日です。')+
   '無料の推奨値は1人20回、組織100万・1人10万トークンです。':'組織・個人それぞれの上限を指定します。回数を空欄にするとその制限を外します。'
 }
 rpd.oninput=showPlan
 gem.onchange=()=>{
  plans[selected]=[rpd.value,per.value]
  selected=gem.value
  ;[rpd.value,per.value]=plans[selected]||(selected==='free'?['','20']:['',''])
  showPlan()
 }
 $('gemDefault').onclick=()=>{
  google.querySelector('[name=daily]').value=1000000
  google.querySelector('[name=personal]').value=100000
  per.value=20
  showPlan()
 }
 showPlan()
 function showKey(p){
  const field=settingsForm.querySelector('[data-key-provider="'+p+'"]')
  field.closest('details').open=true
  field.closest('details').scrollIntoView({block:'center'})
  if(!field.disabled)field.focus({preventScroll:true})
 }
 for(const btn of settingsForm.querySelectorAll('[data-jump]'))btn.onclick=()=>showKey(btn.dataset.jump)
 settingsForm.addEventListener('invalid',e=>{
  const details=e.target.closest('details')
  if(details)details.open=true
 },true)
 box.addEventListener('close',()=>settingsForm.querySelectorAll('input[type=password]').forEach(el=>el.value=''),{once:true})
 $('aiSettings').onsubmit=e=>{
  e.preventDefault()
  const form=e.currentTarget
  const values=(selector,attr)=>[...form.querySelectorAll(selector)].map(el=>el.dataset[attr])
  const b={rev:cfg.rev,defaultModel:preferred.value,display:Object.fromEntries([...form.querySelectorAll('[data-ai-show]')].map(el=>[el.dataset.aiShow,el.checked])),gemini:{plan:gem.value,rpd:+rpd.value,perUser:+per.value},picDaily:Number($('aiPicDaily')?.value??20),picPersonal:Number($('aiPicPersonal')?.value??3),enabled:$('aiEnabled').checked,images:$('aiImages').checked,limits:Object.fromEntries([...form.querySelectorAll('[data-pool]')].map(el=>[el.dataset.pool,{daily:+el.querySelector('[name=daily]').value,personal:+el.querySelector('[name=personal]').value}])),
   models:values('[data-model]:checked','model'),remove:values('[data-remove]:checked','remove'),
   keys:Object.fromEntries([...form.querySelectorAll('[data-key-provider]')].map(el=>[el.dataset.keyProvider,el.value.trim()]))}
  const missing=external.find(p=>!cfg.environment.includes(p)&&(!cfg.keys.includes(p)||b.remove.includes(p))&&!b.keys[p]&&cfg.catalog.some(m=>m.provider===p&&b.models.includes(m.id)))
  if(b.enabled&&missing){showKey(missing);toast(missing+' のAPIキーを入力してください');return}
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
  <div class=aiTools><button id=aiHistory>履歴</button><button id=aiClear>＋ 新規</button><button id=aiExport disabled>↓ .md</button><label><input type=checkbox id=aiTemp>一時チャット</label></div>
  <aside id=aiArchive hidden><div class=aiHeader><button>‹ 戻る</button><input type=search placeholder="会話名・本文で検索" aria-label="履歴を検索" maxlength=80></div><section></section></aside>
  <button id=aiCompact aria-expanded=false aria-controls=aiOptions></button>
  <div id=aiOptions>
  ${hasPictures&&hasChat?'<div class=aiModes><button id=aiTalk>チャット</button><button id=aiDraw>画像を作成</button></div>':''}
  <div class=aiHeader><select id=aiModel aria-label="利用するAI">${cfg.models.map(m=>'<option value="'+m.id+'" '+(m.id===cfg.choice?'selected':'')+'>'+esc(m.provider+' / '+m.label)+'</option>').join('')}</select>
  </div>
  <div id=aiCapability></div><div id=aiMeter class=aiProviderMeter data-rev="${cfg.rev}"></div>
  </div><div id=aiThread role=log></div>
  <small id=aiNotice></small>
  <form id=aiSend><div id=aiPreview hidden><img alt="送信予定の画像"><button type=button>画像を外す</button></div>
   <textarea rows=1 maxlength=4000 id=aiPrompt required aria-label="質問" placeholder="質問を入力（Ctrl＋Enterで送信）"></textarea>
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
 let midnight
 function scheduleReset(){
  const now=Date.now()
  const hours=[7,8,15] // Pacific midnight in daylight/standard time, then JST midnight (UTC)
  const delay=Math.min(...hours.map(h=>(h*3600000-now%86400000+86400000)%86400000))
  midnight=setTimeout(()=>{if(box.open&&panel.isConnected){updateBudget();scheduleReset()}},delay+1000)
 }
 scheduleReset()
 window.addEventListener('online',updateBudget)
 const md=aiMarkdown(),temp=$('aiTemp'),download=$('aiExport'),archive=$('aiHistory')
 let turns=[],image='',current=select.value,saved=null,readOnly=false,answerLabel=''
 const discard=()=>!(image||input.value||(turns.length&&!saved))||confirm('未保存の内容を破棄しますか？')
 download.onclick=()=>aiDownload(turns,answerLabel)
 function tools(){
  download.disabled=!turns.length||(!readOnly&&!!model().generate)
  temp.disabled=!!turns.length||!!model().generate
  temp.parentElement.hidden=!!model().generate&&!readOnly
 }
 temp.onchange=()=>{if(discard())reset();else temp.checked=!temp.checked}
 aiBudgetUpdate(cfg)
 function removePhoto(){image='';preview.hidden=true;preview.querySelector('img').removeAttribute('src');photo.value=''}
 function reset(){
  removePhoto();turns=[];input.value='';status.textContent=''
  saved=null;readOnly=false;form.hidden=false;input.style.height=''
  const m=model()
  answerLabel=m.label;tools()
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
  if(m.provider==='Google'&&meter.latest.pools.Google.requests.plan==='free')
   $('aiNotice').textContent='Gemini 無料設定 ・ 入力内容が製品改善に使われる場合があります。機密情報は入力しないでください。'
  thread.innerHTML=picture?'<div class=aiWelcome><strong>どんな画像を作りますか？</strong><p>イメージを文章で伝えると、1回につき1枚生成します。</p></div>':'<div class=aiWelcome><strong>何をお手伝いしましょうか？</strong><p>'+(temp.checked?'一時チャットです。履歴には保存されません。':'自分専用の履歴に文章を自動保存します。画像は保存しません。')+'</p><small>残り枠は組織が設定した本日の利用枠です。提供元の契約残高とは異なります。</small></div>'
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
 clear.onclick=()=>{if(discard()){temp.checked=false;reset()}}
 aiArchive(panel,cfg,(data,m)=>{
  if(!discard())return false
  if(m)current=select.value=m.id
  temp.checked=false;reset()
  saved={id:data.id,version:data.version};turns=data.turns
  readOnly=!m;answerLabel=m?.label||data.model
  if(readOnly){
   form.hidden=true
   compact.textContent='閲覧のみ'
   $('aiNotice').textContent='現在利用できないモデルです。新規から別の会話を開始できます。'
  }
  thread.replaceChildren()
  turns.forEach((text,i)=>bubble(i%2?answerLabel:'自分',text,i%2===0,false))
  thread.scrollTop=thread.scrollHeight
  tools()
  return true
 },id=>{if(saved?.id===id)reset()})
 select.onchange=()=>{
  if(!discard()){select.value=current;return}
  current=select.value;reset()
 }
 preview.querySelector('button').onclick=removePhoto
 attach.onclick=()=>photo.click()
 function busy(state){
  for(const el of [select,clear,archive,temp,...form.elements,...panel.querySelectorAll('.aiModes button')])el.disabled=state
  if(!state&&panel.isConnected){
   tools()
   input.dispatchEvent(new Event('input'))
  }
 }
 photo.onchange=async()=>{
  const file=photo.files[0]
  if(!file||attach.hidden)return
  busy(true);removePhoto()
  try{image=await aiPhoto(file);preview.querySelector('img').src=image;preview.hidden=false;status.textContent=''}
  catch(e){status.textContent=e.message}
  finally{busy(false)}
 }
 function bubble(who,text,mine,scroll=true){
  const el=document.createElement('article'),label=document.createElement('b'),content=document.createElement('div')
  if(mine)el.className='aiMine'
  label.textContent=who
  if(mine)content.textContent=text
  else if(text)aiRenderAnswer(md,content,text)
  el.append(label,content)
  if(text){
   const actions=document.createElement('div')
   actions.className='aiActions'
   actions.append(aiCopy('コピー',()=>mine?text:aiPlain(content)))
   if(!mine)actions.append(aiCopy('Markdownをコピー',()=>text))
   else actions.append(aiAction('再利用',()=>{if(!input.disabled&&!readOnly&&(!input.value||confirm('入力欄を置き換えますか？'))){input.value=text;input.focus()}}))
   el.append(actions)
  }
  thread.append(el)
  if(scroll)thread.scrollTop=thread.scrollHeight
  return el
 }
 input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  const q=input.value.trim()
  if(!q||input.disabled||readOnly)return
  busy(true)
  if(!turns.length)thread.replaceChildren()
  const mine=bubble('自分',q,true)
  if(image)mine.append(preview.querySelector('img').cloneNode())
  status.textContent=model().generate?'画像を生成中…':'回答を作成中…'
  const history=turns.slice(-12)
  while(history.length&&new TextEncoder().encode(history.join('')+q).length>31000)history.splice(0,2)
  try{
   const r=await api('aiAsk',{rev:cfg.rev,model:current,save:!temp.checked&&!model().generate,threadId:saved?.id,version:saved?.version,turns:model().generate?[q]:[...history,q],image:image.split(',')[1]})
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
   saved=r.saved
   turns.push(q,r.answer);input.value='';removePhoto()
   bubble(model().label,r.answer,false)
   if(!saved&&!temp.checked){
    temp.checked=true
    $('aiNotice').textContent='保存できませんでした。必要な内容を .md で保存してください。以降は一時チャットになります。'
   }
   status.textContent=(saved?'保存済み ・ ':'')+'今回 '+(r.estimated?'概算 ':'')+aiNumber(r.used)+' トークン'
   aiBudgetUpdate({rev:cfg.rev,budget:r.budget})
  }catch(err){
   mine.remove();status.textContent=err.message
   if(!turns.length){
    const notice=document.createElement('div')
    notice.className='aiWelcome'
    notice.textContent='送信できませんでした。入力内容はそのまま残っています。'
    thread.replaceChildren(notice)
   }
   if(/枠が不足|質問回数に達し/.test(err.message))compact.setAttribute('aria-expanded','true')
   if(panel.isConnected&&box.open)try{aiBudgetUpdate(await api('aiInfo'))}catch{}
  }finally{busy(false)}
 }
 box.addEventListener('close',()=>{clearTimeout(midnight);window.removeEventListener('online',updateBudget);turns=[];removePhoto();panel.replaceChildren()},{once:true})
}
