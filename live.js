import {createServer} from 'node:http'
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto'
import {requireValid as check} from './context.js'
import {clock,indexPack,fresh,retrieve,scopeFor} from './retrieval.js'

const path='/sarvam/tools/get-context'
const hash=s=>createHash('sha256').update(s).digest()
const equal=(a,b)=>timingSafeEqual(hash(a),hash(b))
const key=()=>randomBytes(32).toString('base64url')

function unit(v){
  check(Array.isArray(v)&&v.length&&v.every(Number.isFinite))
  const norm=Math.hypot(...v)
  check(norm>0)
  return v.map(x=>x/norm)
}
async function embed(input,timeout){
  const response=await fetch('http://127.0.0.1:11434/api/embed',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(timeout),
    body:JSON.stringify({model:'nomic-embed-text',input})})
  check(response.ok)
  return (await response.json()).embeddings.map(unit)
}
export function liveContext({store,log,env=process.env,now=Date.now,encode=embed}){
  const token=env.CONTEXT_TOOL_TOKEN||''
  const wall=clock(env.CONTEXT_TIMEZONE||'Asia/Kolkata')
  const url=/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/sarvam\/tools\/get-context$/i.test(env.CONTEXT_TOOL_URL||'')
  const configured=url&&/^[\w-]{32,128}$/.test(token)&&token!==env.SARVAM_API_KEY&&token!==env.SARVAM_WEBHOOK_SECRET
  const vectors=env.CONTEXT_EMBEDDINGS==='true'
  let rows,indexed,session,cache=new Map(),ready=false,retryAt=0
  async function rebuild(){
    session=null
    indexed=now()
    rows=indexPack(store.list('pack'),wall).filter(r=>fresh(r,indexed))
    ready=false
    if(!vectors||!rows.length)return
    const snapshot=rows,next=new Map()
    try{
      const texts=[...new Set(rows.map(r=>r.text))]
      const missing=texts.filter(t=>!cache.has(t))
      for(let i=0;i<missing.length;i+=32){
        const batch=missing.slice(i,i+32)
        const values=await encode(batch.map(t=>'search_document: '+t),10000)
        if(rows!==snapshot)return
        check(values.length===batch.length)
        batch.forEach((t,j)=>next.set(t,values[j]))
      }
      for(const t of texts)if(cache.has(t))next.set(t,cache.get(t))
      cache=next
      ready=true
    }catch{} // Search stays available while the model is offline.
  }
  rebuild()
  const eligible=()=>rows.filter(r=>fresh(r,now()))
  function preview(goal,offline=false){
    const scope=scopeFor(goal)
    const items=eligible().filter(r=>scope.includes(r.type)).map(({id,text})=>({id,text}))
    check((offline||configured&&server.listening)&&items.length,422)
    return {scope,items}
  }
  function issue(c,permission){
    const ids=new Set(permission.items.map(i=>i.id))
    session={c,key:key(),until:now()+c.duration*1000,count:0,cache:new Map(),pool:rows.filter(r=>ids.has(r.id))}
    const active=session
    setTimeout(()=>{if(session===active)session=null},c.duration*1000).unref()
    return session.key
  }
  function valid(s){
    check(s&&s===session&&now()<s.until&&['dialling','awaiting_outcome'].includes(s.c.status),403)
    const p=store.permission(s.c.person)
    check(p&&!p.disabled&&p.revision===s.c.revision&&p.consent&&(s.c.selfTest||p.trusted),403)
  }
  async function lookup(body){
    const start=performance.now(),s=session
    check(s&&typeof body?.context_session==='string'&&equal(body.context_session,s.key),403)
    valid(s)
    const {question,interaction_id:id}=body
    check(typeof id==='string'&&/^[\w/-]{1,160}$/.test(id)&&typeof question==='string'&&question.trim()&&question.length<=400,400)
    s.interaction??=id
    check(s.interaction===id,403)
    check(++s.count<=3,429)
    const pool=s.pool
    const timestamp=now()
    if(!s.invalidateAt||timestamp>=s.invalidateAt){
      s.cache.clear()
      s.invalidateAt=pool.reduce((t,r)=>Math.min(t,r.expires>timestamp?r.expires:Infinity,r.end>timestamp?r.end:Infinity),
        (Math.floor(timestamp/60000)+1)*60000)
    }
    const k=hash(question.trim().toLowerCase()).toString('hex')
    let result=s.cache.get(k)
    if(!result){
      let weak=false
      result=retrieve(pool,question,timestamp,wall,undefined,()=>{weak=true})
      if(weak&&ready&&timestamp>=retryAt){
        const similarity=new Map()
        try{
          const [v]=await encode(['search_query: '+question],200)
          for(const r of pool){
            const u=cache.get(r.text)
            if(u?.length===v.length)similarity.set(r.id,u.reduce((n,x,i)=>n+x*v[i],0))
          }
        }catch{retryAt=now()+30000}
        valid(s)
        result=retrieve(pool,question,now(),wall,similarity)
      }
      s.cache.set(k,result)
    }
    const {id:item,...reply}=result
    log(s.c,'Live context',{found:reply.found,item,ms:Math.round(performance.now()-start)})
    return reply
  }
  let reset=0,count=0
  const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:4096},async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json')
    try{
      check(configured&&req.method==='POST'&&req.url===path,404)
      if(now()>=reset){count=0;reset=now()+60000}
      check(++count<=60,429)
      check(equal(req.headers.authorization||'','Bearer '+token),401)
      check(req.headers['content-type']?.split(';')[0]==='application/json',415)
      check(Number(req.headers['content-length']||0)<=4096,413)
      let size=0,chunks=[]
      for await(const chunk of req){size+=chunk.length;check(size<=4096,413);chunks.push(chunk)}
      res.end(JSON.stringify(await lookup(JSON.parse(Buffer.concat(chunks).toString()))))
    }catch(e){
      res.statusCode=[400,401,403,404,413,415,429].includes(e.status)?e.status:e instanceof SyntaxError?400:503
      res.end('{}')
    }
  })
  server.maxConnections=16
  server.on('error',()=>{session=null})
  return {server,preview,issue,rebuild,configured,status:()=>({configured:configured&&server.listening,url,
    count:eligible().length,indexed,embeddings:ready&&now()>=retryAt?'ready':vectors?'fallback':'off'})}
}
