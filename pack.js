import {requireValid as check,field} from './context.js'
import {cleanText,defaultContext} from './call-text.js'

const date=x=>{check(typeof x==='string'&&Number.isFinite(Date.parse(x)));return new Date(x).toISOString()}
export function validatePack(items,now=Date.now()){
  check(Array.isArray(items)&&items.length<=500)
  return items.map(x=>{
    check(['schedule','plan','progress','preference','fact'].includes(x?.type))
    check(['Muse','manual','calendar','other'].includes(x.source))
    check(x.private===undefined||typeof x.private==='boolean')
    const updated_at=date(x.updated_at)
    check(Date.parse(updated_at)<=now)
    if(!x.expires_at)check(Number.isFinite(x.freshness_hours)&&x.freshness_hours>0&&x.freshness_hours<=8760)
    const expires_at=x.expires_at?date(x.expires_at):new Date(Date.parse(updated_at)+x.freshness_hours*3600000).toISOString()
    check(expires_at>updated_at)
    const row={type:x.type,title:field(x.title??x.topic),details:field(x.details,2000),updated_at,expires_at,
      source:x.source,private:x.private===true}
    if(x.start||x.end||x.type==='schedule'){
      row.start=date(x.start)
      row.end=date(x.end)
      check(row.start<row.end)
    }
    // Raw details stay local. Publishing a short excerpt is an explicit export decision.
    if(x.share_text&&!row.private)row.share_text=cleanText(field(x.share_text,160),true)
    return row
  })
}

export function windowFor(topic,now=new Date()){
  const text=topic.toLowerCase()
  const start=new Date(now)
  start.setHours(0,0,0,0)
  let days=1,label='today'
  const iso=text.match(/\b(\d{4})-(\d\d)-(\d\d)\b/)
  const named=text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) (\d{1,2})\b/)
  if(iso){
    start.setFullYear(+iso[1],+iso[2]-1,+iso[3])
    check(start.getFullYear()===+iso[1]&&start.getMonth()===+iso[2]-1&&start.getDate()===+iso[3],422)
    label=iso[0]
  }else if(named){
    const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(named[1].slice(0,3))
    start.setMonth(month,+named[2])
    check(start.getMonth()===month,422)
    if(start.toDateString()!==now.toDateString()&&start<now)start.setFullYear(start.getFullYear()+1)
    label=named[0]
  }else if(/\bnew year\b|नए साल|नया साल/.test(text)){
    const jan1=start.getMonth()===0&&start.getDate()===1
    start.setFullYear(start.getFullYear()-(jan1?1:0),11,31)
    days=2;label='New Year'
  }else if(/\btomorrow\b/.test(text)){start.setDate(start.getDate()+1);label='tomorrow'}
  else if(/\bnext week\b/.test(text)){start.setDate(start.getDate()+7-(start.getDay()+6)%7);days=7;label='next week'}
  else if(/\btonight\b/.test(text))label='tonight'
  const end=new Date(start)
  end.setDate(end.getDate()+days)
  const time=text.match(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/)||text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/)
  if(time){
    if(time[3])check(+time[1]>0&&+time[1]<=12,422)
    const hour=time[3]?+time[1]%12+(time[3]==='pm'?12:0):+time[1]
    start.setHours(hour,Number(time[2]||0))
    if(days===1)end.setTime(+start+3600000)
  }else if(days===1&&(/dinner|tonight|evening/.test(text)))start.setHours(17)
  return {start,end,label,scheduled:!!(days===2||time||iso||named||/\b(today|tomorrow|tonight|next week|dinner|lunch|meeting|schedule|availability)\b/.test(text))}
}
const day=d=>new Date(d).toLocaleDateString('en-GB',{month:'long',day:'numeric'})
function stamp(value){
  const d=new Date(value),hour=d.getHours()%12||12
  // Keep the four-digit credential screen intact even for times like 10:30.
  const suffix=d.getHours()<12?' am':' pm'
  const minutes=String(d.getMinutes()).padStart(2,'0')
  if(hour<10)return hour+':'+minutes+suffix
  if(minutes==='00')return hour+suffix
  return ['ten','eleven','twelve'][hour-10]+' '+minutes+suffix
}
function interval(r){
  if(new Date(r.start).toDateString()===new Date(r.end).toDateString())
    return day(r.start)+' from '+stamp(r.start)+' to '+stamp(r.end)
  return 'from '+day(r.start)+' to '+day(r.end)
}
export function suggest(store,person,topic,now=new Date()){
  const result={text:defaultContext,matched:[],updated:null,warning:''}
  if(!person.consent)return {...result,warning:'Record consent before suggesting context.'}
  const w=windowFor(topic,now)
  const general=!w.scheduled&&/\b(ask|questions?|check.in|catch.up|anything|something|chat|plans?|free|available|updates?)\b/i.test(topic)
  const until=general?+now+7*86400000:+w.end
  const words=topic.toLowerCase().match(/[\p{L}]+/gu)?.filter(word=>word.length>2&&!['the','and','tomorrow','today','tonight','next','week','for','about','whether','she','wants','ask','something'].includes(word))||[]
  const matches=title=>title.toLowerCase().split(/[^\p{L}]+/u).some(word=>words.includes(word))
  const rows=store.list('pack').filter(x=>!x.private)
  for(const r of store.list('fact')){
    if(r.private||r.source==='Demo')continue
    const expiry=Math.min(Date.parse(r.expiry)||Infinity,Date.parse(r.updated)+30*86400000)
    rows.push({...r,type:r.category,share_text:r.phrase,updated_at:r.updated,expires_at:new Date(expiry).toISOString()})
  }
  const warnings=new Set(),parts=[]
  const relevant=rows.filter(r=>{
    if(r.type==='schedule'?!(w.scheduled||general||matches(r.title)):!matches(r.title))return false
    if(Date.parse(r.expires_at)<=now||Date.parse(r.updated_at)>now||Date.parse(r.end)<=now){
      warnings.add('Some context is stale, expired or ended.')
      return false
    }
    return !r.start||(Date.parse(r.start)<until&&Date.parse(r.end)>w.start)
  })
  const schedules=relevant.filter(r=>r.type==='schedule').sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))
  const details=relevant.filter(r=>r.type!=='schedule').sort((a,b)=>b.updated_at.localeCompare(a.updated_at))
  function include(r){
    try{
      const excerpt=cleanText(r.share_text||r.title,true)
      const schedule=r.type==='schedule'
      const dates=schedule?interval(r):''
      const text=schedule&&!excerpt.toLowerCase().includes(dates.toLowerCase())
        ?excerpt.replace(/[.!?]+$/,'')+' '+dates+'.':excerpt
      const candidate=[...parts,text,...(schedule?['No new plan is confirmed.']:[])].join(' ')
      cleanText(candidate,true)
      parts.push(text)
      result.matched.push(r.title)
      result.updated=[result.updated,r.updated_at].sort().at(-1)
    }catch{warnings.add('Some context failed screening or exceeded the length limit.')}
  }
  for(const r of schedules)include(r)
  if(parts.length)parts.push('No new plan is confirmed.')
  else if(w.scheduled){
    parts.push('Devansh’s availability for '+w.label+' is not confirmed. Ask what time they prefer and say Devansh will confirm.')
    warnings.add('No current schedule match.')
  }
  for(const r of details)include(r)
  if(!result.matched.length)warnings.add('No current matching context.')
  result.warning=[...warnings].join(' ')
  result.text=parts.join(' ')||defaultContext
  return result
}
