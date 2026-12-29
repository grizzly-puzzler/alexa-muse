import {BrowserSpeechToText,LaptopVoiceAdapter,ManualInputAdapter} from './input.js'
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
if(location.hash){
  sessionStorage.owner=location.hash.slice(1)
  history.replaceState(null,'','/')
}
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
const laptop=new LaptopVoiceAdapter(new BrowserSpeechToText(Recognition))
const typed=new ManualInputAdapter()
let adapter=typed,version=0,selected,placing=false,listening=false,last='',reading=false
async function api(path,data={}){
  const r=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Owner':sessionStorage.owner||''},body:JSON.stringify(data)})
  if(!r.ok)throw Error(({403:'Open the current owner link from data/open.html.',409:'This review is no longer valid. Check recent calls and preview again.',422:'Check your topic and approved context. Use a single line without sensitive details.',429:'The daily call limit has been reached.'})[r.status]||'Check the contact and call settings in Advanced.')
  return r.json()
}
const labels={calling:'Calling',connected:'Connected',no_answer:'No answer',failed:'Failed',unknown:'Outcome unknown',busy:'Busy'}
function card(c){
  return `<section class="recent">
    <div class="row"><h3>${esc(c.contact)}</h3><time>${new Date(c.started).toLocaleString()}</time></div>
    <p>${esc(c.topic)}</p>
    <div class="row"><h2 class="${c.success?'good':'neutral'}">${labels[c.status]||labels.unknown}</h2>
    <b>${c.success===null?'':c.success?'Successful connection':'Unsuccessful'} ${c.duration!=null?' · '+Math.round(c.duration)+' seconds':''}</b></div>
    <p>${esc(c.summary)}</p>
    ${c.followup?'<p><b>Follow-up</b> · '+esc(c.followup)+'</p>':''}
    ${c.commitment?'<p><b>Requested, awaiting approval</b> · '+esc(c.commitment)+'</p>':''}
    <details id="transcript-${esc(c.id)}"><summary>Transcript</summary>
    ${c.transcript.map(([role,text])=>`<div class="bubble ${role==='Agent'?'me':''}"><b>${esc(role)}</b>${esc(text)}</div>`).join('')||'<p>No transcript available yet.</p>'}</details>
    <details id="analytics-${esc(c.id)}"><summary>Analytics</summary><p>${esc(c.diagnostic)}</p></details>
    ${c.refresh?`<button data-refresh="${esc(c.id)}">Refresh</button>`:''}
  </section>`
}
function notify(message){$('message').textContent=message}
let calls=[],lastData='',lastStatus=''
function historyView(){
  const term=$('filter').value.trim().toLowerCase()
  const html=calls.filter(c=>(c.contact+' '+c.topic).toLowerCase().includes(term)).map(card).join('')||
    (term?'<section class="empty">No matching calls</section>':'<section class="empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.4 7M3 5v6h6M12 7v5l3 2"/></svg><h3>No calls yet</h3><p>Preview a call above or <a href="/simulator">try the simulator</a>.</p></section>')
  if(last===html)return
  const open=[...$('history').querySelectorAll('details[open]')].map(d=>d.id)
  $('history').innerHTML=last=html
  for(const id of open)if($(id))$(id).open=true
}
$('filter').oninput=historyView
$('command').onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&!e.repeat&&!$('preview').hidden)preview()
}
// Draw once. The curves are decorative and never sample microphone audio.
for(let i=0;i<68;i++){
  const path=document.createElementNS('http://www.w3.org/2000/svg','path')
  const t=i/67
  path.setAttribute('d','M0 138 C135 '+(195-156*t)+' 165 '+(60+185*t)+' 290 '+(150-75*t)+
    ' S450 '+(-154+550*t)+' 565 '+(119+51*t)+' S705 '+(15+112*t)+' 760 85')
  path.setAttribute('opacity',.32+.52*Math.pow(Math.cos(t*Math.PI),2))
  $('wave').append(path)
}
async function refresh(){
  if(reading)return
  reading=true
  try{
    const s=await api('home')
    const status=[
      ['Real calling',s.enabled?'On':'Off',s.enabled?'warn':''],
      ['Sarvam',s.ready?'Configured':'Setup needed',s.ready?'ok':''],
      ['Self-test only',s.self?'Yes':'No',''],
      ['Calls today',s.today,'']
    ].map(([label,value,tone])=>'<div>'+label+'<b class="'+tone+'">'+value+'</b></div>').join('')
    if(status!==lastStatus)$('status').innerHTML=lastStatus=status
    const data=JSON.stringify(s.calls)
    if(data!==lastData){
      lastData=data
      calls=s.calls
      $('filter').hidden=!calls.length
      historyView()
    }
  }catch(e){notify(e.message)}finally{reading=false}
}
$('history').onclick=async e=>{
  const id=e.target.dataset.refresh
  if(!id)return
  e.target.disabled=true
  try{await api('real/refresh',{id});await refresh()}catch(error){notify(error.message)}
  finally{e.target.disabled=false}
}
function clear(){
  $('preview').hidden=false
  version++
  $('review').replaceChildren()
  notify('')
}
$('command').oninput=()=>{selected=null;adapter=typed;clear()}
$('context').oninput=clear
$('live').onchange=clear
async function preview(choice){
  if(placing||listening)return
  clear()
  const v=version
  try{
    const {contacts}=await api('home')
    if(v!==version)return
    const parsed=adapter.normalize($('command').value,contacts,{},choice||selected)
    if(!parsed.intent){
      notify(parsed.clarify)
      for(const p of parsed.choices){
        const button=document.createElement('button')
        button.textContent=p.name+' · '+p.id.slice(0,6)
        button.onclick=()=>preview(p.id)
        $('review').append(button)
      }
      return
    }
    const {contact,topic}=parsed.intent
    selected=contact
    const r=await api('quick/preview',{contact,topic,context:$('context').value,live:$('live').checked})
    if(v!==version)return
    $('optional').open=false
    $('preview').hidden=true
    $('review').innerHTML=`<article><div class="tag">${r.self?'Self-test':r.reason?'Preview':'Trusted contact'} · ${esc(r.language)}</div>
      <h2>${esc(r.contact)} · ${esc(r.destination)}</h2><p>${esc(r.goal)}</p>
      <label>Exact context to share<textarea id="edit" rows="4" maxlength="500">${esc(r.context)}</textarea></label>
      ${r.live?'<b>Up to 3 live lookups · '+r.live.scope.map(esc).join(', ')+'</b><ul>'+r.live.items.map(i=>'<li>'+esc(i.text)+'</li>').join('')+'</ul>':'<p>Live lookups off</p>'}
      ${r.matched?.length?'<p>Matched · '+r.matched.map(esc).join(' · ')+'</p>':''}
      <p>${esc(r.warning)} ${r.updated?'Updated '+new Date(r.updated).toLocaleString():''}</p>
      <div class="row"><b>${r.duration} seconds max · est. ₹${esc(r.maxINR)} max</b>
      <button id="call" ${r.reason?'disabled':''}>Call now</button></div><p class="reason">${esc(r.reason)}</p></article>`
    const edit=$('edit'),call=$('call')
    edit.oninput=()=>{
      version++
      $('context').value=edit.value
      call.disabled=true
      $('preview').hidden=false
      notify('Preview again to confirm your edits.')
    }
    call.onclick=async()=>{
      if(placing||version!==v||edit.value!==r.context)return
      placing=true
      version++
      call.disabled=edit.disabled=$('live').disabled=$('command').disabled=$('context').disabled=$('talk').disabled=true
      call.textContent='Calling…'
      try{
        $('live').checked=false
        await api('quick/confirm',{nonce:r.nonce,confirmed:true})
        $('command').value=$('context').value=''
        selected=null
        clear()
      }catch(error){clear();notify(error.message+' Check recent calls before trying again.')}
      finally{
        placing=false
        $('live').disabled=$('command').disabled=$('context').disabled=false
        $('talk').disabled=!Recognition
        await refresh()
      }
    }
  }catch(error){if(v===version)notify(error.message+($('live').checked?' Check live tool setup, contact eligibility and matching excerpts in Advanced.':''))}
}
$('preview').onclick=()=>preview()
$('talk').disabled=!Recognition
if(!Recognition)$('mic').textContent='Speech unavailable in this browser. Type your command instead.'
$('talk').onclick=async()=>{
  if(listening){laptop.stop();return}
  clear()
  listening=true
  $('command').readOnly=true
  $('talkLabel').textContent='Stop listening'
  $('talk').setAttribute('aria-pressed','true')
  const timer=setTimeout(()=>laptop.stop(),15000)
  try{
    $('command').value=await laptop.listen()
    selected=null
    adapter=laptop
  }catch{notify('Check microphone permission or type your command.');return}
  finally{
    clearTimeout(timer)
    listening=false
    $('command').readOnly=false
    $('talkLabel').textContent='Talk to Muse'
    $('talk').setAttribute('aria-pressed','false')
  }
  await preview()
}
await refresh()
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
function scheduleRefresh(){
  const active=calls.some(c=>c.status==='calling'||(c.refresh&&Date.now()-c.started<180000))
  setTimeout(async()=>{
    if(!document.hidden&&sessionStorage.owner)await refresh()
    scheduleRefresh()
  },active?3000:15000)
}
scheduleRefresh()
