async function relayPanel(info=null,notice=''){
 const r=info||await api('relayInfo')
 opPage('メール配信設定',`
   ${r.external||r.paired?'':`<article><b>Gmail 配信 ・ ${r.gmail?'接続済み':r.gmailFrom?'未接続':'初期設定が必要です'}</b>
   ${r.gmail?`<p>${esc(r.gmail.from)}</p><small>Gmail 受付 ${r.gmail.sent}件 ・ 失敗 ${r.gmail.failed}件</small>`:
   r.gmailFrom?'<p>'+esc(r.gmailFrom)+'</p><small>送信元の確認とメール送信を許可してください。受信メールは読み取りません。</small>':
   '<p>送信用のGoogle OAuth設定が必要です。社内ログインと別に OAUTH_MAIL_ID、OAUTH_MAIL_SECRET、OAUTH_MAIL_FROM をサーバーに登録してください。</p><small>リダイレクトURI　'+esc(r.origin)+'/callback/office-mail</small>'}
   ${r.gmail||r.gmailFrom?'<label>マスターのパスワード<input type=password autocomplete=current-password id=gmailPass></label>':''}
   ${r.gmail?'<button id=gmailTest>自分のログイン用メールにテスト送信</button><button id=gmailStop>Gmail配信を停止して接続を解除</button>':r.gmailFrom?'<button class=primary id=gmailStart>送信用Googleアカウントを接続</button>':''}</article>`}
   ${r.gmail?'':`
   <article><b>Postfix ・ ${r.external?'外部配信が設定済み':r.connected?'接続中':r.paired?'接続待ち':'未設定'}</b>
   <p>${esc(r.from||'送信元未設定')}</p>
   <small>最終接続　${r.last?opTime(r.last):'なし'}<br>通知利用者 ${r.users}人 ・ 送信待ち ${r.pending}件<br>Postfix 受付 ${r.sent}件 ・ 引渡し失敗 ${r.failed}件</small></article>`}
   ${notice?'<div class=quote role=status>'+esc(notice)+'</div>':''}
   <small>社員の確認済み通知先を自動で使います。メール通知は初期オフです。本文や社員名は送りません。</small>
   ${r.secret?'<label>接続キー（この画面でのみ表示）'+opSecret(r.secret)+'</label><small>キーは通知先や確認メールにアクセスできるため、配信サーバーの管理者だけで保管してください。</small>':''}
   ${opBtn('状態を更新','relayPanel()')}
   ${r.external||r.gmail?'':`<details ${!r.paired||r.secret?'open':''}><summary>Postfix サーバーの接続手順</summary>
   <p>① 自社ドメインの送信元を入力し、キーを発行します。<br>② Postfix を設定した Linux で、配布版の server/mail-agent.mjs を起動します。<br>③ 接続中になったらテストメールを確認します。</p>
   <small>OFFICE_URL　${esc(r.origin)}<br>MAIL_FROM　${esc(r.from||'送信元メールアドレス')}<br>OFFICE_MAIL_KEY　発行した接続キー</small></details>
   <label>送信元メールアドレス<input type=email id=relayFrom value="${esc(r.from||'')}" placeholder="office@example.com"></label>
   <label>マスターのパスワード<input type=password autocomplete=current-password id=relayPass></label>
   <button id=relayPair>${r.paired?'接続キーを再発行':'接続キーを発行'}</button>
   ${r.connected?'<button id=relayTest class=primary>自分のログイン用メールにテスト送信</button>':''}
   ${r.paired?'<button id=relayRemove>接続を解除して配信停止</button>':''}`}`)
 for(const op of ['gmailStart','gmailTest','gmailStop']){
  const button=$(op)
  if(button)button.onclick=()=>opRun(async()=>{
   if(op==='gmailStop'&&!confirm('送信待ちと確認コードを取り消し、保存した接続情報を削除しますか？'))return
   const result=await api(op,{confirm:$('gmailPass').value})
   if(op==='gmailStart'){location.assign(result.url);return}
   if(button.isConnected&&box.open)await relayPanel(result,op==='gmailTest'?'Gmail がテストメールを受け付けました。':'接続情報を削除しました。Googleアカウント側でもアクセス権を取り消せます。')
  },button)
 }
 for(const op of ['relayPair','relayTest','relayRemove']){
  const button=$(op)
  if(button)button.onclick=()=>opRun(async()=>{
   if(r.paired&&op!=='relayTest'&&!confirm('現在の接続キーを失効させ、送信待ちの通知と確認コードを取り消しますか？'))return
   const result=await api(op,{sender:$('relayFrom').value.trim(),confirm:$('relayPass').value})
   if(button.isConnected&&box.open)await relayPanel(result,op==='relayTest'?'テストメールを送信待ちに追加しました。':'設定を更新しました。')
  },button)
 }
}

