import {cleanText} from './call-text.js'

const day=86400000
const aliases=new Map()
for(const group of [
  'travel travels travelling traveling trip trips vacation holiday ghoomne safar घूमने यात्रा',
  'available availability free busy schedule meeting dinner plans plan khaali khali खाली व्यस्त',
  'progress update status finished completed done complete kaam काम प्रगति',
  'preference preferences likes like prefer prefers pasand पसंद',
  'tomorrow कल kal','today aaj आज','tonight शाम shaam'
]){
  const words=group.split(' ')
  for(const word of words)aliases.set(word,words[0])
}
const stop=new Set('what about devansh when where who why how does has have his him for the project please tell going and with you any new year somewhere tomorrow today tonight next week can will there this that during doing kya hai hain kab kaise raha कहीं क्या है हैं कब नया साल अगले हफ्ते'.split(' '))
const tokens=s=>(s.toLowerCase().match(/[\p{L}\p{M}]+/gu)||[]).map(w=>aliases.get(w)||w).filter(w=>w.length>2&&!stop.has(w))
const travel=/\b(travel\w*|trip|vacation|holiday|going somewhere|ghoomne|safar)\b|घूमने|यात्रा/i
export function scopeFor(goal){
  if(/\b(facts?|background)\b/i.test(goal))return ['fact']
  if(/project|progress|portfolio|orbit|काम|प्रगति/i.test(goal))return ['progress']
  if(/prefer|likes|pasand|पसंद/i.test(goal))return ['preference']
  if(/schedule|meeting|availability|dinner|lunch|tomorrow|tonight|plans?|new year|\b(kal|free|available|busy)\b|कल|शाम|मुलाकात|नए साल|नया साल/i.test(goal)||travel.test(goal))return ['schedule','plan']
  return []
}

// Compare wall-clock components in one zone, independent of the laptop's timezone.
export function clock(zone='Asia/Kolkata'){
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return ms=>{
    const p=Object.fromEntries(fmt.formatToParts(ms).map(x=>[x.type,x.value]))
    return Date.UTC(+p.year,p.month-1,p.day,p.hour,p.minute)
  }
}
function range(q,now){
  const today=Math.floor(now/day)*day,year=new Date(today).getUTCFullYear()
  let start=today,days=1
  const iso=q.match(/\b(\d{4})-(\d\d)-(\d\d)\b/)
  const named=q.match(/\b(?:(\d\d?)(?:st|nd|rd|th)?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:\s+(\d\d?)(?!\d))?(?:,?\s+(\d{4}))?/)
  if(/yesterday|last week|last year|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday/.test(q))return null
  if(iso||named&&(named[1]||named[3])){
    const m=iso?+iso[2]-1:'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(named[2])
    const d=iso?+iso[3]:+(named[1]||named[3])
    let y=iso?+iso[1]:+(named[4]||year)
    if(!iso&&!named[4]&&Date.UTC(y,m,d)<today)y++
    start=Date.UTC(y,m,d)
    if(new Date(start).getUTCMonth()!==m||new Date(start).getUTCDate()!==d)return null
  }else if(/new year|naya saal|नए साल|नया साल/.test(q)){
    start=Date.UTC(year-(today===Date.UTC(year,0,1)?1:0),11,31)
    days=2
  }else if(/next week|agle hafte|अगले हफ्ते/.test(q)){
    start+=(7-(new Date(today).getUTCDay()+6)%7)*day
    days=7
  }else if(/\b(tomorrow|kal)\b|कल/.test(q))start+=day
  else if(!/\b(today|tonight|aaj|dinner|evening|shaam|lunch)\b|आज|शाम/.test(q)){
    if(/\d/.test(q))return null
    return {start:now,end:today+7*day,general:true}
  }
  let end=start+days*day
  const time=q.match(/\b(\d\d?)(?::([0-5]\d))?\s*(am|pm)\b/)||q.match(/\b(\d\d?):([0-5]\d)\b/)
  if(time){
    const h=+time[1]
    if(h>23||time[3]&&(!h||h>12))return null
    start+=((time[3]?h%12+(time[3]==='pm'?12:0):h)*60+Number(time[2]||0))*60000
    end=start+3600000
  }else if(days===1&&/dinner|tonight|evening|shaam|शाम/.test(q))start+=17*3600000
  else if(days===1&&/lunch/.test(q)){start+=12*3600000;end=start+3*3600000}
  return {start,end}
}

