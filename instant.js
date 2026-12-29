import {poller,sanitize} from './analytics.js'
import {randomUUID,timingSafeEqual,createHash} from 'node:crypto'
import {isIP} from 'node:net'
import {brief,current} from './bridge.js'
import {purposes,verifyCallText,cleanText} from './call-text.js'
export {purposes}
import {requireValid as check} from './context.js'
import {suggest} from './pack.js'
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
  const duration=Number(e.MAX_CALL_DURATION_SECONDS??60)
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

function variables(c,store){
  verifyCallText(c,store)
  check(/^[\p{L}\p{M} .’'-]{1,60}$/u.test(c.contact) && c.contact.split(/\s+/).length<=5,422)
  return {user_name:c.contact,call_goal:c.goal,approved_context:c.approved_context}
}

const languageFor=c=>/^(hi([-_]IN)?|hindi|हिन्दी|हिंदी)$/i.test(c.language)?'Hindi':'English'
const cost=(c,config)=>(Math.ceil(c.duration/60)*config.rate).toFixed(2)
function prepare(c,store,e){
  const config=configuration(e)
  check(config.enabled && config.ready,403)
  check(c.status==='approved_offline' && c.approved===true && c.simulated===false && c.provider==='sarvam' && !c.real,409)
  const p=current(c,store)
  check(p.consent && phone(p.number) && p.name===c.contact,403)
  check(!(config.self||c.selfTest) || p.number===e.SELF_TEST_PHONE_NUMBER,403)
  check(integer(c.duration)&&c.duration<=config.duration && c.estimate<=c.cap,422)
  const language=languageFor(c)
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
    maxINR:cost(c,config)}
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

export function instant({runs,store,log,env=process.env,transport=fetch,timeout=12000,persist,live}){
  const pending=new Map()
  // Only the latest home preview is redeemable. Never persist a preview as a call.
  let ticket
  function build(input){
    const config=configuration(env)
    const person=store.list('contact').find(p=>p.id===input.contact)
    check(person&&!person.disabled,403)
    const goal=cleanText(input.topic)
    const info=suggest(store,person,goal)
    const c=brief({contact:person.id,topic:goal,duration:Math.min(60,config.duration),
      approved_context:input.context?cleanText(input.context,true):info.text},store)
    const eligible=person.consent && phone(person.number) && (config.self?person.number===env.SELF_TEST_PHONE_NUMBER:person.trusted===true)
    const blocked=all().some(unresolved)||used()>=config.limit
    const card={contact:c.contact,destination:phone(person.number)?mask(person.number):'No number',goal,
      language:languageFor(c),duration:c.duration,maxINR:cost(c,config),self:config.self,context:c.approved_context,
      matched:info.matched,warning:info.warning,updated:info.updated,
      reason:!config.enabled?'Real calling is off.':!config.ready?'Check Sarvam settings in Advanced.':
        !eligible?'Check consent, number and self-test or trusted status in Advanced.':blocked?'Check pending calls and daily limits in Advanced.':''}
    if(input.live===true){
      check(live&&eligible,422)
      card.live=live.preview(goal,!config.enabled)
    }
    const binding=JSON.stringify([card,person.revision,c.approvedFacts,info,config,
      Object.keys(env).filter(k=>/^(SARVAM_|SELF_TEST_|REAL_CALLING_|MAX_|ESTIMATED_COST_)/.test(k)).sort().map(k=>[k,env[k]])])
    return {c,card,binding}
  }
  function preview(input){
    ticket=null
    check(input.context==null||typeof input.context==='string')
    const {card,binding}=build(input)
    const nonce=randomUUID()
    if(!card.reason)ticket={nonce,until:Date.now()+60000,input:{...input},binding}
    return {...card,nonce}
  }
  async function confirm({nonce,confirmed,...extra}){
    check(confirmed===true&&ticket&&ticket.nonce===nonce,409)
    const saved=ticket
    ticket=null
    check(!Object.keys(extra).length&&saved.until>Date.now(),409)
    const {c,card,binding}=build(saved.input)
    check(!card.reason&&binding===saved.binding,409)
    available()
    Object.assign(c,{approved:true,status:'approved_offline',quick:true,selfTest:card.self})
    const reviewed=review(c)
    runs.set(c.id,c)
    try{return await place(c,reviewed.nonce,card.live)}
    catch(error){if(!c.real)runs.delete(c.id);throw error}
  }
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
  async function place(c,nonce,permission){
    const expected=pending.get(c.id)
    check(expected && expected.nonce===nonce && expected.until>Date.now(),409)
    pending.delete(c.id)
    available()
    const plan=prepare(c,store,env)
    check(JSON.stringify(plan.review)===expected.review,409)
    // Persist the reservation before the first await. Restart recovery never submits again.
    c.real={...plan.review,maxDuration:plan.review.duration,duration:null,started:Date.now(),agent:env.SARVAM_AGENT_ID,version:Number(env.SARVAM_AGENT_VERSION)}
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
        if(permission&&c.quick){
          const body=JSON.parse(plan.options.body)
          body.app_config.agent_variables.context_session=live.issue(c,permission)
          plan.options.body=JSON.stringify(body)
        }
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
    if(c.real.attempt_id)analytics.start(c)
    return {status:c.status}
  }
  function finish(c,status,source){
    c.status='complete'
    c.real.status=status
    c.summary=c.real.final_agent_variables?.outcome_summary||'Sarvam outcome: '+status+'. Summary pending.'
    log(c,source,{status,duration:c.real.duration,attempt_id:c.real.attempt_id})
    return {status}
  }
  function manual(c,status){
    check(c.real && ['awaiting_outcome','outcome_unknown'].includes(c.status),409)
    check([...outcomes,'unknown'].includes(status))
    c.real.manual=true
    return finish(c,status,'Owner marked outcome')
  }
  function webhook(b){
    const data=payload(b)
    const c=all().find(x=>x.real?.attempt_id===b.attempt_id)
    check(c && c.real.hook && c.real.agent===b.app_id && c.real.version===b.app_version,404)
    const local=b.webhook_config?.metadata?.local_call_id
    check(local==null || local===c.id)
    return apply(c,sanitize(data),'Sarvam final callback')
  }
  function apply(c,data,source){
    const r=c.real
    if(r.manual&&r.status!=='unknown'&&r.status!==data.status)return {duplicate:true}
    if(r.received && (r.status!==data.status || (r.interaction_id && data.interaction_id && r.interaction_id!==data.interaction_id)))return {duplicate:true}
    const merged={...r,received:true,status:data.status}
    for(const key of ['duration','interaction_id','failure_reason'])if(merged[key]==null||(!r.received&&key==='duration'))merged[key]=data[key]
    merged.final_agent_variables={...r.final_agent_variables}
    for(const [key,value] of Object.entries(data.final_agent_variables))if(!merged.final_agent_variables[key])merged.final_agent_variables[key]=value
    if(!r.interaction_transcript?.length)merged.interaction_transcript=data.interaction_transcript
    if(r.received && JSON.stringify(merged)===JSON.stringify(r))return {duplicate:true}
    c.real=merged
    if(merged.interaction_transcript.length)c.transcript=merged.interaction_transcript.map(t=>[t.role,t.en_text])
    return finish(c,data.status,source)
  }
  const analytics=poller({env,transport,apply,log,persist})
  for(const c of all())if(c.real && c.status==='dialling'){
    c.status='outcome_unknown'
    log(c,'Interrupted request. Verify in Sarvam.')
  }
  for(const c of all())if(c.real && !env.MUSE_TEST_DB)analytics.start(c)
  return {preview,confirm,review,place,manual,webhook,refresh:analytics.refresh,status:()=>({...configuration(env),used:used(),blocked:all().some(unresolved),purposes})}
}
