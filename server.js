import {validatePack} from './pack.js'
import {liveContext} from './live.js'
import {recent,diagnostic} from './analytics.js'
import {verifyCallText} from './call-text.js'
import {library} from './context.js'
import {providers,opening} from './providers.js'
import {instant,authenticateHook,unresolved} from './instant.js'
import {brief,current,runTool,safeAnswer,task} from './bridge.js'
import {statSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {randomBytes, randomUUID, createHmac, timingSafeEqual} from 'node:crypto'
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {ask_muse, configuredAdapter, MockMuseAdapter} from './muse.js'

const port = Number(process.env.PORT || 4317)
const timeout = Number(process.env.MUSE_TIMEOUT_SECONDS || 6)
const ttl = Number(process.env.CALL_TTL_SECONDS || 900)
const key = process.env.CALL_SIGNING_KEY || randomBytes(32)
const adapter = configuredAdapter()
if (!(timeout > 0 && timeout <= 60 && ttl > 0 && ttl <= 86400 && key.length >= 32))
  throw Error('Check timeout, TTL and signing key length')
const host = '127.0.0.1:' + port
const owner = randomBytes(32).toString('hex')
process.umask(0o077)
mkdirSync('data',{recursive:true,mode:0o700})
const db = new DatabaseSync(process.env.MUSE_TEST_DB || 'data/muse.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY, doc TEXT); CREATE TABLE IF NOT EXISTS audit(id TEXT, event TEXT)')
const store=library(db)
const warnings=['Plaintext local storage · Protect data/ and the owner link.']
if(!process.env.MUSE_TEST_DB){
  for(const path of ['data','data/muse.sqlite']){
    try{
      const broad=process.platform==='win32'
        ? /Everyone|BUILTIN\\Users|Authenticated Users/i.test(execFileSync('icacls.exe',[path],{encoding:'utf8',windowsHide:true}))
        : (statSync(path).mode & 0o077)!==0
      if(broad)warnings.push('Review broad permissions on '+path)
    }catch{warnings.push('Could not verify permissions for '+path)}
  }
}
db.exec('CREATE TABLE IF NOT EXISTS settings(days INTEGER); PRAGMA secure_delete=ON')
let days=db.prepare('SELECT days FROM settings').get()?.days??Number(process.env.RETENTION_DAYS||30)
if(!Number.isInteger(days)||days<1||days>365)throw Error('Invalid retention')
const runs = new Map(db.prepare('SELECT doc FROM calls ORDER BY rowid').all().map(({doc})=>{
  const c = JSON.parse(doc)
  return [c.id,c]
}))
function check(ok, status=400) {
  if (!ok) throw Object.assign(Error('Rejected'),{status})
}
function clean(v, limit=2000) {
  check(typeof v==='string' && v.trim() && v.length<=limit)
  return v.trim()
}
function log(c, action, detail={}) {
  c.created??=Date.now()
  const event = {at:new Date().toISOString(),action,detail}
  db.exec('BEGIN IMMEDIATE')
  try {
    if(c.real && c.status==='dialling' && action==='Owner confirmed real call'){
      // Check persisted claims too, before any network I/O.
      const claimed=db.prepare("SELECT doc FROM calls WHERE json_extract(doc,'$.real') IS NOT NULL").all().map(r=>JSON.parse(r.doc))
      check(!claimed.some(r=>r.id===c.id || unresolved(r)),409)
      check(claimed.filter(r=>r.real.started>Date.now()-86400000).length<outbound.status().limit,429)
    }
    db.prepare('INSERT INTO audit VALUES (?,?)').run(c.id,JSON.stringify(event))
    db.prepare('INSERT OR REPLACE INTO calls VALUES (?,?)').run(c.id,JSON.stringify(c))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function prune(){
  for(const c of runs.values()){
    const created=c.created||Date.parse(db.prepare('SELECT json_extract(event,\'$.at\') AS at FROM audit WHERE id=? ORDER BY rowid LIMIT 1').get(c.id)?.at)
    if(!unresolved(c) && Math.max(created,c.real?.started||0)<Date.now()-days*86400000){
      db.prepare('DELETE FROM audit WHERE id=?').run(c.id)
      db.prepare('DELETE FROM calls WHERE id=?').run(c.id)
      runs.delete(c.id)
    }
  }
}
const live=liveContext({store,log,env:process.env.MUSE_TEST_DB?{}:process.env})
if(live.configured)live.server.listen(Number(process.env.CONTEXT_TOOL_PORT||4318),'127.0.0.1')
const outbound=instant({runs,store,log,live,
  persist:c=>db.prepare("UPDATE calls SET doc=json_set(doc,'$.real.analytics',json(?)) WHERE id=?").run(JSON.stringify(c.real.analytics),c.id),
  env:process.env.MUSE_TEST_DB?{...process.env,REAL_CALLING_ENABLED:'false'}:process.env})
prune()
setInterval(prune,3600000).unref()
function sign(data) {
  return createHmac('sha256',key).update(data).digest('base64url')
}
function token(c) {
  const data = Buffer.from(JSON.stringify([c.id,c.person,c.revision,c.permissions,c.expires,sign(c.contact)])).toString('base64url')
  return data+'.'+sign(data)
}
function authorize(c,auth) {
  // The only installed session transport is the local simulator.
  check(c.simulated===true && c.remoteId==='mock-'+c.id,403)
  const expected = Buffer.from('Bearer '+token(c))
  const given = Buffer.from(auth || '')
  check(c.expires>Date.now() && given.length===expected.length && timingSafeEqual(given,expected),403)
}
function finish(c,answer,reason) {
  if(!c.simulated && !reason)answer=safeAnswer(answer)
  if (reason) {
    if(c.tasks)task(c,'Check with Devansh',c.question)
    c.followUp = {contact:c.contact, question:c.question, reason}
    answer = 'I’ll check with Devansh and get back to you.'
  }
  c.status='complete'
  c.answer=answer
  c.transcript.push(['Sarvam',answer])
  c.summary = c.contact+' asked “'+c.question+'” '+(reason?'Follow-up needed ('+reason+'). ': 'Answer approved. ')+answer
  log(c,reason?'Follow-up created':'Answer released',{reason,answer})
}
function expire(c) {
  if (['active','waiting','review'].includes(c.status) && c.expires<=Date.now()) {
    if (c.question) finish(c,null,'expired')
    else { c.status='expired'; log(c,'Call expired') }
  }
}
for(const c of runs.values()) {
  if(!c.simulated && c.approved && !c.remoteId && ['active','waiting','review'].includes(c.status)){
    c.status='approved_offline'
    c.message='Approved, but not dialled. Real calling transport is not connected.'
    log(c,'Corrected legacy offline status')
  }
  if (c.status==='waiting') finish(c,null,'restart')
}
setInterval(()=>{for(const c of runs.values()) expire(c)},1000).unref()

async function escalate(c, question) {
  check((c.status==='active'||c.status==='complete') && c.lookup,409)
  check((c.round||0)<5,429)
  check(c.permissions.includes('muse'),403)
  c.question=clean(question)
  c.round=(c.round||0)+1
  delete c.answer
  delete c.proposal
  delete c.followUp
  delete c.summary
  c.transcript.push([c.contact,c.question])
  c.status='waiting'
  const context = {callId:c.id, facts:c.facts}
  const slow = c.simulated && c.slow
  const provider = c.simulated ? new MockMuseAdapter(slow?5000:450) : adapter
  if(!c.simulated && !['Can we move the meeting an hour earlier?','Can Devansh review this request?'].includes(c.question)){
    finish(c,null,'owner review required')
    return
  }
  log(c,'Question sent to Muse',{question:c.question,context,permissions:c.permissions,adapter:provider.constructor.name})
  const result = await ask_muse(c.question,context,c.permissions,slow?1:timeout,provider)
  expire(c)
  if(c.status!=='waiting') return
  if(c.person) {
    try{current(c,store)}catch{finish(c,null,'contact changed');return}
  }
  if(result.reason) return finish(c,null,result.reason)
  c.proposal=result.answer
  c.status='review'
  log(c,'Muse answered',{answer:c.proposal})
  if(!c.review) {
    log(c,'Automatically approved by call policy')
    finish(c,c.proposal)
  }
}
function outcome(c) {
  return {status:c.status,answer:c.answer,followUp:!!c.followUp}
}
async function route(path,b,req) {
  if(path.startsWith('/webhooks/sarvam/')){
    authenticateHook(path.slice('/webhooks/sarvam/'.length),process.env.SARVAM_WEBHOOK_SECRET)
    return outbound.webhook(JSON.parse(b))
  }
  if(path.startsWith('/webhooks/')){
    const name=path.slice(10)
    check(['sarvam','elevenlabs'].includes(name),404)
    const event=providers[name].verify(b,req.headers)
    const c=[...runs.values()].find(r=>!r.simulated && r.approved && r.remoteId && r.provider===name &&
      (name==='sarvam'?event.bridgeId===r.id:r.remoteId && event.remoteId===r.remoteId))
    check(c,404)
    const digest=sign(b)
    c.receipts??=[]
    if(!c.receipts.includes(digest)){
      c.receipts.push(digest)
      c.providerStatus=event.status
      if(event.transcript.length)c.transcript=event.transcript
      log(c,'Verified callback',{status:event.status})
    }
    return {received:true}
  }
  const tool=path.startsWith('/tool/')
  if(!tool) check(req.headers['x-owner']===owner,403)
  if(path==='/retention'){
    check(Number.isInteger(b.days)&&b.days>=1&&b.days<=365)
    days=b.days
    db.exec('DELETE FROM settings')
    db.prepare('INSERT INTO settings VALUES (?)').run(days)
    prune()
    return {days}
  }
  if(path==='/home'){
    const {ready,enabled,self,limit,used}=outbound.status()
    const today=[...runs.values()].filter(c=>c.real && new Date(c.real.started).toDateString()===new Date().toDateString()).length
    return {ready,enabled,self,limit,used,today,
      contacts:store.list('contact').filter(p=>!p.disabled).map(({id,name,language})=>({id,name,language})),
      calls:[...runs.values()].filter(c=>c.real).sort((a,b)=>b.real.started-a.real.started).slice(0,30).map(recent)}
  }
  if(path==='/quick/preview')return outbound.preview(b)
  if(path==='/quick/confirm')return outbound.confirm(b)
  if(path==='/pack'){
    if(b.items!==undefined){store.replacePack(validatePack(b.items));live.rebuild()}
    return {items:store.list('pack').map(({id,...row})=>row)}
  }
  if(path==='/library')return {...store.manage(path,b),warnings,days,sarvam:outbound.status(),live:live.status(),
    imported:store.list('imported')[0]?.at,
    pack:store.list('pack').map(({type,title,start,end,updated_at,expires_at,private:hidden})=>
      ({type,title,start,end,updated_at,expires_at,hidden}))}
  if(['/contact','/fact','/import'].includes(path))return store.manage(path,b)
  if(path==='/intents/call' || path==='/intents/preview'){
    const c=brief(b,store)
    if(!c.simulated)check(c.duration<=outbound.status().duration,422)
    const preview=sign(JSON.stringify({...c,id:null}))
    if(path==='/intents/preview'){
      const {contact,goal,provider,duration,estimate,cap,consent,relevant,approved_context,simulated}=c
      return {contact,goal,provider,duration,estimate,cap,consent,relevant,approved_context,simulated,preview}
    }
    if(b.preview!==undefined)check(b.preview===preview,409)
    c.confirmation='Brief prepared for '+c.contact+' about '+c.goal+'. Please review and approve it.'
    runs.set(c.id,c)
    log(c,'Call brief prepared',{provider:c.provider,goal:c.goal})
    return c
  }
  if(path==='/state') return [...runs.values()].reverse().map(c=>{
    expire(c)
    const view={...c}
    if(c.real){
      const {agent,version,interaction_id,final_agent_variables,interaction_transcript,failure_reason,...display}=c.real
      view.real={...display,diagnostic:diagnostic(c)}
      view.transcript=c.transcript.map(([role,line])=>[role,line.replace(/\+?\d[\d ().-]{6,}\d/g,'[number hidden]')])
    }
    return {...view,audit:db.prepare('SELECT event FROM audit WHERE id=? ORDER BY rowid').all(c.id).map(r=>JSON.parse(r.event))}
  })
  if(path==='/intent') {
    check(b.simulated!==false,403)
    const c={id:randomUUID(),contact:clean(b.contact,80),intent:clean(b.intent,300),
      simulated:b.simulated!==false,slow:b.slow===true,status:'brief',transcript:[],
      meeting:clean(b.meeting || 'Thursday at 3 PM',100)}
    runs.set(c.id,c)
    log(c,'Echo intent received',{intent:c.intent,contact:c.contact,simulated:c.simulated})
    return {id:c.id}
  }
  const c=runs.get(b.id)
  check(c,404)
  expire(c)
  if(tool){
    try{
      authorize(c,req.headers.authorization)
      if(c.person)current(c,store)
      c.usage=(c.usage||[]).filter(t=>Date.now()-t<60000)
      check(c.usage.length<60,429)
      c.usage.push(Date.now())
    }catch(e){
      log(c,'Tool denied',{path:path.slice(0,80)})
      throw e
    }
    log(c,'Tool requested',{path})
  }
  switch(path) {
    case '/real/refresh':
      check(c.real?.attempt_id && !process.env.MUSE_TEST_DB,409)
      return outbound.refresh(c)
    case '/real/review': return outbound.review(c)
    case '/real/place':
      check(b.confirm===true,400)
      check(Object.keys(b).every(k=>['id','nonce','confirm'].includes(k)),409)
      return outbound.place(c,b.nonce)
    case '/real/outcome':
      check(b.ended===true,400)
      return outbound.manual(c,b.status)
    case '/approve':
      check(c.status==='brief' && (c.simulated || c.person),409)
      if(c.person){
        current(c,store)
        verifyCallText(c,store)
        check(providers[c.provider].estimate(c.duration)<=c.cap && c.cap<=100,403)
      }
      c.approved=true
      if(!c.simulated){
        c.status='approved_offline'
        c.message='Approved, but not dialled. Real calling transport is not connected.'
        if(c.provider==='sarvam' && outbound.status().enabled)c.message='Approved, but not dialled. Review and confirm separately to place a real call.'
        log(c,'Offline approval',{provider:c.provider,goal:c.goal,approved_context:c.approved_context})
        return {status:c.status,message:c.message}
      }
      c.permissions=c.person?['muse','approved-context','pending-followup']:['muse']
      if(!c.person && b.shareTime===true) c.permissions.push('meeting.time')
      c.review=!c.simulated || b.review!==false
      c.expires=Date.now()+Math.min(ttl,c.duration||ttl)*1000
      c.status='dialling'
      c.remoteId=(await providers.mock.start(c)).remoteId
      c.status='active'
      c.transcript.push(['Sarvam',opening])
      log(c,'Call approved',{permissions:c.permissions,review:c.review,expires:c.expires})
      return {token:token(c)}
    case '/task': {
      const item=c.tasks?.find(t=>t.id===b.task)
      check(item?.status==='pending' && ['approved','rejected'].includes(b.decision),409)
      item.status=b.decision
      log(c,'Owner reviewed follow-up',{id:item.id,status:item.status})
      return {}
    }
    case '/tool/lookup':
      check(!c.person,403)
      check(c.status==='active',409)
      if(!c.lookup) {
        c.lookup=true
        c.facts=c.permissions.includes('meeting.time')?{meetingTime:c.meeting}:{}
        c.transcript.push([c.contact,'When is our meeting?'],['Sarvam',c.facts.meetingTime?
          'It’s scheduled for '+c.meeting+'.':'I need permission to share that.'])
        log(c,'Backend lookup',{tool:'meeting.time',factsShared:c.facts,recipient:c.contact})
      }
      return c.facts
    case '/tool/ask_muse':
      await escalate(c,b.question)
      authorize(c,req.headers.authorization)
      return outcome(c)
    case '/tool/result':
      log(c,'Tool result',{factsShared:outcome(c)})
      return outcome(c)
    case '/decide': {
      check(c.status==='review' && (!c.person || b.round===c.round),409)
      if(c.person)current(c,store)
      check(['reject','approve'].includes(b.action))
      const reject=b.action==='reject'
      const answer=reject?null:clean(b.answer)
      log(c,reject?'Rejected by owner':answer===c.proposal?'Approved by owner':'Edited and approved by owner',{answer})
      finish(c,answer,reject?'rejected':null)
      return outcome(c)
    }
    default:
      check(tool,404)
      return runTool(c,path.slice(6),b,store,log)
  }
}

const assets=new Map([['/contacts','index.html'],['/context','index.html'],['/', 'home.html'],['/home.js','home.js'],['/advanced','index.html'],['/simulator','index.html'],['/app.js','app.js'],['/style.css','style.css'],['/talk.js','talk.js'],['/input.js','input.js']])
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('X-Content-Type-Options','nosniff')
  try {
    check(req.headers.host===host && (!req.headers.origin || req.headers.origin==='http://'+host),403)
    const asset=assets.get(req.url)
    if(req.method==='GET' && asset) {
      res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','css':'text/css'})[asset.split('.')[1]]+'; charset=utf-8')
      return res.end(readFileSync(new URL('./'+asset,import.meta.url)))
    }
    check(req.method==='POST' && req.headers['content-type']?.split(';')[0]==='application/json')
    let raw=''
    req.setEncoding('utf8')
    const limit=req.url.startsWith('/webhooks/sarvam/')?512000:req.url==='/import'||req.url==='/pack'||req.url.startsWith('/webhooks/')?2000000:16384
    let bytes=0
    for await(const chunk of req){bytes+=Buffer.byteLength(chunk);check(bytes<=limit,413);raw+=chunk}
    const result=await route(req.url,req.url.startsWith('/webhooks/')?raw:JSON.parse(raw),req)
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(result))
  } catch(e) {
    res.statusCode=e.status || (e instanceof SyntaxError?400:500)
    res.end(JSON.stringify({error:res.statusCode}))
  }
}).listen(port,'127.0.0.1',()=>{
  const url='http://'+host+'/#'+owner
  if (!process.env.MUSE_TEST_DB) writeFileSync('data/open.html',
    '<meta http-equiv="refresh" content="0;url='+url+'"><a href="'+url+'">Open Muse</a>',{mode:0o600})
  console.log('Open '+url)
})
