// Run on one trusted Linux host with a local Postfix sendmail interface.
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
const addr = /^[a-z0-9._%+][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z]{2,63}$/i
const keyPattern = /^[A-Za-z0-9_-]{43}$/
function encoded(s){
  const words=['']
  for(const c of s){
    if(Buffer.byteLength(words.at(-1)+c)>42)words.push('')
    words[words.length-1]+=c
  }
  return words.map(v=>'=?UTF-8?B?'+Buffer.from(v).toString('base64')+'?=').join('\n ')
}
export function formatMessage(sender,job){
  if(!addr.test(sender)||!addr.test(job.to)||!keyPattern.test(job.key))throw Error('Bad mail envelope')
  const body=Buffer.from(job.text).toString('base64').match(/.{1,76}/g).join('\n')
  return [
    'From: '+encoded('ドットオフィス')+' <'+sender+'>',
    'To: '+job.to,
    'Date: '+new Date().toUTCString(),
    'Message-ID: <'+job.key+'@'+sender.split('@')[1]+'>',
    'Subject: '+encoded(job.subject),
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64','',body,''
  ].join('\n')
}
function submit(sender,job){
  const message=formatMessage(sender,job)
  return new Promise((resolve,reject)=>{
    const child=spawn('/usr/sbin/sendmail',['-i','-f',sender,'--',job.to],{
      stdio:['pipe','ignore','ignore'],timeout:10000,env:{PATH:'/usr/sbin:/usr/bin:/bin'}
    })
    child.once('error',reject)
    child.stdin.on('error',reject)
    child.once('close',code=>code===0?resolve():reject(Error('Postfix rejected message')))
    child.stdin.end(message)
  })
}
export async function poll({origin,sender,secret,db},deliver=submit){
  if(new URL(origin).origin!==origin||(!origin.startsWith('https://')&&!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin))
    ||!keyPattern.test(secret)||!addr.test(sender))throw Error('Invalid agent configuration')
  const post=async payload=>{
    const r=await fetch(origin+'/mail-agent',{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({sender,...payload})})
    if(!r.ok)throw Error('Mail agent HTTP '+r.status)
    return r.json()
  }
  db.exec('CREATE TABLE IF NOT EXISTS accepted(k TEXT PRIMARY KEY,t INTEGER)')
  db.prepare('DELETE FROM accepted WHERE t<?').run(Date.now()-2*86400000)
  const {jobs}=await post({})
  for(const job of jobs){
    let ok=!!db.prepare('SELECT 1 FROM accepted WHERE k=?').get(job.key)
    if(!ok){
      try{
        await deliver(sender,job)
        db.prepare('INSERT INTO accepted VALUES(?,?)').run(job.key,Date.now())
        ok=true
      }catch{console.error('Mail handoff failed. Check Postfix.')}
    }
    await post({ack:job.key,lease:job.lease,ok})
  }
  return jobs.length
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077)
  const {OFFICE_URL:origin,MAIL_FROM:sender,OFFICE_MAIL_KEY:secret,MAIL_LEDGER='mail-agent.sqlite'}=process.env
  if(!secret||!origin||!sender)throw Error('Set OFFICE_URL, MAIL_FROM and OFFICE_MAIL_KEY')
  const db=new DatabaseSync(MAIL_LEDGER)
  do{
    try{await poll({origin,sender,secret,db})}
    catch(e){console.error(e.message.startsWith('Mail agent HTTP')?e.message:'Check mail agent configuration and connectivity');if(process.argv.includes('--once'))process.exitCode=1}
    if(process.argv.includes('--once'))break
    await delay(30000)
  }while(true)
}
