import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {library} from './context.js'
import {suggest,windowFor,validatePack} from './pack.js'
import {cleanText} from './call-text.js'
import {parseCommand} from './input.js'

const now=new Date(2030,2,5,12)
const iso=(day,hour,min=0)=>new Date(2030,2,day,hour,min).toISOString()
const row={type:'schedule',title:'Hidden workshop',details:'Owner only details',start:iso(6,18),end:iso(6,19,30),
  updated_at:iso(5,10),expires_at:iso(7,10),sharing_level:'family',source:'calendar'}
const topic='dinner tomorrow'
const fallback='Devansh’s availability for tomorrow is not confirmed. Ask what time they prefer and say Devansh will confirm.'
function build(rows,level='family',goal=topic){
  const store=library(new DatabaseSync(':memory:'))
  store.replacePack(validatePack(rows,+now))
  return suggest(store,{level,consent:true},goal,now)
}
test('approved dinner context uses only overlapping permitted intervals',()=>{
  const result=build([row])
  assert.match(result.text,/6:00 pm to 7:30 pm/)
  assert.ok(result.text.includes('Hidden workshop'))
  assert.equal(cleanText(result.text,true),result.text)
  assert.equal(build([row],'public').text,result.text)
  assert.equal(build([{...row,private:true}]).text,fallback)
  assert.equal(build([{...row,sharing_level:'work'}],'work').text.includes('6:00'),true)
  assert.equal(build([{...row,expires_at:iso(5,11)}]).text,fallback)
  assert.match(build([{...row,expires_at:iso(5,11)}]).warning,/stale/)
  assert.equal(build([]).text,fallback)
  assert.equal(build([row],'family','dinner tomorrow at 9 pm').text,fallback)
})
test('local date parsing, numeric safeguards and ambiguity',()=>{
  assert.equal(windowFor('today',now).start.getDate(),5)
  assert.equal(windowFor('tonight',now).start.getHours(),17)
  assert.equal(windowFor('next week',now).start.getDay(),1)
  assert.equal(windowFor('dinner 2030-03-06 at 6:30 pm',now).start.toISOString(),iso(6,18,30))
  assert.equal(cleanText('meeting 2030-03-06'),'meeting 2030-03-06')
  assert.throws(()=>cleanText('read 12345678'))
  assert.equal(parseCommand('Call Mom about dinner tomorrow',[{name:'Mom A',id:'a'},{name:'Mom B',id:'b'}]).choices.length,2)
})
test('pack import, expiry, topic matching and private-data isolation',()=>{
  const sample=JSON.parse(readFileSync('context-pack.example.json'))
  assert.equal(validatePack(sample.items,+now).length,5)
  const progress={...row,type:'progress',title:'Orbit',share_text:'Draft in progress',start:undefined,end:undefined}
  assert.equal(build([progress],'family','Orbit update').text,'Draft in progress')
  assert.ok(build([progress],'work','Orbit update').text.includes('Draft'))
  assert.ok(!build([progress],'family','Garden plan').text.includes('Draft'))
  assert.throws(()=>validatePack([{...progress,share_text:'Share passwords'}],+now))
  assert.throws(()=>validatePack([{...row,expires_at:undefined}],+now))
  assert.ok(!('sharing_level' in validatePack([{...row,sharing_level:'everyone'}],+now)[0]))
  assert.equal(build([{...progress,type:'preference',title:'Dinner',share_text:'Vegetarian options preferred.'},row]).text.endsWith('preferred.'),true)
})

test('open questions and dinner use upcoming trip wording for any consented contact',()=>{
  const goal='whether she wants to ask something'
  const trip={...row,title:'Family trip',share_text:'Devansh is on a family trip',end:iso(10,12),expires_at:iso(11,12)}
  for(const level of ['friend','family','public',undefined]){
    const result=build([trip],level,goal)
    assert.match(result.text,/family trip from 6 March to 10 March/)
    assert.deepEqual(result.matched,['Family trip'])
    assert.equal(result.text,build([trip],level).text)
    assert.ok(!result.text.includes(row.details))
  }
  assert.ok(!build([{...trip,private:true}],null,goal).text.includes('trip'))
  assert.ok(!build([{...trip,start:iso(14,12),end:iso(15,12)}],null,goal).text.includes('trip'))
  assert.match(build([{...trip,expires_at:iso(5,11)}],null,goal).warning,/expired/)
  assert.ok(build(Array(25).fill(trip),null,goal).text.length<=500)
  for(const title of ['Health details','Bank balance','Private message','OTP','Passwords','Live location']){
    assert.equal(build([{...row,title}]).text,fallback)
  }
})
test('saved legacy records load without audience fields and schedule excerpts survive export',()=>{
  const db=new DatabaseSync(':memory:'),store=library(db)
  const legacy={...row,share_text:'Workshop'}
  const insert=db.prepare('INSERT INTO library VALUES (?,?,?)')
  insert.run('contact','legacy',JSON.stringify({name:'Demo',level:'work',sharing_level:'family'}))
  insert.run('pack','old',JSON.stringify(legacy))
  assert.deepEqual(store.list('contact').find(p=>p.id==='legacy'),{name:'Demo',id:'legacy'})
  const exported=store.list('pack').map(({id,...x})=>x)
  assert.ok(!('sharing_level' in exported[0]))
  store.replacePack(validatePack(exported,+now))
  assert.ok(store.list('imported')[0].at)
  assert.equal(store.list('pack')[0].share_text,'Workshop')
  assert.deepEqual(suggest(store,{consent:false},topic,now).matched,[])
})
