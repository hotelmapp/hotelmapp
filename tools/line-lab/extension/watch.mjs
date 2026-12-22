import {queue} from './core.mjs';
// This text shape is not evidence of sender or delivery. Only call after both checks.
export function bubbleText(row){
  const boxes=row.querySelectorAll('.chat-item-text');
  if(boxes.length!==1)return null;
  const box=boxes[0],span=box.firstElementChild;
  if(!box.matches('.chat-main > .chat-item.baloon > .chat-item-text.user-select-text[data-copy-target]')||
     box.childNodes.length!==1||!span||span.tagName!=='SPAN'||span.childElementCount||
     !span.getClientRects().length||span.textContent!==span.innerText)return null;
  return span.innerText;
}
// A profile must describe an unambiguous conversation and a server-confirmed
// staff row. Unclassified/right-aligned bubbles alone are never sufficient.
export function watch(doc,profile,update,Observer=MutationObserver){
  const q=queue();
  const unique=(root,sel)=>{const list=root.querySelectorAll(sel);return list.length===1?list[0]:null};
  const initialRoute=doc.defaultView?.navigation?.currentEntry?.key;
  const room=unique(doc,profile.room);
  if(!room)return null;
  const host=unique(room,profile.editor);
  const resolve=()=>profile.shadowEditor
    ? (host?.shadowRoot ? unique(host.shadowRoot,'textarea.input[part~="input"]') : null)
    : host;
  const input=resolve(),send=profile.send?unique(room,profile.send):null,log=unique(room,profile.log);
  if(!input||(profile.send&&!send)||!log)return null;
  const current=()=>doc.defaultView?.navigation?.currentEntry?.key===initialRoute&&unique(doc,profile.room)===room&&unique(room,profile.editor)===host&&resolve()===input&&
    (!profile.send||unique(room,profile.send)===send)&&unique(room,profile.log)===log;
  let armed=false;
  const cancel=()=>{armed=false;q.cancel()};
  const handle=e=>{
    if(!e.isTrusted||!current())return cancel();
    if(e.type==='keydown'){
      if(e.key!=='Enter'||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||e.repeat||e.isComposing||e.keyCode===229)return;
    }else if(!send?.contains(e.target))return;
    cancel();
    if(send?.disabled||send?.getAttribute('aria-disabled')==='true')return;
    observer.takeRecords();
    q.arm(input.value??input.innerText);
    armed=true;
  };
  let fresh=new WeakSet();
  const observer=new Observer(records=>{
    if(!armed||!current())return cancel();
    for(const record of records){
      for(const node of record.addedNodes){
        if(node.nodeType===1&&node.parentElement===log&&node.matches(profile.row))fresh.add(node);
      }
      const candidates=[...record.addedNodes,record.target];
      for(const row of candidates){
        if(!fresh.has(row)||row.parentElement!==log)continue;
        if(row.matches(profile.failed)){cancel();return}
        if(!row.matches(profile.confirmed))continue;
        let value;
        if(profile.readText)value=profile.readText(row);
        else {
          const body=unique(row,profile.body);
          if(!body||body.childElementCount||!body.getClientRects().length)continue;
          value=body.innerText;
        }
        if(typeof value!=='string'){cancel();return}
        const accepted=q.accept(value);cancel();if(accepted)update(q.snapshot());return
      }
    }
  });
  const start=e=>{cancel();fresh=new WeakSet();handle(e)};
  const click=e=>{if(send?.contains(e.target))start(e);else cancel()};
  const key=e=>{
    if(e.key!=='Enter')return;
    const origin=e.composedPath?.()[0]??e.target;
    if(origin!==input||input.disabled||input.readOnly)return cancel();
    start(e);
  };
  observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true});
  doc.addEventListener('click',click,true);
  doc.addEventListener('keydown',key,true);
  return {clear(){cancel();q.clear();update([])},stop(){
    cancel();observer.disconnect();doc.removeEventListener('click',click,true);
    doc.removeEventListener('keydown',key,true);q.clear()
  }};
}
