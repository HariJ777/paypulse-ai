"use strict";
const $=id=>document.getElementById(id);
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rupee=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
const pct=n=>Math.round(n*100)+"%";
let rows=seedData(), page=0, selected=rows.find(t=>t.status==="Failed").id, logs=[], plans={}, scope="Synthetic demo";
const PER=8;
function audit(event,id=""){logs.unshift({time:new Date().toISOString(),event,id});renderLogs();}
function notify(message,error=false){$("notice").hidden=false;$("notice").textContent=message;$("notice").classList.toggle("error",error);}
function renderOverview(){
 const s=summarize(rows);
 $("metrics").innerHTML=[
 ["Payment attempts",s.total,scope,""],["Failure rate",pct(s.failureRate),s.failed+" failed · "+s.pending+" pending","attention"],["Failed amount",rupee(s.failedValue),"Gross failed value; not confirmed loss",""],["Transient failure value",rupee(s.transientValue),"Eligible for review, not guaranteed recovery",""]
 ].map(([a,b,c,d])=>'<div class="metric '+d+'"><div class="name">'+a+'</div><strong>'+b+'</strong><small>'+c+'</small></div>').join("");
 const max=Math.max(1,...s.breakdown.map(c=>c.count));
 $("breakdown").innerHTML=s.breakdown.map(c=>'<div class="barrow"><span>'+c.label+'</span><div class="track"><div class="fill" style="width:'+100*c.count/max+'%"></div></div><b>'+c.count+'</b></div>').join("");
 const incidents=detectIncidents(rows);
 $("incidents").innerHTML=incidents.length?incidents.map(i=>'<div class="incident"><h3>'+i.method+' · '+codes[i.code].label+'</h3><p>'+i.count+' recent failures · '+rupee(i.value)+' affected attempt value</p><button class="quiet incident-filter" data-method="'+esc(i.method)+'" data-code="'+i.code+'">Inspect cluster</button></div>').join(""):'<div class="empty">No cluster crosses the current incident threshold.</div>';
 document.querySelectorAll(".incident-filter").forEach(b=>b.addEventListener("click",()=>{$("status").value="Failed";$("method").value=b.dataset.method;$("search").value=b.dataset.code;page=0;renderRows();$("transactions").scrollIntoView({behavior:"smooth"});}));
}
function filtered(){
 const q=$("search").value.trim().toLowerCase(),st=$("status").value,m=$("method").value;
 return rows.filter(t=>(st==="All statuses"||t.status===st)&&(m==="All methods"||t.method===m)&&[t.id,t.code,codes[t.code]?.label||"",t.method].some(x=>x.toLowerCase().includes(q))).sort((a,b)=>a.minutes-b.minutes);
}
function renderRows(){
 const f=filtered();page=Math.max(0,Math.min(page,Math.ceil(f.length/PER)-1));
 $("rows").innerHTML=f.slice(page*PER,(page+1)*PER).map(t=>{const d=diagnose(t);return '<tr data-id="'+esc(t.id)+'" tabindex="0" class="'+(t.id===selected?"selected":"")+'" aria-label="Investigate '+esc(t.id)+'"><td>'+esc(t.id)+'</td><td>'+esc(t.method)+'</td><td>'+rupee(t.amount)+'</td><td><span class="pill '+t.status+'">'+t.status+'</span></td><td>'+esc(t.status==="Failed"?d.label:"—")+'</td><td>'+(d.score===null?"—":pct(d.score))+'</td><td>'+t.minutes+'m</td></tr>'}).join("")||'<tr><td colspan="7" class="empty">No matching payments.</td></tr>';
 document.querySelectorAll("tr[data-id]").forEach(tr=>{const open=()=>{selected=tr.dataset.id;audit("Investigated payment",selected);renderRows();renderDetail();$("investigation").scrollIntoView({behavior:"smooth"});};tr.addEventListener("click",open);tr.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open();}});});
 $("count").textContent=f.length?((page*PER+1)+"–"+Math.min((page+1)*PER,f.length)+" of "+f.length+" payments"):"0 payments";
 $("prev").disabled=page===0;$("next").disabled=(page+1)*PER>=f.length;
}
function renderDetail(){
 const t=rows.find(x=>x.id===selected);if(!t){$("selectedId").textContent="";$("detail").innerHTML='<p class="empty">Select a payment to investigate.</p>';return;}
 const d=diagnose(t), plan=plans[t.id];$("selectedId").textContent=t.id;
 $("detail").innerHTML='<div class="detail-grid"><article class="detail-card"><h3>Reported evidence</h3><div class="statusline"><span class="pill '+t.status+'">'+t.status+'</span><strong>'+esc(d.label)+'</strong></div><p>'+esc(d.evidence)+'</p><p><strong>'+rupee(t.amount)+'</strong> · '+esc(t.method)+' · '+t.attempts+' attempt(s) · '+t.minutes+' min ago</p><p>Assigned team: <strong>'+esc(d.owner)+'</strong></p></article><article class="detail-card"><h3>ML recovery propensity</h3><div class="score">'+(d.score===null?"Not scored":pct(d.score))+'</div><p>'+(d.score===null?"Only confirmed failed transactions receive an estimate.":"Synthetic model estimate; not a reliable real-world probability.")+'</p><p>Review priority: <strong>'+esc(d.priority)+'</strong> · '+esc(d.type)+'</p></article></div><div class="plan"><h3>Recommended next step</h3><p>'+esc(d.action)+'</p><div class="guard"><strong>Safety guard:</strong> '+esc(d.guard)+'</div><div id="planActions" class="actions"></div><p id="planState" role="status"></p></div>';
 const state=$("planState"), actions=$("planActions");
 if(t.status==="Captured"){state.textContent="Closed. No action available.";return;}
 if(plan){state.textContent="Plan status: "+plan;
  if(plan==="Drafted"){
   actions.innerHTML='<button id="approve" class="primary">Approve review plan</button><button id="reject" class="secondary">Reject plan</button>';
   $("approve").addEventListener("click",()=>{plans[t.id]="Approved for human review (simulation only)";audit("Approved review plan; no payment initiated",t.id);renderDetail();});
   $("reject").addEventListener("click",()=>{plans[t.id]="Rejected";audit("Rejected review plan",t.id);renderDetail();});
  }
 }else{
  actions.innerHTML='<button class="primary" id="draft">Draft investigation plan</button>';
  state.textContent="Human approval required. No payments or messages will be sent.";
  $("draft").addEventListener("click",()=>{plans[t.id]="Drafted";audit("Drafted plan: "+d.action,t.id);renderDetail();});
 }
}
function renderLogs(){
 $("logs").innerHTML=logs.length?logs.slice(0,25).map(l=>'<div class="log"><time>'+esc(new Date(l.time).toLocaleString())+'</time><div>'+esc(l.event)+(l.id?' <span class="muted">· '+esc(l.id)+'</span>':'')+'</div></div>').join(""):'<div class="empty">No decisions recorded yet.</div>';
}
function renderModel(){
 const m=MODEL.metrics;
 $("modelCard").innerHTML='<p class="muted">The model uses transaction amount, method, attempts, age and reported failure code. It was trained on '+m.train_rows.toLocaleString()+' simulated examples and evaluated on a separate '+m.test_rows.toLocaleString()+'-example synthetic set.</p><div class="model-stat">'+[["Accuracy",pct(m.accuracy)],["Precision",pct(m.precision)],["Recall",pct(m.recall)],["Brier score",m.brier_score.toFixed(3)]].map(([k,v])=>'<div><strong>'+v+'</strong><span>'+k+'</span></div>').join("")+'</div><div class="guard"><strong>Model limitations:</strong> '+esc(MODEL.limitation)+' Decision safeguards override scores; no automated money movement.</div><p class="small muted">The model card reports simulated holdout performance only. Scores predict recovery propensity under the generator assumptions, not causal effects or actual business uplift.</p>';
}
function download(name,content,type){
 const url=URL.createObjectURL(new Blob([content],{type})), a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500);
}
function csvField(v){let x=String(v??"");if(/^[=+\-@\t\r]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"';}
function csv(arr){return arr.map(r=>r.map(csvField).join(",")).join("\r\n");}
function render(){renderOverview();renderRows();renderDetail();renderLogs();renderModel();}
["search","status","method"].forEach(id=>$(id).addEventListener(id==="search"?"input":"change",()=>{page=0;renderRows();}));
$("prev").addEventListener("click",()=>{page--;renderRows();});$("next").addEventListener("click",()=>{page++;renderRows();});
$("template").addEventListener("click",()=>{const headers=["id","method","amount","minutes","attempts","status","code"];download("paypulse-sample.csv",csv([headers,...seedData().map(t=>headers.map(k=>t[k]))]),"text/csv");});
$("export").addEventListener("click",()=>{const headers=["id","method","amount","status","cause","recovery_propensity","priority","recommended_action","guard"];download("paypulse-analysis.csv",csv([headers,...rows.map(t=>{const d=diagnose(t);return [t.id,t.method,t.amount,t.status,d.label,d.score===null?"":d.score.toFixed(4),d.priority,d.action,d.guard]})]),"text/csv");audit("Exported dataset analysis");});
$("exportAudit").addEventListener("click",()=>download("paypulse-audit.json",JSON.stringify(logs,null,2),"application/json"));
$("importButton").addEventListener("click",()=>$("upload").click());
$("upload").addEventListener("change",async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>2*1024*1024)throw Error("CSV must be 2 MB or smaller.");const imported=parseCSV(await file.text());rows=imported;scope="Imported dataset";selected=rows[0].id;plans={};page=0;$("search").value="";$("status").value="All statuses";$("method").value="All methods";audit("Imported "+rows.length+" records");notify("Imported "+rows.length+" transactions. All analysis stays in this browser.");render();}catch(err){notify(err.message,true);}finally{e.target.value="";}
});
$("reset").addEventListener("click",()=>{rows=seedData();scope="Synthetic demo";selected=rows.find(t=>t.status==="Failed").id;plans={};logs=[];page=0;$("search").value="";$("status").value="All statuses";$("method").value="All methods";audit("Reset synthetic sandbox");notify("Demo dataset restored.");render();});
document.querySelectorAll(".nav").forEach(a=>a.addEventListener("click",()=>{document.querySelectorAll(".nav").forEach(n=>n.classList.remove("active"));a.classList.add("active");}));
audit("Loaded synthetic sandbox");render();

