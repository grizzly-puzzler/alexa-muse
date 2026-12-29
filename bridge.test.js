import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {current} from './bridge.js'
import {lookup,contact,fact} from './context.js'

const now=Date.now()
const iso=ms=>new Date(now+ms).toISOString()
const range={start:iso(0),end:iso(86400000)}
const row={category:'schedule',title:'Demo Orbit',details:'secret detail',source:'private source',
  phrase:'Busy',start:iso(60000),end:iso(3600000),private:false}
test('consent is independent of provider configuration and simulation mode',()=>{
  const p={id:'demo',revision:'initial',consent:false}
  const c={person:p.id,revision:p.revision}
  const store={list:()=>[p]}
  assert.throws(()=>current(c,store),{status:403})
  assert.equal(current({...c,simulated:true},store),p)
  assert.equal(current({...c,selfTest:true},store),p)
  p.consent=true
  assert.equal(current(c,store),p)
  p.revision='changed'
  assert.throws(()=>current(c,store),{status:403})
})
test('schedule visibility, stale and private records, scoped topics',()=>{
  const f=fact(row)
  const c={approvedFacts:[f.revision]}
  const read=(change={},args=range)=>lookup([{...f,...change}],c,'get_schedule',args)
  assert.equal(read().start,f.start)
  for(const x of [{private:true},{expiry:iso(-1000)},{updated:iso(-31*86400000)},{revision:'changed'}])
    assert.ok(read(x).needsConfirmation)
  assert.ok(read({},{start:iso(4000000),end:iso(5000000)}).needsConfirmation)
  assert.throws(()=>read({},{...range,end:iso(90000000)}))
  assert.throws(()=>fact({...row,phrase:'password'}))
  assert.throws(()=>contact({name:'Demo',number:'invalid'}))
  assert.deepEqual(lookup([f],c,'check_availability',range),{availability:'busy'})
  assert.ok(lookup([f],c,'get_progress',{project:'Other'}).needsConfirmation)
})
test('context bridge with isolated SQLite and mock transport',async t=>{
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'19439',MUSE_TEST_DB:':memory:',
    ENABLE_REAL_CALLS:'false',MUSE_ADAPTER:'mock',CALL_TTL_SECONDS:'900',SARVAM_CENTS_PER_MINUTE:'10',ELEVENLABS_CENTS_PER_MINUTE:'10'}})
  t.after(()=>child.kill())
  child.stderr.pipe(process.stderr)
  const [line]=await once(child.stdout,'data')
  const [url,owner]=line.toString().trim().replace(/^Open /,'').split('#')
  async function post(path,b={},token=null,status=200){
    const r=await fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',
      ...(token===null?{'X-Owner':owner}:{Authorization:'Bearer '+token})},body:JSON.stringify(b)})
    assert.equal(r.status,status,path)
    return r.json()
  }
  const lib=await post('library')
  const base={contact:lib.contacts[0].id,topic:'Demo Orbit',simulated:true}
  await t.test('no token before approval, consent, caps and webhook rejection',async()=>{
    const request=await post('intents/call',{...base,simulated:false})
    assert.ok(!request.token)
    await post('approve',{id:request.id},null,403)
    for(const change of [{cap:1},{cap:101},{duration:301},{provider:'unknown'}])
      await post('intents/call',{...base,...change},null,400)
    for(const p of ['sarvam','elevenlabs'])await post('webhooks/'+p,{},null,401)
    await post('intent',{simulated:false},null,403)
  })
  await t.test('contact notes, token isolation, revocation and import',async()=>{
    const p={name:'Demo Birch',notes:'hidden note',level:'work'}
    const person=await post('contact',p)
    const c=await post('intents/call',{...base,contact:person.id})
    assert.ok(c.relevant.some(f=>f.category==='schedule'&&f.availability==='busy'))
    const {id}=c
    const {token}=await post('approve',{id})
    assert.deepEqual(await post('tool/get_contact_context',{id},token),{consent:false})
    assert.equal((await post('tool/get_schedule',{id,...range},token)).availability,'busy')
    assert.equal((await post('tool/get_progress',{id,project:base.topic},token)).status,'Draft in progress')
    await post('library',{},token,403)
    const other=await post('intents/call',base)
    await post('approve',{id:other.id})
    await post('tool/get_contact_context',{id:other.id},token,403)
    await post('contact',{...p,...person,disabled:true})
    await post('tool/get_contact_context',{id},token,403)
    await post('contact',{...person,remove:true})
    await post('import',{facts:lib.facts})
    assert.equal((await post('library')).facts.length,lib.facts.length)
    await post('import',{facts:[{...row,updated:iso(10000000)}]},null,400)
    await post('retention',{days:0},null,400)
    await post('retention',{days:14})
    assert.equal((await post('library')).days,14)
  })
  await t.test('full simulator actions, edited answer, pending commitment and repeat escalation',async()=>{
    const fields={view:{},notice:{},person:{value:base.contact},topic:{value:base.topic},instructions:{value:''},
      provider:{value:'elevenlabs'},cap:{value:'50'},duration:{value:'180'},delay:{},question:{value:'Can we move this earlier?'}}
    let click
    const sessionStorage={owner}
    const document={getElementById:id=>fields[id],querySelector:()=>({}),querySelectorAll:()=>[],
      activeElement:{},addEventListener:(_,fn)=>{click=fn}}
    const load=pathname=>runInNewContext('(async()=>{'+readFileSync('app.js','utf8')+'})()',
      {location:{pathname},document,sessionStorage,setInterval:()=>{},fetch:(path,init)=>fetch(new URL(path,url),init)})
    async function act(action,match,id=sessionStorage.selected){
      assert.ok(fields.view.innerHTML.includes('data-action="'+action+'"'),action)
      await click({target:{dataset:{action,id}}})
      assert.equal(fields.notice.textContent,'')
      assert.match(fields.view.innerHTML,match)
    }
    await load('/contacts')
    assert.match(fields.view.innerHTML,/Demo Finch/)
    assert.doesNotMatch(fields.view.innerHTML,/Sharing level|Allowed audiences/)
    const trip={type:'schedule',source:'Muse',title:'Demo trip',details:'Local only',
      share_text:'Devansh has a family trip',sharing_level:'friend',updated_at:iso(-60000),
      start:iso(86400000),end:iso(4*86400000),expires_at:iso(5*86400000)}
    await post('pack',{items:[trip]})
    const exported=await post('pack')
    assert.equal(exported.items[0].share_text,trip.share_text)
    assert.ok(!('sharing_level' in exported.items[0]))
    await load('/context')
    assert.match(fields.view.innerHTML,/Demo trip/)
    assert.match(fields.view.innerHTML,/1 fresh · Imported/)
    assert.doesNotMatch(fields.view.innerHTML,/Sharing level|Allowed audiences/)
    assert.match(fields.view.innerHTML,/Demo Orbit/)
    await load('/simulator')
    fields.manualContext={value:'The draft is ready for review.'}
    await act('bridge',/Must say/)
    assert.match(fields.view.innerHTML,/The draft is ready for review/)
    const id=sessionStorage.selected
    await act('begin',/AI assistant/)
    await act('conversation',/Draft in progress/)
    assert.match(fields.view.innerHTML,/Planning underway/)
    assert.match(fields.view.innerHTML,/Busy from/)
    await act('ask',/proposed answer/)
    await load('/advanced')
    fields['draft'+id]={value:'Please wait for review.'}
    await act('approveAnswer',/Please wait for review/)
    await load('/simulator')
    await act('commitment',/Nothing is confirmed/)
    await act('ask',/proposed answer/)
    await post('decide',{id,round:1,action:'reject'},null,409)
    await act('reject',/Follow-up created/)
    const c=(await post('state'))[0]
    assert.equal(c.round,2)
    assert.equal(c.tasks[0].status,'pending')
    assert.ok(c.summary)
    assert.equal(c.audit.filter(e=>e.action==='Question sent to Muse').length,2)
    await load('/advanced')
    await act('approved',/Follow-ups · 1/,id+':'+c.tasks[0].id)
    await post('task',{id,task:c.tasks[0].id,decision:'approved'},null,409)
    for(let i=c.usage.length;i<60;i++)await post('tool/result',{id},sessionStorage[id])
    await post('tool/result',{id},sessionStorage[id],429)
  })
})
