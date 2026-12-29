"use strict";
const fs=require("node:fs");
const path=require("node:path");
const Database=require("better-sqlite3");
const {parse}=require("csv-parse/sync");
const {seedData}=require("./engine");

const projectDir=__dirname;
const databasePath=process.env.PAYPULSE_DB_PATH||path.join(projectDir,"data","paypulse.sqlite");
const cleanedCsvPath=process.env.PAYPULSE_CLEAN_CSV||path.join(projectDir,"data","upi_transactions_clean.csv");
fs.mkdirSync(path.dirname(databasePath),{recursive:true});
const db=new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS transactions (
  txn_id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK(source IN ('sikhonow_historical','synthetic_demo','razorpay_test')),
  txn_time TEXT,
  user_id TEXT,
  user_age_group TEXT,
  state TEXT,
  device_os TEXT,
  upi_app TEXT,
  payer_bank TEXT,
  txn_type TEXT,
  merchant_category TEXT,
  amount REAL NOT NULL CHECK(amount > 0),
  status TEXT NOT NULL CHECK(status IN ('Captured','Failed','Pending')),
  failure_reason TEXT,
  method TEXT,
  attempts INTEGER,
  minutes REAL,
  failure_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_transactions_source_status_time ON transactions(source,status,txn_time);
CREATE INDEX IF NOT EXISTS idx_transactions_source_bank ON transactions(source,payer_bank);
CREATE INDEX IF NOT EXISTS idx_transactions_source_app ON transactions(source,upi_app);
CREATE INDEX IF NOT EXISTS idx_transactions_source_reason ON transactions(source,failure_reason);
CREATE INDEX IF NOT EXISTS idx_transactions_source_amount ON transactions(source,amount);
CREATE TABLE IF NOT EXISTS incidents (
  incident_id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  started_at TEXT,
  ended_at TEXT,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_incidents_source_status_time ON incidents(source,status,started_at);
CREATE TABLE IF NOT EXISTS investigation_reports (
  report_id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  transaction_id TEXT,
  question TEXT,
  report TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(transaction_id) REFERENCES transactions(txn_id)
);
CREATE INDEX IF NOT EXISTS idx_reports_source_created ON investigation_reports(source,created_at);
CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  transaction_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(transaction_id) REFERENCES transactions(txn_id)
);
CREATE INDEX IF NOT EXISTS idx_audit_source_created ON audit_logs(source,created_at);
CREATE INDEX IF NOT EXISTS idx_audit_transaction ON audit_logs(transaction_id);
CREATE TABLE IF NOT EXISTS razorpay_test_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  provider_created_at INTEGER NOT NULL,
  payload_digest TEXT NOT NULL,
  sanitized_payload_json TEXT NOT NULL,
  signature_verified INTEGER NOT NULL CHECK(signature_verified=1),
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_razorpay_test_events_payment_time ON razorpay_test_events(payment_id,provider_created_at);
`);

function transactionCount(source){return db.prepare("SELECT count(*) AS total FROM transactions WHERE source=?").get(source).total;}
function insertHistory(rows){
 const insert=db.prepare(`INSERT INTO transactions(txn_id,source,txn_time,user_id,user_age_group,state,device_os,upi_app,payer_bank,txn_type,merchant_category,amount,status,failure_reason,method)
 VALUES(@txn_id,'sikhonow_historical',@txn_time,@user_id,@user_age_group,@state,@device_os,@upi_app,@payer_bank,@txn_type,@merchant_category,@amount,@status,@failure_reason,'UPI')
 ON CONFLICT(txn_id) DO UPDATE SET source=excluded.source,txn_time=excluded.txn_time,user_id=excluded.user_id,user_age_group=excluded.user_age_group,state=excluded.state,device_os=excluded.device_os,upi_app=excluded.upi_app,payer_bank=excluded.payer_bank,txn_type=excluded.txn_type,merchant_category=excluded.merchant_category,amount=excluded.amount,status=excluded.status,failure_reason=excluded.failure_reason,method=excluded.method`);
 const importAll=db.transaction(items=>{for(const row of items)insert.run(row);});
 importAll(rows);
}
function importCleanedCsv(){
 if(!fs.existsSync(cleanedCsvPath))return {imported:false,reason:"Cleaned CSV not found",path:cleanedCsvPath};
 const rows=parse(fs.readFileSync(cleanedCsvPath,"utf8"),{columns:true,skip_empty_lines:true,trim:true,bom:true});
 if(!rows.length)return {imported:false,reason:"Cleaned CSV is empty",path:cleanedCsvPath};
 const required=["txn_id","txn_time","user_id","user_age_group","state","device_os","upi_app","payer_bank","txn_type","merchant_category","amount","status","failure_reason"];
 if(required.some(key=>!Object.hasOwn(rows[0],key)))throw Error("Cleaned CSV schema is invalid.");
 const normalized=rows.map(row=>({
  txn_id:row.txn_id,txn_time:row.txn_time||null,user_id:row.user_id||null,user_age_group:row.user_age_group||null,
  state:row.state||null,device_os:row.device_os||null,upi_app:row.upi_app||null,payer_bank:row.payer_bank||null,
  txn_type:row.txn_type||null,merchant_category:row.merchant_category||null,amount:Number(row.amount),
  status:row.status,failure_reason:row.failure_reason||null
 }));
 if(normalized.some(row=>!row.txn_id||!Number.isFinite(row.amount)||row.amount<=0||!["Captured","Failed","Pending"].includes(row.status)))throw Error("Cleaned CSV contains invalid transaction values.");
 insertHistory(normalized);
 return {imported:true,rows:normalized.length,path:cleanedCsvPath};
}
function seedSynthetic(){
 const insert=db.prepare(`INSERT INTO transactions(txn_id,source,amount,status,method,attempts,minutes,failure_code)
 VALUES(@txn_id,'synthetic_demo',@amount,@status,@method,@attempts,@minutes,@failure_code)
 ON CONFLICT(txn_id) DO UPDATE SET amount=excluded.amount,status=excluded.status,method=excluded.method,attempts=excluded.attempts,minutes=excluded.minutes,failure_code=excluded.failure_code`);
 const seed=db.transaction(rows=>{for(const row of rows)insert.run({txn_id:row.id,amount:row.amount,status:row.status,method:row.method,attempts:row.attempts,minutes:row.minutes,failure_code:row.code||null});});
 seed(seedData());
}
const importResult=importCleanedCsv();
seedSynthetic();

function selectedSource(source){
 const value=source||process.env.PAYPULSE_DATA_SOURCE||"historical";
 if(value==="sikhonow_historical"||value==="synthetic_demo"||value==="razorpay_test")return value;
 if(value==="historical")return "sikhonow_historical";
 if(value==="synthetic")return "synthetic_demo";
 throw Object.assign(new Error("Source must be historical or synthetic."),{status:400});
}
function mapTransaction(row){
 if(!row)return null;
 const {txn_id,source,...fields}=row;
 return {id:txn_id,source,...fields};
}
function getTransactions({source,status="",query="",bank="",app="",limit=50,offset=0}={}){
 const dataSource=selectedSource(source);
 limit=Math.min(100,Math.max(1,Number.parseInt(limit,10)||50));
 offset=Math.max(0,Number.parseInt(offset,10)||0);
 const clauses=["source=@source"],params={source:dataSource};
 if(status){if(!["Captured","Failed","Pending"].includes(status))throw Object.assign(new Error("Invalid status filter."),{status:400});clauses.push("status=@status");params.status=status;}
 if(bank){clauses.push("payer_bank=@bank");params.bank=bank;}
 if(app){clauses.push("upi_app=@app");params.app=app;}
 if(query){clauses.push("(txn_id LIKE @query OR failure_reason LIKE @query OR payer_bank LIKE @query OR upi_app LIKE @query)");params.query="%"+query.slice(0,100)+"%";}
 const where=clauses.join(" AND ");
 const total=db.prepare(`SELECT count(*) AS total FROM transactions WHERE ${where}`).get(params).total;
 const rows=db.prepare(`SELECT * FROM transactions WHERE ${where} ORDER BY txn_time DESC,txn_id LIMIT @limit OFFSET @offset`).all({...params,limit,offset}).map(mapTransaction);
 return {source:dataSource,total,limit,offset,rows};
}
function getTransaction(id,source){return mapTransaction(db.prepare("SELECT * FROM transactions WHERE txn_id=? AND source=?").get(id,selectedSource(source)));}
function getFailedTransactions({source,reason="",bank="",app="",method="",code="",limit=12,offset=0}={}){
 const dataSource=selectedSource(source);limit=Math.min(100,Math.max(1,Number.parseInt(limit,10)||12));offset=Math.max(0,Number.parseInt(offset,10)||0);
 const clauses=["source=@source","status='Failed'"],params={source:dataSource};
 if(reason){clauses.push("failure_reason=@reason");params.reason=reason;}
 if(bank){clauses.push("payer_bank=@bank");params.bank=bank;}
 if(app){clauses.push("upi_app=@app");params.app=app;}
 if(method){clauses.push("method=@method");params.method=method;}
 if(code){clauses.push("failure_code=@code");params.code=code;}
 const where=clauses.join(" AND ");const total=db.prepare(`SELECT count(*) AS total FROM transactions WHERE ${where}`).get(params).total;
 const rows=db.prepare(`SELECT * FROM transactions WHERE ${where} ORDER BY amount DESC,txn_time DESC,txn_id LIMIT @limit OFFSET @offset`).all({...params,limit,offset}).map(mapTransaction);
 return {source:dataSource,total,limit,offset,rows};
}
function availableValues(source){
 const dataSource=selectedSource(source);const field=(col)=>db.prepare(`SELECT DISTINCT ${col} AS value FROM transactions WHERE source=? AND ${col} IS NOT NULL ORDER BY ${col}`).all(dataSource).map(x=>x.value);
 return {banks:field("payer_bank"),apps:field("upi_app"),statuses:["Captured","Failed","Pending"]};
}
const classifyReason=reason=>{
 if(!reason)return "Unclassified";
 if(/server|timeout|unavailable|gateway|network/i.test(reason))return "Technical";
 if(/balance|pin|limit|auth/i.test(reason))return "Customer-related";
 return "Unclassified";
};
function analytics(source){
 const dataSource=selectedSource(source);
 const totals=db.prepare("SELECT count(*) AS total,sum(status='Captured') AS captured,sum(status='Failed') AS failed,sum(status='Pending') AS pending,avg(amount) AS averageAmount,min(amount) AS minAmount,max(amount) AS maxAmount,sum(CASE WHEN status='Failed' THEN amount ELSE 0 END) AS failedAttemptValue FROM transactions WHERE source=?").get(dataSource);
 const rows=db.prepare("SELECT txn_time,amount,status,failure_reason,payer_bank,upi_app FROM transactions WHERE source=? ORDER BY txn_time,txn_id").all(dataSource);
 const groupBy=(keyOf)=>{
  const groups=new Map();for(const row of rows){const key=keyOf(row);if(!key)continue;let g=groups.get(key);if(!g){g={name:key,total:0,failed:0,captured:0,pending:0,failedAttemptValue:0};groups.set(key,g);}g.total++;if(row.status==="Failed"){g.failed++;g.failedAttemptValue+=row.amount;}else if(row.status==="Captured")g.captured++;else if(row.status==="Pending")g.pending++;}
  return [...groups.values()].map(g=>({...g,failureRate:g.total?g.failed/g.total:0})).sort((a,b)=>b.failed-a.failed||a.name.localeCompare(b.name));
 };
 const reasons=groupBy(r=>r.status==="Failed"?(r.failure_reason||"(missing; not imputed)"):null).map(g=>({reason:g.name,count:g.failed,failedAttemptValue:g.failedAttemptValue}));
 const failureTypes={Technical:0,"Customer-related":0,Unclassified:0};
 for(const row of rows)if(row.status==="Failed")failureTypes[classifyReason(row.failure_reason)]++;
 const amounts=rows.map(r=>r.amount).sort((a,b)=>a-b);
 const median=amounts.length?(amounts.length%2?amounts[(amounts.length-1)/2]:(amounts[amounts.length/2-1]+amounts[amounts.length/2])/2):null;
 const hourly=new Map(),daily=new Map(),bankHour=new Map(),appHour=new Map();
 for(const row of rows){if(!row.txn_time)continue;const hour=row.txn_time.slice(0,13),day=row.txn_time.slice(0,10);if(!hour||!day)continue;
  const add=(map,key,failed)=>{let v=map.get(key);if(!v){v={bucket:key,total:0,failed:0};map.set(key,v);}v.total++;if(failed)v.failed++;};
  add(hourly,hour,row.status==="Failed");add(daily,day,row.status==="Failed");
  if(row.status==="Failed"&&row.payer_bank)add(bankHour,row.payer_bank+"|"+hour,true);
  if(row.status==="Failed"&&row.upi_app)add(appHour,row.upi_app+"|"+hour,true);
 }
 const trends={hourly:[...hourly.values()].map(x=>({...x,failureRate:x.total?x.failed/x.total:0})),daily:[...daily.values()].map(x=>({...x,failureRate:x.total?x.failed/x.total:0}))};
 const overallRate=totals.total?totals.failed/totals.total:0;
 const bucketRates=trends.hourly.map(x=>x.failureRate);
 const meanRate=bucketRates.length?bucketRates.reduce((a,b)=>a+b,0)/bucketRates.length:0;
 const variance=bucketRates.length?bucketRates.reduce((a,b)=>a+(b-meanRate)**2,0)/bucketRates.length:0;
 const threshold=Math.max(overallRate+0.1,meanRate+3*Math.sqrt(variance));
 const anomalies=trends.hourly.filter(x=>x.failed>=3&&x.failureRate>=threshold).map(x=>({...x,rule:`at least 3 failed rows and bucket failure rate >= ${(threshold*100).toFixed(1)}% (historical heuristic)`}));
 const clusters=[];
 for(const [key,value] of bankHour)if(value.failed>=3){const [bank,hour]=key.split("|");clusters.push({dimension:"payer_bank",name:bank,bucket:hour,failed:value.failed,rule:"3+ failed transactions in the same bank/hour bucket"});}
 for(const [key,value] of appHour)if(value.failed>=3){const [app,hour]=key.split("|");clusters.push({dimension:"upi_app",name:app,bucket:hour,failed:value.failed,rule:"3+ failed transactions in the same UPI app/hour bucket"});}
 const sourceLabel=dataSource==="sikhonow_historical"?"SikhoNow historical synthetic dataset":dataSource==="razorpay_test"?"Razorpay test-mode events":"PayPulse synthetic demo";
 return {source:dataSource,sourceLabel,historical:dataSource==="sikhonow_historical",dateRange:{from:rows.find(r=>r.txn_time)?.txn_time||null,to:[...rows].reverse().find(r=>r.txn_time)?.txn_time||null,timezone:"Source timestamps are timezone-naive unless explicitly provided by provider."},totals:{...totals,successRate:totals.total?totals.captured/totals.total:0,failureRate:overallRate,pendingRate:totals.total?totals.pending/totals.total:0},amount:{median,average:totals.averageAmount,min:totals.minAmount,max:totals.maxAmount,failedAttemptValue:totals.failedAttemptValue},banks:groupBy(r=>r.payer_bank),apps:groupBy(r=>r.upi_app),failureReasons:reasons,failureTypes, trends, incidents:{heuristic:"Historical bucket signals only; not live monitoring or confirmed provider outages.",threshold:threshold,overallFailureRate:overallRate,clusters,anomalies}};
}
function ingestRazorpayTestEvent({eventId,event,rawDigest}){
 if(typeof eventId!=="string"||eventId.length<1||eventId.length>200)throw Object.assign(new Error("Missing or invalid x-razorpay-event-id."),{status:400});
 if(!event||!["payment.authorized","payment.captured","payment.failed","payment.pending"].includes(event.event))throw Object.assign(new Error("Unsupported Razorpay payment event."),{status:400});
 const payment=event.payload?.payment?.entity;
 if(!payment||typeof payment.id!=="string"||!/^pay_[A-Za-z0-9]+$/.test(payment.id))throw Object.assign(new Error("Payment entity ID is missing or invalid."),{status:400});
 if(payment.currency!=="INR"||!Number.isSafeInteger(payment.amount)||payment.amount<=0)throw Object.assign(new Error("Only positive INR test payment events are accepted."),{status:400});
 const providerCreatedAt=Number(event.created_at);
 if(!Number.isSafeInteger(providerCreatedAt)||providerCreatedAt<=0)throw Object.assign(new Error("Webhook event created_at is invalid."),{status:400});
 const suffix=event.event.slice("payment.".length),statusMap={authorized:"Pending",created:"Pending",pending:"Pending",captured:"Captured",failed:"Failed"};
 const status=statusMap[payment.status]||statusMap[suffix];
 if(!status)throw Object.assign(new Error("Unsupported payment status."),{status:400});
 const failureReason=status==="Failed"?(payment.error_description||payment.error_reason||payment.error_code||null):null;
 const sanitized={event:event.event,payment:{id:payment.id,amount:payment.amount,currency:payment.currency,status:payment.status||suffix,method:payment.method||null,bank:payment.bank||null,error_code:payment.error_code||null,error_description:payment.error_description||null,error_reason:payment.error_reason||null},created_at:providerCreatedAt};
 const insertEvent=db.prepare("INSERT OR IGNORE INTO razorpay_test_events(event_id,event_type,payment_id,provider_created_at,payload_digest,sanitized_payload_json,signature_verified) VALUES(?,?,?,?,?,?,1)");
 const insertPayment=db.prepare(`INSERT INTO transactions(txn_id,source,txn_time,amount,status,failure_reason,method,payer_bank)
 VALUES(?,'razorpay_test',?,?,?,?,?,?) ON CONFLICT(txn_id) DO UPDATE SET txn_time=excluded.txn_time,amount=excluded.amount,status=excluded.status,failure_reason=excluded.failure_reason,method=excluded.method,payer_bank=excluded.payer_bank
 WHERE transactions.source='razorpay_test' AND excluded.txn_time >= transactions.txn_time`);
 return db.transaction(()=>{
  const added=insertEvent.run(eventId,event.event,payment.id,providerCreatedAt,rawDigest,JSON.stringify(sanitized)).changes===1;
  if(!added)return {duplicate:true,eventId,paymentId:payment.id};
  const latest=db.prepare("SELECT max(provider_created_at) AS latest FROM razorpay_test_events WHERE payment_id=?").get(payment.id).latest;
  if(latest===providerCreatedAt){const method=payment.method==="upi"?"UPI":payment.method||"Unknown";insertPayment.run(payment.id,new Date(providerCreatedAt*1000).toISOString(),payment.amount/100,status,failureReason,method,payment.bank||null);}
  return {duplicate:false,eventId,paymentId:payment.id,status};
 })();
}
function recordAudit({source,actor="local-demo-user",action,transactionId=null,details={}}){
 const dataSource=selectedSource(source);
 if(typeof action!=="string"||!action.trim()||action.length>160)throw Object.assign(new Error("Audit action must be 1-160 characters."),{status:400});
 if(transactionId!==null&&!getTransaction(transactionId,dataSource))throw Object.assign(new Error("Audit transaction was not found in selected source."),{status:404});
 if(JSON.stringify(details).length>2000)throw Object.assign(new Error("Audit details are too large."),{status:413});
 const result=db.prepare("INSERT INTO audit_logs(source,actor,action,transaction_id,details_json) VALUES(?,?,?,?,?)").run(dataSource,actor.slice(0,80),action.trim(),transactionId,JSON.stringify(details));
 return {auditId:result.lastInsertRowid,source:dataSource};
}
function getAuditRows({source,limit=50,offset=0}={}){
 const dataSource=selectedSource(source);limit=Math.min(100,Math.max(1,Number.parseInt(limit,10)||50));offset=Math.max(0,Number.parseInt(offset,10)||0);
 const total=db.prepare("SELECT count(*) AS total FROM audit_logs WHERE source=?").get(dataSource).total;
 const rows=db.prepare("SELECT audit_id,source,actor,action,transaction_id,details_json,created_at FROM audit_logs WHERE source=? ORDER BY audit_id DESC LIMIT ? OFFSET ?").all(dataSource,limit,offset);
 return {source:dataSource,total,limit,offset,rows};
}
module.exports={db,databasePath,importResult,selectedSource,getTransactions,getTransaction,getFailedTransactions,availableValues,transactionCount,analytics,ingestRazorpayTestEvent,recordAudit,getAuditRows};
