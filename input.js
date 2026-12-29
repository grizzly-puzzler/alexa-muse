// No device or credential state crosses this boundary.
const key = value => value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()

function near(a,b){
  if(a.length<4 || Math.abs(a.length-b.length)>1)return false
  let i=0
  while(i<a.length && a[i]===b[i])i++
  if(a.length===b.length)return a.slice(i+1)===b.slice(i+1)
  return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1)
}

export function parseCommand(text,people,settings={},selectedId){
  if(typeof text!=='string'||/[\p{C}\p{Zl}\p{Zp}]/u.test(text))return {clarify:'Use a single line without control characters.',choices:[]}
  const command=text.trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'')
  const parts=command.match(/^(?:prepare a call to|call)\s+(.*?)\s+about\s+(.+)$/i)
  if(!parts)return {clarify:'Include a name and topic, for example “Call Demo Finch about Demo Orbit”.',choices:[]}
  const name=key(parts[1])
  const enabled=people.filter(p=>!p.disabled)
  let matches=enabled.filter(p=>key(p.name)===name)
  if(!matches.length)matches=enabled.filter(p=>key(p.name).includes(name))
  if(!matches.length)matches=enabled.filter(p=>near(name,key(p.name)))
  const person=selectedId?matches.find(p=>p.id===selectedId):matches.length===1?matches[0]:null
  if(!person)return {clarify:matches.length?'Which contact did you mean?':'No matching contact. Edit the name or add a contact first.',
    choices:matches.map(({id,name,level})=>({id,name,level}))}
  const {provider='sarvam',duration=120,cap=50,simulated=false}=settings
  return {intent:{contact:person.id,topic:parts[2].trim(),language:person.language||'en',
    provider,duration,cap,simulated:simulated===true,approved_context:settings.approved_context??settings.approvedContext}}
}

export class ManualInputAdapter {
  normalize(...args){return parseCommand(...args)}
}

// Implement recognize() with an on-device transcription engine later.
export class LocalSpeechToText {
  recognize(){throw Error('Local speech recognition is not installed')}
  stop(){}
}

export class LaptopVoiceAdapter extends ManualInputAdapter {
  constructor(engine){super();this.engine=engine}
  listen(){return this.engine.recognize()}
  stop(){this.engine.stop()}
}

export class EchoVoiceAdapter extends ManualInputAdapter {
  listen(){throw Error('Echo pairing is not connected')}
}

export class BrowserSpeechToText {
  constructor(Recognition){this.Recognition=Recognition}
  recognize(){
    return new Promise((resolve,reject)=>{
      const rec=this.current=new this.Recognition()
      rec.lang='en-US'
      rec.continuous=false
      rec.interimResults=false
      rec.onresult=e=>resolve(e.results[0][0].transcript)
      rec.onerror=e=>reject(Error(e.error))
      rec.onend=()=>{
        if(this.current===rec)this.current=null
        reject(Error('no-speech'))
      }
      rec.start()
    })
  }
  stop(){this.current?.stop()}
}