async function mailPanel(message=''){
 const s=await api('mailSettings')
 const options=['付箋','伝言','個別チャット・返信','グループチャット']
 const status=!s.enabled?'通知はオフです。'+(s.ready?'':'配信元は未設定のため、現在は設定の保存のみ可能です。'):!s.ready?'配信元が未設定です。宛先の保存のみ可能です。配信元の設定後に確認コードを送ってください。':
   s.verified?'通知中 ・ '+esc(s.address):s.pending?'確認コードを入力するまで通知は届きません。':'通知はオフです。確認コードで宛先を確認してください。'
 const button=s.verified||!s.ready?'設定を保存':s.pending?'確認コードを再送':'確認コードを送る'
 modal('メール通知',`<section class=ops id=mailPanel>
  <div class=quote role=status>${message?esc(message)+'<br>':''}${status}</div>
  ${!s.ready&&me().role==='master'?opBtn('メール配信を設定','relayPanel()'):''}
  ${s.failed?'<small class=warn>通知を配信できませんでした。送信枠と配信設定を管理者にご確認ください。</small>':''}
  ${s.pending?`<form id=mailVerify><label>確認コード（10分間有効）<input name=code inputmode=numeric autocomplete=one-time-code pattern="[0-9]{8}" maxlength=8 required placeholder="メールに届いた8桁の数字"></label>
    <button class="primary wide">確認して通知を開始</button></form>`:''}
  <label class=consent><input id=mailEnabled type=checkbox style="width:auto" ${s.enabled?'checked':''}>メール通知を利用する</label>
  <form id=mailForm class=ops>
    <label>通知先<select id=mailChoice><option value=login>ログイン用メール</option><option value=custom>別のメールアドレス</option></select></label>
    <label>メールアドレス<input id=mailAddress type=email maxlength=254 required placeholder="通知先を入力"></label>
    <fieldset style="border:1px solid #cddbf1;border-radius:12px;min-width:0"><legend>通知する種類</legend>
     ${options.map((name,i)=>`<label class=consent><input style="width:auto" type=checkbox name=kind value="${1<<i}" ${s.mask&(1<<i)?'checked':''}>${name}</label>`).join('')}
    </fieldset>
    <small>約5分ごとに新着の種類と件数をまとめてお知らせします。本文や送信者名、簡易チャットはメールに含みません。通知先を変更すると再確認が必要です。</small>
    <button class="primary wide" id=mailSubmit>${button}</button>
  </form>
  <button id=mailOff>通知を停止して宛先設定を削除</button>
  <button onclick="settings()">自分の設定へ戻る</button>
 </section>`)
 const form=$('mailForm'),field=$('mailAddress'),select=$('mailChoice'),submit=$('mailSubmit')
 const enabled=$('mailEnabled'),off=$('mailOff')
 const show=()=>{
  form.style.display=enabled.checked?'grid':'none'
  off.style.display=s.configured?'':'none'
 }
 enabled.onchange=()=>{
  if(!enabled.checked&&s.enabled){
   enabled.checked=true
   opRun(()=>save('mailPause',{}),enabled)
   return
  }
  show()
 }
 show()
 let custom=s.custom?s.address:''
 select.value=s.custom?'custom':'login'
 const update=()=>{
  field.readOnly=select.value==='login'
  field.value=field.readOnly?s.login:custom
 }
 const labelButton=()=>{submit.textContent=s.ready&&field.value.trim().toLowerCase()!==s.address?'確認コードを送る':button}
 select.onchange=()=>{update();labelButton()}
 field.oninput=()=>{custom=field.value;labelButton()}
 update()
 async function save(op,payload){
  const result=await api(op,payload)
  if(!form.isConnected||!box.open)return
  const msg=op==='mailPause'?'通知を停止しました。':op==='mailOff'?'宛先設定を削除しました。':result.pending?'確認メールを送信しました。':result.verified?'設定を更新しました。':'宛先と通知の種類を保存しました。'
  await mailPanel(msg)
 }
 form.onsubmit=e=>{
  e.preventDefault()
  const mask=new FormData(form).getAll('kind').reduce((v,n)=>v|Number(n),0)
  if(!mask)return alert('通知する種類を選択してください')
  opRun(()=>save('mailSave',{custom:!field.readOnly,address:field.value.trim(),mask}),submit)
 }
 if($('mailVerify'))$('mailVerify').onsubmit=e=>{
  e.preventDefault()
  opRun(()=>save('mailConfirm',{code:e.target.elements.code.value}),e.submitter)
 }
 $('mailOff').onclick=e=>opRun(()=>save('mailOff',{}),e.currentTarget)
}
