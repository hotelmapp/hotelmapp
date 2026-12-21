import {watch} from './watch.mjs';
const el=id=>document.getElementById(id);
const profile={room:'#room',editor:'#editor',send:'#send',log:'#log',row:'.bubble',
  confirmed:'.bubble[data-author="staff"][data-state="sent"]',failed:'[data-state="failed"]',body:'.text'};
const session=watch(document,profile,keys=>{
  el('total').textContent=keys.length;
  document.querySelector('ul').replaceChildren(...keys.map(k=>{
    const item=document.createElement('li');
    const [id,...value]=k.split(':');
    item.textContent=({extra:'早餐加購 NT$',cars:'第二台車 NT$',stay:'入住時間 '})[id]+value.join(':');
    if(keys.some(other=>other!==k&&other.startsWith(id+':')))item.textContent+=' · 數值不同，請核對';
    return item;
  }));
});
el('send').onclick=()=>{
  const mode=el('mode').value;
  const row=document.createElement('div'),body=document.createElement('span');
  row.className='bubble';body.className='text';body.textContent=el('editor').value;
  row.dataset.author=['guest','bot'].includes(mode)?mode:'staff';
  row.dataset.state='pending';
  row.append(el('mode').selectedOptions[0].textContent+' · ',body);
  el('log').append(row);
  setTimeout(()=>{row.dataset.state=['failed','pending'].includes(mode)?mode:'sent'},50);
};
el('clear').onclick=()=>{session.clear();el('log').replaceChildren()};
