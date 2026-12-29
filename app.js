"use strict";
const $=id=>document.getElementById(id);
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rupee=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
const pct=n=>Math.round(n*100)+"%";
let rows=seedData(), page=0, selected=rows.find(t=>t.status==="Failed").id, logs=[], persistedAudit=[], plans={}, scope="Synthetic demo";
const PER=8;
const historicalMarkup='<section id="historicalAnalytics" class="panel historical-panel"><div class="panel-head"><div><div class="eyebrow">DATASET ANALYTICS</div><h2>Historical UPI performance</h2><p id="historicalMeta">Loading database-backed historical metricsâ€¦</p></div><button id="refreshHistorical" class="secondary">Refresh</button></div><div id="historicalMetrics" class="metrics"></div><div id="historicalAnalysis" class="overview-grid"></div><p class="small muted">SikhoNow synthetic historical dataset; these records are not live payment activity. Failure classes and anomaly flags are explicit heuristics, not proof of customer intent or a confirmed provider outage.</p></section>';
document.querySelector("#agent").insertAdjacentHTML("beforebegin",historicalMarkup);
const explorerMarkup='<section id="dbExplorer" class="panel transactions"><div class="panel-head"><div><div class="eyebrow">DATABASE</div><h2>Transaction explorer</h2><p id="dbExplorerMeta">Filter and page through persisted source records.</p></div><button id="exportDbPage" class="secondary">Export current page</button></div><div class="filters"><select id="dbSource" aria-label="Transaction source"><option value="historical">SikhoNow historical synthetic</option><option value="synthetic">PayPulse synthetic demo</option><option value="razorpay_test">Razorpay test mode</option></select><input id="dbQuery" type="search" placeholder="Search ID, reason, bank or app" aria-label="Search database records"><select id="dbStatus" aria-label="Database transaction status"><option value="">All statuses</option><option value="Failed">Failed</option><option value="Captured">Captured</option><option value="Pending">Pending</option></select><select id="dbBank" aria-label="Payer bank"><option value="">All banks</option></select><select id="dbApp" aria-label="UPI application"><option value="">All UPI apps</option></select></div><div id="dbSelected" class="notice" hidden></div><div class="scroll"><table><thead><tr><th>Transaction</th><th>Timestamp</th><th>Amount</th><th>Status</th><th>Method / bank</th><th>UPI app</th><th>Reported failure reason</th></tr></thead><tbody id="dbRows"></tbody></table></div><div class="paging"><span id="dbCount"></span><div><button id="dbPrev" class="quiet">Previous</button><button id="dbNext" class="quiet">Next</button></div></div><p class="small muted">Historical data, synthetic demo data and Razorpay test-mode events are queried separately. Test-mode records are not live payments.</p></section>';
document.querySelector("#transactions").insertAdjacentHTML("beforebegin",explorerMarkup);
function renderHistoricalTable(title,subtitle,headers,items){
 const head=headers.map(x=>"<th>"+esc(x.label)+"</th>").join("");
 const body=items.length?items.map(row=>"<tr>"+headers.map(x=>"<td>"+esc(x.value(row))+"</td>").join("")+"</tr>").join(""):'<tr><td class="empty" colspan="'+headers.length+'">No rows available.</td></tr>';
 return '<article class="panel"><div class="panel-head"><div><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></div></div><div class="scroll"><table><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div></article>';
}
function renderHistorical(data){
 const totals=data.totals, amount=data.amount, from=data.dateRange.from?new Date(data.dateRange.from).toLocaleDateString():"n/a", to=data.dateRange.to?new Date(data.dateRange.to).toLocaleDateString():"n/a";
 $("historicalMeta").textContent=data.sourceLabel+" Â· "+from+" to "+to+" Â· timezone-naive source timestamps";
 $("historicalMetrics").innerHTML=[["Transactions",totals.total,"Historical records"],["Success rate",pct(totals.successRate),totals.captured+" captured"],["Failure rate",pct(totals.failureRate),totals.failed+" failed"],["Pending",totals.pending,"Unresolved in source"],["Median amount",rupee(amount.median),"Source amount values"],["Failed attempt value",rupee(amount.failedAttemptValue),"Not confirmed revenue loss"]].map(([a,b,c])=>'<div class="metric"><div class="name">'+esc(a)+'</div><strong>'+esc(b)+'</strong><small>'+esc(c)+'</small></div>').join("");
 const pctCell=r=>pct(r.failureRate), money=r=>rupee(r.failedAttemptValue);
 const banks=renderHistoricalTable("Bank-wise failure analysis","Failure rate uses each bank’s total transaction count as denominator.",[{label:"Payer bank",value:r=>r.name},{label:"Transactions",value:r=>r.total},{label:"Failed",value:r=>r.failed},{label:"Failure rate",value:pctCell},{label:"Failed attempt value",value:money}],data.banks);
 const apps=renderHistoricalTable("UPI application analysis","Failure rate uses each app’s total transaction count as denominator.",[{label:"UPI app",value:r=>r.name},{label:"Transactions",value:r=>r.total},{label:"Failed",value:r=>r.failed},{label:"Failure rate",value:pctCell},{label:"Failed attempt value",value:money}],data.apps);
 const reasons=renderHistoricalTable("Reported failure reasons","Original dataset reason labels; blank values were not imputed.",[{label:"Source reason",value:r=>r.reason},{label:"Failed rows",value:r=>r.count},{label:"Failed attempt value",value:money}],data.failureReasons);
 const types=renderHistoricalTable("Technical vs customer-related","Transparent keyword mapping; uncategorized reasons stay unclassified.",[{label:"Mapped category",value:r=>r.name},{label:"Failed rows",value:r=>r.count}],Object.entries(data.failureTypes).map(([name,count])=>({name,count})));
 const daily=data.trends.daily.slice(-14).reverse();
 const dailyTable=renderHistoricalTable("Daily transaction trend","Most recent 14 calendar days present in this historical source.",[{label:"Date",value:r=>r.bucket},{label:"Transactions",value:r=>r.total},{label:"Failed",value:r=>r.failed},{label:"Failure rate",value:pctCell}],daily);
 const hourly=new Map();for(const item of data.trends.hourly){const hour=item.bucket.slice(11,13);const cur=hourly.get(hour)||{bucket:hour,total:0,failed:0};cur.total+=item.total;cur.failed+=item.failed;hourly.set(hour,cur);}const hourRows=[...hourly.values()].sort((a,b)=>a.bucket.localeCompare(b.bucket)).map(r=>({...r,failureRate:r.total?r.failed/r.total:0}));
 const hourTable=renderHistoricalTable("Hour-of-day pattern","Aggregated across source dates; source timezone is unknown.",[{label:"Hour",value:r=>r.bucket+":00"},{label:"Transactions",value:r=>r.total},{label:"Failed",value:r=>r.failed},{label:"Failure rate",value:pctCell}],hourRows);
 const anomalyItems=[...data.incidents.anomalies.map(x=>({kind:"Hourly failure-rate anomaly",bucket:x.bucket,detail:x.failed+" failed / "+x.total+" total ("+pct(x.failureRate)+")"})),...data.incidents.clusters.map(x=>({kind:x.dimension+" cluster",bucket:x.bucket,detail:x.name+": "+x.failed+" failures"}))];
 const anomaly=renderHistoricalTable("Historical anomaly signals",data.incidents.heuristic,[{label:"Signal",value:r=>r.kind},{label:"Bucket",value:r=>r.bucket},{label:"Evidence",value:r=>r.detail}],anomalyItems);
 $("historicalAnalysis").innerHTML=banks+apps+reasons+types+dailyTable+hourTable+anomaly;
}
async function loadHistorical(){
 $("historicalMeta").textContent="Loading database-backed historical metricsâ€¦";
 try{const response=await fetch("/api/analytics?source=historical");const data=await response.json();if(!response.ok)throw Error(data.error||"Unable to load historical analytics.");renderHistorical(data);}
 catch(error){$("historicalMeta").textContent="Historical analytics unavailable: "+error.message;$("historicalMetrics").replaceChildren();$("historicalAnalysis").replaceChildren();}
}
let dbExplorerPage=0,dbExplorerRows=[],dbExplorerTotal=0,dbExplorerBusy=false;
const DB_PAGE_SIZE=25;
async function loadDatabaseOptions(){
 const source=$("dbSource").value;
 try{const response=await fetch("/api/transaction-options?source="+encodeURIComponent(source));const data=await response.json();if(!response.ok)throw Error(data.error||"Cannot load filters.");
  const fill=(id,label,values)=>{$(id).innerHTML='<option value="">All '+label+'</option>'+values.map(value=>'<option value="'+esc(value)+'">'+esc(value)+'</option>').join("");};
  fill("dbBank","banks",data.banks);fill("dbApp","UPI apps",data.apps);
 }catch(error){$("dbExplorerMeta").textContent="Filter values unavailable: "+error.message;}
}
function renderDbTransactions(data){
 dbExplorerRows=data.rows;dbExplorerTotal=data.total;
 $("dbExplorerMeta").textContent=data.source+" · database-backed · page size "+data.limit;
 $("dbRows").innerHTML=data.rows.length?data.rows.map(row=>'<tr tabindex="0" data-db-id="'+esc(row.id)+'"><td>'+esc(row.id)+'</td><td>'+esc(row.txn_time||"Not supplied")+'</td><td>'+esc(rupee(row.amount))+'</td><td><span class="pill '+esc(row.status)+'">'+esc(row.status)+'</span></td><td>'+esc([row.method,row.payer_bank].filter(Boolean).join(" / ")||"Not supplied")+'</td><td>'+esc(row.upi_app||"Not supplied")+'</td><td>'+esc(row.failure_reason||"—")+'</td></tr>').join(""):'<tr><td colspan="7" class="empty">No matching database records.</td></tr>';
 $("dbCount").textContent=data.total?((data.offset+1)+"–"+Math.min(data.offset+data.rows.length,data.total)+" of "+data.total+" records"):"0 records";
 $("dbPrev").disabled=data.offset===0;$("dbNext").disabled=data.offset+data.rows.length>=data.total;
 document.querySelectorAll("tr[data-db-id]").forEach(tr=>{const select=()=>{const row=dbExplorerRows.find(x=>x.id===tr.dataset.dbId);if(!row)return;const detail=$("dbSelected");detail.hidden=false;detail.replaceChildren();const pre=document.createElement("pre");pre.textContent=JSON.stringify(row,null,2);detail.append(pre);const button=document.createElement("button");button.className="secondary";button.textContent="Record human review check";button.addEventListener("click",async()=>{button.disabled=true;try{const response=await fetch("/api/audit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source:$("dbSource").value,transactionId:row.id,action:"Human review check recorded; no payment action taken",details:{status:row.status}})});const result=await response.json();if(!response.ok)throw Error(result.error||"Audit write failed.");button.textContent="Review check recorded";audit("Recorded human review check",row.id);}catch(error){button.disabled=false;notify(error.message,true);}});detail.append(button);};tr.addEventListener("click",select);tr.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();select();}});});
}
async function loadDatabaseTransactions(){
 if(dbExplorerBusy)return;dbExplorerBusy=true;
 const params=new URLSearchParams({source:$("dbSource").value,limit:String(DB_PAGE_SIZE),offset:String(dbExplorerPage*DB_PAGE_SIZE)});
 for(const [key,id] of [["q","dbQuery"],["status","dbStatus"],["bank","dbBank"],["app","dbApp"]])if($(id).value)params.set(key,$(id).value);
 try{const response=await fetch("/api/transactions?"+params.toString());const data=await response.json();if(!response.ok)throw Error(data.error||"Database query failed.");renderDbTransactions(data);}
 catch(error){$("dbExplorerMeta").textContent="Transaction query failed: "+error.message;$("dbRows").innerHTML='<tr><td colspan="7" class="empty">Database query unavailable.</td></tr>';}
 finally{dbExplorerBusy=false;}
}
function exportDbPage(){
 const columns=["id","source","txn_time","amount","status","method","payer_bank","upi_app","failure_reason"];
 download("paypulse-database-transactions.csv",csv([columns,...dbExplorerRows.map(row=>columns.map(column=>row[column]))]),"text/csv");
 audit("Exported database transaction page");
}
function audit(event,id=""){logs.unshift({time:new Date().toISOString(),event,id});renderLogs();const selector=document.getElementById("dbSource"),source=id.startsWith("pay_demo_")?"synthetic":(selector?.value||"historical");fetch("/api/audit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source,transactionId:id||null,action:event,details:{origin:"local dashboard"}})}).catch(()=>{});}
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
 $("detail").innerHTML='<div class="detail-grid"><article class="detail-card"><h3>Reported evidence</h3><div class="statusline"><span class="pill '+t.status+'">'+t.status+'</span><strong>'+esc(d.label)+'</strong></div><p>'+esc(d.evidence)+'</p><p><strong>'+rupee(t.amount)+'</strong> · '+esc(t.method)+' · '+t.attempts+' attempt(s) · '+t.minutes+' min ago</p><p>Assigned team: <strong>'+esc(d.owner)+'</strong></p></article><article class="detail-card"><h3>Recovery prediction</h3><div class="score">Not modeled</div><p>No linked retry outcomes are available to train or validate a recovery predictor.</p><p>Review priority: <strong>'+esc(d.priority)+'</strong> · '+esc(d.type)+'</p></article></div><div class="plan"><h3>Recommended next step</h3><p>'+esc(d.action)+'</p><div class="guard"><strong>Safety guard:</strong> '+esc(d.guard)+'</div><div id="planActions" class="actions"></div><p id="planState" role="status"></p></div>';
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
 const entries=[...persistedAudit,...logs].slice(0,40);
 $("logs").innerHTML=entries.length?entries.map(l=>'<div class="log"><time>'+esc(l.time?new Date(l.time).toLocaleString():l.created_at)+'</time><div>'+esc(l.event||l.action)+(l.id||l.transaction_id?' <span class="muted">· '+esc(l.id||l.transaction_id)+'</span>':'')+'</div></div>').join(""):'<div class="empty">No decisions recorded yet.</div>';
}
async function loadPersistedAudit(){try{const response=await fetch("/api/audit?source="+encodeURIComponent($("dbSource").value));const data=await response.json();if(response.ok){persistedAudit=data.rows;renderLogs();}}catch{}}
function renderModel(){
 const modelHeading=document.querySelector("#model .panel-head h2");if(modelHeading)modelHeading.textContent="Offline failure model";
 const modelSummary=document.querySelector("#model .panel-head p");if(modelSummary)modelSummary.textContent="Failure vs captured; chronological holdout comparison, not a recovery estimate.";
 const modelBadge=document.querySelector("#model .panel-head .subtle");if(modelBadge)modelBadge.textContent="Gradient Boosting selected";
 const signalBadge=document.querySelector(".signal");if(signalBadge)signalBadge.textContent="Synthetic demo signal";
 $("modelCard").innerHTML='<p id="failureModelStatus" class="muted">Loading chronological failure-model evaluation…</p><div id="failureModelResults"></div>';
 loadModelEvaluation();
}
let modelEvaluationLoaded=false;
async function loadModelEvaluation(){
 if(modelEvaluationLoaded)return;
 try{const response=await fetch("/api/model");const data=await response.json();if(!response.ok)throw Error(data.error||"Evaluation unavailable.");
  modelEvaluationLoaded=true;const results=Object.entries(data.models);$("failureModelStatus").textContent="Offline failure classifier · "+data.terminal_rows.toLocaleString()+" terminal rows · "+data.test_failures+" failed in chronological holdout · selected: "+data.selection.selected_model;
  $("failureModelResults").innerHTML='<div class="scroll"><table><thead><tr><th>Model</th><th>Precision</th><th>Recall</th><th>F1</th><th>ROC-AUC</th><th>PR-AUC (AP)</th><th>Confusion [[TN,FP],[FN,TP]]</th></tr></thead><tbody>'+results.map(([name,m])=>'<tr><td>'+esc(name)+'</td><td>'+pct(m.precision)+'</td><td>'+pct(m.recall)+'</td><td>'+pct(m.f1)+'</td><td>'+pct(m.roc_auc)+'</td><td>'+pct(m.pr_auc_average_precision)+'</td><td>'+esc(JSON.stringify(m.confusion_matrix_labels_actual_predicted))+'</td></tr>').join("")+'</tbody></table></div><div class="guard"><strong>Limitations:</strong> Synthetic historical data, few failed examples, single chronological holdout, uncalibrated scores. This is not a recovery predictor and is not a production decision model.</div>';
 }catch(error){$("failureModelStatus").textContent="Offline model report unavailable: "+error.message;}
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
 $("export").addEventListener("click",()=>{const headers=["id","method","amount","status","cause","recovery_prediction","priority","recommended_action","guard"];download("paypulse-analysis.csv",csv([headers,...rows.map(t=>{const d=diagnose(t);return [t.id,t.method,t.amount,t.status,d.label,"Not modeled",d.priority,d.action,d.guard]})]),"text/csv");audit("Exported dataset analysis");});
$("exportAudit").addEventListener("click",()=>download("paypulse-audit.json",JSON.stringify([...persistedAudit,...logs],null,2),"application/json"));
$("importButton").addEventListener("click",()=>$("upload").click());
$("upload").addEventListener("change",async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>2*1024*1024)throw Error("CSV must be 2 MB or smaller.");const imported=parseCSV(await file.text());rows=imported;scope="Imported dataset";selected=rows[0].id;plans={};page=0;$("search").value="";$("status").value="All statuses";$("method").value="All methods";audit("Imported "+rows.length+" records");notify("Imported "+rows.length+" transactions. All analysis stays in this browser.");render();}catch(err){notify(err.message,true);}finally{e.target.value="";}
});
$("reset").addEventListener("click",()=>{rows=seedData();scope="Synthetic demo";selected=rows.find(t=>t.status==="Failed").id;plans={};logs=[];page=0;$("search").value="";$("status").value="All statuses";$("method").value="All methods";audit("Reset synthetic sandbox");notify("Demo dataset restored.");render();});
document.querySelectorAll(".nav").forEach(a=>a.addEventListener("click",()=>{document.querySelectorAll(".nav").forEach(n=>n.classList.remove("active"));a.classList.add("active");}));
audit("Loaded synthetic sandbox");render();

// Gemini is accessed only through a same-origin local server; the browser never sees the key.
let agentConfigured=false,agentBusy=false,agentSelected=false,agentDataSource="historical",agentProvider="gemini";
const agentButtons=()=>document.querySelectorAll(".agentPrompt, #askSelected");
function agentAvailability(){
 const disabled=agentBusy||!agentConfigured||scope==="Imported dataset";
 $("agentRun").disabled=disabled;
 agentButtons().forEach(b=>b.disabled=disabled);
 if(scope==="Imported dataset")$("agentStatus").textContent="AI investigation is disabled for browser-only CSV imports. Choose a database source or reset the demo.";
 else if(!agentConfigured)$("agentStatus").textContent=agentProvider+" is not available. Configure the server-side key and reload.";
 else if(!agentBusy&&$("agentStatus").textContent.startsWith("AI investigation is disabled"))$("agentStatus").textContent="";
}
async function checkAgent(){
 try{const r=await fetch("/api/status");if(!r.ok)throw Error();const data=await r.json();agentConfigured=data.configured;agentDataSource=data.dataSource||"historical";agentProvider=data.provider||"gemini";
 $("agentConnection").textContent=data.configured?agentProvider+" / "+data.model+" · configured":agentProvider+" key not configured";
 }catch{$("agentConnection").textContent="Start the local Node server";}
 agentAvailability();
}
document.querySelectorAll(".agentPrompt").forEach(b=>b.addEventListener("click",()=>{agentSelected=false;$("agentQuestion").value=b.dataset.q;}));
$("askSelected").addEventListener("click",()=>{agentSelected=agentDataSource==="synthetic_demo";$("agentQuestion").value=agentSelected?"Investigate selected payment "+selected+" and recommend the safest next step.":"The selected demo row is not in the historical source. Investigate the historical dataset's failure patterns and recommend safe next steps.";});
$("agentQuestion").addEventListener("input",()=>{agentSelected=false;});
$("agentForm").addEventListener("submit",async e=>{
 e.preventDefault();if(agentBusy||!agentConfigured||scope==="Imported dataset")return;
 const question=$("agentQuestion").value.trim();if(!question)return;
 agentBusy=true;agentAvailability();$("agentRun").textContent="Investigating…";$("agentStatus").textContent="AI provider is selecting diagnostic tools. This may take a minute.";$("agentAnswer").hidden=true;
 try{
 const payload={question,source:agentDataSource};if(agentSelected)payload.paymentId=selected;
 const r=await fetch("/api/investigate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
 const data=await r.json();if(!r.ok)throw Error(data.error||"Investigation failed.");
 if(scope==="Imported dataset")return;
 $("agentOutput").textContent=data.answer;
 $("agentTrace").replaceChildren();
 for(const step of data.trace){
  const details=document.createElement("details");details.className="tool-event";const summary=document.createElement("summary");summary.textContent=step.tool.replaceAll("_"," ");const pre=document.createElement("pre");pre.textContent=JSON.stringify({arguments:step.arguments,result:step.result},null,2);details.append(summary,pre);$("agentTrace").append(details);
 }
 $("agentAnswer").hidden=false;$("agentStatus").textContent=data.provider+" / "+data.model+" · "+data.trace.length+" tool call(s) completed";audit(data.provider+" investigation completed ("+data.trace.length+" read-only tool calls)");
 }catch(err){$("agentStatus").textContent=err.message;}finally{agentBusy=false;$("agentRun").textContent="Run AI investigation";agentAvailability();}
});
$("upload").addEventListener("change",()=>{setTimeout(agentAvailability,300);});
$("reset").addEventListener("click",()=>{agentSelected=false;$("agentAnswer").hidden=true;$("agentStatus").textContent="";agentAvailability();});
const oldRender=render;
 render=function(){oldRender();agentAvailability();if(scope==="Imported dataset")$("agentAnswer").hidden=true;};
$("refreshHistorical").addEventListener("click",loadHistorical);
$("dbSource").addEventListener("change",()=>{dbExplorerPage=0;$("dbSelected").hidden=true;agentDataSource=$("dbSource").value;loadDatabaseOptions();loadDatabaseTransactions();loadPersistedAudit();});
$("dbQuery").addEventListener("input",()=>{dbExplorerPage=0;clearTimeout(window.payPulseDbSearchTimer);window.payPulseDbSearchTimer=setTimeout(loadDatabaseTransactions,250);});
["dbStatus","dbBank","dbApp"].forEach(id=>$(id).addEventListener("change",()=>{dbExplorerPage=0;loadDatabaseTransactions();}));
$("dbPrev").addEventListener("click",()=>{dbExplorerPage=Math.max(0,dbExplorerPage-1);loadDatabaseTransactions();});
$("dbNext").addEventListener("click",()=>{dbExplorerPage++;loadDatabaseTransactions();});
$("exportDbPage").addEventListener("click",exportDbPage);
const agentHint=document.querySelector("#agentForm .small.muted");if(agentHint)agentHint.textContent="AI investigations read the database source selected in Transaction explorer. Never enter personal data, PINs, OTPs, credentials, or customer information. Your question is sent to the configured AI provider.";
const navAgent=document.querySelector('.nav[href="#agent"]');if(navAgent){navAgent.insertAdjacentHTML("beforebegin",'<a href="#dbExplorer" class="nav">Transaction explorer</a><a href="#historicalAnalytics" class="nav">Historical analytics</a>');}
document.querySelectorAll('.nav[href="#dbExplorer"], .nav[href="#historicalAnalytics"]').forEach(link=>link.addEventListener("click",()=>{document.querySelectorAll(".nav").forEach(n=>n.classList.remove("active"));link.classList.add("active");}));
loadHistorical();
loadDatabaseOptions();loadDatabaseTransactions();loadPersistedAudit();
checkAgent();
