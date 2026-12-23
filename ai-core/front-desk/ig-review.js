import { createHash, randomBytes } from "node:crypto";
import { IG_TEST_HOLD } from "./ig-setup.js";
import { hotelKnowledge } from "../knowledge.js";
import { FrontDeskError } from "./store.js";
import { aiMessage } from "../message-identity.js";

const hash = s => createHash("sha256").update(s).digest("hex");
// Each invitation accepts only one fixed check-in question, never a login.
const invitations = new Set([
  "b6358ea7525295f656c76309c7138320ce090802a1521dc83d33ef9da193f24a",
  "169ae0ac77210e989150d07a0829dedb4f3a4342047f68efc800ee6297a39368",
  "4407d856d8f12a8c6a65d9afe6f1172444fb84357c901664432aed35be75f46c",
  "663c62c975905f87141b60b4ae0b63061776514b6494bb0d720f2cffab020cfa",
  "5ef6003d94dc957555b13376463419f59e18c1c1e3e96892ca51b8a893bfce51",
  "8611d67d71f5ea0db29681780a800bdd7d5b5f3d22808b642a039192e6f72cb7"
]);
const hotel = "hotelmapp.taichung";
const prompt = "What time is check-in?";
const active = env => env.META_INSTAGRAM_TEST_SENDER_ID === IG_TEST_HOLD &&
  env.META_INSTAGRAM_ACCOUNT_ID?.trim() === "17841417086675169" &&
  env.META_INSTAGRAM_APP_SECRET?.trim() && env.META_INSTAGRAM_ACCESS_TOKEN?.trim() &&
  env.VERCEL_ENV !== "preview" && Date.now() < Date.parse("2028-01-01T00:00:00Z");
const key = (store,id) => store.key("ig_review_v1",id);
async function profile(path,env,fetchImpl) {
  const r = await fetchImpl("https://graph.instagram.com/v26.0/"+path,{
    headers:{Authorization:"Bearer "+env.META_INSTAGRAM_ACCESS_TOKEN.trim()},
    redirect:"error",signal:AbortSignal.timeout(5000)
  });
  const p=await r.json();
  if(!r.ok || !p || p.error) throw new Error("profile_unavailable");
  return p;
}
export async function checkReview(store,env,fetchImpl=fetch) {
  if(!active(env)) throw new FrontDeskError("review_disabled",403);
  const count = await store.command(["EVAL","local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n","1",key(store,"quota")]);
  if(!(Number(count)>0 && Number(count)<=12)) throw new FrontDeskError("review_busy",429);
  const me = await profile("me?fields=id,user_id,username",env,fetchImpl);
  if(me.username!==hotel || me.user_id!==env.META_INSTAGRAM_ACCOUNT_ID.trim()) throw new FrontDeskError("not_linked",403);
  const sample = "HM-DEMO-"+randomBytes(16).toString("hex")+" "+prompt;
  if(await store.command(["SET",key(store,hash(sample)),"ready","EX","600","NX"])!=="OK") throw new Error("unavailable");
  return {username:hotel,sample};
}
export async function demoStatus(store,env,sample) {
  if(!active(env)||typeof sample!=="string"||!/^HM-DEMO-[a-f0-9]{32} What time is check-in\?$/.test(sample)) throw new FrontDeskError("invalid_request",400);
  return {sent:await store.command(["GET",key(store,hash(sample))])==="sent"};
}

// No guest context, staff actions, AI provider calls, or recipient chosen by the web page.
export async function reviewDM({store,env,event,send,fetchImpl=fetch,allowed=invitations}) {
  const ignored={outcome:"ignored"};
  const text=event.message.text, sender=event.sender.id;
  if(!active(env) || !/^[1-9]\d{0,30}$/.test(sender) ||
     event.recipient?.id!==env.META_INSTAGRAM_ACCOUNT_ID.trim() ||
     !Number.isSafeInteger(event.timestamp) || Math.abs(Date.now()-event.timestamp)>600000 ||
     !/^HM-(REVIEW|DEMO)-[a-f0-9]{32} What time is check-in\?$/.test(text) ||
     !hotelKnowledge.stay.checkIn.includes("15:00")) return ignored;
  const id=hash(text), k=key(store,id);
  if(text.startsWith("HM-DEMO-")){
    if(await store.command(["GET",k])!=="ready") return ignored;
    const user=await profile(sender+"?fields=id,username",env,fetchImpl);
    if(user.id!==sender || user.username!=="glen9995") return ignored;
    if(Number(await store.command(["EVAL","if redis.call('GET',KEYS[1])=='ready' then return redis.call('DEL',KEYS[1]) end return 0","1",k]))!==1) return ignored;
  } else {
    if(!allowed.has(id) || await store.command(["SET",k,"used","EX","34560000","NX"])!=="OK") return ignored;
  }
  await send({channel:"instagram",pageId:event.recipient.id,recipientId:sender,
    accessToken:env.META_INSTAGRAM_ACCESS_TOKEN.trim(),graphVersion:"v26.0",fetchImpl,
    text:aiMessage("Check-in starts at 3:00 PM (15:00). 您好，下午 3 點起即可辦理入住。")});
  if(text.startsWith("HM-DEMO-")) await store.command(["SET",k,"sent","EX","600"]);
  return {outcome:"replied"};
}
