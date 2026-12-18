async function mailPanel(message=''){
 const s=await api('mailSettings')
 const options=['付箋','伝言','個別チャット・返信','グループチャット']
 const status=!s.enabled?'通知はオフです。'+(s.ready?'':'配信元は未設定のため、現在は設定の保存のみ可能です。'):!s.ready?'配信元が未設定です。宛先の保存のみ可能です。配信元の設定後に確認コードを送ってください。':
   s.verified?'通知中 ・ '+esc(s.address):s.pending?'確認コードを入力するまで通知は届きません。':'通知はオフです。確認コードで宛先を確認してください。'
 const button=s.verified||!s.ready?'設定を保存':s.pending?'確認コードを再送':'確認コードを送る'
 modal('メール通知',`<section class=ops id=mailPanel>
  <div class=quote role=status>${message?esc(message)+'<br>':''}${status}</div>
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
