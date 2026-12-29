// Read-only Analytics client. No dial request or response body ever enters logs.
export const redact=value=>String(value??'').replace(/\+?\p{Nd}[\p{Nd}\s().-]{6,}\p{Nd}/gu,'[number hidden]')
const valid=id=>typeof id==='string' && /^[\w-]{1,160}$/.test(id)
const states=['connected','no_answer','busy','failed']
const clean=value=>typeof value==='string'?redact(value).slice(0,2000):null

export function sanitize(data){
  const variables={}
  for(const [k,v] of Object.entries(data.final_agent_variables||{})){
    if(/context_session|token|secret|question/i.test(k))continue
    if(/^[a-zA-Z_]\w{0,80}$/.test(k) && !/phone|contact|number|email/i.test(k) && ['string','boolean','number'].includes(typeof v))
      variables[k]=clean(String(v))
  }
  return {status:data.status,interaction_id:data.interaction_id||null,
    duration:Number.isFinite(data.duration)&&data.duration>=0?data.duration:null,
    failure_reason:clean(data.failure_reason),final_agent_variables:variables,
    interaction_transcript:(data.interaction_transcript||[]).slice(0,500).map(t=>({role:t.role,en_text:clean(t.en_text)}))}
}

const interaction=id=>typeof id==='string'&&id.length<=160&&/^\d{8}\/[\w-]+$/.test(id)
function turns(value){
  if(typeof value==='string'){
    try{return turns(JSON.parse(value))}catch{return []}
  }
  const rows=Array.isArray(value)?value:value?.messages
  if(!Array.isArray(rows))return []
  return rows.flatMap(t=>{
    const role=t?.role??t?.speaker
    const text=t?.content??t?.en_text??t?.text
    if(!['assistant','agent','user'].includes(role)||typeof text!=='string'||!text.trim())return []
    return [{role:role==='user'?'user':'agent',en_text:text}]
  })
}
function inline(item){
  for(const key of ['original_transcript','translate_transcript','interaction_transcript','transcript','messages']){
    const messages=turns(item?.[key])
    if(messages.length)return messages
  }
  return []
}
function outputs(...items){
  const result=Object.create(null)
  for(const key of ['agent_variables','final_agent_variables','output_agent_variables']){
    for(const item of items)for(const [name,value] of Object.entries(item?.[key]||{})){
      if(['string','number','boolean'].includes(typeof value)&&String(value).trim())result[name]=value
    }
  }
  return result
}
export async function readAttempt(r,env,transport,signal,d={}){
  if(env.MUSE_TEST_DB || !env.SARVAM_API_KEY || ![env.SARVAM_ORG_ID,env.SARVAM_WORKSPACE_ID,r.agent,r.attempt_id].every(valid)){
    d.error='Configuration missing'
    return
  }
  const base='https://apps.sarvam.ai/api/analytics/v1/'+[env.SARVAM_ORG_ID,env.SARVAM_WORKSPACE_ID,r.agent].join('/')
  async function get(endpoint,suffix){
    try{
      const response=await transport(base+'/'+endpoint+suffix,{method:'GET',signal,redirect:'error',headers:{'X-API-Key':env.SARVAM_API_KEY}})
      if(!response.ok){
        d.error??=endpoint+' HTTP '+response.status
        return
      }
      const body=await response.json()
      if(!Array.isArray(endpoint==='transcripts'?body?.messages:body?.items))throw new SyntaxError()
      return body
    }catch(error){
      d.error??=endpoint+(signal.aborted?' timeout':error instanceof SyntaxError?' invalid response':' network error')
    }
  }
  const query=(field,value,extra={})=>'?'+new URLSearchParams({
    start_datetime:new Date(r.started-86400000).toISOString(),
    end_datetime:new Date(Math.min(Date.now()+60000,r.started+2*86400000)).toISOString(),
    filter_conditions:JSON.stringify([{field,operator:'equals',value}]),...extra})
  const versionOK=x=>x.app_version==null||r.version==null||String(x.app_version)===String(r.version)
  const page=await get('attempts',query('attempt_id',r.attempt_id))
  if(!page)return
  const item=page.items.find(x=>x?.attempt_id===r.attempt_id)
  d.found=!!item
  d.interaction=!!item?.interaction_id
  if(item&&!versionOK(item)){d.error='Version mismatch';return}
  let status=String(item?.connectivity_status||'').toLowerCase().replace(/[ -]/g,'_')
  if(item&&(!states.includes(status)||(status==='connected'&&item.end_datetime===null))){
    d.error='Attempt pending'
    return
  }
  let id=item?.interaction_id||r.interaction_id
  if(id&&(!interaction(id)||(r.interaction_id&&r.interaction_id!==id))){
    d.error='Invalid or conflicting interaction ID'
    return
  }
  let messages=inline(item),detail
  if(!item||status==='connected'){
    async function transcript(){
      const body=await get('transcripts','/'+encodeURIComponent(id))
      if(body&&(!body.interaction_id||body.interaction_id===id)){
        messages=turns(body.messages)
        d.empty=!messages.length
      }else if(body)d.error='Transcript ID mismatch'
    }
    const queried=id&&!messages.length&&!r.interaction_transcript?.length
    if(queried)await transcript()
    if(!id||(!messages.length&&!r.interaction_transcript?.length)||!outputs(item).outcome_summary){
      // Interactions call the originating attempt "job_id".
      const list=await get('interactions',query(id?'interaction_id':'job_id',id||r.attempt_id,{include_transcript:'true'}))
      detail=list?.items.find(x=>x&&versionOK(x)&&interaction(x.interaction_id)&&
        (!id||x.interaction_id===id)&&(!x.job_id||x.job_id===r.attempt_id)&&
        (!x.attempt_id||x.attempt_id===r.attempt_id)&&(id||x.job_id===r.attempt_id||x.attempt_id===r.attempt_id))
      if(detail){
        id=detail.interaction_id
        if(!messages.length)messages=inline(detail)
        if(!queried&&!messages.length&&!r.interaction_transcript?.length)await transcript()
      }
    }
    d.interaction=!!id
    if(!item){
      if(!(detail?.end_datetime||r.status==='connected'&&(detail||messages.length)))return
      status='connected'
    }
  }
  d.interaction=!!id
  return sanitize({status,interaction_id:id,duration:item?.duration_in_seconds??detail?.duration_in_seconds,
    failure_reason:item?.failure_reason,final_agent_variables:outputs(item,detail),interaction_transcript:messages})
}

