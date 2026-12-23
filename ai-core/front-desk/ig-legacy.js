import { randomBytes,createHash } from "node:crypto";
import { answerGuestMessage } from "../guest-response.js";
import { aiMessage } from "../message-identity.js";

const page="1823476247880372", legacy="17841403895746062", tester="glen9995";
const question="請問最早幾點可以入住？";
const hash=s=>createHash("sha256").update(s).digest("hex");
// Never forward arbitrary Graph text, participant data or access tokens to the browser.
const vocabulary=new Set(("a an and this the with or from for to of does not do at by in on is are has have had was be been can cannot can't must your its that it you user users page pages application app instagram facebook messaging messages message access token permission permissions granted requires required missing denied insufficient authorized authorize account accounts allowed allow only role roles tester developers developer administrator admin standard advanced request requests api graph call calls limit reached rate exceeded too many blocked temporarily please try again later invalid verification business professional linked connected tools disabled enabled turn enable opt out opted opted-in consent settings privacy response read send get data thread conversation conversations id field fields unsupported object load loaded unavailable capability action perform review approved mode live development active inactive recipient sender person restricted platform feature features operation use using feature support supported available restricted media owned owns owner profile manage capability valid permitted resource content account linked recipient sent restricted temporarily unavailable parameter webhook subscribed member authenticated expired oauth exception cannot access app-scoped reply personal private connected allow granted restricted revoked currently approved appsecret_proof instagram_manage_messages instagram_basic pages_manage_metadata pages_messaging instagram_business_manage_messages").split(" "));
function diagnostic(err){
  return [err?.type==="OAuthException"?"OAuth":err?.type==="GraphMethodException"?"GraphMethod":"",
    ...[err?.message,err?.error_user_title,err?.error_user_msg].flatMap(s=>
      (typeof s==="string"?s.toLowerCase().match(/[a-z_'-]+/g)||[]:[]).slice(0,60).filter(w=>vocabulary.has(w)))].filter(Boolean).join(" ").slice(0,260);
}
const expiry=Date.parse("2027-01-01T00:00:00+08:00");
// Authenticated one-shot tests. No production inbox,
// customer text, history, learning, recipient override or automatic retries.
export async function legacyTest(store,env,action,{event,http=fetch,now=Date.now,answer=answerGuestMessage}={}){
  const token=env.META_PAGE_ACCESS_TOKEN?.trim();
  if(!token||env.VERCEL_ENV==="preview"||now()>=expiry||
     env.META_INSTAGRAM_ACCOUNT_ID?.trim()!=="17841417086675169"||
     (env.META_PAGE_ID&&env.META_PAGE_ID.trim()!==page))return {stage:"disabled"};
  const live=action==="legacy_live";
  const key=store.key(live||action==="legacy_arm"?"ig_live_trial":"ig_legacy_trial",legacy);
  let proof;
  if(live){
    const msg=event?.message, sender=event?.sender?.id;
    if(event?.recipient?.id!==legacy||typeof sender!=="string"||!/^[1-9]\d{0,30}$/.test(sender)||sender===legacy||
       !Number.isSafeInteger(event.timestamp)||event.timestamp>now()+30000||now()-event.timestamp>=600000||
       event.is_self||msg?.is_echo||msg?.is_self||msg?.is_deleted||msg?.attachments||
       typeof msg?.mid!=="string"||!msg.mid||typeof msg.text!=="string"||
       !/^HM-LIVE-OLD-[a-f0-9]{32} 請問最早幾點可以入住？$/.test(msg.text))return {stage:"ignored"};
    proof=hash(msg.text);
    if(await store.command(["GET",key])!==proof)return {stage:"expired"};
  }
  let stage="account";
  async function graph(path,body){
    const r=await http("https://graph.facebook.com/v26.0/"+path,{
      method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(4000)
    });
    const j=await r.json();
    if(!r.ok||!j||j.error){
      const msg=String(j?.error?.message||"");
      const reason=/advanced access|app review/i.test(msg)?"review":
        /allow access|connected tools|opt.in|enable.*message/i.test(msg)?"tools":
        /capability|does not have.*ability/i.test(msg)?"capability":
        /permission|scope/i.test(msg)?"permission":"other";
      throw Object.assign(Error("meta"),{code:j?.error?.code||r.status,reason,detail:diagnostic(j?.error),sub:j?.error?.error_subcode});
    }
    return j;
  }
  try{
    const me=await graph("me?fields=id,instagram_business_account{id,username}");
    const account=me.instagram_business_account;
    if(me.id!==page||account?.id!==legacy||account.username!=="hotelmapp")return {stage:"mismatch"};
    if(action==="legacy_begin"||action==="legacy_arm"){
      stage="permission";
      await graph(page+"/conversations?platform=instagram&fields=id,participants&limit=1");
      const phrase=(action==="legacy_arm"?"HM-LIVE-OLD-":"HM-OLD-")+randomBytes(16).toString("hex")+" "+question;
      if(await store.command(["SET",key,hash(phrase),"EX","600"])!=="OK")return {stage:"store"};
      return {stage:"ready",phrase};
    }
    const check=action==="legacy_check";
    if(!live&&!check&&action!=="legacy_once")return {stage:"disabled"};
    const expected=live?proof:check?null:await store.command(["GET",key]);
    if(!check&&!expected)return {stage:"expired"};
    stage="thread";
    const list=await graph(page+"/conversations?platform=instagram&fields=id,participants&limit=1");
    const matches=(list.data||[]).filter(t=>t.participants?.data?.length===2&&
      t.participants.data.some(p=>p.id===legacy&&p.username==="hotelmapp")&&
      t.participants.data.some(p=>p.username===tester&&/^[1-9]\d+$/.test(p.id)&&p.id!==legacy));
    if(matches.length!==1||!matches[0].id)return {stage:"no_peer"};
    const t=matches[0],peer=t.participants.data.find(p=>p.username===tester);
    let received;
    if(live){
      if(peer.id!==event.sender.id)return {stage:"no_peer"};
      received=event.timestamp;
    }else{
      stage="message";
      const thread=await graph(encodeURIComponent(t.id)+"?fields=messages.limit(2)%7Bid%7D");
      if(thread.id!==t.id)return {stage:"no_match"};
      const ids=thread.messages?.data||[];
      async function read(index){
        const mid=ids[index]?.id;
        if(typeof mid!=="string"||!mid||mid==="."||mid==="..")return null;
        const msg=await graph(encodeURIComponent(mid)+"?fields=id,from,to,created_time,message");
        return msg.id===mid?msg:null;
      }
      if(check){
        const checks=await Promise.all(ids.slice(0,2).map(async(_,i)=>{
          try{
            const item=await read(i);
            if(!item)return "無法核對訊息";
            if(item.from?.id===peer.id&&item.to?.data?.[0]?.id===legacy)return "測試者來訊可讀";
            if(item.from?.id===legacy&&item.to?.data?.[0]?.id===peer.id)return "飯店回覆可讀";
            return "方向不符";
          }catch(e){return [e.code,e.sub,e.reason,e.detail].filter(Boolean).join(" ")||"讀取失敗"}
        }));
        return {stage:"checked",checks:checks.length?checks:["沒有訊息"]};
      }
      stage="latest";
      const latest=await read(0);
      if(!latest)return {stage:"no_match"};
      // Only the previously observed house greeting can follow a valid test.
      const greeting=latest?.from?.id===legacy&&latest.to?.data?.length===1&&
        latest.to.data[0].id===peer.id&&typeof latest.message==="string"&&
        /^您好glen9995[っつッ()´｀\x60▽゜°＾♡~～・^ᐛˊˋᴗᵕ◕‿•。ωー]{0,18}歡迎光臨希堤微旅[~～]小旅人已收到您的訊息，將會盡快給您回覆[！!]歡迎先參考我們的官網房型介紹👉http:\/\/www\.hotelm\.com\.tw\/$/.test(latest.message.replace(/\s/g,""));
      stage="inbound";
      const m=greeting?await read(1):latest,age=now()-Date.parse(m?.created_time);
      const gap=Date.parse(latest.created_time)-Date.parse(m?.created_time);
      if(!(gap>=0&&gap<=60000))return {stage:"no_match"};
      if(thread.id!==t.id||!m?.id||m.from?.id!==peer.id||m.from.username!==tester||
         m.to?.data?.length!==1||m.to.data[0].id!==legacy||!(age>=0&&age<600000)||
         typeof m.message!=="string"||hash(m.message)!==expected)return {stage:"no_match"};
      received=Date.parse(m.created_time);
    }
    stage="claim";
    const claimed=await store.command(["EVAL","if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0","1",key,expected]);
    if(Number(claimed)!==1)return {stage:"expired"};
    stage="answer";
    const text=await answer(question,{channel:"instagram",env,history:[],logger:{}});
    if(typeof text!=="string"||text.length>300||!/15[:：]00|下午\s*[三3]\s*點/.test(text)||now()>=expiry||now()-received>=600000)return {stage};
    stage="send";
    const ack=await graph(page+"/messages",{recipient:{id:peer.id},message:{text:aiMessage(text)}});
    return {stage:ack.message_id&&ack.recipient_id===peer.id?"accepted":"uncertain"};
  }catch(e){return {stage,...(Number.isInteger(e?.code)?{code:e.code,reason:e.reason,...(action==="legacy_check"?{detail:e.detail}:{}),...(Number.isInteger(e.sub)?{sub:e.sub}:{})}:{})}}
}
