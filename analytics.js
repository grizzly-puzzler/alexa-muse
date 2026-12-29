// Read-only Analytics client. No dial request or response body ever enters logs.
export const redact=value=>String(value??'').replace(/\+?\p{Nd}[\p{Nd}\s().-]{6,}\p{Nd}/gu,'[number hidden]')
const valid=id=>typeof id==='string' && /^[\w-]{1,160}$/.test(id)
const states=['connected','no_answer','busy','failed']
const clean=value=>typeof value==='string'?redact(value).slice(0,2000):null

export function sanitize(data){
  const variables={}
  for(const [k,v] of Object.entries(data.final_agent_variables||{})){
    if(/^[a-zA-Z_]\w{0,80}$/.test(k) && !/phone|contact|number|email/i.test(k) && ['string','boolean','number'].includes(typeof v))
      variables[k]=clean(String(v))
  }
  return {status:data.status,interaction_id:data.interaction_id||null,
    duration:Number.isFinite(data.duration)&&data.duration>=0?data.duration:null,
    failure_reason:clean(data.failure_reason),final_agent_variables:variables,
    interaction_transcript:(data.interaction_transcript||[]).slice(0,500).map(t=>({role:t.role,en_text:clean(t.en_text)}))}
}

export async function readAttempt(r,env,transport,signal){
  if(env.MUSE_TEST_DB || !env.SARVAM_API_KEY || ![env.SARVAM_ORG_ID,env.SARVAM_WORKSPACE_ID,r.agent,r.attempt_id].every(valid))return
  const base='https://apps.sarvam.ai/api/analytics/v1/'+[env.SARVAM_ORG_ID,env.SARVAM_WORKSPACE_ID,r.agent].join('/')
  async function get(path){
    const result=await transport(base+path,{method:'GET',signal,redirect:'error',headers:{'X-API-Key':env.SARVAM_API_KEY}})
    if(!result.ok)throw Error('Analytics unavailable')
    return result.json()
  }
  const params=new URLSearchParams({start_datetime:new Date(r.started-300000).toISOString(),
    end_datetime:new Date(Math.min(Date.now()+60000,r.started+3600000)).toISOString(),
    filter_conditions:JSON.stringify([{field:'attempt_id',operator:'equals',value:r.attempt_id}])})
  const page=await get('/attempts?'+params)
  const item=page.items?.find(x=>x.attempt_id===r.attempt_id && (x.app_version==null||x.app_version===r.version))
  if(!item)return
  const status=String(item.connectivity_status).toLowerCase().replace(/[ -]/g,'_')
  if(!states.includes(status) || (status==='connected' && 'end_datetime' in item && !item.end_datetime))return
  const id=item.interaction_id
  if(id!=null && !(typeof id==='string'&&id.length<=160&&id.split('/').every(valid)))return
  let transcript=[]
  if(status==='connected' && id?.includes('/')){
    try{
      const body=await get('/transcripts/'+encodeURIComponent(id))
      if(body.interaction_id===id)transcript=body.messages.filter(t=>['assistant','user'].includes(t.role)&&typeof t.content==='string')
        .map(t=>({role:t.role==='assistant'?'agent':'user',en_text:t.content}))
    }catch{/* The attempt can be ready before the transcript. */}
  }
  return sanitize({status,interaction_id:id,duration:item.duration_in_seconds,failure_reason:item.failure_reason,
    final_agent_variables:item.agent_variables,interaction_transcript:transcript})
}

export function poller({env,transport,apply,log,now=Date.now,schedule=setTimeout}){
  const pending=new Map()
  const needed=c=>c.real?.attempt_id && !c.real.manual && (c.status==='awaiting_outcome' ||
    (c.real.status==='connected' && (!c.transcript.length || !c.real.final_agent_variables?.outcome_summary)))
  async function refresh(c,automatic=false){
    if(pending.has(c.id))return pending.get(c.id)
    const work=(async()=>{
      try{
        const data=await readAttempt(c.real,env,transport,AbortSignal.timeout(8000))
        if(data&&(!automatic||!c.real.manual))apply(c,data,'Sarvam Analytics')
      }catch{/* Preserve state. Never log raw provider errors. */}
      return {status:c.real.status||c.status}
    })()
    pending.set(c.id,work)
    try{return await work}finally{pending.delete(c.id)}
  }
  function start(c){
    if(!needed(c))return
    const deadline=c.real.started+180000
    let delay=5000
    function next(){
      if(!needed(c))return
      const left=deadline-now()
      if(left<=0){
        if(c.status==='awaiting_outcome'){
          c.status='outcome_unknown'
          log(c,'Analytics deadline reached')
        }
        return
      }
      schedule(async()=>{
        if(!needed(c))return
        if(now()<deadline)await refresh(c,true)
        delay=Math.min(30000,delay*2)
        next()
      },Math.min(delay,left))?.unref?.()
    }
    next()
  }
  return {start,refresh}
}

export function recent(c){
  const r=c.real,v=r.final_agent_variables||{}
  const status=r.status||(['awaiting_outcome','dialling'].includes(c.status)?'calling':'unknown')
  const summary=clean(v.outcome_summary)?.trim().split(/(?<=[.!?])\s/)[0]
  const useful=x=>x&&!/^(no|none|false|n\/a|null)\b/i.test(String(x))?clean(x):null
  return {id:c.id,contact:redact(c.contact),topic:redact(c.goal),started:r.started,status,
    success:status==='connected'?true:['unknown','calling'].includes(status)?null:false,
    duration:r.received?r.duration:null,summary:summary||({busy:'The line was busy.',no_answer:'The contact did not answer.',failed:'The call failed.'}[status]||'Summary pending'),
    followup:useful(v.follow_up_needed),commitment:useful(v.commitment_requested),
    refresh:!!r.attempt_id && (status==='unknown'||(status==='connected'&&(!summary||!c.transcript.length))),
    transcript:c.transcript.map(([role,text])=>[role==='agent'?'Agent':'Contact',redact(text)])}
}
