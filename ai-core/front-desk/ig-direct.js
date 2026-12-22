import { createHash } from "node:crypto";
import { IG_TEST_HOLD } from "./ig-setup.js";
import { metaConversationId } from "../conversation/record.js";
import { aiMessage } from "../message-identity.js";
import { answerGuestMessage } from "../guest-response.js";
import { hotelKnowledge } from "../knowledge.js";

const hash = s => createHash("sha256").update(s).digest("hex");
// Fixed, manager-authorized historical fixture. Never accept IDs or text from the client.
const fixture = "d9c6931c67c826d9388843a64f7bad52bc84c77e272f2c8c2432489f62ab1a5f";
const start = Date.parse("2026-12-22T21:35:00+08:00");
const end = start + 23 * 3600000;
const question = "請問最早幾點可以入住？";
export async function runDirect(desk, env, {fetchImpl=fetch, now=Date.now, answer=answerGuestMessage, expected=fixture}={}) {
  const pageId = env.META_INSTAGRAM_ACCOUNT_ID?.trim();
  const token = env.META_INSTAGRAM_ACCESS_TOKEN?.trim();
  if (env.META_INSTAGRAM_TEST_SENDER_ID !== IG_TEST_HOLD || !token ||
      !env.META_INSTAGRAM_APP_SECRET || !env.CONVERSATION_HMAC_SECRET ||
      !/^[1-9]\d+$/.test(pageId || "")) return {stage:"disabled"};
  if (now() < start || now() >= end) return {stage:"expired"};
  let stage = "account", accepted = false;
  const get = async path => {
    const r = await fetchImpl("https://graph.instagram.com/v26.0/"+path, {
      headers:{Authorization:"Bearer "+token}, redirect:"error", signal:AbortSignal.timeout(5000)
    });
    const data = await r.json();
    if (!r.ok || data.error) {
      const code = data.error?.code;
      throw Object.assign(new Error("graph"),{graph:Number.isInteger(code)?code:r.status});
    }
    return data;
  };
  try {
    const me = await get("me?fields=id,user_id,username");
    const own = [me.id,me.user_id].filter(x=>typeof x==="string" && /^[1-9]\d+$/.test(x));
    if(me.username!=="hotelmapp.taichung" || !own.includes(pageId)) return {stage:"wrong_account"};
    stage = "participants";
    const query="/conversations?platform=instagram&fields=id,participants&limit=25";
    let list=await get(pageId+query);
    if(!list.data.length) {
      stage="alternate";
      list=await get("me"+query);
    }
    if(!list.data.length) {
      stage="empty";
      const apps=await get(pageId+"/subscribed_apps");
      if(!apps.data?.length) return {stage:"no_apps"};
      // Only inspect subscription metadata and existence of a thread. Never
      // send on these alternate paths or return IDs, thread data or credentials.
      const subscriptions=apps.data.filter(a=>Array.isArray(a.subscribed_fields) && a.subscribed_fields.includes("messages"));
      if(!subscriptions.length) return {stage:"empty"};
      const knownApps=["896137633049185","1608278790892298"];
      const sameApp=subscriptions.some(a=>knownApps.includes(String(a.id)));
      const identifiable=subscriptions.every(a=>typeof a.id==="string" && /^\d+$/.test(a.id));
      const identity=subscriptions.map(a=>String(a.id));
      const relation=identity.includes(pageId)?"等於設定的 IG 帳號編號":
        own.some(id=>identity.includes(id))?"等於另一個 IG 帳號編號":
        sameApp?"等於應用程式編號":"無法識別";
      const app=sameApp?"match":identifiable?"other":"unknown";
      // App display names only, in the authenticated result, never in logs.
      const names=[...new Set(subscriptions.map(a=>a.name).filter(n=>typeof n==="string" &&
        /^[\p{L}\p{N} ._-]{1,64}$/u.test(n) && !/[A-Za-z0-9]{24,}/.test(n)))].slice(0,4);
      const account=pageId==="17841417086675169"?"match":"alternate";
      const summary=async id=>{
        try {
          const r=await get(id+"/conversations?platform=instagram&fields=id&limit=1");
          return !Array.isArray(r.data)?"invalid":r.data.length?"present":"empty";
        } catch(e) {return e.graph===10||e.graph===200?"denied":"error";}
      };
      const alternate=own.find(id=>id!==pageId);
      const [simple,second,grant]=await Promise.all([summary(pageId),alternate?summary(alternate):"same",
        checkGrant(env,token,knownApps,fetchImpl)]);
      return {stage:"empty_subscribed",app,account,simple,second,names,relation,grant,webhookId:me.user_id===pageId};
    }
    const isPeer=u=>u.username==="glen9995" && !own.includes(u.id) &&
      typeof u.id==="string" && /^[1-9]\d+$/.test(u.id);
    const matches=list.data.filter(c=>c.participants?.data?.some(isPeer));
    if(!matches.length) return {stage:list.data.some(c=>c.participants?.data?.some(u=>u.username))?"absent":"missing_names"};
    if(matches.length!==1 || !matches[0].id) return {stage:"no_thread"};
    const members=matches[0].participants.data;
    const peer=members.find(isPeer);
    if(members.length!==2 || !members.some(u=>own.includes(u.id))) return {stage:"member_mismatch"};
    stage="messages";
    const thread=await get(encodeURIComponent(matches[0].id)+"?fields=messages.limit(10)%7Bid,created_time,from,to,message%7D");
    const m=thread.messages?.data?.[0];
    const time=Date.parse(m?.created_time);
    if(!m?.id || typeof m.id!=="string") return {stage:"missing_message"};
    if(m.from?.id!==peer.id || m.from?.username!=="glen9995" ||
       m.to?.data?.length!==1 || !own.includes(m.to.data[0].id)) return {stage:"direction"};
    if(
       !(time>=start && time<start+60000 && time<=now()) || typeof m.message!=="string" ||
       hash(m.message)!==expected) return {stage:"no_match"};
    stage="claim";
    const channel="instagram";
    const id=metaConversationId({platform:channel,pageId,senderId:peer.id},env.CONVERSATION_HMAC_SECRET);
    if(!await desk.conversations.store.claimIdempotencyKey("meta:instagram",hash(m.id).slice(0,16),86400000))
      return {stage:"duplicate"};
    const result=await desk.incoming({id,channel,message:question,
      route:{channel,pageId,recipientId:peer.id,lastInboundAt:time},
      generate:async()=>{
        stage="answer";
        const text=await answer(question,{channel,env,history:[],logger:{}});
        if(!hotelKnowledge.stay.checkIn.includes("15:00") || !/15[:：]00|下午\s*[三3]\s*點/.test(text)) throw Error("check_in");
        return {answer:text};
      },
      send:async reply=>{
        const text=aiMessage(reply);
        if(now()>=end) throw Error("expired");
        stage="send";
        const r=await fetchImpl("https://graph.instagram.com/v26.0/"+pageId+"/messages",{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(6000),
          headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
          body:JSON.stringify({recipient:{id:peer.id},message:{text}})
        });
        const receipt=await r.json();
        if(!r.ok || receipt.error) throw Object.assign(Error("send"),{graph:receipt.error?.code||r.status});
        if(!receipt.message_id || receipt.recipient_id!==peer.id) throw Error("receipt");
        accepted=true;
      }
    });
    return {stage:accepted?"accepted":result.outcome};
  } catch(e) {
    return {stage:accepted?"accepted_history_pending":stage,...(Number.isInteger(e.graph)?{code:e.graph}:{})};
  }
}

