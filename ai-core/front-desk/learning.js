// Private, allowlisted facts only. Never copy guest or staff free text to the management center.
const extractors = [
 {id:'extra',topic:'早餐',question:'當天加購早餐費用',pattern:/^(?:您好[，！, ]*)?(?:早餐|加購早餐)(?:每人)?(?:費用|價格)?(?:為|是|需|加收)?\s*(?:NT\$|NTD|新臺幣|新台幣|\$)?\s*(\d{2,3})\s*元?(?:\/人|每人)?[。！! ]*(?:謝謝您[。！!]?)?$/,answer:n=>'早餐加購每人 NT$'+n+'。'},
 {id:'cars',topic:'停車',question:'第二台車停車費用',pattern:/^(?:您好[，！, ]*)?第[二2]台車(?:停車費|費用)?(?:加收|需|為|是)\s*(?:NT\$|NTD|新臺幣|新台幣|\$)?\s*(\d{2,3})\s*元?[。！! ]*(?:謝謝您[。！!]?)?$/,answer:n=>'第二台車加收 NT$'+n+'。'},
 {id:'stay',topic:'入住',question:'最早入住時間',pattern:/^(?:您好[，！, ]*)?(?:最早)?入住時間(?:為|是|從)?\s*(\d{1,2}):([0-5]\d)\s*(?:起|開始)?[。！! ]*(?:謝謝您[。！!]?)?$/,answer:(h,m)=>Number(h)<24?'入住時間為 '+h.padStart(2,'0')+':'+m+' 起。':null},
];
// Strict whole-message templates intentionally reject all additional text, identifiers,
// dates, room/booking specifics, exception commitments and non-allowlisted topics.
export function extractStaffFacts(record, now=Date.now()) {
 if(!record||!Array.isArray(record.turns)||!Number.isFinite(Date.parse(record.expiresAt))||Date.parse(record.expiresAt)<=now)return [];
 const facts=[];
 for(const t of record.turns){
  if(t.role!=='assistant'||t.source!=='staff'||!Number.isFinite(Date.parse(t.at))||now-Date.parse(t.at)>48*3600_000||Date.parse(t.at)>now)continue;
  const text=String(t.content||'').normalize('NFKC').replace(/^【真人櫃檯回覆】\s*/,'').trim();
  for(const rule of extractors){
   const m=text.match(rule.pattern);if(!m)continue;
   const answer=rule.answer(...m.slice(1));if(!answer)continue;
   facts.push({source:'workbench-auto',question:rule.question,answer,topic:rule.topic,matchId:rule.id});
  }
 }
 return facts;
}
export function distinctFacts(records,now=Date.now()){
 const map=new Map();
 for(const r of records)for(const f of extractStaffFacts(r,now))map.set(f.matchId+':'+f.answer,f);
 return [...map.values()].slice(0,50);
}
