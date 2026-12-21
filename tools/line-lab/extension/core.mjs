// Keep only a fixed topic and value. Never queue a chat message, route or user identifier.
export function parse(text) {
  if(typeof text!=='string'||text.length>96)return null;
  const s=text.normalize('NFKC').trim().replace(/^您好[,! ]*/,'').replace(/(?:[, ]*謝謝您)?[。! ]*$/,'');
  const money='(?:NT\\$|NTD|新臺幣|新台幣|\\$)? *([1-9]\\d{1,2}) *(?:元)?';
  for(const [topic,prefix] of [
    ['extra','(?:加購早餐|早餐加購)(?:費用|價格)?(?:每人)?(?:為|是|需)?'],
    ['cars','第[二2]台車(?:停車費|費用)?(?:加收|需|為|是)']
  ]){
    const m=s.match(new RegExp('^'+prefix+' *'+money+'$'));
    if(m)return topic+':'+m[1];
  }
  const t=s.match(/^(?:最早)?入住時間(?:為|是|從)? *([01]?\d|2[0-3]):([0-5]\d) *(?:起|開始)?$/);
  return t?'stay:'+t[1].padStart(2,'0')+':'+t[2]:null;
}
export function queue(now=()=>performance.now()){
  let pending=null;
  const saved=new Set();
  return {
    arm(value){const key=parse(value);pending=key?{key,until:now()+15000}:null},
    cancel(){pending=null},
    clear(){pending=null;saved.clear()},
    snapshot(){return [...saved]},
    accept(value){
      if(!pending||now()>=pending.until){pending=null;return false}
      const key=parse(value);
      if(!key||key!==pending.key)return false;
      pending=null;
      if(saved.has(key)||saved.size>=50)return false;
      saved.add(key);return true;
    }
  };
}
