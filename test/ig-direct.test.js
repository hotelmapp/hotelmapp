import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixture } from "../test-support/front-desk-fixture.js";
import { runDirect } from "../ai-core/front-desk/ig-direct.js";

function scenario(){
  const f=fixture("instagram");
  Object.assign(f.env,{META_INSTAGRAM_ACCOUNT_ID:"123",META_INSTAGRAM_ACCESS_TOKEN:"sample",META_INSTAGRAM_APP_SECRET:"sample",META_INSTAGRAM_TEST_SENDER_ID:"hold-until-internal-test"});
  const own={id:"123",username:"hotelmapp.taichung"},peer={id:"456",username:"glen9995"};
  const m={id:"mid",from:{...peer},to:{data:[own]},message:"synthetic",created_time:"2026-12-22T13:35:44Z"};
  f.clock.now=Date.parse(m.created_time)+60000;
  const opts={now:()=>f.clock.now,expected:createHash("sha256").update(m.message).digest("hex"),
    answer:async q=>{assert.equal(q,"請問最早幾點可以入住？");return "下午 3 點入住";},
    fetchImpl:async(url,init)=>{
      assert.equal(new URL(url).origin,"https://graph.instagram.com");
      if(init.method==="POST")f.sent.push(JSON.parse(init.body));
      return {ok:true,json:async()=>url.includes("/me?")?own:url.includes("/conversations?")?
        {data:[{id:"thread",participants:{data:[own,peer]}}]}:url.includes("/thread?")?
        {messages:{data:[m]}}:{message_id:"ok",recipient_id:"456"}};
    }};
  return {f,peer,own,m,opts,run:()=>runDirect(f.desk,f.env,opts)};
}
test("private IG test sends once to verified participants only",async()=>{
  const {run,f}=scenario();
  assert.equal((await run()).stage,"accepted");
  assert.equal((await run()).stage,"duplicate");
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].recipient.id,"456");
  assert.match(f.sent[0].message.text,/AI 小幫手/);
});
test("wrong account, sender, recipient, date, content, mode or answer cannot send",async()=>{
  for(const change of [x=>x.peer.username="other",x=>x.own.username="other",x=>x.m.from.id="9",
    x=>x.m.to.data=[],x=>x.m.created_time="2026-12-22T09:38:44Z",x=>x.m.created_time="2026-12-22T13:36:00Z",x=>x.m.created_time="invalid",x=>x.m.message+="!",x=>delete x.opts.expected,
    x=>x.f.env.META_INSTAGRAM_TEST_SENDER_ID="",x=>x.f.clock.now+=86400000,x=>x.opts.answer=async()=>"12:00"]){
    const x=scenario();change(x);await x.run();assert.equal(x.f.sent.length,0);
  }
});
test("empty inbox diagnoses subscriptions without sending",async()=>{
  for(const [data,stage] of [[[],"no_apps"],[[{}],"empty"],[[{subscribed_fields:["messages"]}],"empty_subscribed"]]){
    const x=scenario(), original=x.opts.fetchImpl;
    x.opts.fetchImpl=async(url,init)=>{
      if(url.includes("/me?"))return original(url,init);
      assert.ok(!init.method);
      return {ok:true,json:async()=>({data:url.endsWith("/subscribed_apps")?data:[]})};
    };
    assert.equal((await x.run()).stage,stage);
  }
});
test("empty IG result verifies the specific subscription and checks distinct IDs read-only",async()=>{
  for(const [id,app] of [["896137633049185","match"],["1608278790892298","match"],["456","other"],[undefined,"unknown"]]){
    const x=scenario(),requests=[];
    x.opts.fetchImpl=async(url,init)=>{
      requests.push([url,init.method||"GET"]);
      const data=url.includes("/me?")?{...x.own,user_id:"789"}:
        url.endsWith("/subscribed_apps")?{data:[{id,name:"Hotel_Mapp_AI_Assistant",subscribed_fields:["messages"]},{name:"<script>",subscribed_fields:["comments"]}]}:
        url.includes("789/conversations")?{data:[{id:"private"}]}:{data:[]};
      return {ok:true,json:async()=>data};
    };
    assert.deepEqual(await x.run(),{stage:"empty_subscribed",app,account:"alternate",simple:"empty",second:"present",relation:app==="match"?"等於應用程式編號":"無法識別",grant:"無法核對",webhookId:false,names:["Hotel_Mapp_AI_Assistant"]});
    assert.equal(requests.length,6);
    assert.ok(requests.every(([url,m])=>m==="GET"&&!url.includes("private")));
  }
});
test("IG checks distinguish account identifiers from app grants without leaking secrets or sending",async()=>{
  for(const valid of [true,false]){
    const x=scenario();
    x.f.env.META_APP_SECRET="internal-sample";
    const requests=[];
    x.opts.fetchImpl=async(url,init)=>{
      requests.push([url,init]);
      if(url.startsWith("https://graph.facebook.com/"))return {ok:true,json:async()=>[{code:valid?200:400,body:JSON.stringify(valid?
        {data:{app_id:"896137633049185",is_valid:true,scopes:["instagram_business_manage_messages"]}}:
        {error:{message:"internal-sample",code:100}})}]};
      return {ok:true,json:async()=>url.includes("/me?")?{...x.own,user_id:"123"}:
        {data:url.endsWith("/subscribed_apps")?[{id:"123",subscribed_fields:["messages"]}]:[]}};
    };
    const result=await x.run();
    assert.equal(result.relation,"等於設定的 IG 帳號編號");
    assert.equal(result.webhookId,true);
    assert.match(result.grant,valid?/應用程式符合，有效，含私訊權限/:/無法判定/);
    assert.doesNotMatch(JSON.stringify(result),/sample/);
    assert.ok(requests.every(([url])=>!url.includes("sample")));
    const posts=requests.filter(([,opt])=>opt.method==="POST");
    assert.equal(posts.length,1);
    assert.equal(posts[0][0],"https://graph.facebook.com/v26.0/");
    assert.equal(posts[0][1].redirect,"error");
    assert.deepEqual(JSON.parse(posts[0][1].body.get("batch")),[{method:"GET",relative_url:"debug_token?input_token=sample"}]);
  }
});
