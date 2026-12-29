const $=id=>document.getElementById(id)
const sim=location.pathname==='/simulator'
document.querySelector('nav a[href="'+location.pathname+'"]').className='active'
if(location.hash){
  sessionStorage.owner=location.hash.slice(1)
  history.replaceState(null,'',location.pathname)
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let previous='',busy=false,selected=sessionStorage.selected
async function api(path,data={},token){
  const response=await fetch('/'+path,{method:'POST',headers:{
    'Content-Type':'application/json',...(path.startsWith('tool/')?{Authorization:'Bearer '+token}:{'X-Owner':sessionStorage.owner||''})
  },body:JSON.stringify(data)})
  if(!response.ok) throw Error(response.status===403?'Access expired. Open the latest link printed by npm start.':'Request declined. Check the fields and current call status.')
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
  return `<section><div class="tag">${c.simulated?'Mock Sarvam':'Sarvam'} · ${c.status}</div><h2>Transcript</h2>
  ${c.transcript.map(([name,line])=>`<div class="bubble ${name==='Sarvam'?'me':''}"><b>${esc(name)}</b>${esc(line)}</div>`).join('')||'<p>Conversation starts after call approval.</p>'}
  ${c.summary?`<article><h3>Call summary</h3>${esc(c.summary)}</article>`:''}
  <details id="log${c.id}"><summary>Audit log · ${c.audit.length} events</summary>
  ${c.audit.map(e=>`<article><time>${new Date(e.at).toLocaleString()}</time><br><b>${esc(e.action)}</b><pre>${esc(JSON.stringify(e.detail,null,2))}</pre></article>`).join('')}</details></section>`
}
function dashboard(all){
  const pending=all.filter(c=>c.status==='review')
  const follow=all.filter(c=>c.followUp)
  return `<div class="row"><div><h1>Call dashboard</h1>Review Muse answers before Sarvam speaks.</div><a class="btn" href="/simulator">＋ Simulate call</a></div>
  <div class="grid"><div><h2>Pending questions · ${pending.length}</h2>
  ${pending.map(review).join('')||'<section class="empty"><span>✓</span><h3>All caught up</h3><p>New answers will appear here for approval.</p></section>'}
  <section><h2>Call history · ${all.length}</h2>${all.map(c=>`<details id="history${c.id}"><summary>${esc(c.contact)} · ${c.status} · ${new Date(c.audit[0].at).toLocaleString()}</summary>${record(c)}</details>`).join('')||'<p>No calls yet.</p>'}</section></div>
  <section><h2>Follow-ups · ${follow.length}</h2>${follow.map(c=>`<article><div class="tag">${c.followUp.reason} · ${c.simulated?'Simulation':'Live'}</div><b>${esc(c.contact)}</b><p>${esc(c.question)}</p></article>`).join('')||'<p>No outstanding questions for Devansh.</p>'}</section></div>`
}
function simulator(c){
  let step=''
  if(!c) step=`<section><div class="tag">01 / Echo intent</div><h2>Start a test call</h2>
    <label>Contact<input id="contact" value="Aisha" maxlength="80"></label>
    <label>Voice command<input id="intent" value="Call Aisha to confirm our meeting." maxlength="300"></label>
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
  else step=`<section class="hero"><h2>${c.followUp?'Follow-up created':c.status==='expired'?'Call expired':'Answer released'}</h2><p>${esc(c.answer||'Start a fresh call.')}</p><a href="/">View dashboard →</a></section>`
  return `<div class="row"><div><h1>Call simulator</h1>Mock devices only · No outgoing calls</div>${c?btn('reset','New simulation'):''}</div>
    <div class="grid"><div>${step}</div>${c?record(c):'<section class="hero"><div class="tag">Simulation guide</div><h2>From intent to transcript</h2><p>1 &nbsp; Review the call brief and permissions.</p><p>2 &nbsp; Let Sarvam check the meeting time.</p><p>3 &nbsp; Escalate a change request to Muse.</p><p>4 &nbsp; Edit or reject the reply and inspect the audit log.</p></section>'}</div>`
}
async function refresh(){
  const all=await api('state')
  const html=sim?simulator(all.find(c=>c.id===selected && c.simulated)):dashboard(all)
  if(html===previous)return
  const open=[...document.querySelectorAll('details[open]')].map(d=>d.id)
  const fields=[...document.querySelectorAll('textarea,input')].map(f=>[f.id,f.value,f.checked])
  const focus=document.activeElement.id
  $('view').innerHTML=previous=html
  for(const id of open) if($(id)) $(id).open=true
  for(const [id,v,checked] of fields) if($(id)){ $(id).value=v; $(id).checked=checked }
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
      case 'reset': selected='';sessionStorage.selected='';break
      case 'intent': {
        const result=await api('intent',{contact:$('contact').value,intent:$('intent').value,meeting:$('meeting').value,slow:$('slow').checked})
        sessionStorage.selected=selected=result.id
        break
      }
      case 'approve': sessionStorage[id]=(await api('approve',{id,shareTime:$('share').checked,review:$('review').checked})).token;break
      case 'lookup': await api('tool/lookup',{id},sessionStorage[id]);break
      case 'ask': e.target.textContent='Waiting for Muse…';await api('tool/ask_muse',{id,question:$('question').value},sessionStorage[id]);break
      default:await api('decide',{id,action:action==='reject'?'reject':'approve',answer:$('draft'+id).value})
    }
  }catch(error){show(error);if(action==='ask')e.target.textContent='Ask Muse'}
  finally{busy=false;e.target.disabled=false;await refresh().catch(show)}
})
await refresh().catch(show)
setInterval(()=>{if(!busy && sessionStorage.owner)refresh().catch(show)},1500)