// A single read in a Graph batch keeps credentials out of request URLs and logs.
// Unsupported Instagram tokens must not be interpreted as a failed grant.
async function checkGrant(env,token,ids,fetchImpl) {
  if(!env.META_APP_SECRET?.trim())return "無法核對";
  try {
    const batch=[{method:"GET",relative_url:"debug_token?input_token="+encodeURIComponent(token)}];
    const res=await fetchImpl("https://graph.facebook.com/v26.0/",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(4500),
      headers:{Authorization:"Bearer "+ids[0]+"|"+env.META_APP_SECRET.trim()},
      body:new URLSearchParams({batch:JSON.stringify(batch)})
    });
    const payload=await res.json();
    const result=Array.isArray(payload)?JSON.parse(payload[0].body):payload;
    const code=result?.error?.code;
    if(!res.ok||!Array.isArray(payload)||payload[0].code!==200||!result?.data?.app_id)
      return "無法判定"+(Number.isInteger(code)?"（Meta "+code+"）":"");
    const {app_id,is_valid,scopes}=result.data;
    const match=ids.includes(String(app_id))?"符合":"不同";
    return "應用程式"+match+"，"+(is_valid===true?"有效":"有效性待確認")+"，"+
      (!Array.isArray(scopes)?"未回傳權限":scopes.includes("instagram_business_manage_messages")?"含私訊權限":"未列出私訊權限");
  } catch { return "無法核對"; }
}
