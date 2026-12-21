import test from 'node:test';import assert from 'node:assert/strict';
import {distinctFacts,extractStaffFacts} from '../ai-core/front-desk/learning.js';
import {createHandler,verifyLearning} from '../ai-core/front-desk/learning-handler.js';
const now=Date.parse('2026-12-21T08:00:00Z'),at=new Date(now).toISOString(),expiresAt=new Date(now+1000).toISOString();
const t=(content,source='staff',role='assistant')=>({content,source,role,at});
const record=turns=>({expiresAt,turns});
test('only delivered staff exact general fact; duplicates collapsed',()=>{
 const facts=distinctFacts([record([t('【真人櫃檯回覆】\n第二台車加收 NT$200。'),t('第二台車加收 NT$200。'),t('入住時間為 15:00 起。','staff_note'),t('加購早餐每人150元','staff','user'),t('第二台車加收 NT$300，王小姐特例')])],now);
 assert.deepEqual(facts,[{source:'workbench-auto',question:'第二台車停車費用',answer:'第二台車加收 NT$200。',topic:'停車',matchId:'cars'}]);
 assert.equal(extractStaffFacts(record([t('第二台車加收200元，0912345678'),t('入住時間為 25:00'),t('早餐每人 150元。訂單 AB123')]),now).length,0);
});
test('disabled and unauthorized never access storage',async()=>{
 let reads=0;
 const res={setHeader(){},status(n){this.code=n;return this},json(v){return v}};
 for(const env of [{},{VERCEL_ENV:'production',MAPP_LEARNING_ENABLED:'true',FRONT_DESK_ENABLED:'true'}]){
  await createHandler({env,verify:async()=>null,storeFactory:()=>{reads++;throw Error()}})({method:'POST',body:{},headers:{}},res);
  assert([403,503].includes(res.code));
 }
 assert.equal(reads,0);
});
test('signatures scoped to learning request',async()=>{
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const base64=b=>Buffer.from(b).toString('base64');
 const key=base64(await crypto.subtle.exportKey('spki',keys.publicKey));
 const body=JSON.stringify({schema:'mapp-learning-1',op:'pull',to:'desk',at:now,nonce:crypto.randomUUID()});
 const sig=base64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,new TextEncoder().encode(body)));
 assert(await verifyLearning(body,sig,now,key));
 assert.equal(await verifyLearning(body,sig,now+100000,key),null);
 assert.equal(await verifyLearning(body.replace('pull','release'),sig,now,key),null);
});
test('read-only production pull discloses only allowlisted facts and honors kill switch',async()=>{
 const env={VERCEL_ENV:'production',FRONT_DESK_ENABLED:'true'};
 const id='line_'+'a'.repeat(43),calls=[];
 const db={key:x=>'conv:'+x,command:async a=>{calls.push(a);return a[0]==='ZREVRANGE'?[id]:[JSON.stringify(record([t('private guest','user','user'),t('早餐每人150元'),t('入住時間為15:00'),t('每人250元')]))]}};
 const handler=createHandler({env,storeFactory:()=>db,verify:async()=>({nonce:'test'}),now:()=>now});
 const res={setHeader(){},status(n){this.code=n;return this},json(v){return v}};
 const run=()=>handler({method:'POST',body:{},headers:{}},res);
 const result=await run();assert.equal(result.facts.length,2);assert(!JSON.stringify(result).includes('private'));assert.deepEqual(calls.map(a=>a[0]),['ZREVRANGE','MGET']);
 env.MAPP_LEARNING_ENABLED='false';await run();assert.equal(res.code,503);assert.equal(calls.length,2);
});
