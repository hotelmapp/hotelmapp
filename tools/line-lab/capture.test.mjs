import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse,queue} from './extension/core.mjs';
import {watch} from './extension/watch.mjs';
const a='早餐加購每人 NT$150。',b='第二台車加收 NT$200。',c='入住時間為 15:00 起。';
for(const [txt,value] of [[a,'extra:150'],[b,'cars:200'],[c,'stay:15:00'],['您好，加購早餐每人１５０元！','extra:150'],['最早入住時間是 9:30 起','stay:09:30']])
  test(value+' '+txt,()=>assert.equal(parse(txt),value));
for(const [i,txt] of [a+'訂單 TEST-001','王先生'+a,'電話 0900000000','密碼1234','房號 202','入住時間 24:00','入住時間 9:60','早餐加購 000',b+'\n'+a,'加購早餐 1000','test@example.invalid',null,'今晚特例 '+b,'早餐加購 150 元／房'].entries())
  test('reject '+i,()=>assert.equal(parse(txt),null));
test('timeout and one-time intent',()=>{
 let n=1;const q=queue(()=>n);q.arm(a);n+=15000;assert.equal(q.accept(a),false);
 q.arm(a);assert.ok(q.accept(a));assert.equal(q.accept(a),false);q.arm(a);assert.equal(q.accept(a),false);
 assert.deepEqual(q.snapshot(),['extra:150']);q.clear();assert.deepEqual(q.snapshot(),[]);
});
function fixture(enterOnly=false,shadow=false){
 const events={},log={},input={value:a},send={contains:t=>t===send,getAttribute:()=>null},nodes={input,send,log};
 const fields=[input];
 if(shadow)nodes.input={shadowRoot:{querySelectorAll:s=>s==='textarea.input[part~="input"]'?fields:[]}};
 const room={querySelectorAll:s=>[nodes[s]]};
 const doc={defaultView:{navigation:{currentEntry:{key:"test-a"}}},querySelectorAll:()=>[room],addEventListener:(k,f)=>events[k]=f,removeEventListener:k=>delete events[k]};
 let emit,saved=[];
 class Observer{constructor(f){emit=f}observe(){}takeRecords(){}disconnect(){}}
 const session=watch(doc,{shadowEditor:shadow,room:'room',editor:'input',send:enterOnly?null:'send',log:'log',row:'row',confirmed:'sent',failed:'failed',body:'body'},s=>saved=s,Observer);
 const add=(status='pending',txt=a)=>{
   const r={nodeType:1,parentElement:log,status,matches:s=>s==='row'||s===r.status,
     querySelectorAll:()=>[{innerText:txt,childElementCount:0,getClientRects:()=>[1]}]};
   emit([{target:log,addedNodes:[r]}]);return state=>{r.status=state;emit([{target:r,addedNodes:[]}])};
 };
 return {doc,session,events,nodes,fields,add,click:(isTrusted=true)=>events.click({type:'click',target:send,isTrusted}),
 enter:(opts={})=>events.keydown({type:'keydown',target:nodes.input,composedPath:()=>[input,nodes.input],key:'Enter',isTrusted:true,...opts}),get:()=>saved};
}
for(const state of ['guest','bot','failed','draft','pending','note','unknown'])
 test('ignore '+state,()=>{const f=fixture();f.click();f.add(state);assert.deepEqual(f.get(),[])});
