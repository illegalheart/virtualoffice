// Login identities are independent of contacts, presence and chat permissions.
const loginLabels={google:'Google Workspace',gmail:'Google 個人',microsoft:'Microsoft',personal:'Microsoft 個人',github:'GitHub',line:'LINE',works:'LINE WORKS'}
async function beginSignin(provider,confirm){
 try{
  const result=await api('oauth',{provider,signin:true,confirm,admin:adminPage})
  location.assign(result.url)
 }catch(e){if($('err')&&document.body.classList.contains('locked'))$('err').textContent=e.message;else alert(e.message)}
}
function mountSignins(reg){
 if(config.first)return
 const form=$('auth'),j=reg&&config.join
 if(!reg)config.join=null
 if(j){
  $('email').value=j.email
  $('nameInput').value=j.name
  const google=['google','gmail'].includes(j.provider)
  const panel=document.createElement('section')
  panel.innerHTML=`<div class=quote>${esc(loginLabels[j.provider])} で認証しました。10分以内に手続きしてください。</div>
   <button type=button class=wide id=staffSwitch>社員用の初期コードで連携する</button>
   <form id=staffLink style="display:none">
    <small>管理者が登録した社員情報と今回のログインを紐付けます。氏名・部署・席はそのままです。</small>
    <label>登録メールアドレス<input type=email required autocomplete=username maxlength=160 ${google?'readonly':''}></label>
    <label>社員用の初期コード<input required maxlength=80 autocomplete=one-time-code></label>
    <label>予備のパスワード<input type=password autocomplete=new-password required minlength=10 maxlength=150 placeholder="10文字以上"></label>
    <p role=alert style="color:#ad263d"></p>
    <button class="primary wide">連携して入室</button>
   </form><small>すでにパスワードを設定済みの方は、ログイン後に「自分の設定」から追加してください。</small>`
  form.before(panel)
  const link=$('staffLink'),toggle=$('staffSwitch'),title=form.closest('article').querySelector('h2')
  const [email,code,password]=link.querySelectorAll('input')
  email.value=j.email
  toggle.onclick=()=>{
   const activate=link.style.display==='none'
   form.style.display=activate?'none':''
   link.style.display=activate?'':'none'
   title.textContent=activate?'登録済みの社員として参加':'招待で参加'
   toggle.textContent=activate?'通常の招待コードで参加する':'社員用の初期コードで連携する'
   if(activate)(google?code:email).focus()
  }
  link.onsubmit=async e=>{
   e.preventDefault()
   const button=link.querySelector('button')
   button.disabled=true
   try{
    await api('activateStaff',{email:email.value,code:code.value,password:password.value})
    location.replace('/')
   }catch(err){link.querySelector('[role=alert]').textContent=err.message;button.disabled=false}
  }
  return
 }
 const panel=document.createElement('div')
 for(const [p,n] of Object.entries(loginLabels)){
  if(!config.signin.includes(p))continue
  const btn=document.createElement('button')
  btn.className='wide'
  btn.type='button'
  btn.textContent=n+(reg?' で参加':' でログイン')
  btn.onclick=()=>beginSignin(p)
  panel.append(btn)
 }
 if(panel.childElementCount){
  panel.insertAdjacentHTML('beforeend','<small>'+(reg?'認証後に招待コードが必要です。':'社員用の初期コードがある方は外部ログイン後に「社員用の初期コードで連携する」を選択してください。')+'</small>')
  form.before(panel)
 }
}
async function signinPanel(manage=false,target=uid){
 const r=await api('loginOptions',{target})
 const staff=manage?data.people.filter(x=>!x.deleted&&(x.id===uid||config.role==='master'||x.role==='member')):[]
 const choices=Object.keys(loginLabels).filter(p=>r.linked.includes(p)||(!manage&&r.active.includes(p)))
 modal(manage?'外部ログイン管理':'ログイン方法',`
 <p>チャットや在席同期の設定には影響しません。変更には操作する本人のパスワードが必要です。</p>
 <label>現在のパスワード<input id=loginProof type=password autocomplete=current-password></label>
 ${manage?'<label>対象の社員<select id=loginPerson>'+staff.map(x=>'<option value="'+x.id+'" '+(x.id===target?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>':''}
 <div id=loginActions></div>
 ${!choices.length?'<p>利用できるログイン方法はありません。</p>':''}
 ${manage&&r.policy?`<h3>全社員のログイン方法</h3>
 ${config.enabled.map(p=>'<label class=consent><input type=checkbox name=allowLogin value="'+p+'" '+(r.active.includes(p)?'checked':'')+'>'+loginLabels[p]+'</label>').join('')}
 <small>未設定のサービスは認証アプリの登録後に表示されます。パスワードでは引き続きログインできます。</small>
 <label>新規招待の会社ドメイン（空欄で制限なし）<input id=joinDomain placeholder="example.com" value="${esc(r.policy.domain)}"></label>
 <p>指定すると、招待コードでの新規参加には、そのドメインの確認済みGoogleメールが必須です。パスワードのみの新規参加も停止します。</p>
 <button id=saveSignins class="primary wide">全社員の設定を保存</button>`:''}`)
 if(manage)$('loginPerson').onchange=e=>opRun(()=>signinPanel(true,+e.target.value))
 for(const p of choices){
  const button=document.createElement('button'),linked=r.linked.includes(p)
  button.className='wide'
  button.textContent=loginLabels[p]+(linked?'　登録済み ・ 解除':' を追加')
  button.onclick=()=>opRun(async()=>{
   if(!linked)return beginSignin(p,$('loginProof').value)
   if(!confirm(loginLabels[p]+' のログインを解除しますか？ ログイン済みの端末は端末管理からログアウトできます。'))return
   await api('loginDetach',{target,provider:p,confirm:$('loginProof').value})
   await signinPanel(manage,target)
  })
  $('loginActions').append(button)
 }
 if($('saveSignins'))$('saveSignins').onclick=()=>opRun(async()=>{
  const off=Array.from(document.querySelectorAll('#box input[name=allowLogin]:not(:checked)'),x=>x.value)
  await api('loginPolicy',{off,domain:$('joinDomain').value.trim(),confirm:$('loginProof').value})
  await signinPanel(true,target)
  toast('ログイン設定を保存しました')
 })
}
