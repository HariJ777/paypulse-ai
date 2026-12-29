"use strict";
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const {investigate,providerConfig}=require("./agent");
const database=require("./database");
const webhook=require("./webhook");
// Local development .env, never served to clients.
if(fs.existsSync(path.join(__dirname,".env"))){
 for(const line of fs.readFileSync(path.join(__dirname,".env"),"utf8").split(/\r?\n/)){
  const m=line.match(/^\s*(GEMINI_API_KEY|GEMINI_MODEL|OPENAI_API_KEY|OPENAI_MODEL|AI_PROVIDER|PORT|PAYPULSE_DATA_SOURCE|PAYPULSE_DB_PATH|PAYPULSE_CLEAN_CSV|PAYPULSE_PYTHON|RAZORPAY_WEBHOOK_MODE|RAZORPAY_TEST_WEBHOOK_SECRET)\s*=\s*(.*?)\s*$/);
  if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,"$2");
 }
}
const staticFiles={"/":"index.html","/index.html":"index.html","/styles.css":"styles.css","/app.js":"app.js","/engine.js":"engine.js","/model.js":"model.js"};
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};
let active=0, timestamps=[];
function json(res,status,data){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(data));}
async function body(req){let raw="";for await(const chunk of req){raw+=chunk.toString();if(raw.length>4096){const e=new Error("Request too large.");e.status=413;throw e;}}try{return JSON.parse(raw)}catch{const e=new Error("Invalid JSON.");e.status=400;throw e;}}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(req.method==="GET"&&url.pathname==="/api/status"){
  try{return json(res,200,{...providerConfig(),dataSource:database.selectedSource(),webhookTestMode:process.env.RAZORPAY_WEBHOOK_MODE==="test",database:{historicalTransactions:database.transactionCount("sikhonow_historical"),syntheticTransactions:database.transactionCount("synthetic_demo"),testTransactions:database.transactionCount("razorpay_test"),import:{imported:database.importResult.imported,rows:database.importResult.rows||0,available:database.transactionCount("sikhonow_historical")>0}}});}
  catch(e){return json(res,503,{error:e.message});}
 }
 if(req.method==="GET"&&url.pathname==="/api/transaction-options"){
  try{return json(res,200,{source:database.selectedSource(url.searchParams.get("source")||undefined),...database.availableValues(url.searchParams.get("source")||undefined)});}
  catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unable to load filter values."});}
 }
 if(req.method==="GET"&&url.pathname==="/api/analytics"){
  try{return json(res,200,database.analytics(url.searchParams.get("source")||undefined));}
  catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unable to load analytics."});}
 }
 if(req.method==="GET"&&url.pathname==="/api/model"){
  try{const data=JSON.parse(fs.readFileSync(path.join(__dirname,"models","evaluation.json"),"utf8"));data.selection.artifact="models/payment_failure_pipeline.joblib";return json(res,200,data);}
  catch{return json(res,503,{error:"Offline model evaluation is unavailable. Run training/train_failure_model.py first."});}
 }
 if(req.method==="GET"&&url.pathname==="/api/audit"){
  try{return json(res,200,database.getAuditRows({source:url.searchParams.get("source")||undefined,limit:url.searchParams.get("limit")||50,offset:url.searchParams.get("offset")||0}));}
  catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unable to load audit records."});}
 }
 if(req.method==="POST"&&url.pathname==="/api/audit"){
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return json(res,415,{error:"JSON required."});
  if(req.headers.origin&&req.headers.origin!=="http://"+req.headers.host)return json(res,403,{error:"Cross-origin requests are not accepted."});
  try{const data=await body(req);if(!data||typeof data!=="object"||Array.isArray(data))return json(res,400,{error:"JSON object required."});return json(res,201,database.recordAudit({source:data.source,action:data.action,transactionId:data.transactionId||null,details:data.details||{}}));}
  catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unable to record audit action."});}
 }
 if(req.method==="POST"&&url.pathname==="/api/webhooks/razorpay/test"){
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return json(res,415,{error:"JSON required."});
  try{
   const rawBody=await webhook.readRawBody(req);
   const result=webhook.acceptTestEvent({rawBody,signature:req.headers["x-razorpay-signature"],eventId:req.headers["x-razorpay-event-id"],secret:process.env.RAZORPAY_TEST_WEBHOOK_SECRET,mode:process.env.RAZORPAY_WEBHOOK_MODE});
   return json(res,200,{accepted:true,...result});
  }catch(e){return json(res,e.status||500,{error:e.status?e.message:"Webhook processing failed."});}
 }
 if(req.method==="GET"&&url.pathname==="/api/transactions"){
  if(url.search.length>1000)return json(res,414,{error:"Filters are too long."});
  try{return json(res,200,database.getTransactions({source:url.searchParams.get("source")||undefined,status:url.searchParams.get("status")||"",query:url.searchParams.get("q")||"",bank:url.searchParams.get("bank")||"",app:url.searchParams.get("app")||"",limit:url.searchParams.get("limit")||50,offset:url.searchParams.get("offset")||0}));}
  catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unable to query transactions."});}
 }
 if(req.method==="POST"&&url.pathname==="/api/investigate"){
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return json(res,415,{error:"JSON required."});
  // Require same-origin browser requests (curl and local tests may have no Origin).
  if(req.headers.origin&&req.headers.origin!=="http://"+req.headers.host)return json(res,403,{error:"Cross-origin requests are not accepted."});
  const provider=providerConfig();if(!provider.configured)return json(res,503,{error:"Configure the selected provider's server-side API key and restart the server."});
  timestamps=timestamps.filter(t=>Date.now()-t<60000);
  if(active>=1||timestamps.length>=4)return json(res,429,{error:"Local rate limit. Finish the current investigation or wait a minute."});
  timestamps.push(Date.now());active++;
  try{const data=await body(req);if(!data||typeof data!=="object"||Array.isArray(data))return json(res,400,{error:"JSON object required."});
   const out=await investigate({question:data.question,paymentId:data.paymentId,provider:provider.provider,model:provider.model,source:data.source||undefined});return json(res,200,out);
  }catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unexpected investigation error."});}finally{active--;}
 }
 if(req.method==="GET"&&Object.hasOwn(staticFiles,url.pathname)){
  const f=path.join(__dirname,staticFiles[url.pathname]);
  res.writeHead(200,{"Content-Type":mime[path.extname(f)],"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});return fs.createReadStream(f).pipe(res);
 }
 return json(res,404,{error:"Not found."});
});
if(require.main===module){const port=Number(process.env.PORT||8000),provider=providerConfig();server.listen(port,"127.0.0.1",()=>console.log("PayPulse: http://127.0.0.1:"+port+" ("+provider.provider+" "+(provider.configured?"configured":"not configured")+")"));}
module.exports=server;
