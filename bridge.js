import {cleanText,setCallText} from './call-text.js'
import {randomUUID} from 'node:crypto'
import {field,requireValid as check,lookup,confirmation} from './context.js'
import {providers,opening} from './providers.js'

export function brief(b,store){
  const people=store.list('contact')
  const matches=people.filter(p=>p.name===b.contact)
  const person=people.find(p=>p.id===b.contact) || (matches.length===1 && matches[0])
  check(person && !person.disabled,403)
  const {provider='sarvam',duration=b.simulated===true?180:120,cap=50}=b
  check(['sarvam','elevenlabs'].includes(provider))
  const estimate=providers[provider].estimate(duration)
  check(Number.isInteger(cap)&&cap>=estimate && cap<=100)
  const topic=cleanText(b.topic??b.call_goal)
  const c={id:randomUUID(),contact:person.name,person:person.id,revision:person.revision,level:person.level,
    simulated:b.simulated===true,selfTest:b.selfTest===true,language:field(b.language||person.language,30),
    goal:topic,provider,duration,cap,estimate,consent:person.consent,slow:b.slow===true,status:'brief',transcript:[],tasks:[],
    mustSay:[opening,...(b.instructions?[field(b.instructions)]:[])],
    mustNotSay:['No private information','No promises, bookings, payments or deadline confirmations'],
    approvedFacts:[],relevant:[]}
  for(const f of store.list('fact')){
    if(!['schedule','plans','progress'].includes(f.category))continue
    if(f.category!=='schedule' && f.title.toLowerCase()!==topic.toLowerCase())continue
    if(f.category==='schedule' && (Date.parse(f.end)<Date.now()||Date.parse(f.start)>Date.now()+86400000))continue
    const now=Date.now()
    const info=lookup([f],{...c,approvedFacts:[f.revision]},f.category==='schedule'?'get_schedule':'get_'+f.category,
      {topic,project:topic,start:new Date(now).toISOString(),end:new Date(now+86400000).toISOString()})
    if(!info.needsConfirmation){
      c.approvedFacts.push(f.revision)
      c.relevant.push({category:f.category,...info})
    }
  }
  setCallText(c,b,store)
  return c
}
export function current(c,store){
  const p=store.list('contact').find(p=>p.id===c.person)
  check(p && !p.disabled && p.revision===c.revision && (p.consent||c.simulated||c.selfTest),403)
  return p
}
export function task(c,action,details){
  const item={id:randomUUID(),action:field(action),details:field(details,2000),status:'pending'}
  c.tasks.push(item)
  return {pending:true,message:'I can pass this to Devansh for review. Nothing is confirmed.'}
}
export function runTool(c,name,b,store,log){
  check(c.person && ['active','complete'].includes(c.status),409)
  let result
  if(name==='create_pending_followup'){
    result=task(c,b.action,b.details)
    if(c.summary)c.summary+=' A follow-up is pending owner review.'
  }else{
    check(['get_schedule','check_availability','get_plans','get_progress','get_contact_context'].includes(name),404)
    result=lookup(store.list('fact'),c,name,b)
    c.lookup=true
  }
  const questions={get_schedule:'What’s on the schedule?',check_availability:'Is that time available?',
    get_plans:'What are the plans?',get_progress:'How is the project going?',create_pending_followup:'Can you confirm the next step?'}
  if(c.simulated && questions[name]){
    c.transcript.push([c.contact,questions[name]],['Sarvam',result.message||result.status||
      (result.start?'Busy from '+result.start+' to '+result.end:'Busy.')])
  }
  log(c,'Tool response',{tool:name,factsShared:result})
  return result
}
export function safeAnswer(answer){
  // Owner edits remain free-form only in the isolated simulator.
  return ['I need Devansh to confirm that.','I can pass your request to Devansh for review.'].includes(answer)?answer:confirmation.message
}
