'use strict'
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { WebSocketServer } = require('ws')
const { gzipSync } = require('node:zlib')
const {createHash,randomBytes}=require('node:crypto')
const {PORT='5186',HOST='127.0.0.1',PUBLIC_ORIGIN='http://localhost:'+PORT}=process.env
const origin=new URL(PUBLIC_ORIGIN).origin
const local=origin==='http://localhost:'+PORT||origin==='http://127.0.0.1:'+PORT
if(origin!==PUBLIC_ORIGIN||(!local&&!origin.startsWith('https://')))throw Error('Set PUBLIC_ORIGIN to the exact HTTPS origin without trailing slash')
const folder=path.resolve(process.env.DATA_DIR||path.join(__dirname,'data'))
fs.mkdirSync(folder,{recursive:true,mode:0o700})
const file=path.join(folder,'office.sqlite')
const secrets=path.join(folder,'initial.json')
let gate=process.env.OFFICE_GATE_PASSWORD,setup=process.env.OFFICE_SETUP_CODE
if(!gate&&!setup&&local){
  if(!fs.existsSync(secrets)&&!fs.existsSync(file)){
    const generate=()=>randomBytes(24).toString('base64url')
    fs.writeFileSync(secrets,JSON.stringify({gate:generate(),setup:generate()},null,2),{flag:'wx',mode:0o600})
  }
  if(fs.existsSync(secrets)){
    ;({gate,setup}=JSON.parse(fs.readFileSync(secrets,'utf8')))
    console.log('Private setup file:',secrets)
  }
}
if(!gate||!setup||gate===setup||[gate,setup].some(v=>v.length<16||v.length>100||v.trim()!==v))
  throw Error('Set distinct OFFICE_GATE_PASSWORD and OFFICE_SETUP_CODE (16-100 characters)')
