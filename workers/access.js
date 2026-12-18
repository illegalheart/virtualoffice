function forgot(){
 modal('パスワードの再設定',`<form class="accessForm" id="recover">
 <p>本人確認後、管理者から受け取った再設定コードを入力します。マスターの方は保管した復旧コードを使用してください。</p>
 <label>登録メールアドレス<input required type=email autocomplete=username name=email></label>
 <label>再設定・復旧コード<input required name=code autocomplete=one-time-code></label>
 <label>新しいパスワード（10文字以上）<input type=password required minlength=10 maxlength=150 name=password autocomplete=new-password></label>
 <label>新しいパスワード（確認）<input type=password required name=repeat autocomplete=new-password></label>
 <div role=alert></div><button class=primary>再設定してログインに戻る</button></form>`)
 const form=$('recover')
 form.elements.email.value=$('email')?.value||''
 form.onsubmit=async e=>{
  e.preventDefault()
  const {email,password,repeat,code}=Object.fromEntries(new FormData(form))
  const btn=form.querySelector('button')
  btn.disabled=true
  try{
   if(password!==repeat||password!==password.trim())throw Error('パスワードの一致と前後の空白を確認してください')
   await api('resetPassword',{email,password,code})
   box.close();$('email').value=email;$('pwd').value=''
   $('err').textContent='再設定しました。新しいパスワードでログインしてください。'
  }catch(err){form.querySelector('[role=alert]').textContent=err.message}
  finally{btn.disabled=false}
 }
}
const accessNames={issue:'再設定コード発行',rescue:'マスター復旧コード発行',end:'強制ログアウト',suspend:'アカウント停止',resume:'停止解除',reset:'パスワード再設定完了'}
function accessPanel(){
 const master=me().role==='master'
 const users=data.people.filter(p=>!p.deleted&&(master||p.role==='member'))
 modal('アカウント管理',`<button onclick="admin()">‹ オフィス管理</button><form class=accessForm id=accessForm>
 <label>対象者<select id=accessTarget>${users.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' ／ '+esc(groups[p.g])+' ／ 席 '+(p.seat+1)+(p.suspended?'（停止中）':'')+'</option>').join('')}</select></label>
 <label>操作<select id=accessAction></select></label>
 <div id=accessHelp class=quote></div>
 <label>操作する管理者本人のパスワード<input type=password autocomplete=current-password required name=confirm></label>
 <div role=alert></div><button class=primary>実行する</button></form>
 <h3>操作履歴（最新50件）</h3><div id=accessLog></div>`)
 const form=$('accessForm'),target=$('accessTarget'),action=$('accessAction')
 action.onchange=()=>{
  $('accessHelp').textContent=({issue:'本人確認後に発行し、安全な方法で本人にだけ伝えてください。15分間有効・1回限り。再発行で前のコードは失効します。',rescue:'ご自身専用の復旧コードです。90日間有効・1回限り。再発行で旧コードは失効します。オフラインで保管してください。',suspend:'全端末からログアウトし、解除までログインを停止します。',resume:'次回からログインできるようにします。',end:'全端末のログインと未使用の招待・再設定コードを無効にします。'})[action.value]||'操作できる社員がいません。'
 }
 target.onchange=()=>{
  const p=users.find(p=>p.id===Number(target.value))
  const actions=!p?[]:p.id===uid?['rescue']:p.suspended?['resume']:['issue','end','suspend']
  action.innerHTML=actions.map(k=>'<option value="'+k+'">'+accessNames[k]+'</option>').join('')
  form.querySelector('button').disabled=!actions.length
  action.onchange()
 }
 target.onchange()
 const log=$('accessLog')
 api('accessLog').then(rows=>{log.innerHTML=rows.map(r=>'<p>'+new Date(r.at).toLocaleString('ja-JP')+'<br>'+esc(person(r.actor)?.name)+' → '+esc(person(r.target)?.name)+'　'+esc(accessNames[r.action])+'</p>').join('')||'履歴はありません'}).catch(e=>log.textContent=e.message)
 form.onsubmit=async e=>{
  e.preventDefault()
  const id=Number(target.value),op=action.value,btn=form.querySelector('button')
  if(!confirm(person(id).name+' ／ '+accessNames[op]+'を実行しますか？'))return
  btn.disabled=true
  try{
   const result=await api('manageAccess',{target:id,action:op,confirm:form.elements.confirm.value})
   if(result.code)modal(accessNames[op],'<p>'+esc(person(id).name)+' 用・1回のみ表示</p><input class=wide readonly onclick="this.select()" value="'+esc(result.code)+'"><p>有効期限　'+new Date(result.exp).toLocaleString('ja-JP')+'</p><button class=wide onclick="accessPanel()">管理に戻る</button>')
   else{await update();accessPanel()}
  }catch(err){form.querySelector('[role=alert]').textContent=err.message}
  finally{form.elements.confirm.value='';btn.disabled=false}
 }
}
function transferButton(){
 const incoming=data.transferPending && me().role==='admin'
 return '<button id="transferButton" class="wide '+(incoming?'primary':'')+'" onclick="openTransfer()">'+(incoming?'マスター譲渡の申請を確認':data.transferPending?'マスター譲渡（承認待ち）':'マスター権限の譲渡')+'</button>'
}
async function openTransfer(){
 modal('マスター権限の譲渡','<button onclick="admin()">‹ オフィス管理</button><div id="transferPanel">読み込み中…</div>')
 const panel=$('transferPanel')
 try{
  const {pending,history,admins}=await api('transferInfo')
  if(!panel.isConnected)return
  const name=id=>esc(person(id)?.name||'削除済み')
  const date=t=>new Date(t).toLocaleString('ja-JP')
  const states={pending:'承認待ち',accepted:'譲渡完了',cancelled:'取消',declined:'辞退',expired:'期限切れ',invalid:'無効'}
  const master=me().role==='master'
  const password='<label>自分のログインパスワード<input type=password name=confirm required autocomplete=current-password maxlength=150 placeholder="共有パスワードとは異なります"></label>'
  let fields=''
  if(pending){
   fields='<div class=quote>'+name(pending.sender)+' → '+name(pending.recipient)+'<br>承認期限　'+date(pending.expires)+'</div>'
   fields+=master?'<button data-act=cancel>申請を取り消す</button>':password+'<div class=row><button data-act=decline formnovalidate>辞退する</button><button class=primary data-act=accept>承認してマスターになる</button></div>'
  }else if(master&&admins.length){
   fields='<label>譲渡先の管理者<select name=target required><option value="">管理者を選択</option>'+admins.map(a=>'<option value="'+a.id+'">'+name(a.id)+' ／ '+esc(a.email)+'</option>').join('')+'</select></label>'+password+'<button class=primary data-act=request>譲渡を申請する</button>'
  }else fields=master?'<p>譲渡できる管理者がいません。</p><button type=button onclick="permissions()">管理者の設定</button>':'<p>あなた宛ての申請はありません。</p>'
  panel.innerHTML='<p>承認期限は申請から24時間です。承認すると、申請者は管理者に、譲渡先はマスターになります。両者に関連する未使用のパスワード再設定・復旧コードは無効になります。</p><form class=accessForm>'+fields+'<div role=alert></div></form><h3>譲渡履歴（直近50件）</h3>'+history.map(h=>'<p>'+name(h.sender)+' → '+name(h.recipient)+'　<b>'+states[h.status]+'</b><br><small>申請 '+date(h.created)+(h.ended?' ／ 終了 '+date(h.ended):'')+'</small></p>').join('')+(history.length?'':'履歴はありません')
  const form=panel.querySelector('form')
  form.onsubmit=async e=>{
   e.preventDefault()
   const action=e.submitter?.dataset.act
   if(!action||form.busy)return
   if(action==='request'&&!confirm(form.elements.target.selectedOptions[0].textContent+' さんにマスター権限の譲渡を申請しますか？'))return
   if(action==='accept'&&!confirm('承認するとあなたがマスターになり、現在のマスターは管理者になります。承認しますか？'))return
   form.busy=true
   const confirmField=form.elements.namedItem('confirm')
   try{
    await api('transferMaster',{action,id:pending?.id,target:Number(form.elements.namedItem('target')?.value),confirm:confirmField?.value})
    await update()
    if(panel.isConnected&&box.open)await openTransfer()
    toast({request:'譲渡を申請しました',cancel:'申請を取り消しました',decline:'申請を辞退しました',accept:'マスター権限を引き継ぎました'}[action])
   }catch(err){form.querySelector('[role=alert]').textContent=err.message}
   finally{if(confirmField)confirmField.value='';form.busy=false}
  }
 }catch(err){panel.textContent=err.message}
}
