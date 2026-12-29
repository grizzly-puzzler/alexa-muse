const $=id=>document.getElementById(id)
const sim=location.pathname==='/simulator'
document.querySelector('nav a[href="'+location.pathname+'"]').className='active'
if(location.hash){
  sessionStorage.owner=location.hash.slice(1)
  history.replaceState(null,'',location.pathname)
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const managing=['/contacts','/context'].includes(location.pathname)
let lib,editing='',calls=[]
let previous='',busy=false,selected=sessionStorage.selected
async function api(path,data={},token){
  const response=await fetch('/'+path,{method:'POST',headers:{
    'Content-Type':'application/json',...(path.startsWith('tool/')?{Authorization:'Bearer '+token}:{'X-Owner':sessionStorage.owner||''})
  },body:JSON.stringify(data)})
  if(response.status===422)throw Error('Use a safe, single-line goal (3–160 characters) and context (up to 500). Exclude private data, links, numbers and instructions that override safety. Check the display name and duration cap.')
  if(!response.ok && path.startsWith('real/'))throw Error(({
    403:'Check the owner link, enabled settings, consent and exact self-test destination.',
    409:'Check outstanding attempts, call status and confirmation expiry before continuing.',
    429:'The rolling 24-hour attempt limit has been reached.'
  })[response.status]||'Check call history and Sarvam before taking any further action.')
  if(!response.ok) throw Error(response.status===403?'Access denied. Check the owner link, consent and call expiry.':'Request declined. Check the fields and current call status.')
  return response.json()
}
const btn=(action,text,id='',cls='')=>`<button class="${cls}" data-action="${action}" data-id="${id}">${text}</button>`
const flag=(id,label,checked=true)=>`<label><input type="checkbox" id="${id}" ${checked?'checked':''}> ${label}</label>`
function review(c){
  return `<section class="hero"><div class="tag">Awaiting your approval · ${c.simulated?'Simulation':'Live'}</div>
  <h2>${esc(c.contact)}</h2><p>“${esc(c.question)}”</p>
  <label>Muse’s proposed answer<textarea id="draft${c.id}" rows="4" maxlength="2000">${esc(c.proposal)}</textarea></label>
  <div class="row">${btn('approveAnswer','Approve & release',c.id)}${btn('reject','Reject',c.id,'alt')}</div></section>`
}
function record(c){
  return `<section><div class="tag">${c.simulated?'Mock ':''}${esc(c.provider||'Sarvam')} · ${c.status}</div><h2>Transcript</h2>
  ${c.transcript.map(([name,line])=>`<div class="bubble ${name==='Sarvam'?'me':''}"><b>${esc(name==='Sarvam' && c.provider?c.provider:name)}</b>${esc(line)}</div>`).join('')||'<p>No transcript recorded.</p>'}
  ${c.summary?`<article><h3>Call summary</h3>${esc(c.summary)}</article>`:''}
  ${c.person?c.audit.filter(e=>e.action==='Tool response').map(e=>`<article><div class="tag">${esc(e.detail.tool)}</div>${esc(JSON.stringify(e.detail.factsShared))}</article>`).join(''):''}
  <details id="log${c.id}"><summary>Audit log · ${c.audit.length} events</summary>
  ${c.audit.map(e=>`<article><time>${new Date(e.at).toLocaleString()}</time><br><b>${esc(e.action)}</b><pre>${esc(JSON.stringify(e.detail,null,2))}</pre></article>`).join('')}</details></section>`
}
function confirmDial(r){
  const dialog=document.createElement('dialog')
  dialog.setAttribute('aria-label','Confirm paid Sarvam call')
  dialog.innerHTML=`<form method="dialog">
    <div class="tag">Paid outbound · ${r.self?'Self-test only':'Live calling'}</div>
    <h2>Place real call?</h2>
    <p>${esc(r.provider)} · ${esc(r.destination)} · ${esc(r.language)}</p>
    <h3>Goal</h3><p>${esc(r.goal)}</p>
    <h3>Approved context for this call</h3><p>${esc(r.context)}</p>
    <h3>Estimated maximum ₹${esc(r.maxINR)} · ${r.duration} seconds</h3>
    <label><input type="checkbox" required> I verified that the committed agent discloses its AI identity and Sarvam’s call limit is at most ${r.duration} seconds.</label>
    <div class="row"><button value="cancel" formnovalidate autofocus>Cancel</button>
    <button value="place" class="alt">Place real call</button></div></form>`
  document.body.append(dialog)
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='place')}
    dialog.showModal()
  })
}
function sarvamPanel(all){
  const s=lib.sarvam
  if(!s)return ''
  const mode=!s.enabled?'Disabled':s.self?'Self-test only':'Enabled'
  const attempts=all.filter(c=>c.real)
  const used=attempts.filter(c=>c.real.started>Date.now()-86400000).length
  const open=attempts.some(c=>c.status!=='complete')
  return `<section class="line"><div class="row"><h2>Sarvam · Real calling</h2><b>${mode}</b></div>
    <p>${s.ready?'Configuration present':'Missing or invalid settings'} · ${used} / ${s.limit} attempts in 24h · ${s.duration}s maximum</p>
    <p>Context pack · ${packStatus()}</p>
    ${lib.live?`<details id="live-status"><summary>Live context · ${lib.live.configured?'Configured':'Not configured'} · ${lib.live.count} eligible excerpts</summary>
    <p>Public URL ${lib.live.url?'configured':'missing or invalid'} · Embeddings ${esc(lib.live.embeddings)} · Indexed ${localTime(lib.live.indexed)}</p>
    <p>Recent lookups · time, match ID and processing time</p>
    ${attempts.flatMap(c=>c.audit||[]).filter(e=>e.action==='Live context').sort((a,b)=>b.at.localeCompare(a.at)).slice(0,10).map(e=>'<p>'+localTime(e.at)+' · '+(e.detail.found?'Found '+esc(e.detail.item):'No match')+' · '+e.detail.ms+' ms</p>').join('')||'No lookups yet'}</details>`:''}
    <p>Latest call · ${esc(attempts.sort((a,b)=>b.real.started-a.real.started)[0]?.real.diagnostic||'No real calls yet')}</p>
    ${open?'<p>Another real call is blocked pending the previous outcome.</p>':''}
    <details id="config"><summary>Configuration and example goals</summary>
    ${Object.entries(s.checks).map(([k,v])=>`<div class="row"><code>${esc(k)}</code><b>${v?'Configured':'Missing or invalid'}</b></div>`).join('')}
    <p>${s.hook?'Callback configured — verify delivery in Sarvam.':'Optional webhook absent. Check transcripts in Sarvam.'}</p>
    <p>Custom topics supported. Examples · ${s.purposes.map(esc).join(' · ')}</p></details></section>
    ${all.filter(c=>c.status==='approved_offline'&&c.provider==='sarvam'&&c.briefText).map(c=>`<section>
    <div class="tag">Approved · Not dialled</div><h3>${esc(c.contact)} · ${esc(c.goal)}</h3>
    ${s.enabled&&s.ready&&!open&&used<s.limit?btn('reviewReal','Review real call',c.id):'<p>Real dialling unavailable. Check settings and outstanding attempts.</p>'}</section>`).join('')}
    ${attempts.map(c=>`<section><div class="tag">Sarvam · ${esc((c.real.status||c.status).replaceAll('_',' '))}</div>
    <h3>${esc(c.real.destination)} · ${esc(c.real.goal)}</h3>
    <p>Started ${new Date(c.real.started).toLocaleString()} · Attempt ${esc(c.real.attempt_id||'unverified')}</p>
    <p>${esc(c.real.diagnostic)}</p>
    ${c.real.attempt_id?btn('refreshReal','Refresh Analytics',c.id):''}
    ${c.status==='outcome_unknown'?'<p>Outcome unknown. Do not retry. Check Sarvam first.</p>':''}
    ${!c.real.hook?'<p>Analytics checks for results without a webhook. Verify in Sarvam before manually marking an outcome.</p>':''}
    ${c.real.duration!=null?'<p>Duration '+c.real.duration+' seconds</p>':''}
    ${['outcome_unknown','awaiting_outcome'].includes(c.status)?pick('outcome'+c.id,'Outcome after checking Sarvam',['connected','no_answer','busy','failed','unknown'],'unknown')+btn('markReal','Mark outcome',c.id):''}</section>`).join('')}`
}
function dashboard(all){
  const running=all.filter(c=>['active','waiting','review'].includes(c.status))
  const pending=all.filter(c=>c.status==='review')
  const follow=all.filter(c=>c.followUp&&!c.tasks)
  return `<div class="row"><div><h1>Call dashboard</h1>Review answers before the voice assistant speaks.</div><a class="btn" href="/simulator">＋ Simulate call</a></div>
  <div class="metrics">
    <div><b>${running.length}</b> In progress</div><div><b>${lib.contacts.length}</b> Contacts</div>
    <div><b>${lib.facts.length}</b> Context records</div><div><b>${all.filter(c=>c.status==='complete').length}</b> Completed</div>
  </div>
  ${sarvamPanel(all)}
  <div class="grid"><div><h2>Pending questions · ${pending.length}</h2>
  ${pending.map(review).join('')||'<section class="empty"><span>✓</span><h3>All caught up</h3><p>New answers will appear here for approval.</p></section>'}
  ${all.filter(c=>c.person&&c.status==='brief').map(briefView).join('')}<section><h2>Call history · ${all.length}</h2>${all.map(c=>`<details id="history${c.id}"><summary>${esc(c.contact)} · ${c.status} · ${new Date(c.audit[0].at).toLocaleString()}</summary>${c.person?briefView(c):''}${record(c)}</details>`).join('')||'<p>No calls yet.</p>'}</section></div>
  <section><h2>Follow-ups · ${follow.length+all.flatMap(c=>c.tasks||[]).filter(t=>t.status==='pending').length}</h2>${tasks(all)}${follow.map(c=>`<article><div class="tag">${c.followUp.reason} · ${c.simulated?'Simulation':'Live'}</div><b>${esc(c.contact)}</b><p>${esc(c.question)}</p></article>`).join('')||(tasks(all)?'':'<p>No outstanding questions for Devansh.</p>')}</section></div>`
}
function simulator(c){
  let step=''
  if(c?.person && c.status==='brief')step=briefView(c)
  else if(c?.person && c.status==='active' && !c.lookup)step=`<section><h2>Explore the brief</h2><p>Ask about the schedule, plans and project progress.</p>${btn('conversation','Run conversation',c.id)}</section>`
  else if(!c) step=startForm()+`<section><div class="tag">01 / Echo intent</div><h2>Quick meeting test</h2>
    <label>Contact<input id="contact" value="Demo Finch" maxlength="80"></label>
    <label>Voice command<input id="intent" value="Call Demo Finch to confirm our meeting." maxlength="300"></label>
    <label>Calendar entry<input id="meeting" value="Thursday at 3 PM" maxlength="100"></label>
    ${flag('slow','Simulate a Muse timeout',false)}${btn('intent','Generate call brief →')}</section>`
  else if(c.status==='brief') step=`<section><div class="tag">02 / Call brief</div><h2>${esc(c.contact)}</h2><p>${esc(c.intent)}</p>Meeting · ${esc(c.meeting)}
    <p>Muse receives the escalation question and any permitted calendar fact.</p>
    ${flag('share','Share meeting time with contact and Muse')}${flag('review','Require my approval for Muse answers')}
    ${btn('approve','Approve & start call',c.id)}</section>`
  else if(c.status==='active') step=!c.lookup?`<section><div class="tag">03 / Backend tool</div><h2>When is our meeting?</h2><p>Check the calendar using this call’s permissions.</p>${btn('lookup','Look up meeting',c.id)}</section>`:
    `<section><div class="tag">04 / Muse escalation</div><h2>Ask a follow-up</h2><p>The calendar has no authority to change a meeting.</p>
    <label>Contact’s question<textarea rows="3" id="question">Can we move the meeting an hour earlier?</textarea></label>${btn('ask','Ask Muse',c.id)}</section>`
  else if(c.status==='waiting') step='<section>Waiting for Muse…</section>'
  else if(c.status==='review') step=review(c)
  else step=`<section class="hero"><h2>${c.followUp?'Follow-up created':c.status==='expired'?'Call expired':'Answer released'}</h2><p>${esc(c.answer||'Start a fresh call.')}</p><a href="/advanced">View dashboard →</a></section>`
  if(c?.person && c.status==='complete'){
    step+=`<section><h2>Can we commit to a deadline?</h2>${c.tasks.length?'<p>Sent to owner review. Nothing confirmed.</p>':btn('commitment','Request follow-up',c.id)}
    <label>Another question<textarea id="question">Can Devansh review this request?</textarea></label>${btn('ask','Ask Muse again',c.id)}</section>`
  }
  return `<div class="row"><div><h1>Call simulator</h1>Mock devices only · No outgoing calls</div>${c?btn('reset','New simulation'):''}</div>
    <div class="grid"><div>${step}</div>${c?record(c):'<section class="hero"><div class="tag">Simulation guide</div><h2>From intent to transcript</h2><p>1 &nbsp; Review the call brief and permissions.</p><p>2 &nbsp; Let Sarvam check the meeting time.</p><p>3 &nbsp; Escalate a change request to Muse.</p><p>4 &nbsp; Edit or reject the reply and inspect the audit log.</p></section>'}</div>`
}
async function refresh(){
  lib??=await api('library')
  if($('privacy')){
    $('privacy').textContent=lib.warnings.join(' · ')
    $('privacy').className=lib.warnings.length>1?'warning':''
  }
  const all=calls=managing?[]:await api('state')
  const html=managing?manager():sim?simulator(all.find(c=>c.id===selected && c.simulated)):dashboard(all)
  if(html===previous)return
  const open=[...document.querySelectorAll('details[open]')].map(d=>d.id)
  const fields=[...document.querySelectorAll('#view textarea,#view input')].map(f=>[f.id,f.value,f.checked])
  const focus=document.activeElement.id
  $('view').innerHTML=previous=html
  for(const id of open) if($(id)) $(id).open=true
  for(const [id,v,checked] of fields) if($(id)&&$(id).type!=='file'){ $(id).value=v; $(id).checked=checked }
  if($(focus)) $(focus).focus()
}
function show(e){$('notice').textContent=e.message}
document.addEventListener('click',async e=>{
  if(busy||!e.target.dataset.action)return
  const {action,id}=e.target.dataset
  busy=true
  e.target.disabled=true
  $('notice').textContent=''
  try{
    switch(action){
      case 'reviewReal':{
        const r=await api('real/review',{id})
        const ok=await confirmDial(r)
        if(ok){
          try{await api('real/place',{id,nonce:r.nonce,confirm:true})}
          catch(error){throw Error(error.message+' Verify the attempt in Sarvam. Do not retry.')}
        }
        break
      }
      case 'refreshReal':await api('real/refresh',{id});break
      case 'markReal':{
        const status=$('outcome'+id).value
        if(confirm('Have you verified in Sarvam that the attempt has ended? Mark '+status+' and release the call lock?'))
          await api('real/outcome',{id,status,ended:true})
        break
      }
      case 'packIn':case 'packOut':case 'edit':case 'save':case 'remove':case 'import':case 'export':case 'retention':
        await manage(action,id);break
      case 'bridge':{
        const c=await api('intents/call',{contact:$('person').value,topic:$('topic').value,approved_context:$('manualContext')?.value,instructions:$('instructions').value,
          simulated:true,slow:$('delay').checked,provider:$('provider').value,duration:Number($('duration').value),cap:Number($('cap').value)})
        sessionStorage.selected=selected=c.id
        break
      }
      case 'begin': {
        const approval=await api('approve',{id})
        if(approval.token){
          sessionStorage[id]=approval.token
          sessionStorage.selected=selected=id
        }else $('notice').textContent=approval.message
        break
      }
      case 'conversation':{
        const topic=calls.find(c=>c.id===id).goal
        const now=Date.now()
        await api('tool/get_schedule',{id,start:new Date(now).toISOString(),end:new Date(now+86400000).toISOString()},sessionStorage[id])
        await api('tool/get_plans',{id,topic},sessionStorage[id])
        await api('tool/get_progress',{id,project:topic},sessionStorage[id])
        break
      }
      case 'commitment':
        await api('tool/create_pending_followup',{id,action:'Review deadline',details:'Can we commit to a deadline?'},sessionStorage[id])
        break
      case 'approved':case 'rejected':{
        const [call,task]=id.split(':')
        await api('task',{id:call,task,decision:action})
        break
      }
      case 'reset': selected='';sessionStorage.selected='';break
      case 'intent': {
        const result=await api('intent',{contact:$('contact').value,intent:$('intent').value,meeting:$('meeting').value,slow:$('slow').checked})
        sessionStorage.selected=selected=result.id
        break
      }
      case 'approve': sessionStorage[id]=(await api('approve',{id,shareTime:$('share').checked,review:$('review').checked})).token;break
      case 'lookup': await api('tool/lookup',{id},sessionStorage[id]);break
      case 'ask': e.target.textContent='Waiting for Muse…';await api('tool/ask_muse',{id,question:$('question').value},sessionStorage[id]);break
      default:await api('decide',{id,round:calls.find(c=>c.id===id)?.round,action:action==='reject'?'reject':'approve',answer:$('draft'+id).value})
    }
  }catch(error){show(error);if(action==='ask')e.target.textContent='Ask Muse'}
  finally{busy=false;e.target.disabled=false;await refresh().catch(show)}
})
await refresh().catch(show)
if(location.pathname==='/advanced' && $('voice') && lib){
  const {mountTalk}=await import('./talk.js')
  if($('studio'))$('studio').hidden=false
  mountTalk($('voice'),api,refresh)
}
setInterval(()=>{if(!managing && !busy && sessionStorage.owner)refresh().catch(show)},1500)
function options(items,value){
  return items.map(x=>`<option ${x===value?'selected':''}>${esc(x)}</option>`).join('')
}
function input(key,label,value=''){
  return `<label>${label}<input id="${key}" value="${esc(value)}"></label>`
}
function pick(key,label,items,value){
  return `<label>${label}<select id="${key}">${options(items,value)}</select></label>`
}
function manager(){
  const people=location.pathname==='/contacts'
  const list=people?lib.contacts:lib.facts
  const r=list.find(x=>x.id===editing)||{}
  const noun=people?'contact':'fact'
  const form=people?
    input('name','Name',r.name)+`<label>E.164 number · private, optional<input type="password" autocomplete="off" id="number" value="${esc(r.number||'')}"></label>`+
    input('language','Language',r.language||'en')+input('relationship','Relationship · private',r.relationship)+
    input('notes','Approved notes · owner only',r.notes)+
    flag('consent','Consented to AI calls',!!r.consent)+flag('trusted','Trusted for one-confirmation calls',!!r.trusted)+flag('disabled','Disabled',!!r.disabled):
    pick('category','Category',lib.categories,r.category)+input('title','Topic or title · private',r.title)+
    input('details','Details · private',r.details)+input('source','Source · private',r.source)+
    pick('phrase','Approved status · schedule must use Busy',lib.phrases,r.phrase)+
    input('start','Schedule start · ISO date and time',r.start)+input('end','Schedule end · ISO date and time',r.end)+
    input('expiry','Optional expiry · ISO date and time',r.expiry)+
    flag('private','Private · block all tools',r.private!==false)
  return `<h1>${people?'Contacts':'Context library'}</h1><p>${people?'Record consent and trust separately for each contact.':'Only approved statuses and permitted times can leave this library.'}</p>
    <div class="grid"><div><section><div class="row"><h2>${list.length} records</h2>${btn('edit','＋ New '+noun)}</div>
    ${list.map(x=>`<article><div class="tag">${people?(x.disabled?'Disabled':x.consent?'Consent recorded':'Simulation only'):x.private?'Private':esc(x.category)}</div>
      <h3>${esc(x.name||x.title)}</h3>${people?esc(x.language):esc(x.phrase)+'<p>Updated '+esc(x.updated)+'</p>'}
      <div>${btn('edit','Edit',x.id)} ${btn('remove','Delete',x.id,'alt')}</div></article>`).join('')}</section>
    ${people?'':`<section><h2>Muse context pack</h2><p>${packStatus()}</p>
    <p>Any consented contact can receive suggestions. Check the exact preview before calling.</p>
    ${(lib.pack||[]).map(x=>`<article><b>${esc(x.title)}</b> · ${esc(x.type)} · ${freshness(x)}${x.hidden?' · Private':''}
      ${x.start?'<p>'+localTime(x.start)+' – '+localTime(x.end)+'</p>':''}
      <p>Updated ${localTime(x.updated_at)} · Expires ${localTime(x.expires_at)}</p></article>`).join('')}<p>Private export. Import replaces the previous pack.</p>${btn('packOut','Export pack')}<input type="file" id="packFile" accept=".json">${btn('packIn','Import pack')}</section><section><h2>Context JSON</h2><p>Includes private fields. Import updates matching IDs.</p>${btn('export','Export JSON')}<input type="file" id="file" accept=".json">${btn('import','Import JSON')}</section>`}
    <section><h2>Retention</h2><p>Older calls, follow-ups, transcripts and audit records are permanently removed.</p>${input('days','Keep days · 1 to 365',lib.days)}${btn('retention','Apply retention')}</section></div>
    <section><h2>${r.id?'Edit':'Add'} ${noun}</h2>${form}${btn('save','Save '+noun,r.id)}</section></div>`
}
function localTime(value){return new Date(value).toLocaleString()}
function freshness(x){
  if(Date.parse(x.expires_at)<=Date.now())return 'Expired'
  if(x.end&&Date.parse(x.end)<=Date.now())return 'Ended'
  return 'Fresh'
}
function packStatus(){
  const rows=lib.pack||[]
  return rows.length+' items · '+rows.filter(x=>freshness(x)==='Fresh').length+' fresh · '+(lib.imported?'Imported '+localTime(lib.imported):'No import time recorded')
}
async function manage(action,id){
  const people=location.pathname==='/contacts'
  const kind=people?'contact':'fact'
  if(action==='edit') editing=id
  if(action==='save'){
    const keys=people?['name','number','language','relationship','notes']:['category','title','details','source','phrase','start','end','expiry']
    const values=Object.fromEntries(keys.map(k=>[k,$(k).value]))
    await api(kind,{id,...values,...(people?{consent:$('consent').checked,trusted:$('trusted').checked,disabled:$('disabled').checked}:
      {private:$('private').checked})})
    editing=''
  }
  if(action==='remove' && confirm('Delete this record?')){await api(kind,{id,remove:true});editing=''}
  if(action==='retention' && confirm('Permanently remove calls older than this limit?'))await api('retention',{days:Number($('days').value)})
  if(action==='packIn'){
    const pack=JSON.parse(await $('packFile').files[0].text())
    if(!Array.isArray(pack.items))throw Error('Expected a context pack with an items array.')
    if(!confirm('Replace the imported pack? Existing library facts are kept.'))return
    await api('pack',{items:pack.items})
  }
  if(action==='export'||action==='packOut'){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(action==='packOut'?await api('pack'):lib.facts,null,2)],{type:'application/json'}))
    a.download=action==='packOut'?'muse-context-pack.json':'muse-context.json'
    a.click()
    URL.revokeObjectURL(a.href)
    return
  }
  if(action==='import'){
    const facts=JSON.parse(await $('file').files[0].text())
    await api('import',{facts})
    editing=''
  }
  lib=await api('library')
  if(action==='packIn')$('notice').textContent='Saved '+packStatus()
  previous=''
  $('view').innerHTML=''
}
function startForm(){
  return `<section class="hero"><div class="tag">Context-aware simulation</div><h2>Plan a conversation</h2>
    <label>Contact<select id="person">${lib.contacts.filter(p=>!p.disabled).map(p=>`<option value="${p.id}">${esc(p.name)} · ${p.consent?'consented':'simulation only'}</option>`).join('')}</select></label>
    ${input('topic','Topic','Demo Orbit')}<label>Approved context for this call<textarea rows="2" id="manualContext" maxlength="500">No details confirmed. Ask Devansh.</textarea></label>${input('instructions','Optional instructions')}
    ${pick('provider','Voice provider · mocked',['sarvam','elevenlabs'])}
    <div class="row">${input('duration','Maximum seconds',60)}${input('cap','Budget · US cents',50)}</div>
    ${flag('delay','Force timeout',false)}${btn('bridge','Prepare brief →')}</section>`
}
function briefView(c){
  return `<section class="hero"><div class="tag">${esc(c.provider)} · ${c.simulated?'Simulation':c.real?'Real attempt':'Offline preview'}</div>
    <h2>${esc(c.contact)} · ${esc(c.goal)}</h2><p>${esc(c.language)} · ${c.duration}s · ${c.estimate}¢ estimate / ${c.cap}¢ cap</p>
    <h3>Must say</h3><p>${esc(c.mustSay.join(' '))}</p><h3>Must avoid</h3><p>${esc(c.mustNotSay.join(' · '))}</p>
    <h3>Approved context for this call</h3><p>${esc(c.approved_context??'Older brief. Create a new brief before dialling.')}</p>
    <h3>Local tool facts</h3>${c.relevant.map(x=>`<p>${esc(Object.values(x).join(' · '))}</p>`).join('')||'Needs confirmation'}
    <p>${c.consent?'AI call consent recorded':'No AI call consent'}</p>
    ${c.status==='approved_offline'?'<strong>Approved offline</strong><p>'+esc(c.message)+'</p>':''}
    ${c.status==='brief'&&c.briefText?(c.simulated||c.consent||c.selfTest?btn('begin',c.simulated?'Approve brief':'Approve offline',c.id):'<p>Consent required. Use the simulator for a rehearsal.</p>'):''}</section>`
}
function tasks(all){
  return all.flatMap(c=>(c.tasks||[]).filter(t=>t.status==='pending').map(t=>`<article><b>${esc(c.contact)} · ${esc(t.action)}</b>
    <p>${esc(t.details)}</p>${btn('approved','Approve follow-up',c.id+':'+t.id)} ${btn('rejected','Reject',c.id+':'+t.id,'alt')}</article>`)).join('')
}
