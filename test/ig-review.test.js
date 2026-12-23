import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {checkReview,reviewDM,demoStatus} from "../ai-core/front-desk/ig-review.js";
import {createFrontDeskHandler} from "../api/front-desk.js";
const digest=s=>createHash("sha256").update(s).digest("hex");
function setup(){
 const id="17841417086675169", map=new Map(),sent=[];
 const env={META_INSTAGRAM_TEST_SENDER_ID:"hold-until-internal-test",META_INSTAGRAM_ACCOUNT_ID:id,META_INSTAGRAM_ACCESS_TOKEN:"mock",META_INSTAGRAM_APP_SECRET:"mock",FRONT_DESK_ORIGIN:"https://example.test"};
 const store={key:(kind,key)=>{assert.equal(kind,"ig_review_v1");return key},command:async([op,k,v,a,b,n])=>{
   if(op==="GET")return map.get(k);
   if(op==="SET"){if(n==="NX"&&map.has(k))return null;map.set(k,v);return "OK"}
   if(op==="EVAL")return a==="quota"?1:Number(map.get(a)==="ready"&&map.delete(a));
   throw Error()
 }};
 const event={sender:{id:"5678"},recipient:{id},message:{text:"HM-REVIEW-"+"b".repeat(32)+" What time is check-in?"},timestamp:Date.now()};
 const user={username:"glen9995",id:"5678"},me={username:"hotelmapp.taichung",user_id:id,other:"hidden"};
 const fetchImpl=async url=>({ok:true,json:async()=>url.includes("/me?")?me:user});
 const opts={store,event,env,fetchImpl,allowed:new Set([digest(event.message.text)]),send:async m=>sent.push(m)};
 return {opts,env,event,user,me,sent,check:()=>checkReview(store,env,fetchImpl),run:()=>reviewDM(opts)};
}
test("one review phrase only replies to the original IG sender once",async()=>{
 const x=setup();await Promise.all([x.run(),x.run()]);assert.equal(x.sent.length,1);
 assert.equal(x.sent[0].recipientId,"5678");assert.match(x.sent[0].text,/15:00/);
});
test("invalid invitations, stale events, other accounts and previews stay silent",async()=>{
 for(const change of [x=>x.event.message.text+="!",x=>x.event.timestamp-=601000,x=>x.event.recipient.id="55",x=>x.env.VERCEL_ENV="preview",x=>x.env.META_INSTAGRAM_TEST_SENDER_ID="",x=>x.opts.allowed.clear()]){
 const x=setup();change(x);await x.run();assert.equal(x.sent.length,0)}
});
test("only verified hotel profile and matching staff demo account; no guest metadata",async()=>{
 const x=setup();const data=await x.check();assert.deepEqual(Object.keys(data),["username","sample"]);
 x.event.message.text=data.sample;x.user.username="other";await x.run();assert.equal(x.sent.length,0);
 x.user.username="glen9995";await x.run();await x.run();assert.equal(x.sent.length,1);
 assert.deepEqual(await demoStatus(x.opts.store,x.env,data.sample),{sent:true});
 x.me.username="other";await assert.rejects(x.check);
});
test("review requests cannot select an inbox, recipient or guest and cannot bypass desk login",async()=>{
 const x=setup(),h=createFrontDeskHandler({env:x.env,createService:()=>({store:x.opts.store})});
 for(const body of [{action:"review_profile",id:"user"},{action:"review_status",sample:"guest"},{action:"review_profile",recipient:"user"},{action:"inbox"}]){
 const res={setHeader(){},status(n){this.n=n;return this},json(v){this.data=v}};
 await h({method:"POST",headers:{origin:x.env.FRONT_DESK_ORIGIN,"content-type":"application/json"},body},res);
 assert.ok([400,401,503].includes(res.n));assert.ok(res.data.error)}
});
