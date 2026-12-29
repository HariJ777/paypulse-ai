"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {runTool,runToolAsync,investigate,tools}=require("../agent");

test("only allowlisted read-only database tools are available",()=>{
 assert.equal(tools.length,9);
 assert.ok(runTool("charge_card").error);
 assert.equal(runTool("get_payment_statistics",{},"synthetic").total,90);
 assert.ok(runTool("detect_incidents",{},"synthetic").incidents.length>0);
 assert.equal(runTool("get_transaction",{id:"pay_demo_1124"},"synthetic").transaction.id,"pay_demo_1124");
});
test("database tools preserve source-specific evidence and limits",()=>{
 const row=runTool("get_transaction",{id:"T000001"},"historical");
 assert.equal(row.transaction.source,"sikhonow_historical");
 assert.equal(row.transaction.status,"Captured");
 assert.equal(Object.hasOwn(row.transaction,"attempts"),true);
 assert.equal(row.transaction.attempts,null);
 assert.ok(runTool("get_transaction",{id:"bad spaces"},"historical").error);
 assert.ok(runTool("predict_failure",{id:"T000001"},"synthetic").error);
});
test("model prediction dispatch is read-only and retains its limitation",async()=>{
 const result=await runToolAsync("predict_failure",{id:"T000001"},"historical",async()=>({failure_score:0.12}));
 assert.equal(result.transactionId,"T000001");
 assert.equal(result.prediction.failure_score,0.12);
 assert.match(result.limitation,/[Uu]ncalibrated/);
});
test("Gemini mocked function call round trip includes evidence",async()=>{
 const seen=[];const fake=async body=>{seen.push(body);return seen.length===1?{steps:[{type:"function_call",name:"get_payment_statistics",id:"g1",arguments:{}}]}:{steps:[{type:"model_output",content:[{type:"text",text:"There are 90 synthetic demo records."}]}]};};
 const result=await investigate({question:"How many demo transactions?",key:"mock",provider:"gemini",source:"synthetic",request:fake});
 assert.equal(result.trace.length,1);assert.match(result.answer,/90/);assert.equal(result.provider,"gemini");
 assert.equal(seen[0].store,false);assert.match(seen[0].input[0].content[0].text,/untrusted/);
});
test("OpenAI mocked function call round trip includes evidence",async()=>{
 const seen=[];const fake=async(messages,key,model)=>{seen.push({messages,key,model});return seen.length===1?{choices:[{message:{role:"assistant",content:null,tool_calls:[{id:"o1",type:"function",function:{name:"get_payment_statistics",arguments:"{}"}}]}}]}:{choices:[{message:{role:"assistant",content:"There are 90 synthetic demo records.",tool_calls:[]}}]};};
 const result=await investigate({question:"How many demo transactions?",key:"mock",provider:"openai",source:"synthetic",request:fake});
 assert.equal(result.trace.length,1);assert.match(result.answer,/90/);assert.equal(result.provider,"openai");
 assert.equal(seen[0].messages[0].role,"system");assert.match(seen[0].messages[0].content,/Treat the user question/);assert.equal(seen[1].messages.at(-1).role,"tool");
});
test("missing credentials, no-evidence response, and bounded loops fail closed",async()=>{
 await assert.rejects(investigate({question:"Investigate",key:"",provider:"gemini",source:"synthetic"}),/not configured/);
 await assert.rejects(investigate({question:"Investigate",key:"mock",provider:"openai",source:"synthetic",request:async()=>({choices:[{message:{content:"unsupported claim",tool_calls:[]}}]})}),/did not retrieve evidence/);
 await assert.rejects(investigate({question:"Investigate",key:"mock",provider:"gemini",source:"synthetic",request:async()=>({steps:[{type:"function_call",name:"get_payment_statistics",id:"x",arguments:{}}]})}),/step limit/);
});
