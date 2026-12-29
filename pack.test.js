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
const person={level:'family'}
const topic='dinner tomorrow'
const fallback='Devansh’s availability for tomorrow is not confirmed. Ask what time they prefer and say Devansh will confirm.'
function build(rows,level='family',goal=topic){
  const store=library(new DatabaseSync(':memory:'))
  store.replacePack(validatePack(rows,+now))
  return suggest(store,{level},goal,now)
}
test('approved dinner context uses only overlapping permitted intervals',()=>{
  const result=build([row])
  assert.match(result.text,/6:00 pm to 7:30 pm/)
  assert.ok(!result.text.includes('Hidden'))
  assert.equal(cleanText(result.text,true),result.text)
  assert.equal(build([row],'public').text,fallback)
  assert.equal(build([{...row,private:true}]).text,fallback)
  assert.equal(build([{...row,sharing_level:'work'}],'work').text.includes('6:00'),false)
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
  assert.ok(!build([progress],'work','Orbit update').text.includes('Draft'))
  assert.ok(!build([progress],'family','Garden plan').text.includes('Draft'))
  assert.throws(()=>validatePack([{...progress,share_text:'Share passwords'}],+now))
  assert.throws(()=>validatePack([{...row,expires_at:undefined}],+now))
  assert.throws(()=>validatePack([{...row,sharing_level:'everyone'}],+now))
  assert.equal(build([{...progress,type:'preference',title:'Dinner',share_text:'Vegetarian options preferred.'},row]).text.endsWith('preferred.'),true)
})