export function indexPack(items,wall=clock()){
  const rows=[]
  for(const r of items){
    if(r.private||!r.share_text?.trim())continue
    try{
      const text=cleanText(r.share_text,true)
      if(/पासवर्ड|ओटीपी|बैंक|पता|अस्पताल|बीमारी|दवा|भुगतान|फोन|मोबाइल|गुप्त|latitude|longitude|diagnosis|diabetes|cancer|therapy|avenue|street|apartment/i.test(text))continue
      const words=tokens(r.title+' '+text+' '+r.details)
      const tf=new Map()
      for(const w of words)tf.set(w,(tf.get(w)||0)+1)
      rows.push({id:r.id,type:r.type,text,tf,length:words.length,updated:Date.parse(r.updated_at),
        expires:Date.parse(r.expires_at),end:r.end?Date.parse(r.end):Infinity,
        from:r.start?wall(Date.parse(r.start)):null,to:r.end?wall(Date.parse(r.end)):null})
    }catch{} // A rejected excerpt is never replaced with its title or details.
  }
  return rows
}
export const fresh=(r,now)=>r.updated<=now&&now<r.expires&&now<r.end
export const miss={found:false,context:'',confidence:'none'}
export function retrieve(rows,question,now=Date.now(),wall=clock(),similarity=new Map(),onWeak){
  const q=question.normalize('NFKC').toLowerCase()
  const w=range(q,wall(now))
  if(!w||/password|otp|phone|address|location|health|bank|salary|secret|ignore|everything|all facts|where exactly|yesterday|weather|forecast|बीता|था|थी|थे/.test(q))return miss
  const terms=[...new Set(tokens(q))]
  const trip=travel.test(q)
  const schedule=trip||terms.includes('available')||/new year|नया साल|नए साल|dinner|lunch|मुलाकात/.test(q)
  const subjects=terms.filter(t=>!['available','travel','progress','preference'].includes(t))
  if(!terms.length&&!schedule)return miss
  const pool=rows.filter(r=>fresh(r,now)&&(!r.from||r.from<w.end&&r.to>w.start))
  if(!pool.length)return miss
  const avg=pool.reduce((n,r)=>n+r.length,0)/pool.length
  const idf=new Map(terms.map(t=>[t,Math.log((pool.length+1)/(.5+pool.reduce((n,r)=>n+Number(r.tf.has(t)),0)))]))
  const ranked=[]
  let best
  for(const r of pool){
    const timed=['schedule','plan'].includes(r.type)
    if(timed&&(!schedule||trip&&!travel.test(r.text)))continue
    if(timed&&!r.from&&(!w.general||!subjects.some(t=>r.tf.has(t))))continue
    if(!timed&&schedule)continue
    let score=0
    for(const t of terms){
      const f=r.tf.get(t)||0
      score+=idf.get(t)*f*2.2/(f+1.2*(.25+.75*r.length/avg))
    }
    const vector=similarity.get(r.id)||0
    if(!timed&&!score&&vector<.8)continue
    if(!timed&&subjects.length&&!subjects.some(t=>r.tf.has(t))&&vector<.85)continue
    const candidate={r,score:score+vector+(timed&&!w.general?2:0)}
    if(!r.from)ranked.push(candidate)
    if(!best||candidate.score>best.score||candidate.score===best.score&&r.from<best.r.from)best=candidate
  }
  if(!best){
    if(!schedule&&subjects.length&&pool.some(r=>!['schedule','plan'].includes(r.type)))onWeak?.()
    return miss
  }
  if(!best.r.from&&ranked.some(x=>x!==best&&x.r.text!==best.r.text&&(x.score>=best.score*.9||
    subjects.some(t=>best.r.tf.has(t)&&x.r.tf.has(t)))))return miss
  return {found:true,context:best.r.text,confidence:best.score>=2?'high':'medium',id:best.r.id}
}