const hash=v=>createHash('sha256').update(v).digest('hex')
process.env.OFFICE_GATE_HASH=hash(gate)
process.env.OFFICE_SETUP_HASH=hash(setup)
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=DELETE;')
const wss = new WebSocketServer({noServer:true, maxPayload:8192})
let office, ready, alarm, deadline
const ctx = {
  storage:{
    sql:{get databaseSize(){return fs.statSync(file).size},exec(query,...args){
      const rows=db.prepare(query).all(...args)
      return {toArray:()=>rows}
    }},
    transactionSync(fn){
      db.exec('BEGIN IMMEDIATE')
      try {const result=fn(); db.exec('COMMIT');return result}
      catch(e){db.exec('ROLLBACK');throw e}
    },
    async getAlarm(){return deadline},
    async setAlarm(t){
      clearTimeout(alarm)
      deadline=t
      alarm=setTimeout(()=>{deadline=null;ctx.waitUntil(office.alarm())},Math.max(0,t-Date.now()))
    }
  },
  blockConcurrencyWhile(fn){ready=fn()},
  waitUntil(p){p.catch(()=>console.error('Background task failed'))},
  getWebSockets(){return Array.from(wss.clients).filter(ws=>ws.readyState===1)},
  upgrade(attachment){return {attachment}}
}
const env={
  RUNTIME:'node',
  ...(/^[0-9a-f]{32}$/i.test(process.env.OFFICE_CF_ACCOUNT_ID||'')&&process.env.OFFICE_CF_AI_TOKEN?{
    AI:{async run(model,payload){
      const url='https://api.cloudflare.com/client/v4/accounts/'+process.env.OFFICE_CF_ACCOUNT_ID+'/ai/run/'+model
      const res=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+process.env.OFFICE_CF_AI_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(45000)})
      if(!res.ok)throw Error('Workers AI unavailable')
      if(res.headers.get('content-type')?.includes('image/jpeg'))return {image:Buffer.from(await res.arrayBuffer()).toString('base64')}
      const r=await res.json()
      if(!r.success)throw Error('Workers AI unavailable')
      return r.result
    }}
  }:{}),
  ...Object.fromEntries(['OFFICE_GEMINI_API_KEY','OFFICE_OPENAI_API_KEY','OFFICE_OLLAMA_MODEL','OFFICE_OLLAMA_URL','OFFICE_OLLAMA_VISION'].map(name=>[name,process.env[name]])),
  RESEND_API_KEY:process.env.RESEND_API_KEY,
  MAIL_FROM:process.env.MAIL_FROM,
  MAIL_ORIGIN:process.env.MAIL_ORIGIN||origin,
  ...Object.fromEntries(Object.entries(process.env).filter(([k])=>k.startsWith('OAUTH_'))),
  OFFICE:{idFromName:name=>name,get:()=>office},
  IMAGES:{async get(key){
    const name=key.replace(/^virtualoffice-(?:front1-|interior-)?/,'')
    if(!/^[a-z0-9-]+\.png$/.test(name))return null
    try{return await fs.promises.readFile(path.join(__dirname,'../workers/art',name))}
    catch(e){if(e.code==='ENOENT')return null;throw e}
  }}
}
function request(req,body){
  const headers=new Headers(req.headers)
  // Only a trusted reverse proxy may supply the client IP. Ignore other forwarded headers.
  const forwarded=process.env.TRUST_PROXY==='1'&&req.headers['x-real-ip']
  headers.set('cf-connecting-ip',forwarded&&require('node:net').isIP(forwarded)?forwarded:req.socket.remoteAddress)
  return new Request(origin+req.url,{method:req.method,headers,body})
}
async function start(){
  const {default:worker,Office}=await import('../workers/dist/office.mjs')
  office=new Office(ctx,env)
  await ready
  if(office.mailReady()&&office.one("SELECT k FROM mail_queue LIMIT 1"))await office.ensureAlarm()
  const server=http.createServer(async(req,res)=>{
    try {
      if(req.url==='/health'){res.writeHead(200,{'Cache-Control':'no-store'});return res.end('ok')}
      if(req.headers.host!==new URL(origin).host)return res.writeHead(400).end()
      if(!['GET','POST','HEAD'].includes(req.method))return res.writeHead(405).end()
      let size=0,chunks=[]
      for await(const chunk of req){
        size+=chunk.length
        if(size>22000000)return res.writeHead(413).end()
        chunks.push(chunk)
      }
      const result=await worker.fetch(request(req,req.method==='POST'?Buffer.concat(chunks):undefined),env)
      if(result.attachment)return res.writeHead(426).end()
      const headers=Object.fromEntries(result.headers)
      if(headers['set-cookie'])headers['set-cookie']=result.headers.getSetCookie()
      let data=Buffer.from(await result.arrayBuffer())
      if(['application/javascript','text/javascript','text/css'].includes(headers['content-type']?.split(';')[0])){
        headers.vary='Accept-Encoding'
        if(/\bgzip\b/.test(req.headers['accept-encoding']||'')){
          data=gzipSync(data);headers['content-encoding']='gzip'
        }
      }
      res.writeHead(result.status,headers).end(data)
    } catch(e){console.error('HTTP failure',e.code||e.name);res.writeHead(500).end()}
  })
  server.on('upgrade',async(req,socket,head)=>{
    socket.on('error',()=>socket.destroy())
    try{
      if(req.headers.host!==new URL(origin).host||req.url.split('?')[0]!=='/ws'||req.headers.origin!==origin)return socket.destroy()
      const {attachment}=await worker.fetch(request(req),env)
      if(!attachment)return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      wss.handleUpgrade(req,socket,head,ws=>{
        let current=attachment
        ws.deserializeAttachment=()=>current
        ws.serializeAttachment=value=>{current=value}
        ws.on('message',data=>office.webSocketMessage(ws,data.toString()))
        ws.on('close',()=>office.webSocketClose(ws))
        ws.on('error',()=>ws.terminate())
        office.seen.set(attachment.uid,Date.now())
        ctx.waitUntil(office.ensureAlarm())
        office.broadcast()
      })
    } catch{socket.destroy()}
  })
  server.on('error',e=>{console.error('Office failed to listen:',e.code);process.exit(1)})
  server.listen(Number(PORT),HOST,()=>console.log('Office listening',origin))
}
start().catch(e=>{console.error(e.message);process.exit(1)})
