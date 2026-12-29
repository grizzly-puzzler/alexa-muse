import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {LaptopVoiceAdapter,ManualInputAdapter,EchoVoiceAdapter,BrowserSpeechToText,LocalSpeechToText,parseCommand} from './input.js'
import {GadgetMuseAdapter} from './muse.js'
import {providers,opening} from './providers.js'
import {mountTalk} from './talk.js'

const roster=['Demo Finch','Demo Fly','Dad'].map(name=>({name,id:randomUUID()}))
const command='Call Demo Finch about Demo Orbit'
test('exact, partial and one-edit matches parse supported commands',()=>{
  for(const text of [command,'Call Finch about Demo Orbit','call Demo Finxh about Demo Orbit.']){
    const {intent}=parseCommand(text,roster)
    assert.equal(intent.contact,roster[0].id)
    assert.equal(intent.topic,'Demo Orbit')
    assert.equal(intent.simulated,false)
  }
  assert.equal(parseCommand('Call Dad about tomorrow’s plan',roster).intent.topic,'tomorrow’s plan')
  assert.equal(parseCommand('Prepare a call to Demo Finch about the project update',roster).intent.topic,'the project update')
})
test('ambiguous, missing and disabled contacts require clarification',()=>{
  const ambiguous='Call Demo about plans'
  assert.equal(parseCommand(ambiguous,roster).choices.length,2)
  assert.equal(parseCommand(ambiguous,roster,{},roster[1].id).intent.contact,roster[1].id)
  for(const text of [ambiguous,'Call Nobody about plans','Call Dad','Call about plans'])
    assert.ok(parseCommand(text,roster).clarify)
  assert.ok(parseCommand(command,[{...roster[0],disabled:true}]).clarify)
})
test('one-shot browser fixture, typed input and Echo normalize identically',async()=>{
  class Recognition{
    start(){
      assert.equal(this.continuous,false)
      this.onresult({results:[[{transcript:command}]]})
      this.onend()
    }
  }
  const laptop=new LaptopVoiceAdapter(new BrowserSpeechToText(Recognition))
  const typed=new ManualInputAdapter().normalize(command,roster)
  const echo=new EchoVoiceAdapter()
  assert.deepEqual(laptop.normalize(await laptop.listen(),roster),typed)
  assert.deepEqual(echo.normalize(command,roster),typed)
  assert.throws(()=>echo.listen())
  assert.throws(()=>new LocalSpeechToText().recognize())
  assert.equal(typeof GadgetMuseAdapter.prototype.answer,'function')
  class Denied{start(){this.onerror({error:'not-allowed'})}}
  await assert.rejects(new BrowserSpeechToText(Denied).recognize(),/not-allowed/)
})
for(const provider of [providers.sarvam,providers.elevenlabs]){
  test(provider.name+' keeps disclosure first and excludes private fields',()=>{
    const secret=randomUUID()
    const c={id:randomUUID(),language:'en',duration:60,number:'routing-fixture',notes:'owner notes',owner:secret,
      relevant:[{details:'private context'}],mustSay:['Keep it brief',secret,'owner notes','routing-fixture'],
      mustNotSay:['Do not discuss pricing','private context']}
    for(const data of [provider.agent(c),provider.session(c)]){
      const value=JSON.stringify(data)
      assert.ok(value.indexOf(opening)>=0 && value.indexOf(opening)<value.indexOf('Keep it brief'))
      assert.match(value,/Do not discuss pricing/)
      for(const hidden of [secret,c.number,c.notes,'private context'])assert.ok(!value.includes(hidden))
    }
  })
}
test('preview is read only, creation is separate, offline approval cannot start or authorize tools',async t=>{
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'19440',MAX_CALL_DURATION_SECONDS:'60',MUSE_TEST_DB:':memory:',
    ENABLE_REAL_CALLS:'false',MUSE_ADAPTER:'mock',SARVAM_CENTS_PER_MINUTE:'10'}})
  t.after(()=>child.kill())
  const [line]=await once(child.stdout,'data')
  const [url,owner]=line.toString().trim().replace(/^Open /,'').split('#')
  async function post(path,body={},status=200){
    const r=await fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json','X-Owner':owner},
      body:JSON.stringify(body)})
    assert.equal(r.status,status,path)
    return r.json()
  }
  const p=(await post('library')).contacts[0]
  await post('contact',{...p,consent:true})
  const {intent}=parseCommand(command,[p])
  const preview=await post('intents/preview',intent)
  assert.equal(preview.duration,60)
  await post('intents/call',{...intent,duration:61},422)
  assert.ok(preview.consent && preview.relevant.length)
  assert.equal((await post('state')).length,0)
  await post('intents/call',{...intent,preview:preview.preview,topic:'changed'},409)
  const brief=await post('intents/call',{...intent,preview:preview.preview})
  assert.equal(brief.status,'brief')
  assert.ok(!brief.approved && !brief.token && !brief.remoteId)
  assert.match(brief.confirmation,/Please review/)
  const {id}=brief
  const result=await post('approve',{id})
  assert.equal(result.status,'approved_offline')
  assert.match(result.message,/not dialled/)
  assert.ok(!result.token)
  const [stored]=await post('state')
  assert.equal(stored.status,'approved_offline')
  assert.ok(!stored.remoteId && !stored.expires)
  assert.deepEqual(stored.transcript,[])
  await post('tool/get_contact_context',{id},403)
  await post('approve',{id},409)
})

test('typed dashboard without speech APIs previews first and only creates on request',async t=>{
  const elements={}
  const root={
    querySelector(selector){
      return elements[selector]??={replaceChildren(){this.child=null},append(child){this.child=child}}
    },
    querySelectorAll(){return []},
    addEventListener(name,fn){this[name]=fn}
  }
  globalThis.window={}
  globalThis.document={createElement:()=>({})}
  t.after(()=>{delete globalThis.window;delete globalThis.document})
  const actions=[]
  const api=async(path,data)=>{
    actions.push(path)
    if(path==='library')return {contacts:roster}
    assert.equal(data.contact,roster[0].id)
    assert.equal(data.approved_context,'Dinner is planned for 7 pm.')
    if(path==='intents/preview')return {contact:'Demo Finch',goal:data.topic,approved_context:data.approved_context,relevant:[],preview:'fixture'}
    assert.equal(data.preview,'fixture')
    return {confirmation:'Brief prepared.'}
  }
  mountTalk(root,api,async()=>actions.push('refresh'))
  assert.equal(elements['#listen'].disabled,true)
  elements['#command'].value=command
  root.querySelector('#approvedContext').value='Dinner is planned for 7 pm.'
  await elements['#preview'].onclick()
  assert.match(elements['#proposal'].textContent,/Dinner is planned for 7 pm/)
  assert.deepEqual(actions,['library','intents/preview'])
  const stale=elements['#proposal'].child
  root.input({target:elements['#command']})
  await stale.onclick()
  assert.equal(actions.length,2)
  await elements['#preview'].onclick()
  await elements['#proposal'].child.onclick()
  assert.deepEqual(actions.slice(-2),['intents/call','refresh'])
  assert.match(elements['#feedback'].textContent,/No call was placed/)
  assert.equal(elements['#approvedContext'].value,'No details confirmed. Ask Devansh.')
})
