// Use a disposable database and two real clients, never the deployment credentials.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {poll,formatMessage} from './mail-agent.mjs'
import {DatabaseSync} from 'node:sqlite'
import WebSocket from 'ws'
const folder=mkdtempSync(join(tmpdir(),'office-test-'))
const port=process.env.TEST_PORT||'15361',origin='http://127.0.0.1:'+port
const password=randomBytes(24).toString('hex'),setup=randomBytes(24).toString('hex')
let proc,gate
async function start(){
  proc=spawn(process.execPath,['server.cjs'],{cwd:import.meta.dirname,stdio:['ignore','pipe','inherit'],
    env:{SystemRoot:process.env.SystemRoot||'',PORT:port,OFFICE_OLLAMA_MODEL:'local-test',OFFICE_GEMINI_API_KEY:'test-environment-key',DATA_DIR:folder,PUBLIC_ORIGIN:origin,OFFICE_SETUP_CODE:setup,OFFICE_GATE_PASSWORD:password}})
  const result=await Promise.race([once(proc.stdout,'data'),once(proc,'exit')])
  assert.match(String(result[0]),/Office listening/)
}
async function stop(){
  if(proc&&proc.exitCode===null&&!proc.signalCode){
    const done=once(proc,'exit')
    proc.kill()
    await done
  }
}
const api=(op,params={},session='')=>fetch(origin+'/api',{method:'POST',headers:{origin,cookie:[gate,session].filter(Boolean).join('; '),'content-type':'application/json'},body:JSON.stringify({op,...params})})
const json=async(...args)=>{
  const r=await api(...args)
  assert.equal(r.status,200,args[0])
  return r.json()
}
async function register(name,code){
  const r=await api('register',{email:name+'@example.org',password,name,code})
  assert.equal(r.status,200)
  return r.headers.get('set-cookie').split(';')[0]
}
async function connect(session){
  const socket=new WebSocket(origin.replace('http:','ws:')+'/ws?compact=1',{origin,headers:{cookie:gate+'; '+session},handshakeTimeout:5000})
  await once(socket,'open')
  return socket
}
try{
  await start()
  assert.equal((await api('init')).status,401)
  const r=await fetch(origin+'/gate',{method:'POST',body:new URLSearchParams({password}),redirect:'manual'})
  assert.equal(r.status,303)
  gate=r.headers.get('set-cookie').split(';')[0]
  const assets=['0','1','2','shared-cafeteria','shared-rooftop','shared-server','office-wide-2','office-wide-3',
    ...Array.from({length:13},(_,i)=>'office-standard-'+(i+2))]
  for(const id of assets){
    const res=await fetch(origin+'/'+id+'.png',{headers:{cookie:gate}})
    assert.equal(res.status,200,id)
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),readFileSync(new URL('../workers/art/'+id+'.png',import.meta.url)))
  }
  const app=await fetch(origin+'/app.js',{headers:{cookie:gate}})
  assert.equal(app.status,200)
  new Function(await app.text())
  const owner=await register('owner',setup)
  const member=await register('member',(await json('invite',{g:0},owner)).code)
  const ai=await json('aiInfo',{admin:true},owner)
  assert.equal(ai.enabled,false)
  assert.deepEqual(ai.environment,['Google'])
  assert(ai.catalog.some(m=>m.id==='local:local-test'))
  assert(!ai.catalog.some(m=>m.provider==='Cloudflare'))
  assert(!JSON.stringify(ai).includes('test-environment-key'))
  assert.equal((await api('aiInfo',{admin:true},member)).status,400)
  const a=await connect(owner),b=await connect(member)
  const wait=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('WebSocket broadcast timeout')),5000)
    a.on('message',raw=>{if(raw.toString().includes('hello-test')){clearTimeout(timer);resolve()}})
  })
  await json('send',{to:0,kind:'chat',text:'hello-test'},member)
  await wait
  assert.equal((await json('usage',{},owner)).runtime,'node')
  const layout={wood:3,items:[{kind:119,x:4200,y:1700,size:1}]}
  await json('saveDesktop',{rev:0,layout,shared:true},owner)
  assert.deepEqual((await json('viewDesktop',{target:0},member)).layout,layout)
  // Exercise the real HTTP pull protocol without contacting an external recipient.
  const sender='office@example.org'
  assert.equal((await api('relayInfo',{},member)).status,400)
  assert.equal((await api('relayPair',{sender,confirm:'incorrect'},owner)).status,400)
  const {secret}=await json('relayPair',{sender,confirm:password},owner)
  assert.equal(typeof secret,'string')
  assert(!JSON.stringify(await json('relayInfo',{},owner)).includes(secret))
  assert.equal((await fetch(origin+'/mail-agent',{method:'POST',body:'{}'})).status,401)
  const db=new DatabaseSync(':memory:'),agent={origin,sender,secret,db}
  await assert.rejects(poll({...agent,secret:'a'.repeat(43)},async()=>{}))
  const emails=[],stub=async(from,j)=>{assert(formatMessage(from,j).includes('To: '+j.to));emails.push(j)}
  assert.equal(await poll(agent,stub),0)
  assert.equal((await json('relayInfo',{},owner)).connected,true)
  await json('relayTest',{confirm:password},owner)
  assert.equal(await poll(agent,stub),1)
  assert.equal(emails[0].to,'owner@example.org')
  assert.equal(await poll(agent,stub),0)
  await json('mailSave',{mask:7,custom:true,address:'notify@example.org'},member)
  assert.equal(await poll(agent,stub),1)
  assert.equal(emails[1].to,'notify@example.org')
  const code=emails[1].text.match(/[0-9]{8}/)[0]
  assert.equal((await json('mailConfirm',{code},member)).verified,true)
  assert.equal((await json('relayInfo',{},owner)).sent,2)
  assert.throws(()=>formatMessage(sender,{...emails[0],to:'-bad@example.org'}))
  await json('relayRemove',{confirm:password},owner)
  await assert.rejects(poll(agent,stub))
  db.close()
  console.log('PASS Postfix agent: authentication, test recipient, confirmation, revocation (mock transport)')
  a.terminate();b.terminate()
  await stop()
  await start()
  assert.equal((await json('init',{},member)).uid,1)
  assert.deepEqual((await json('desktop',{},owner)).layout,layout)
  console.log('PASS Node HTTP, 21 backgrounds, WebSocket, desktop, SQLite restart')
}finally{
  await stop()
  rmSync(folder,{recursive:true,force:true})
}
