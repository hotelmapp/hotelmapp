import { conversationStoreFromEnv } from "../ai-core/conversation/store.js";
import { deskNamespace, validDeskId } from "../ai-core/front-desk/store.js";
import { distinctFacts } from "../ai-core/front-desk/learning.js";
const publicKey='MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAERE7RJlR+aYiBxD/y4eolYeqL2V9TKn63XDPMlA5SskNQihAsN1EipnQ3Ui8EsG2tSQoLPxQyzvMumX/H/d4q5A==';
export const config={maxDuration:15};
export async function verifyLearning(body,signature,now=Date.now(),keyText=publicKey){
 try{
  if(typeof body!=='string'||body.length>500||typeof signature!=='string'||signature.length>100)return null;
  const decode=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('spki',decode(keyText),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(signature),new TextEncoder().encode(body)))return null;
  const m=JSON.parse(body);
  if(m.schema!=='mapp-learning-1'||m.op!=='pull'||m.to!=='desk'||!Number.isSafeInteger(m.at)||Math.abs(now-m.at)>90_000||!(/^[a-f0-9-]{36}$/.test(m.nonce))||Object.keys(m).length!==5)return null;
  return m;
 }catch{return null}
}
export function createHandler({env=process.env,storeFactory=()=>conversationStoreFromEnv(env),verify=verifyLearning,now=()=>Date.now()}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store, private');res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST'||req.headers?.origin)return res.status(403).json({ok:false});
  if(env.MAPP_LEARNING_ENABLED!=='true'||env.FRONT_DESK_ENABLED!=='true'||env.VERCEL_ENV==='preview')return res.status(503).json({ok:false});
  const m=await verify(typeof req.body==='string'?req.body:JSON.stringify(req.body),req.headers?.['x-mapp-signature'],now());
  if(!m)return res.status(403).json({ok:false});
  try{
   const store=storeFactory();
   // Bounded, read-only, recent inbox. No route, recipient ID, question text,
   // message ID, conversation ID or timestamp is included in the response.
   const ids=(await store.command(['ZREVRANGE',deskNamespace(env)+'inbox:','0','49'])).filter(validDeskId);
   const records=ids.length?(await store.command(['MGET',...ids.map(id=>store.key(id))])).filter(Boolean).map(JSON.parse):[];
   return res.status(200).json({ok:true,nonce:m.nonce,facts:distinctFacts(records,now()),coverage:'recent-50'});
  }catch{return res.status(503).json({ok:false})}
 };
}
export default createHandler();
