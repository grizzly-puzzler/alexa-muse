import {BrowserSpeechToText,LaptopVoiceAdapter,ManualInputAdapter} from './input.js'

export function mountTalk(root,api,refresh){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  const laptop=new LaptopVoiceAdapter(new BrowserSpeechToText(Recognition))
  const manual=new ManualInputAdapter()
  const speech=window.speechSynthesis
  const canSpeak=!!(speech && window.SpeechSynthesisUtterance)
  root.innerHTML=`<section class="talk">
    <div class="row"><div><div class="tag">Laptop · Push to talk</div>
    <h2>Who would you like to call?</h2></div>
    <button id="listen" aria-pressed="false">● &nbsp; Talk</button></div>
    <p id="mic" role="status"></p>
    <p class="hint">Browser recognition may send audio to your browser vendor. Type instead to keep your command local.</p>
    <label>Transcript or typed command
    <textarea id="command" rows="2" maxlength="400" placeholder="Call Demo Caller about dinner tomorrow"></textarea></label>
    <label>Approved context for this call
      <textarea id="approvedContext" rows="2" maxlength="500">No details confirmed. Ask Devansh.</textarea></label>
    <p class="hint">Only include facts this contact may hear. Use one line, without instructions, private details, links or codes.</p>
    <div class="settings">
      <label>Mode<select id="mode"><option value="offline">Offline brief</option><option value="simulation">Simulation</option></select></label>
      <label>Provider<select id="voiceProvider"><option value="sarvam">Sarvam</option><option value="elevenlabs">ElevenLabs</option></select></label>
      <label>Duration · seconds<input type="number" id="seconds" min="1" max="300" value="120"></label>
      <label>Cap · US cents<input type="number" id="budget" min="1" max="100" value="50"></label>
    </div>
    <div class="row"><button id="preview">Preview command →</button>
      <label><input type="checkbox" id="mute" checked> Mute confirmation</label>
      <button class="quiet" id="silence">Stop speaking</button></div>
    <div id="feedback" role="status"></div>
    <div id="choices"></div><div id="proposal"></div>
    </section>`
  const el=id=>root.querySelector('#'+id)
  const mic=el('mic'),talk=el('listen'),command=el('command'),feedback=el('feedback')
  const proposal=el('proposal'),choices=el('choices')
  let listening=false,permission='prompt',revision=0,source=manual,saving=false
  function showPermission(){
    if(listening)return
    talk.disabled=!Recognition||permission==='denied'
    mic.textContent=!Recognition?'Speech recognition unavailable. Type a command below.':
      permission==='denied'?'Microphone denied. Use typing or change browser permissions.':
      permission==='granted'?'Microphone allowed · Off. Press Talk for one command.':
      'Microphone off · Your browser may request permission when you press Talk.'
  }
  showPermission()
  navigator.permissions?.query({name:'microphone'}).then(result=>{
    result.onchange=()=>{permission=result.state;showPermission()}
    result.onchange()
  }).catch(()=>{})
  function clear(){
    revision++
    feedback.textContent=''
    proposal.replaceChildren()
    choices.replaceChildren()
  }
  root.addEventListener('input',event=>{
    if(event.target===el('mute')){speech?.cancel();return}
    if(event.target===command)source=manual
    clear()
  })
  el('mute').disabled=el('silence').disabled=!canSpeak
  el('silence').onclick=()=>speech?.cancel()
  if(!canSpeak)el('silence').textContent='Speech output unavailable'
  talk.onclick=async()=>{
    if(listening){laptop.stop();return}
    clear()
    speech?.cancel()
    listening=true
    command.readOnly=true
    el('preview').disabled=true
    talk.textContent='Stop listening'
    talk.setAttribute('aria-pressed','true')
    mic.textContent='Listening for one command…'
    const timer=setTimeout(()=>laptop.stop(),15000)
    try{
      command.value=await laptop.listen()
      source=laptop
      feedback.textContent='Review or edit the transcript, then preview.'
    }catch(error){
      if(['not-allowed','service-not-allowed'].includes(error.message))permission='denied'
      feedback.textContent='Could not capture speech. Type or edit the command below the microphone status.'
    }finally{
      clearTimeout(timer)
      listening=false
      command.readOnly=false
      el('preview').disabled=false
      talk.textContent='●  Talk'
      talk.setAttribute('aria-pressed','false')
      showPermission()
      command.focus()
    }
  }
  function button(parent,text,fn){
    const b=document.createElement('button')
    b.textContent=text
    b.onclick=fn
    parent.append(b)
    return b
  }
  async function preview(id){
    if(saving||listening)return
    clear()
    const version=revision
    try{
      const {contacts}=await api('library')
      if(version!==revision)return
      const result=source.normalize(command.value,contacts,{
        approved_context:el('approvedContext').value,provider:el('voiceProvider').value,duration:Number(el('seconds').value),
        cap:Number(el('budget').value),simulated:el('mode').value==='simulation'
      },id)
      if(!result.intent){
        feedback.textContent=result.clarify
        for(const p of result.choices)button(choices,p.name+' · '+p.level+' · '+p.id.slice(0,6),()=>preview(p.id))
        return
      }
      const p=await api('intents/preview',result.intent)
      if(version!==revision)return
      const context=p.relevant.map(f=>Object.values(f).join(' · ')).join('\n')||'Needs confirmation'
      proposal.textContent=[p.contact+' — '+p.goal,p.provider+' · '+p.duration+'s · '+p.estimate+'¢ estimate / '+p.cap+'¢ cap',
        p.level+' · '+(p.consent?'Consent recorded':'No consent · simulation only for approval'),
        'Approved context for this call',p.approved_context,'Local tool facts · separate from the outbound message',context].join('\n')
      button(proposal,'Create '+(p.simulated?'simulation':'offline')+' brief',async()=>{
        if(saving || version!==revision)return
        saving=true
        const controls=[...root.querySelectorAll('input,textarea,select,button')].filter(x=>!x.disabled && x!==el('silence') && x!==el('mute'))
        controls.forEach(x=>x.disabled=true)
        let saved
        try{
          saved=await api('intents/call',{...result.intent,preview:p.preview})
        }catch{
          clear()
          feedback.textContent='Check the dashboard and preview again. The contact or context may have changed.'
        }finally{
          saving=false
          controls.forEach(x=>x.disabled=false)
        }
        if(!saved)return
        clear()
        el('approvedContext').value='No details confirmed. Ask Devansh.'
        feedback.textContent=saved.confirmation+' No call was placed.'
        if(canSpeak&&!el('mute').checked){
          try{speech.speak(new SpeechSynthesisUtterance(saved.confirmation))}catch{feedback.textContent+=' Speech output unavailable.'}
        }
        await refresh()
      })
    }catch(error){
      if(version===revision)feedback.textContent=error.message
    }
  }
  el('preview').onclick=()=>preview()
}