// Gemini is accessed only through a same-origin local server; the browser never sees the key.
let agentConfigured=false,agentBusy=false,agentSelected=false;
const agentButtons=()=>document.querySelectorAll(".agentPrompt, #askSelected");
function agentAvailability(){
 const disabled=agentBusy||!agentConfigured||scope!=="Synthetic demo";
 $("agentRun").disabled=disabled;
 agentButtons().forEach(b=>b.disabled=disabled);
 if(scope!=="Synthetic demo")$("agentStatus").textContent="Gemini is disabled for imported datasets. Reset the demo to use AI.";
 else if(!agentConfigured)$("agentStatus").textContent="Gemini is not available. Configure the key and start the Node server, then reload.";
 else if(!agentBusy&&$("agentStatus").textContent.startsWith("Gemini is disabled"))$("agentStatus").textContent="";
}
async function checkAgent(){
 try{const r=await fetch("/api/status");if(!r.ok)throw Error();const data=await r.json();agentConfigured=data.configured;
 $("agentConnection").textContent=data.configured?data.model+" · configured":"Gemini key not configured";
 }catch{$("agentConnection").textContent="Start the local Node server";}
 agentAvailability();
}
document.querySelectorAll(".agentPrompt").forEach(b=>b.addEventListener("click",()=>{agentSelected=false;$("agentQuestion").value=b.dataset.q;}));
$("askSelected").addEventListener("click",()=>{agentSelected=true;$("agentQuestion").value="Investigate selected payment "+selected+" and recommend the safest next step.";});
$("agentQuestion").addEventListener("input",()=>{agentSelected=false;});
$("agentForm").addEventListener("submit",async e=>{
 e.preventDefault();if(agentBusy||!agentConfigured||scope!=="Synthetic demo")return;
 const question=$("agentQuestion").value.trim();if(!question)return;
 agentBusy=true;agentAvailability();$("agentRun").textContent="Investigating…";$("agentStatus").textContent="Gemini is selecting diagnostic tools. This may take a minute.";$("agentAnswer").hidden=true;
 try{
 const payload={question};if(agentSelected)payload.paymentId=selected;
 const r=await fetch("/api/investigate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
 const data=await r.json();if(!r.ok)throw Error(data.error||"Investigation failed.");
 if(scope!=="Synthetic demo")return;
 $("agentOutput").textContent=data.answer;
 $("agentTrace").replaceChildren();
 for(const step of data.trace){
  const details=document.createElement("details");details.className="tool-event";const summary=document.createElement("summary");summary.textContent=step.tool.replaceAll("_"," ");const pre=document.createElement("pre");pre.textContent=JSON.stringify({arguments:step.arguments,result:step.result},null,2);details.append(summary,pre);$("agentTrace").append(details);
 }
 $("agentAnswer").hidden=false;$("agentStatus").textContent=data.model+" · "+data.trace.length+" tool call(s) completed";audit("Gemini investigation completed ("+data.trace.length+" read-only tool calls)");
 }catch(err){$("agentStatus").textContent=err.message;}finally{agentBusy=false;$("agentRun").textContent="Run AI investigation";agentAvailability();}
});
$("upload").addEventListener("change",()=>{setTimeout(agentAvailability,300);});
$("reset").addEventListener("click",()=>{agentSelected=false;$("agentAnswer").hidden=true;$("agentStatus").textContent="";agentAvailability();});
const oldRender=render;
render=function(){oldRender();agentAvailability();if(scope!=="Synthetic demo")$("agentAnswer").hidden=true;};
checkAgent();
