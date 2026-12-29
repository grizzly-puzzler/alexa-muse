import {createHmac,timingSafeEqual} from 'node:crypto'
import {requireValid as check} from './context.js'

export const opening="Hello, I’m an AI assistant calling on behalf of Devansh Garg."
const inputs={get_schedule:['start','end'],check_availability:['start','end'],get_plans:['topic'],
  get_progress:['project'],get_contact_context:[],create_pending_followup:['action','details'],ask_muse:['question'],result:[]}
export const tools=Object.entries(inputs).map(([name,required])=>({name,path:'/tool/'+name,method:'POST',
  parameters:{type:'object',additionalProperties:false,required,properties:Object.fromEntries(required.map(key=>[key,{type:'string'}]))}}))
const prompt='Disclose AI identity. Use only approved tool outputs. Never confirm commitments. Request owner review for every proposed action.'
// Positive list: arbitrary owner text stays on the local brief. Never serialize the call.
const approvedLines=new Set([
  'Ask about the project update','Ask about availability','Ask for a convenient time',
  'Keep it brief','No private information','No promises, bookings, payments or deadline confirmations',
  'Do not discuss pricing','Do not share personal details'
])
function instructions(c){
  const safe=lines=>Array.isArray(lines)?lines.filter(s=>approvedLines.has(s)):[]
  return {mustSay:[opening,...safe(c.mustSay)],mustNotSay:safe(c.mustNotSay)}
}
function agentPrompt(c){
  const {mustSay,mustNotSay}=instructions(c)
  return [opening,prompt,'Must say: '+mustSay.slice(1).join('. '),'Must avoid: '+mustNotSay.join('. ')].join('\n')
}
export class VoiceProvider {
  constructor(name,env=process.env){this.name=name;this.env=env}
  estimate(seconds){
    const rate=Number(this.env[this.name.toUpperCase()+'_CENTS_PER_MINUTE']||10)
    check(Number.isSafeInteger(rate)&&rate>0 && Number.isInteger(seconds)&&seconds>0 && seconds<=300)
    return Math.ceil(seconds/60)*rate
  }
  validate(){
    for(const key of this.keys)check(this.env[key]?.trim(),503)
  }
  agent(c){return {opening,prompt:agentPrompt(c),language:c.language,maxDuration:c.duration,tools,...instructions(c)}}
  session(c){
    const {mustSay,mustNotSay}=instructions(c)
    return {bridge_id:c.id,mustSay:mustSay.join('. '),mustNotSay:mustNotSay.join('. ')}
  }
  guard(c,person){
    check(this.env.ENABLE_REAL_CALLS==='true' && c.approved===true && c.simulated===false && c.provider===this.name,403)
    check(person && !person.disabled && person.consent===true && person.number && person.id && person.id===c.person && person.revision && person.revision===c.revision &&
      c.expires>Date.now() && ['dialling','active'].includes(c.status),403)
    check(c.selfTest===true && person.number===this.env.SELF_TEST_NUMBER,403)
    check(Number.isInteger(c.cap) && this.estimate(c.duration)<=c.cap && c.cap<=100 && c.duration<=300,403)
    this.validate()
  }
  toolDefinitions(){
    return tools.map(tool=>({...tool,description:tool.name==='create_pending_followup'?'Request owner review only. Never confirm.':'Return only the scoped result.'}))
  }
  async start(c,person,transport){
    this.guard(c,person)
    check(typeof transport==='function',503)
    try{
      const response=await transport(this.outbound(c,person))
      check(response.ok)
      const data=await response.json()
      check(data.success!==false && (data.conversation_id || data.id || data.cohort_id))
      return {remoteId:data.conversation_id||data.id||data.cohort_id}
    }catch{check(false,502)}
  }
  verify(raw,headers){
    const sarvam=this.name==='sarvam'
    const header=headers[this.name+'-signature']||''
    const ts=sarvam?headers['sarvam-timestamp']:header.match(/(?:^|,)\s*t=(\d+)/)?.[1]
    const secret=this.env[this.name.toUpperCase()+'_WEBHOOK_SECRET']
    check(secret && /^\d{10}$/.test(ts) && Math.abs(Date.now()/1000-Number(ts))<300,401)
    const mac=createHmac('sha256',secret).update(ts+'.'+raw).digest()
    const signatures=sarvam?[header]:header.split(',').map(s=>s.trim()).filter(s=>s.startsWith('v0=')).map(s=>s.slice(3))
    check(signatures.some(s=>/^[a-fA-F0-9]{64}$/.test(s)&&timingSafeEqual(mac,Buffer.from(s,'hex'))),401)
    const event=JSON.parse(raw)
    const data=event.data||event
    const transcript=Array.isArray(data.transcript)?data.transcript:[]
    return {remoteId:data.conversation_id||data.call_id,bridgeId:data.user_identifier,
      status:String(data.status||event.type||'unknown').slice(0,60),
      transcript:transcript.slice(0,500).map(t=>[String(t.role||t.speaker).slice(0,30),String(t.message||t.text||'').slice(0,2000)])}
  }
}
export class MockVoiceProvider extends VoiceProvider{
  constructor(){super('mock')}
  async start(c){
    check(c.approved && c.simulated && c.status==='dialling' && c.expires>Date.now(),403)
    return {remoteId:'mock-'+c.id,opening}
  }
}
export class SarvamVoiceProvider extends VoiceProvider{
  constructor(env){super('sarvam',env);this.keys=['SARVAM_API_KEY','SARVAM_ORG_ID','SARVAM_WORKSPACE_ID','SARVAM_CAMPAIGN_ID','SARVAM_WEBHOOK_SECRET','SARVAM_CENTS_PER_MINUTE']}
  outbound(c,p){
    this.guard(c,p)
    const e=this.env
    const path=[e.SARVAM_ORG_ID,e.SARVAM_WORKSPACE_ID,e.SARVAM_CAMPAIGN_ID].map(encodeURIComponent)
    return {url:`https://apps.sarvam.ai/api/scheduling/v1/orgs/${path[0]}/workspaces/${path[1]}/campaigns/${path[2]}/cohorts/stream`,
      method:'POST',headers:{'X-API-Key':e.SARVAM_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({name:c.id,users:[{user_identifier:c.id,user_phone_number:p.number,app_variables:this.session(c)}]})}
  }
}
export class ElevenLabsVoiceProvider extends VoiceProvider{
  constructor(env){super('elevenlabs',env);this.keys=['ELEVENLABS_API_KEY','ELEVENLABS_AGENT_ID','ELEVENLABS_PHONE_ID','ELEVENLABS_WEBHOOK_SECRET','ELEVENLABS_CENTS_PER_MINUTE']}
  agent(c){
    return {name:'Muse',conversation_config:{agent:{first_message:opening,language:c.language,prompt:{prompt:agentPrompt(c)}},
      conversation:{max_duration_seconds:c.duration}}}
  }
  outbound(c,p){
    this.guard(c,p)
    const e=this.env
    return {url:'https://api.elevenlabs.io/v1/convai/twilio/outbound-call',method:'POST',
      headers:{'xi-api-key':e.ELEVENLABS_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({agent_id:e.ELEVENLABS_AGENT_ID,agent_phone_number_id:e.ELEVENLABS_PHONE_ID,to_number:p.number,
        conversation_initiation_client_data:{dynamic_variables:this.session(c)}})}
  }
}
export const providers={sarvam:new SarvamVoiceProvider(),elevenlabs:new ElevenLabsVoiceProvider(),mock:new MockVoiceProvider()}
