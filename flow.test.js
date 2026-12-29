import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {ask_muse} from './muse.js'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

test('deadline holds even if the adapter ignores cancellation',async()=>{
  assert.deepEqual(await ask_muse('test',{},[],0.03,{answer:()=>new Promise(()=>{})}),{reason:'timeout'})
})

test('local call pipeline',async t=>{
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'19438',MUSE_TEST_DB:':memory:',CALL_TTL_SECONDS:'4',MUSE_ADAPTER:'mock'}})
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
  async function begin(shareTime=true,review=true,slow=false){
    const {id}=await post('intent',{contact:'Aisha',intent:'Confirm meeting',slow})
    const {token}=await post('approve',{id,shareTime,review})
    return {id,token}
  }
  const {id,token}=await begin()
  const other=await begin(false,false)
  const question='Move earlier?'
  await post('tool/lookup',{id:other.id},token,403)
  await post('tool/lookup',{id},token+'x',403)
  await post('state',{},token,403)
  await post('tool/ask_muse',{id,question},token,409)
  assert.ok((await post('tool/lookup',{id},token)).meetingTime)
  assert.deepEqual(await post('tool/lookup',{id:other.id,permissions:['meeting.time']},other.token),{})
  const pending=await post('tool/ask_muse',{id,question},token)
  assert.deepEqual(pending,{status:'review',followUp:false})
  await post('decide',{id,action:'approve',answer:'bad'},token,403)
  const answer='Please keep our original time.'
  await post('decide',{id,action:'approve',answer})
  assert.equal((await post('tool/result',{id},token)).answer,answer)
  await post('decide',{id,action:'reject'},null,409)
  const call=(await post('state')).find(c=>c.id===id)
  assert.equal(call.transcript.at(-1)[1],answer)
  assert.ok(call.summary.includes(answer))
  assert.ok(call.audit.some(e=>e.action.includes('Edited')))
  assert.equal((await post('tool/ask_muse',{id:other.id,question},other.token)).status,'complete')
  for(const slow of [true,false]){
    const c=await begin(true,true,slow)
    await post('tool/lookup',{id:c.id},c.token)
    await post('tool/ask_muse',{id:c.id,question},c.token)
    if(!slow)await post('decide',{id:c.id,action:'reject'})
    const result=await post('tool/result',{id:c.id},c.token)
    assert.match(result.answer,/check with Devansh/)
    assert.equal((await post('state'))[0].followUp.reason,slow?'timeout':'rejected')
  }
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,call.expires-Date.now()+20)))
  await post('tool/result',{id},token,403)
  await t.test('simulator and dashboard actions share the same review queue',async()=>{
    const fields={view:{},notice:{},contact:{value:'Test'},intent:{value:'Confirm'},
      meeting:{value:'Monday'},slow:{},share:{checked:true},review:{checked:true},
      question:{value:'Can we move it earlier?'}}
    const sessionStorage={owner}
    let click
    const document={getElementById:id=>fields[id],querySelector:()=>({}),querySelectorAll:()=>[],
      activeElement:{},addEventListener:(_,fn)=>{click=fn}}
    const load=pathname=>runInNewContext('(async()=>{'+readFileSync('app.js','utf8')+'})()',
      {location:{pathname},document,sessionStorage,setInterval:()=>{},fetch:(path,init)=>fetch(new URL(path,url),init)})
    async function act(action,match){
      assert.ok(fields.view.innerHTML.includes('data-action="'+action+'"'))
      await click({target:{dataset:{action,id:sessionStorage.selected}}})
      assert.equal(fields.notice.textContent,'')
      assert.match(fields.view.innerHTML,match)
    }
    await load('/simulator')
    await act('intent',/Call brief/)
    await act('approve',/Backend tool/)
    await act('lookup',/Monday/)
    await act('ask',/proposed answer/)
    await load('/advanced')
    assert.match(fields.view.innerHTML,/Pending questions · 1/)
    fields['draft'+sessionStorage.selected]={value:'Edited reply'}
    await act('approveAnswer',/Pending questions · 0/)
    await load('/simulator')
    assert.match(fields.view.innerHTML,/Edited reply/)
    assert.match(fields.view.innerHTML,/Call summary/)
  })
})
