import {randomUUID,timingSafeEqual,createHash} from 'node:crypto'
import {isIP} from 'node:net'
import {current} from './bridge.js'
import {lookup,requireValid as check} from './context.js'
import {opening} from './providers.js'

const phone=x=>typeof x==='string' && /^\+[1-9]\d{7,14}$/.test(x)
const identifier=x=>typeof x==='string' && /^[\w-]{1,160}$/.test(x)
const interactionId=x=>typeof x==='string' && x.length<=160 && x.split('/').every(identifier)
const integer=x=>/^\d+$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)>0
const mask=n=>'•••• '+n.slice(-4)
const outcomes=['connected','no_answer','busy','failed']
export const unresolved=c=>['dialling','awaiting_outcome','outcome_unknown'].includes(c.status)&&!!c.real
function validURL(value){
  try{
    const u=new URL(value)
    return u.protocol==='https:' && !u.username && !u.password && !u.search && !u.hash &&
      !isIP(u.hostname) && /^[\w.-]+\.[a-z]{2,}$/i.test(u.hostname) && !/\.(localhost|local|internal)$/i.test(u.hostname)
  }catch{return false}
}

export function configuration(e){
  const enabled=e.REAL_CALLING_ENABLED==='true',self=e.SELF_TEST_ONLY!=='false'
  const duration=Number(e.MAX_CALL_DURATION_SECONDS??120)
  const limit=Number(e.MAX_REAL_CALLS_PER_DAY??3)
  const rate=Number(e.ESTIMATED_COST_PER_MINUTE_INR??4.60)
  const hook=e.SARVAM_WEBHOOK_PUBLIC_URL
  const checks={
    SARVAM_API_KEY:!!e.SARVAM_API_KEY?.trim()&&!/\s/.test(e.SARVAM_API_KEY),
    SARVAM_ORG_ID:identifier(e.SARVAM_ORG_ID),SARVAM_WORKSPACE_ID:identifier(e.SARVAM_WORKSPACE_ID),
    SARVAM_AGENT_ID:identifier(e.SARVAM_AGENT_ID),SARVAM_AGENT_VERSION:integer(e.SARVAM_AGENT_VERSION),
    SARVAM_CONNECTION_ID:identifier(e.SARVAM_CONNECTION_ID),SARVAM_AGENT_PHONE_NUMBER:phone(e.SARVAM_AGENT_PHONE_NUMBER),
    MAX_CALL_DURATION_SECONDS:integer(duration)&&duration<=300,MAX_REAL_CALLS_PER_DAY:integer(limit),
    ESTIMATED_COST_PER_MINUTE_INR:Number.isFinite(rate)&&rate>0 && Number.isSafeInteger(Math.ceil(rate*500))
  }
  if(self)checks.SELF_TEST_PHONE_NUMBER=phone(e.SELF_TEST_PHONE_NUMBER)
  if(hook){
    checks.SARVAM_WEBHOOK_PUBLIC_URL=validURL(hook)
    checks.SARVAM_WEBHOOK_SECRET=/^[A-Za-z0-9_-]{32,128}$/.test(e.SARVAM_WEBHOOK_SECRET||'') &&
      e.SARVAM_WEBHOOK_SECRET!==e.SARVAM_API_KEY
  }
  return {enabled,self,duration,limit,rate,hook:!!hook,checks,ready:Object.values(checks).every(Boolean)}
}

// Use controlled purposes for real traffic. Free-form owner and contact notes never become prompts.
export const purposes=['Demo Orbit','a test call','a quick check-in','the project update','project progress',
  'meeting availability','the meeting','tomorrow’s plan',"tomorrow's plan",'schedule','plans']
