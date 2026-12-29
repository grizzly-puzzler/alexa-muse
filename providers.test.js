import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {SarvamVoiceProvider,ElevenLabsVoiceProvider,MockVoiceProvider,tools,opening} from './providers.js'
import {GadgetMuseAdapter} from './muse.js'
import {safeAnswer} from './bridge.js'

for(const Adapter of [SarvamVoiceProvider,ElevenLabsVoiceProvider]){
  const env={}
  const adapter=new Adapter(env)
  const c={approved:true,simulated:false,person:randomUUID(),id:randomUUID(),provider:adapter.name,selfTest:true,duration:120,cap:30,
    status:'active',expires:Date.now()+60000,revision:randomUUID(),language:'en'}
  const p={id:c.person,number:'synthetic-routing-fixture',consent:true,notes:'hidden note',revision:c.revision}
  test(adapter.name+' gates consent, mode, configuration, time, cost and approval',async()=>{
    assert.throws(()=>adapter.outbound(c,p),{status:403})
    const never=()=>assert.fail('transport reached')
    await assert.rejects(adapter.start(c,p,never),{status:403})
    env.ENABLE_REAL_CALLS='true'
    env.SELF_TEST_NUMBER=p.number
    await assert.rejects(adapter.start(c,p,never),{status:503})
    for(const k of adapter.keys)env[k]=k.endsWith('MINUTE')?'10':randomUUID()
    for(const change of [{approved:false},{simulated:true},{selfTest:false},{cap:1},{cap:101},{duration:301},{expires:0},{status:'brief'}])
      await assert.rejects(adapter.start({...c,...change},p,never),e=>[400,403].includes(e.status))
    for(const change of [{consent:false},{disabled:true},{id:randomUUID()},{number:'wrong'},{revision:'old'}])
      await assert.rejects(adapter.start(c,{...p,...change},never),{status:403})
    assert.match(JSON.stringify(adapter.agent(c)),/AI assistant/)
    assert.ok(tools.some(x=>x.name==='ask_muse'))
    let seen
    const result=await adapter.start(c,p,async request=>{
      seen=request
      return Response.json(adapter.name==='sarvam'?{cohort_id:c.id}:{success:true,conversation_id:c.id})
    })
    assert.equal(result.remoteId,c.id)
    assert.ok(seen.body.includes(p.number))
    assert.ok(!seen.body.includes(p.notes))
    assert.equal(seen.method,'POST')
    const body=JSON.parse(seen.body)
    if(adapter.name==='sarvam')assert.equal(body.users[0].user_identifier,c.id)
    else assert.equal(body.conversation_initiation_client_data.dynamic_variables.bridge_id,c.id)
    await assert.rejects(adapter.start(c,p,async()=>new Response('',{status:503})),{status:502})
    await assert.rejects(adapter.start(c,p,async()=>Response.json({success:false})),{status:502})
    await assert.rejects(adapter.start(c,p),{status:503})
  })
  test(adapter.name+' validates signature, freshness and transcript',()=>{
    const secret=randomUUID()
    const provider=new Adapter({[adapter.name.toUpperCase()+'_WEBHOOK_SECRET']:secret})
    const raw=JSON.stringify({data:{status:'done',transcript:[{role:'agent',message:opening}]}})
    function signed(t){
      const mac=createHmac('sha256',secret).update(t+'.'+raw).digest('hex')
      return adapter.name==='sarvam'?{'sarvam-signature':mac,'sarvam-timestamp':String(t)}:{'elevenlabs-signature':'t='+t+',v0='+mac}
    }
    const t=Math.floor(Date.now()/1000)
    assert.throws(()=>provider.verify(raw,{}),{status:401})
    assert.throws(()=>provider.verify(raw+' ',signed(t)),{status:401})
    assert.throws(()=>provider.verify(raw,signed(t-400)),{status:401})
    assert.deepEqual(provider.verify(raw,signed(t)).transcript,[['agent',opening]])
  })
}
test('mock requires approval, Gadget defaults off, arbitrary live answers blocked',async()=>{
  await assert.rejects(new MockVoiceProvider().start({simulated:true}))
  delete process.env.GADGET_ALLOW_ARGV
  await assert.rejects(new GadgetMuseAdapter().answer('test'))
  assert.equal(safeAnswer('I promise to pay'), 'Needs Devansh confirmation.')
})
