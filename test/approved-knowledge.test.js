import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {approvedMatches} from '../ai-core/approved-matcher.js';
import {mappCurrent,voiceAmendments} from '../ai-core/approved-knowledge.js';
import {answerGuestMessage} from '../ai-core/guest-response.js';
import {realtimeSession} from '../api/realtime.js';
import handler from '../api/chat.js';

const example={id:"extra",title:"測試加購",answer:"範例早餐為 NT$178。",topic:"早餐",version:2,from:"2025-01-01",until:"",aliases:"測試早點"};
const make=(id,topic,answer,options={})=>({...example,id,title:"測試"+id,topic,answer,aliases:"",...options});
const list=[example,make("time","停車","範例停車可折抵至隔日 13:39。"),make("room-family","房型","測試家庭房有淋浴間。"),make("rule-123","飯店活動","歡迎參加測試導覽。",{aliases:"測試導覽"}),make("breakfast","早餐","測試早餐自 08:35 起供應。")];
const bundle=r=>({id:r.id,version:r.version,entries:[r]});
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const pub=Buffer.from(await crypto.subtle.exportKey('spki',pair.publicKey)).toString('base64');
const script=(await readFile(new URL('../ai-core/approved-knowledge.js',import.meta.url),'utf8')).replace(/^import .*?;/,'').replaceAll('export async function','async function').replaceAll('export function','function').replace('export { mappCurrent };','').replace(/const mappReleasePublic = '[^']+';/,"const mappReleasePublic = '"+pub+"';");
const receive=new Function(script+';return receiveApproved')();
function reply(){return {setHeader(){},status(n){this.code=n;return this},json(v){this.body=v;return this}}}
function db(){
 let map=new Map();
 return {async command([op,...args]){
  if(op==='EVAL'&&args[1]==='2')return args.at(-1);
  if(op==='HGET')return map.get(args[1]);
  if(op==='EVAL'){const [script,keys,key,id,version,value]=args;
   assert.match(script,/HSET/);assert.equal(keys,'1');assert.match(key,/knowledge/);
   const latest=map.has(id)?JSON.parse(map.get(id)).version:0;
   if(latest>=Number(version))return latest;
   map.set(id,value);return Number(version)
  }
  throw Error('Unexpected write');
 }};
}
async function send(store, packet=bundle(example), meta={}, tamper=false){
 const body={schema:'mapp-1',at:Date.now(),to:'desk',nonce:crypto.randomUUID(),op:'release',packet,...meta};
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(JSON.stringify(body)));
 return receive({method:'POST',headers:{'x-mapp-signature':Buffer.from(sig).toString('base64')},body:tamper?{...body,at:body.at+15}:body},reply(),()=>store)
}
test("A valid receipt requires a signed release and an actual matching record",async()=>{
 const store=db();
 assert.equal((await send(store,bundle(example),{op:'check',packet:undefined})).code,200);
 assert.equal((await send(store)).body.version,2);
 assert.equal((await send(store)).code,200);
 assert.equal((await send(store,bundle({...example,version:1}))).code,409);
 assert.equal((await send(store,bundle({...example,answer:'different'}))).code,503);
 assert.equal((await send(store,bundle({...example,version:3}))).code,200);
 assert.equal((await send({command:async()=>{throw Error('down')}})).code,503);
});
test("The chat adapter refuses unsigned requests, replays, edited requests, crossed audiences and private fields",async()=>{
 const store=db();
 assert.equal((await handler({method:'POST',query:{mappKnowledge:'1'},body:{}},reply())).code,403);
 for(const v of [await send(store,bundle(example),{at:1}),await send(store,bundle(example),{to:'studio'}),await send(store,bundle({...example,condition:'private'})),await send(store,bundle(example),{},true)])assert.equal(v.code,403);
});
test('One entry is in force on the Taipei date. An expired superseding version blocks the old answer.',()=>{
 const entries=[{...example,from:'2026-12-22',until:'2026-12-22'},{...example,version:1,answer:'測試舊用語'}];
 const at=d=>mappCurrent([{entries}],Date.parse(d))[0];
 assert.equal(at('2026-12-21T15:59Z').version,1);
 assert.equal(at('2026-12-21T16:00Z').version,2);
 const expired=at('2026-12-22T16:00Z');
 assert.equal(expired.expired,true);assert.equal(expired.answer,'');
 assert.doesNotMatch(voiceAmendments([expired]),/178|測試舊用語/);
});
test('Precise answers for prices, children, time, parking, room, custom FAQ and escalation',()=>{
 for(const [msg,id] of [['早餐幾點吃','breakfast'],['早餐多少钱','extra'],['小朋友早餐多少錢',null],['特約停車場折抵時段','time'],['請問家庭房有沒有浴缸','room-family'],['請問測試導覽有嗎','rule-123'],['轉人工詢問早餐',null],['早餐時間和價格', 'extra'],['How much for breakfast?', 'extra']]){
  const rows=approvedMatches(msg,{},list);
  assert.equal(rows[0]?.id||null,id,msg);
 }
 assert.deepEqual(approvedMatches('早餐', {topic:'complaint'},list),[]);
 assert.deepEqual(approvedMatches('早餐', {topic:'acknowledgement'},list),[]);
});
test('Parking duration uses the released window even if a guest omits the word for car',()=>{
 const available=[...list,make("cars","停車","測試車輛計費"),make("stay","入住","測試退房時間")];
 for(const msg of [
   '退房後還能免費停到幾點？','退房后还能免费停到几点？','退房後可以停多久？',
   '退房當天最多可以停到幾點？','退房那天可以停到下午一點嗎？','退房了車可以停到幾點？',
   '全國電子逢甲店旁的特約停車場退房後最多可以停到幾點？','退房當天智惠街停車場可以停到幾點？',
   '退房後可以停到下午兩點嗎？','能停到下午兩點嗎？',
   '車子可以停放至何時？','免費停車到幾點？','最晚能停到幾點？','請問智惠街能停到何時？',
   '最多可以停到幾點？','全國電子旁可以停到幾點？','退房後免費最晚可以停到當天下午兩點嗎？',
   '全國電子那一場最晚幾點要離場？','智惠街停車場最晚幾點要離場？','免費停車最晚可以到幾點？'
 ]){
   const matches=approvedMatches(msg,{topic:'check_out'},available);
   assert.equal(matches[0]?.id,'time',msg);
   assert.ok(!matches.some(r=>r.id==='cars'),msg);
 }
 assert.deepEqual(approvedMatches('退房時間是幾點？',{topic:'check_out'},available).map(r=>r.id),['stay']);
 assert.deepEqual(approvedMatches('第二台車停車費多少？',{topic:'parking'},available).map(r=>r.id),['cars']);
 for(const msg of ['早餐服務暫停到幾點？','電梯維修要停多久？','退房後行李能寄放到幾點？','退房後還能免費停到幾點？請幫我轉人工','停車場柵欄故障，可以停到幾點？']){
   assert.ok(!approvedMatches(msg,{},available).some(r=>r.id==='time'),msg);
 }
 const question='退房後還能免費停到幾點？';
 assert.deepEqual(approvedMatches(question,{topic:'check_out'},available).map(r=>r.id),['time']);
 assert.deepEqual(approvedMatches(question,{semanticRoute:{clarificationNeeded:true}},available),[]);
 assert.deepEqual(approvedMatches(question,{topic:'check_out'},available.filter(r=>r.id!=='time')).map(r=>r.id),['stay']);
});
test('New voice sessions receive current public facts without changing the baseline session or tools',()=>{
 const start=realtimeSession('marin').session.instructions;
 const next=realtimeSession('marin',list).session.instructions;
 assert.ok(next.startsWith(start));assert.ok(next.includes(example.answer));
 assert.equal(realtimeSession('marin').session.instructions,start);
});
test('Web, LINE and Messenger use the same released price with no outbound model call or guest payload in storage',async(t)=>{
 const env={KV_REST_API_URL:'https://example.invalid',KV_REST_API_TOKEN:'test-token'};
 let count=0;
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  count++;assert.deepEqual(JSON.parse(options.body),['HVALS','hm:knowledge:v1:approved']);
  return Response.json({result:list.map(r=>JSON.stringify(bundle(r)))})
 });
 for (const channel of ['web','line','messenger']){
  const answer=await answerGuestMessage('早餐如果加購是多少錢？',{channel,env,grounding:{topic:'breakfast',intent:'breakfast'},request:async()=>{assert.fail('no generation expected')}});
  assert.match(answer,/178/);assert.doesNotMatch(answer,/150/);
 }
 assert.equal(count,1);
 const mixed=await answerGuestMessage('請問早餐多少錢，另外可以停到隔天幾點？',{channel:'web',env,grounding:{topic:'multi',groundings:[{topic:'breakfast'},{topic:'parking'}]}});
 assert.match(mixed,/178/);assert.match(mixed,/13:39/);
 for(const channel of ['web','line','messenger']){
   const response=await answerGuestMessage('退房後還能免費停到幾點？',{channel,env});
   assert.match(response,/13:39/,channel);
   assert.doesNotMatch(response,/11:00|未確認|無法確認/,channel);
 }
});
test('Official booking date logic and restricted requests remain on their original path',()=>{
 const oldFlow=[make('website','訂房與付款','test'),make('stay','入住','test'),example];
 assert.deepEqual(approvedMatches('1/2 如何訂房？',{topic:'booking'},oldFlow),[]);
 assert.deepEqual(approvedMatches('晚上 11 點入住時間怎麼辦？',{topic:'check_in'},oldFlow),[]);
 assert.deepEqual(approvedMatches('可否幫我訂早餐',{topic:'breakfast'},oldFlow),[]);
 assert.deepEqual(approvedMatches('早餐加購費用',{semanticRoute:{clarificationNeeded:true}},oldFlow),[]);
});
test('Warm cache keeps only public approved content and English rendering preserves numeric facts',async(t)=>{
 const env={KV_REST_API_URL:'https://example.invalid',KV_REST_API_TOKEN:'test-token',OPENAI_API_KEY:'test-key'};
 t.mock.method(globalThis,'fetch',async()=>Response.json({result:[JSON.stringify(bundle(example))]}));
 let calls=0;
 const answer=await answerGuestMessage('How much is breakfast?',{env,grounding:{topic:'breakfast'},request:async({validate,payload})=>{
   calls++;assert.doesNotMatch(JSON.stringify(payload),/How much/);
   assert.equal(validate('Breakfast is NT$150.'),false);
   assert.equal(validate('Breakfast is NT$178.'),true);
   return {answer:'Breakfast is NT$178.'}
 }});
 assert.match(answer,/178/);assert.equal(calls,1);
});
