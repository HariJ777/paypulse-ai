/* PayPulse decision engine. All payment operations are simulated. */
const M = typeof MODEL !== "undefined" ? MODEL : require("./model.js");
const codes = {
 BANK_TIMEOUT: {label:"Bank timeout",owner:"Payment operations",type:"Transient",evidence:"The issuer did not respond within the allowed window.",action:"Verify the final settlement status with the provider. If the payment is confirmed failed, offer a new customer-authorized payment attempt.",guard:"Do not retry an unresolved payment."},
 GATEWAY_ERROR: {label:"Gateway error",owner:"Payment engineering",type:"Transient",evidence:"The payment gateway returned an unavailable or processing error.",action:"Check provider availability and incident health. Once resolved, offer a new attempt only after confirming no successful charge.",guard:"Never replay an unknown or pending transaction."},
 INSUFFICIENT_FUNDS:{label:"Insufficient funds",owner:"Customer support",type:"Customer action",evidence:"The issuer reported that available funds were insufficient.",action:"Ask the customer to choose another payment method or try again later.",guard:"No automatic repeat charging."},
 AUTH_FAILED:{label:"Authentication failed",owner:"Customer support",type:"Customer action",evidence:"Customer authorization or authentication did not complete.",action:"Provide a fresh checkout link and ask the customer to authenticate again.",guard:"Never request PINs, OTPs or card credentials."},
 RISK_BLOCK:{label:"Risk blocked",owner:"Risk operations",type:"Restricted",evidence:"A risk control prevented this payment.",action:"Escalate to the risk team for review. Do not bypass the risk decision.",guard:"Automatic recovery is prohibited."},
 UNKNOWN:{label:"Unknown failure",owner:"Payment operations",type:"Unresolved",evidence:"No recognized failure code was supplied.",action:"Reconcile payment state and inspect provider event logs before choosing next steps.",guard:"Do not initiate a payment while status is unclear."}
};
const methods=M.methods;
const statuses=["Captured","Failed","Pending"];
function validate(t){
 if(!t.id || String(t.id).length>100) throw Error("Payment ID is required (max 100 characters).");
 if(!methods.includes(t.method)) throw Error("Unsupported payment method.");
 if(!statuses.includes(t.status)) throw Error("Unsupported status.");
 if(!Number.isFinite(t.amount)||t.amount<=0||t.amount>100000000) throw Error("Amount must be positive and at most ₹10 crore.");
 if(!Number.isInteger(t.attempts)||t.attempts<1||t.attempts>5) throw Error("Attempts must be 1–5.");
 if(!Number.isFinite(t.minutes)||t.minutes<0||t.minutes>120) throw Error("Age must be 0–120 minutes.");
 if(t.status==="Failed"&&!Object.hasOwn(codes,t.code)) throw Error("Unknown failure code; use UNKNOWN.");
 return t;
}
function probability(t){
 validate(t);
 if(t.status!=="Failed") return null;
 const x=[Math.log1p(t.amount)/10,t.attempts/5,t.minutes/120,...methods.map(a=>Number(a===t.method)),...M.codes.map(a=>Number(a===t.code))];
 const z=M.bias+x.reduce((s,v,i)=>s+v*M.weights[i],0);
 return 1/(1+Math.exp(-z));
}
function diagnose(t){
 validate(t);
 if(t.status==="Captured") return {label:"Payment captured",owner:"None",type:"Closed",evidence:"Input status reports a captured payment.",action:"No recovery action is needed.",guard:"Do not initiate another payment.",score:null,eligible:false,priority:"Closed"};
 if(t.status==="Pending") return {label:"Status unresolved",owner:"Payment operations",type:"Pending",evidence:"The transaction has not reached a known final state.",action:"Reconcile with the payment provider and wait for final status.",guard:"No retry or customer follow-up until status is confirmed.",score:null,eligible:false,priority:"Review"};
 const p=probability(t), c=codes[t.code];
 return {...c,score:p,eligible:c.type==="Transient",priority:t.code==="RISK_BLOCK"||t.amount>=15000?"High":p>=.5?"Medium":"Review"};
}
function summarize(rows){
 const failed=rows.filter(t=>t.status==="Failed"), captured=rows.filter(t=>t.status==="Captured"), pending=rows.filter(t=>t.status==="Pending");
 const total=failed.reduce((s,t)=>s+t.amount,0);
 const transient=failed.filter(t=>diagnose(t).eligible);
 return {total:rows.length,failed:failed.length,captured:captured.length,pending:pending.length,failedValue:total,transientValue:transient.reduce((s,t)=>s+t.amount,0),failureRate:rows.length?failed.length/rows.length:0,breakdown:Object.entries(codes).map(([code,c])=>({code,label:c.label,count:failed.filter(t=>t.code===code).length})).sort((a,b)=>b.count-a.count)};
}
function detectIncidents(rows){
 const groups={};
 for(const t of rows){if(t.status==="Failed"&&["BANK_TIMEOUT","GATEWAY_ERROR"].includes(t.code)&&t.minutes<=30){
  const key=t.method+"|"+t.code; (groups[key]??=[]).push(t);
 }}
 return Object.values(groups).filter(a=>a.length>=3).sort((a,b)=>b.length-a.length).map(a=>({method:a[0].method,code:a[0].code,count:a.length,value:a.reduce((s,t)=>s+t.amount,0)}));
}
function seedData(){
 let s=781; const rand=()=>((s=(s*1664525+1013904223)>>>0)/4294967296);
 const out=[];
 for(let i=0;i<84;i++){
  const method=methods[Math.floor(rand()*4)], amount=Math.round((100+rand()*12000)/10)*10, minutes=Math.floor(rand()*121), attempts=1+Math.floor(rand()*5);
  const status=rand()<.27?"Failed":rand()<.09?"Pending":"Captured";
  const code=status==="Failed"?Object.keys(codes)[Math.floor(rand()*6)]:"";
  out.push({id:"pay_demo_"+String(1040+i),method,amount,minutes,attempts,status,code});
 }
 for(let i=0;i<6;i++) out.push({id:"pay_demo_"+(1124+i),method:"UPI",amount:780+230*i,minutes:4+i*3,attempts:1,status:"Failed",code:"BANK_TIMEOUT"});
 return out;
}
/* CSV parser supports quoted fields and CRLF, and rejects malformed rows. */
function parseCSV(text){
 const data=[];let row=[],field="",quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
  else if(c===","&&!quoted){row.push(field);field="";}
  else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field);if(row.some(x=>x.trim()))data.push(row);row=[];field="";}
  else field+=c;
 }
 if(quoted)throw Error("Unclosed quoted CSV field.");
 row.push(field);if(row.some(x=>x.trim()))data.push(row);
 const header=data.shift()?.map(x=>x.trim().replace(/^\uFEFF/,""))||[];
 const required=["id","method","amount","minutes","attempts","status","code"];
 if(required.some(k=>!header.includes(k)))throw Error("CSV must contain: "+required.join(", "));
 if(data.length===0||data.length>5000)throw Error("Import 1–5,000 rows.");
 const ids=new Set();
 return data.map((a,i)=>{
  try{
   if(a.length!==header.length)throw Error("Wrong column count.");
   const obj=Object.fromEntries(header.map((k,j)=>[k,a[j].trim()]));
   if(ids.has(obj.id))throw Error("Duplicate payment ID.");
   ids.add(obj.id);
   if([obj.amount,obj.minutes,obj.attempts].some(v=>v===""))throw Error("Numeric fields cannot be empty.");
   return validate({id:obj.id,method:obj.method,amount:Number(obj.amount),minutes:Number(obj.minutes),attempts:Number(obj.attempts),status:obj.status,code:obj.code});
  }catch(e){throw Error("Row "+(i+2)+": "+e.message);}
 });
}
if(typeof module!=="undefined")module.exports={codes,methods,statuses,validate,probability,diagnose,summarize,detectIncidents,seedData,parseCSV};
