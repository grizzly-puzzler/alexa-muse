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
mkdirSync('data',{recursive:true})
const db = new DatabaseSync(process.env.MUSE_TEST_DB || 'data/muse.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY, doc TEXT); CREATE TABLE IF NOT EXISTS audit(id TEXT, event TEXT)')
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
  const event = {at:new Date().toISOString(),action,detail}
  db.exec('BEGIN')
  try {
    db.prepare('INSERT INTO audit VALUES (?,?)').run(c.id,JSON.stringify(event))
    db.prepare('INSERT OR REPLACE INTO calls VALUES (?,?)').run(c.id,JSON.stringify(c))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function sign(data) {
  return createHmac('sha256',key).update(data).digest('base64url')
}
function token(c) {
  const data = Buffer.from(JSON.stringify([c.id,c.contact,c.permissions,c.expires])).toString('base64url')
  return data+'.'+sign(data)
}
function authorize(c,auth) {
  const expected = Buffer.from('Bearer '+token(c))
  const given = Buffer.from(auth || '')
  check(c.expires>Date.now() && given.length===expected.length && timingSafeEqual(given,expected),403)
}
function finish(c,answer,reason) {
  if (reason) {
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
  if (c.status==='waiting') finish(c,null,'restart')
}
setInterval(()=>{for(const c of runs.values()) expire(c)},1000).unref()

async function escalate(c, question) {
  check(c.status==='active' && c.lookup,409)
  check(c.permissions.includes('muse'),403)
  c.question=clean(question)
  c.transcript.push([c.contact,c.question])
  c.status='waiting'
  const context = {callId:c.id, facts:c.facts}
  const slow = c.simulated && c.slow
  const provider = c.simulated ? new MockMuseAdapter(slow?5000:450) : adapter
  log(c,'Question sent to Muse',{question:c.question,context,permissions:c.permissions,adapter:provider.constructor.name})
  const result = await ask_muse(c.question,context,c.permissions,slow?1:timeout,provider)
  expire(c)
  if(c.status!=='waiting') return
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
  const tool=path.startsWith('/tool/')
  if(!tool) check(req.headers['x-owner']===owner,403)
  if(path==='/state') return [...runs.values()].reverse().map(c=>{
    expire(c)
    return {...c,audit:db.prepare('SELECT event FROM audit WHERE id=? ORDER BY rowid').all(c.id).map(r=>JSON.parse(r.event))}
  })
  if(path==='/intent') {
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
  if(tool) authorize(c,req.headers.authorization)
  switch(path) {
    case '/approve':
      check(c.status==='brief',409)
      c.permissions=['muse']
      if(b.shareTime===true) c.permissions.push('meeting.time')
      c.review=b.review!==false
      c.expires=Date.now()+ttl*1000
      c.status='active'
      c.transcript.push(['Sarvam','Hi '+c.contact+', I’m calling on behalf of Devansh about the meeting.'])
      log(c,'Call approved',{permissions:c.permissions,review:c.review,expires:c.expires})
      return {token:token(c)}
    case '/tool/lookup':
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
    case '/tool/result': return outcome(c)
    case '/decide': {
      check(c.status==='review',409)
      check(['reject','approve'].includes(b.action))
      const reject=b.action==='reject'
      const answer=reject?null:clean(b.answer)
      log(c,reject?'Rejected by owner':answer===c.proposal?'Approved by owner':'Edited and approved by owner',{answer})
      finish(c,answer,reject?'rejected':null)
      return outcome(c)
    }
    default: check(false,404)
  }
}

const assets=new Map([['/', 'index.html'],['/simulator','index.html'],['/app.js','app.js'],['/style.css','style.css']])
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
    check(req.method==='POST' && req.headers['content-type']==='application/json')
    let raw=''
    req.setEncoding('utf8')
    for await(const chunk of req){raw+=chunk;check(raw.length<=16384,413)}
    const result=await route(req.url,JSON.parse(raw),req)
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