export function diagnostic(c){
  const r=c.real,d=r.analytics
  return [d?'Checked '+new Date(d.checked).toLocaleString():'Analytics not checked',
    !r.attempt_id?'No attempt ID':d?.found==null?'Lookup unverified':d.found?'Attempt found':'Attempt not found',
    (d?.interaction||r.interaction_id)?'Interaction ID present':'Interaction ID missing',
    c.transcript.length+' messages',d?.empty&&!c.transcript.length?'Transcript empty':'',
    d?.error||(d?'Analytics reachable':''),d?.stopped?'Polling stopped. Refresh manually.':''].filter(Boolean).join(' · ')
}

export function poller({env,transport,apply,log,now=Date.now,schedule=setTimeout,persist=()=>{}}){
  const pending=new Map()
  const needed=c=>c.real?.attempt_id && (c.status==='awaiting_outcome' ||
    (c.real.status==='connected' && (!c.transcript.length || !c.real.final_agent_variables?.outcome_summary)))
  async function refresh(c){
    if(pending.has(c.id))return pending.get(c.id)
    const work=(async()=>{
      const d={checked:now()}
      const data=await readAttempt(c.real,env,transport,AbortSignal.timeout(8000),d)
      if(data){
        if(c.real.manual&&c.real.status!=='unknown'&&c.real.status!==data.status)d.error='Owner outcome differs'
        else apply(c,data,'Sarvam Analytics')
      }
      d.stopped=now()>=c.real.started+180000&&!!needed(c)
      c.real.analytics=d
      persist(c)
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
        if(c.real.analytics&&!c.real.analytics.stopped){
          c.real.analytics.stopped=true
          persist(c)
        }
        if(c.status==='awaiting_outcome'){
          c.status='outcome_unknown'
          log(c,'Analytics deadline reached')
        }
        return
      }
      schedule(async()=>{
        if(!needed(c))return
        if(now()<deadline){
          try{await refresh(c)}
          catch{c.real.analytics={checked:now(),error:'Local update failed'}}
        }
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
  return {diagnostic:diagnostic(c),id:c.id,contact:redact(c.contact),topic:redact(c.goal),started:r.started,status,
    success:status==='connected'?true:['unknown','calling'].includes(status)?null:false,
    duration:r.received?r.duration:null,summary:summary||({busy:'The line was busy.',no_answer:'The contact did not answer.',failed:'The call failed.'}[status]||'Summary pending'),
    followup:useful(v.follow_up_needed),commitment:useful(v.commitment_requested),
    refresh:!!r.attempt_id && (status==='unknown'||(status==='connected'&&(!summary||!c.transcript.length))),
    transcript:c.transcript.map(([role,text])=>[role==='agent'?'Agent':'Contact',redact(text)])}
}
