import test from "node:test";
import assert from "node:assert/strict";
import {legacyTest} from "../ai-core/front-desk/ig-legacy.js";
import {createFrontDeskHandler} from "../api/front-desk.js";
const page="1823476247880372", own={id:"17841403895746062",username:"hotelmapp"},peer={id:"9876",username:"glen9995"};
const now=()=>Date.parse("2026-12-24T00:00Z");
function fixture(mode){
  let cache, phrase, posts=[];
  const env={META_INSTAGRAM_ACCOUNT_ID:"17841417086675169",META_PAGE_ACCESS_TOKEN:"page-test",META_INSTAGRAM_ACCESS_TOKEN:"new-ig"};
  const store={key:(a,b)=>a+b,command:async([op,...args])=>{
    if(op==="SET"){cache=args[1];return "OK"}
    if(op==="GET")return cache;
    if(op==="EVAL"&&cache&&cache===args.at(-1)){cache=null;return 1}
    return 0;
  }};
  async function http(url,o){
    assert.ok(url.startsWith("https://graph.facebook.com/v26.0/"));
    assert.equal(o.headers.Authorization,"Bearer page-test");
    const ok=x=>({ok:true,json:async()=>x});
    if(url.includes("/me?"))return ok({id:mode==="page"?"1":page,instagram_business_account:mode==="account"?{...own,id:env.META_INSTAGRAM_ACCOUNT_ID}:own});
    if(mode==="permission")return ok({error:{code:190,message:"sensitive"}});
    if(url.includes("conversations?")){
      assert.ok(url.endsWith("fields=id,participants&limit=1"));
      const t={id:"thread",participants:{data:[own,mode==="stranger"?{...peer,username:"other"}:peer]}};
      return ok({data:mode==="ambiguous"?[t,t]:[t]});
    }
    const items=[...(["welcome","human","wrong"].includes(mode)?[{id:"greeting",from:own,to:{data:[mode==="wrong"?own:peer]},created_time:new Date(now()).toISOString(),message:mode==="human"?"已回覆":"您好glen9995(っ´▽｀)っ歡迎光臨希堤微旅～ 小旅人已收到您的訊息，將會盡快給您回覆！ 歡迎先參考我們的官網房型介紹 👉 http://www.hotelm.com.tw/"}]:[]),{id:"message",message:mode==="text"?"incorrect":phrase,from:mode==="direction"?own:peer,to:{data:[mode==="target"?peer:own]},created_time:new Date(now()-(mode==="late"?600001:10)).toISOString()}];
    if(url.includes("thread?"))return ok({id:"thread",messages:{data:items.map(({id})=>({id}))}});
    if(url.includes("greeting?")||url.includes("message?")){
      if(mode==="denied")return ok({error:{code:23,message:"application capability"}});
      if(mode==="swapped")return ok({...items[0],id:"other"});
      return ok(items.find(x=>url.includes("/"+x.id+"?")));
    }
    assert.equal(url,"https://graph.facebook.com/v26.0/"+page+"/messages");
    posts.push(JSON.parse(o.body));
    return ok({recipient_id:peer.id,message_id:"sent"});
  }
  const run=(action,event)=>legacyTest(store,env,action,{event,now,http,answer:async()=>mode==="answer"?"error":"下午 3 點入住"});
  return {env,posts,run,async start(){const r=await run("legacy_begin");phrase=r.phrase;return r}};
}
test("old IG: concurrent check consumes only one challenge; no replay",async()=>{
 const f=fixture();assert.equal((await f.start()).stage,"ready");
 const rs=await Promise.all([f.run("legacy_once"),f.run("legacy_once")]);
 assert.equal(rs.filter(x=>x.stage==="accepted").length,1);
 assert.equal((await f.run("legacy_once")).stage,"expired");
 assert.deepEqual(f.posts,[{recipient:{id:peer.id},message:{text:"【AI 小幫手】\n下午 3 點入住"}}]);
});
for(const mode of ["denied","swapped","human","wrong","page","account","permission","stranger","ambiguous","text","late","target","direction","answer"])test("old IG rejects "+mode,async()=>{
 const f=fixture(mode),a=await f.start();
 const r=a.stage==="ready"?await f.run("legacy_once"):a;
 assert.notEqual(r.stage,"accepted");assert.equal(f.posts.length,0);
 assert.ok(!JSON.stringify(r).includes("sensitive"));
});
test("old IG: preview blocked",async()=>{
 const f=fixture();f.env.VERCEL_ENV="preview";assert.equal((await f.start()).stage,"disabled");
});
test("old IG action rejects custom recipients and unauthenticated access",async()=>{
 const h=createFrontDeskHandler({env:{},createService:()=>({store:{}})});
 for(const body of [{action:"legacy_begin"},{action:"legacy_once",recipient:"x"}]){
 const res={setHeader(){},status(n){this.n=n;return this},json(){}};
 await h({method:"POST",headers:{origin:"https://hotelmapp.vercel.app",host:"hotelmapp.vercel.app","content-type":"application/json"},body},res);
 assert.ok(res.n>=400);
 }
});

test("authorized test followed by the known greeting only",async()=>{
 const f=fixture("welcome");await f.start();
 assert.equal((await f.run("legacy_once")).stage,"accepted");
 assert.equal(f.posts.length,1);
});
for(const mode of ["welcome","denied","stranger","permission","account"])test("read-only diagnostic "+mode,async()=>{
 const f=fixture(mode); const x=await f.run("legacy_check");
 assert.equal(f.posts.length,0);assert.doesNotMatch(JSON.stringify(x),/sensitive|glen9995|HM-OLD|9876/);
 if(mode==="welcome")assert.deepEqual(x.checks,["飯店回覆可讀","測試者來訊可讀"]);
 if(mode==="denied")assert.match(x.checks[0],/23 .*capability/);
 if(mode==="stranger")assert.equal(x.stage,"no_peer");
});

for(const mode of ["ok","stranger","ambiguous","answer"])test("legacy live isolation "+mode,async()=>{
  const f=fixture(mode);
  const {phrase}=await f.run("legacy_arm");
  assert.match(phrase,/^HM-LIVE-OLD-/);
  const message={text:phrase,mid:"mid"};
  const event={message,sender:peer,recipient:own,timestamp:now()};
  for(const override of [{sender:{id:"666"}},{recipient:{id:f.env.META_INSTAGRAM_ACCOUNT_ID}},
    {timestamp:now()-600001},{message:{...message,is_echo:true}},{message:{...message,is_deleted:true}},
    {message:{...message,text:"請問最早幾點可以入住？"}},{message:{...message,text:phrase.replace("LIVE-","")}}]){
    assert.notEqual((await f.run("legacy_live",{...event,...override})).stage,"accepted");
  }
  assert.equal(f.posts.length,0);
  await Promise.all([1,2].map(()=>f.run("legacy_live",event)));
  assert.equal(f.posts.length,mode==="ok"?1:0);
  if(f.posts.length)assert.equal(f.posts[0].recipient.id,peer.id);
});
