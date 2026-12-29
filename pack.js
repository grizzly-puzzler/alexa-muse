import {levels,requireValid as check,field} from './context.js'
import {cleanText,defaultContext} from './call-text.js'

const date=x=>{check(typeof x==='string'&&Number.isFinite(Date.parse(x)));return new Date(x).toISOString()}
export function validatePack(items,now=Date.now()){
  check(Array.isArray(items)&&items.length<=500)
  return items.map(x=>{
    check(['schedule','plan','progress','preference','fact'].includes(x?.type))
    check(['Muse','manual','calendar','other'].includes(x.source))
    check([...levels,'private'].includes(x.sharing_level))
    const updated_at=date(x.updated_at)
    check(Date.parse(updated_at)<=now)
    if(!x.expires_at)check(Number.isFinite(x.freshness_hours)&&x.freshness_hours>0&&x.freshness_hours<=8760)
    const expires_at=x.expires_at?date(x.expires_at):new Date(Date.parse(updated_at)+x.freshness_hours*3600000).toISOString()
    check(expires_at>updated_at)
    const row={type:x.type,title:field(x.title??x.topic),details:field(x.details,2000),updated_at,expires_at,
      sharing_level:x.sharing_level,source:x.source,private:x.private===true||x.sharing_level==='private'}
    if(x.start||x.end||x.type==='schedule'){
      row.start=date(x.start)
      row.end=date(x.end)
      check(row.start<row.end)
    }
    // Raw details stay local. Publishing a short excerpt is an explicit export decision.
    if(x.share_text&&!row.private&&x.type!=='schedule')row.share_text=cleanText(field(x.share_text,160),true)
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
  return {start,end,label,scheduled:!!(time||iso||named||/\b(today|tomorrow|tonight|next week|dinner|lunch|meeting|schedule|availability)\b/.test(text))}
}
const stamp=d=>new Date(d).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).toLowerCase()
export function suggest(store,person,topic,now=new Date()){
  const w=windowFor(topic,now)
  const close=['family','close_friend'].includes(person.level)
  const words=topic.toLowerCase().match(/[\p{L}]+/gu)?.filter(word=>word.length>2&&!['the','and','tomorrow','today','tonight','next','week','for','about'].includes(word))||[]
  const matches=title=>title.toLowerCase().split(/[^\p{L}]+/u).some(word=>words.includes(word))
  const rows=store.list('pack').filter(x=>!x.private&&[person.level,'public'].includes(x.sharing_level))
  for(const r of store.list('fact')){
    if(r.private||!r.visibility.includes(person.level))continue
    const expiry=Math.min(Date.parse(r.expiry)||Infinity,Date.parse(r.updated)+30*86400000)
    rows.push({...r,type:r.category,share_text:r.phrase,updated_at:r.updated,expires_at:new Date(expiry).toISOString()})
  }
  const relevant=rows.filter(r=>{
    if(r.start && !(Date.parse(r.start)<w.end && Date.parse(r.end)>Math.max(+now,+w.start)))return false
    if(r.type==='schedule')return w.scheduled
    return matches(r.title)&&!!r.share_text&&(close||['preference','fact'].includes(r.type))
  })
  const fresh=relevant.filter(r=>Date.parse(r.expires_at)>now&&Date.parse(r.updated_at)<=now)
  const busy=fresh.filter(x=>x.type==='schedule').sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))
  const detail=fresh.filter(x=>x.type!=='schedule').sort((a,b)=>b.updated_at.localeCompare(a.updated_at))[0]
  const parts=[]
  if(w.scheduled){
    if(!busy.length)parts.push('Devansh’s availability for '+w.label+' is not confirmed. Ask what time they prefer and say Devansh will confirm.')
    else if(!close||w.label==='next week'||busy.length>1)parts.push('Devansh has a busy period '+w.label+'. Ask for a preferred time. Devansh will confirm.')
    else{
      const r=busy[0]
      const sameDay=new Date(r.start).toDateString()===new Date(r.end).toDateString()
      parts.push('Devansh is busy '+w.label+(sameDay?' from '+stamp(r.start)+' to '+stamp(r.end):'')+'. No time is confirmed.')
    }
  }
  if(detail && !(w.scheduled&&!busy.length))parts.push(detail.share_text)
  const warning=relevant.length>fresh.length?'Some relevant context is stale.':(!fresh.length||(w.scheduled&&!busy.length))?'No current schedule or matching context.':''
  return {text:parts.join(' ')||defaultContext,warning,updated:relevant.map(x=>x.updated_at).sort().at(-1)||null}
}
