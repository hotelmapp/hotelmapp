const el=id=>document.getElementById(id);
async function request(body){
  const r=await fetch("/api/front-desk",{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok) throw Error();
  return r.json();
}
el("check").onclick=async()=>{
  el("check").disabled=true;
  el("state").textContent="Checking Instagram…";
  el("result").hidden=true;
  el("receipt").textContent="";
  try{
    const {username,sample}=await request({action:"review_profile"});
    el("profile").textContent="@"+username;
    el("phrase").textContent=sample;
    el("state").textContent="Account verified via Instagram API";
    el("result").hidden=false;
    el("result").scrollIntoView({block:"start"});
  }catch{el("state").textContent="Could not verify. Please retry in a minute."}
  finally{el("check").disabled=false}
};
el("copy").onclick=async()=>{
  try{await navigator.clipboard.writeText(el("phrase").textContent);el("receipt").textContent="Copied."}
  catch{el("receipt").textContent="Select and copy the message manually."}
};
el("status").onclick=async()=>{
  const sample=el("phrase").textContent;
  try{
    const r=await request({action:"review_status",sample});
    if(sample===el("phrase").textContent)el("receipt").textContent=r.sent?"Instagram API accepted the reply. Check your inbox.":"No confirmed reply for this test yet.";
  }catch{el("receipt").textContent="Status unavailable."}
};
