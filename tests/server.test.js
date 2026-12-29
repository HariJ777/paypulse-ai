"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const server=require("../server");

test("HTTP API serves paginated records, analytics, model evidence and audit writes",async t=>{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base="http://127.0.0.1:"+server.address().port;
 const tx=await fetch(base+"/api/transactions?source=historical&status=Failed&limit=3");
 assert.equal(tx.status,200);const data=await tx.json();assert.equal(data.total,86);assert.equal(data.rows.length,3);
 const analytics=await fetch(base+"/api/analytics?source=historical");assert.equal(analytics.status,200);assert.equal((await analytics.json()).totals.total,3000);
 const model=await fetch(base+"/api/model");assert.equal(model.status,200);assert.equal((await model.json()).selection.selected_model,"Gradient Boosting");
 const audit=await fetch(base+"/api/audit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source:"historical",transactionId:"T000001",action:"HTTP integration review record"})});
 assert.equal(audit.status,201);const read=await fetch(base+"/api/audit?source=historical");assert.equal(read.status,200);assert.ok((await read.json()).rows.some(row=>row.action==="HTTP integration review record"));
 const previousProvider=process.env.AI_PROVIDER,previousOpenAI=process.env.OPENAI_API_KEY;process.env.AI_PROVIDER="openai";delete process.env.OPENAI_API_KEY;
 try{const missingKey=await fetch(base+"/api/investigate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:"Summarize historical failures.",source:"historical"})});assert.equal(missingKey.status,503);assert.match((await missingKey.json()).error,/selected provider/);}
 finally{if(previousProvider===undefined)delete process.env.AI_PROVIDER;else process.env.AI_PROVIDER=previousProvider;if(previousOpenAI===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previousOpenAI;}
});
