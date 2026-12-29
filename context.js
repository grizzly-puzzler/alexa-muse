import {randomUUID} from 'node:crypto'

export const categories=['schedule','plans','deadlines','travel','progress','general']
export const phrases=['Busy','Available for discussion','Draft in progress','Under review','Planning underway','No update yet']
export const confirmation={needsConfirmation:true,message:'Needs Devansh confirmation.'}
export function requireValid(value,status=400){
  if(!value) throw Object.assign(Error('Invalid input'),{status})
}
export function field(value,max=300){
  requireValid(typeof value==='string' && value.trim() && value.length<=max)
  return value.trim()
}
export function contact(input){
  const {name,number='',language='en',relationship='',notes=''}=input
  requireValid(typeof number==='string' && (!number || /^\+[1-9]\d{7,14}$/.test(number)))
  requireValid(typeof notes==='string' && notes.length<=2000 && typeof relationship==='string' && relationship.length<=80)
  return {name:field(name,80),number,language:field(language,30),relationship,notes,
    consent:input.consent===true,trusted:input.trusted===true,disabled:input.disabled===true,revision:randomUUID()}
}
function date(v){
  requireValid(typeof v==='string' && Number.isFinite(Date.parse(v)))
  return new Date(v).toISOString()
}
export function fact(input,imported=false){
  const {category,title,details,source,phrase,expiry,start,end}=input
  requireValid(categories.includes(category))
  requireValid(phrases.includes(phrase) && (category!=='schedule' || phrase==='Busy'))
  const updated=imported?date(input.updated):new Date().toISOString()
  requireValid(Date.parse(updated)<=Date.now())
  const row={category,title:field(title),details:field(details,2000),source:field(source),
    phrase,updated,expiry:expiry?date(expiry):'',private:input.private!==false,revision:randomUUID()}
  if(category==='schedule'){
    row.start=date(start)
    row.end=date(end)
    requireValid(row.start<row.end)
  }
  return row
}
export function library(db){
  db.exec('CREATE TABLE IF NOT EXISTS library(kind TEXT,id TEXT PRIMARY KEY,doc TEXT)')
  function list(kind){
    return db.prepare('SELECT id,doc FROM library WHERE kind=?').all(kind).map(r=>{
      const {level,sharing_level,visibility,...row}=JSON.parse(r.doc)
      return {...row,id:r.id}
    })
  }
  function save(kind,row,id=randomUUID()){
    requireValid(typeof id==='string' && (!db.prepare('SELECT kind FROM library WHERE id=?').get(id) ||
      db.prepare('SELECT kind FROM library WHERE id=?').get(id).kind===kind))
    db.prepare('INSERT OR REPLACE INTO library VALUES (?,?,?)').run(kind,id,JSON.stringify(row))
    return id
  }
  if(!list('seed').length){
    db.exec('BEGIN')
    save('seed',{})
    save('contact',contact({name:'Demo Finch',relationship:'Fictional demo'}))
    for(const [category,phrase] of [['schedule','Busy'],['plans','Planning underway'],['progress','Draft in progress']]){
      save('fact',fact({category,title:'Demo Orbit',details:'Fictional example',source:'Demo',
        private:false,phrase,start:new Date(Date.now()+3600000).toISOString(),end:new Date(Date.now()+7200000).toISOString()}))
    }
    db.exec('COMMIT')
  }
  function manage(path,b){
    if(path==='/library')return {contacts:list('contact'),facts:list('fact'),categories,phrases}
    if(path==='/import'){
      requireValid(Array.isArray(b.facts) && b.facts.length<=500)
      requireValid(b.facts.every(x=>x && typeof x==='object'))
      const rows=b.facts.map(x=>[fact(x,true),x.id])
      db.exec('BEGIN')
      try{
        for(const [row,id] of rows){
          if(id!==undefined)requireValid(typeof id==='string' && /^[a-f0-9-]{36}$/.test(id))
          save('fact',row,id)
        }
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      return {count:rows.length}
    }
    const kind=path.slice(1)
    requireValid(['fact','contact'].includes(kind))
    if(b.id)requireValid(list(kind).some(r=>r.id===b.id),404)
    if(b.remove){
      requireValid(b.id)
      db.prepare('DELETE FROM library WHERE id=? AND kind=?').run(b.id,kind)
      return {}
    }
    return {id:save(kind,kind==='contact'?contact(b):fact(b),b.id||undefined)}
  }
  function replacePack(rows){
    db.exec('BEGIN')
    try{
      db.prepare('DELETE FROM library WHERE kind=?').run('pack')
      for(const row of rows)save('pack',row)
      save('imported',{at:new Date().toISOString()},'pack-import')
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  const permission=db.prepare("SELECT json_extract(doc,'$.revision') revision, json_extract(doc,'$.consent') consent, json_extract(doc,'$.trusted') trusted, json_extract(doc,'$.disabled') disabled FROM library WHERE kind='contact' AND id=?")
  return {list,manage,replacePack,permission:id=>permission.get(id)}
}

// Only controlled vocabulary leaves the library. Never copy free text from a record.
export function lookup(rows,c,name,b){
  if(name==='get_contact_context')return {consent:!!c.consent}
  const schedule=['get_schedule','check_availability'].includes(name)
  const allowed=rows.filter(r=>!r.private &&
    c.approvedFacts?.includes(r.revision) && Date.now()-Date.parse(r.updated)<30*86400000 &&
    (!r.expiry || Date.parse(r.expiry)>Date.now()))
  if(schedule){
    if(!b.start||!b.end)return confirmation
    const start=date(b.start),end=date(b.end)
    requireValid(start<end && Date.parse(end)-Date.parse(start)<=86400000)
    const hits=allowed.filter(r=>r.category==='schedule' && r.start<end && r.end>start)
    if(!hits.length)return confirmation
    if(name==='check_availability')return {availability:'busy'}
    return {availability:'busy',start:hits[0].start,end:hits[0].end}
  }
  if(!(name==='get_progress'?b.project:b.topic))return confirmation
  const query=field(name==='get_progress'?b.project:b.topic).toLowerCase()
  const match=allowed.find(r=>r.category===(name==='get_progress'?'progress':'plans') && r.title.toLowerCase()===query)
  return match?{status:match.phrase}:confirmation
}