test('send, confirm, dedupe, conflict, clear, stop',()=>{
 const f=fixture();f.click();const ack=f.add();assert.deepEqual(f.get(),[]);ack('sent');
 f.click();f.add('sent');assert.deepEqual(f.get(),['extra:150']);
 f.nodes.input.value='早餐加購每人 180 元';f.enter();f.add('sent',f.nodes.input.value);
 assert.deepEqual(f.get(),['extra:150','extra:180']);f.session.clear();assert.deepEqual(f.get(),[]);
 f.session.stop();assert.deepEqual(f.events,{});
});
test('old message and synthetic action ignored',()=>{
 const f=fixture();const old=f.add();f.click();old('sent');f.click(false);f.add('sent');assert.deepEqual(f.get(),[]);
});
test('room replacement cancels',()=>{const f=fixture();f.click();f.nodes.log={};f.add('sent');assert.deepEqual(f.get(),[])});
test('mismatch, no action, IME, newline',()=>{
 const f=fixture();f.add('sent');f.click();f.add('sent',b);f.enter({isComposing:true});f.add('sent');
 f.enter({shiftKey:true});f.add('sent');assert.deepEqual(f.get(),[]);
});
test('no site access, no network or storage permissions',()=>{
 const m=JSON.parse(readFileSync(new URL('./extension/manifest.json',import.meta.url)));
 assert.equal(m.manifest_version,3);for(const k of ['permissions','host_permissions','content_scripts','background'])assert.ok(!(k in m));
 assert.match(m.content_security_policy.extension_pages,/connect-src 'none'/);
});
test('Enter-only layout without a submit button',()=>{
 const f=fixture(true);f.enter();f.add('sent');assert.deepEqual(f.get(),['extra:150']);
});
test('Shift+Enter cancels stale intent in Enter-only layout',()=>{
 const f=fixture(true);f.enter();f.enter({shiftKey:true});f.add('sent');assert.deepEqual(f.get(),[]);
});
test('same DOM but route changed between intent and confirmation',()=>{
 const f=fixture(true);f.enter();const ack=f.add();f.doc.defaultView.navigation.currentEntry.key='test-b';ack('sent');assert.deepEqual(f.get(),[]);
});
test('AI label cannot qualify even when rendered as an outgoing row',()=>{
 for(const tag of ['【AI 小幫手】','【AI小幫手】','【ＡＩ 小幫手】']){
  const f=fixture(true);f.enter();f.add('sent',tag+'\n'+a);assert.deepEqual(f.get(),[]);
  assert.equal(parse(tag+a),null);
 }
});
for(const action of ['click','enter']){
 test('parking: guest then bot then staff via '+action+' yields one local fact',()=>{
  const f=fixture();
  f.add('guest','請問第二台車停車費多少錢？');
  f.add('bot','【AI 小幫手】每房一台車免費，第二台車停車費是 NT$200。');
  assert.deepEqual(f.get(),[]);
  f.nodes.input.value=b;f[action]();
  const ack=f.add('pending',b);
  f.add('bot',b);
  assert.deepEqual(f.get(),[]);
  ack('sent');assert.deepEqual(f.get(),['cars:200']);
  ack('read');f[action]();f.add('sent',b);
  assert.deepEqual(f.get(),['cars:200']);
 });
}
test('outgoing read receipt alone cannot prove staff origin',()=>{
 const f=fixture();f.nodes.input.value=b;f.click();
 f.add('read',b);assert.deepEqual(f.get(),[]);
});
import {bubbleText} from './extension/watch.mjs';
function shape({preview=false,count=1,children=1,visible=true,nested=0}={}){
 const span={innerText:b,textContent:b,tagName:'SPAN',childElementCount:nested,getClientRects:()=>visible?[1]:[]};
 const box={firstElementChild:span,childNodes:{length:children},matches:s=>!preview&&s.includes('.chat-item.baloon')&&s.includes('[data-copy-target]')};
 return {querySelectorAll:s=>s==='.chat-item-text'?Array(count).fill(box):[]};
}
test('one visible plain text bubble',()=>assert.equal(bubbleText(shape()),b));
for(const opts of [{preview:true},{count:2},{count:0},{children:2},{visible:false},{nested:1}]){
 test('reject ambiguous text shape '+JSON.stringify(opts),()=>assert.equal(bubbleText(shape(opts)),null));
}
test('open shadow editor: retargeted Enter requires a confirmed reply',()=>{
 const f=fixture(false,true);f.enter();const ack=f.add();assert.deepEqual(f.get(),[]);
 ack('sent');assert.deepEqual(f.get(),['extra:150']);
});
test('open shadow editor: send button uses inner field',()=>{
 const f=fixture(false,true);f.fields[0].value=b;f.click();f.add('sent',b);
 assert.deepEqual(f.get(),['cars:200']);
});
for(const [label,opts] of Object.entries({ime:{isComposing:true},legacyIME:{keyCode:229},newline:{shiftKey:true},other:{composedPath:()=>[{}]},synthetic:{isTrusted:false}})){
 test('shadow editor ignores '+label,()=>{
  const f=fixture(false,true);f.enter(opts);f.add('sent');assert.deepEqual(f.get(),[]);
 });
}
for(const what of ['closed','replaced','ambiguous']){
 test('stop pending capture when shadow editor is '+what,()=>{
  const f=fixture(false,true);f.enter();
  if(what==='closed')f.nodes.input.shadowRoot=null;
  if(what==='replaced')f.fields[0]={value:a};
  if(what==='ambiguous')f.fields.push({value:a});
  f.add('sent');assert.deepEqual(f.get(),[]);
 });
}