function variables(c,store){
  check(purposes.some(p=>p.toLowerCase()===c.goal.toLowerCase()),422)
  check(/^[\p{L}\p{M} .’'-]{1,60}$/u.test(c.contact) && c.contact.split(/\s+/).length<=5,422)
  const rows=store.list('fact')
  let info
  if(/project|orbit/i.test(c.goal))info=lookup(rows,c,'get_progress',{project:c.goal})
  else if(/plan/i.test(c.goal))info=lookup(rows,c,'get_plans',{topic:c.goal})
  else if(/meeting|schedule/i.test(c.goal)){
    const now=Date.now()
    info=lookup(rows,c,'check_availability',{start:new Date(now).toISOString(),end:new Date(now+86400000).toISOString()})
  }
  return {user_name:c.contact,call_goal:c.goal,approved_context:info?.status||
    (info?.availability==='busy'?'There is a busy period within the next day.':'No details confirmed. Ask Devansh.')}
}

function prepare(c,store,e){
  const config=configuration(e)
  check(config.enabled && config.ready,403)
  check(c.status==='approved_offline' && c.approved===true && c.simulated===false && c.provider==='sarvam' && !c.real,409)
  const p=current(c,store)
  check(p.consent && phone(p.number) && p.name===c.contact && p.level===c.level,403)
  check(!(config.self||c.selfTest) || p.number===e.SELF_TEST_PHONE_NUMBER,403)
  check(integer(c.duration)&&c.duration<=config.duration && c.estimate<=c.cap,422)
  const language=/^(hi([-_]IN)?|hindi|हिन्दी|हिंदी)$/i.test(c.language)?'Hindi':'English'
  const agent_variables=variables(c,store)
  const body={app_config:{app_id:e.SARVAM_AGENT_ID,app_version:Number(e.SARVAM_AGENT_VERSION),
    connection_config:{connection_id:e.SARVAM_CONNECTION_ID,agent_phone_number:e.SARVAM_AGENT_PHONE_NUMBER},
    agent_variables,app_overrides:{initial_language_name:language,initial_bot_message:opening}},
    user_config:{user_phone_number:p.number}}
  if(config.hook)body.webhook_config={url:e.SARVAM_WEBHOOK_PUBLIC_URL,metadata:{local_call_id:c.id}}
  const url='https://apps.sarvam.ai/api/outbounds/v1/orgs/'+e.SARVAM_ORG_ID+'/workspaces/'+e.SARVAM_WORKSPACE_ID+'/outbounds'
  const options={method:'POST',redirect:'error',headers:{'X-API-Key':e.SARVAM_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body)}
  const review={provider:'Sarvam',destination:mask(p.number),goal:c.goal,language,self:config.self||c.selfTest,
    context:agent_variables.approved_context,duration:c.duration,hook:config.hook,
    maxINR:(Math.ceil(c.duration/60)*config.rate).toFixed(2)}
  return {url,options,review}
}

export function authenticateHook(secret,expected){
  const hash=s=>createHash('sha256').update(s).digest()
  check(expected && /^[A-Za-z0-9_-]{32,128}$/.test(expected) && timingSafeEqual(hash(secret),hash(expected)),401)
}
function payload(b){
  const channel=b?.channel_info
  check(identifier(b?.attempt_id)&&outcomes.includes(b.status)&&identifier(b.app_id)&&Number.isSafeInteger(b.app_version)&&b.app_version>0)
  check(['v2v','whatsapp'].includes(channel?.channel_type)&&identifier(channel.channel_provider)&&phone(channel.agent_phone_number))
  check(b.duration==null || (Number.isFinite(b.duration)&&b.duration>=0))
  check(b.interaction_id==null || interactionId(b.interaction_id))
  check(b.failure_reason==null || typeof b.failure_reason==='string')
  check(b.final_agent_variables==null || (typeof b.final_agent_variables==='object'&&!Array.isArray(b.final_agent_variables)))
  check(b.interaction_transcript==null || (Array.isArray(b.interaction_transcript) &&
    b.interaction_transcript.every(t=>['agent','user'].includes(t?.role)&&typeof t.en_text==='string')))
  return {status:b.status,duration:b.duration??null,interaction_id:b.interaction_id??null,
    failure_reason:b.failure_reason??null,final_agent_variables:b.final_agent_variables??null,
    interaction_transcript:b.interaction_transcript?.map(({role,en_text})=>({role,en_text}))??null}
}

export function instant({runs,store,log,env=process.env,transport=fetch,timeout=12000}){
  const pending=new Map()
  const all=()=>Array.from(runs.values())
  const used=()=>all().filter(c=>c.real?.started>Date.now()-86400000).length
  function available(){
    check(!all().some(unresolved),409)
    check(used()<configuration(env).limit,429)
  }
  function review(c){
    available()
    const {review}=prepare(c,store,env)
    const nonce=randomUUID()
    pending.set(c.id,{nonce,until:Date.now()+60000,review:JSON.stringify(review)})
    return {...review,nonce}
  }
  async function place(c,nonce){
    const expected=pending.get(c.id)
    check(expected && expected.nonce===nonce && expected.until>Date.now(),409)
    pending.delete(c.id)
    available()
    const plan=prepare(c,store,env)
    check(JSON.stringify(plan.review)===expected.review,409)
    // Persist the reservation before the first await. Restart recovery never submits again.
    c.real={...plan.review,started:Date.now(),agent:env.SARVAM_AGENT_ID,version:Number(env.SARVAM_AGENT_VERSION)}
    c.status='dialling'
    delete c.message
    try{
      log(c,'Owner confirmed real call',plan.review)
    }catch(error){
      delete c.real
      c.status='approved_offline'
      c.message='Could not reserve this attempt. Check outstanding calls.'
      throw error
    }
    const controller=new AbortController()
    let timer
    try{
      const send=async()=>{
        const response=await transport(plan.url,{...plan.options,signal:controller.signal})
        if([400,401,403,404,422,429].includes(response.status))return {failed:true}
        if(response.status!==200)throw Error()
        const {attempt_id}=await response.json()
        if(!identifier(attempt_id)||all().some(x=>x.real?.attempt_id===attempt_id))throw Error()
        return {attempt_id}
      }
      const result=await Promise.race([send(),new Promise((_,reject)=>{
        timer=setTimeout(()=>{controller.abort();reject(Error())},timeout)
      })])
      if(result.failed){c.status='complete';c.real.status='failed'}
      else {c.real.attempt_id=result.attempt_id;c.status='awaiting_outcome'}
    }catch{c.status='outcome_unknown'}
    finally{clearTimeout(timer)}
    log(c,'Sarvam submission',{status:c.status,attempt_id:c.real.attempt_id,outcome:c.real.status})
    return {status:c.status}
  }
  function finish(c,status,source){
    c.status='complete'
    c.real.status=status
    c.summary='Sarvam outcome: '+status+'. Summary pending.'
    log(c,source,{status,duration:c.real.duration,attempt_id:c.real.attempt_id})
    return {status}
  }
  function manual(c,status){
    check(c.real && ['awaiting_outcome','outcome_unknown'].includes(c.status),409)
    check([...outcomes,'unknown'].includes(status))
    return finish(c,status,'Owner marked outcome')
  }
  function webhook(b){
    const data=payload(b)
    const c=all().find(x=>x.real?.attempt_id===b.attempt_id)
    check(c && c.real.hook && c.real.agent===b.app_id && c.real.version===b.app_version,404)
    const local=b.webhook_config?.metadata?.local_call_id
    check(local==null || local===c.id)
    if(c.real.received)return {duplicate:true}
    Object.assign(c.real,data,{received:true})
    c.transcript=(data.interaction_transcript||[]).map(t=>[t.role,t.en_text])
    return finish(c,data.status,'Sarvam final callback')
  }
  for(const c of all())if(c.real && c.status==='dialling'){
    c.status='outcome_unknown'
    log(c,'Interrupted request. Verify in Sarvam.')
  }
  return {review,place,manual,webhook,status:()=>({...configuration(env),used:used(),blocked:all().some(unresolved),purposes})}
}
