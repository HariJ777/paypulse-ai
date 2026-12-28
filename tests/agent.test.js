const test=require("node:test"),assert=require("node:assert/strict");
const {runTool,investigate,tools}=require("../agent");
test("only read-only tools are available",()=>{assert.equal(tools.length,5);assert.ok(runTool("charge_card").error);assert.equal(runTool("summarize_payments").total,90);assert.ok(runTool("detect_incidents").incidents.length>0);});
test("strict demo lookup and recovery guard",()=>{assert.ok(runTool("inspect_payment",{id:"real-payment"}).error);assert.equal(runTool("inspect_payment",{id:"pay_demo_1124"}).payment.code,"BANK_TIMEOUT");assert.match(runTool("get_recovery_policy",{code:"RISK_BLOCK"}).guard,/prohibited/);});
test("model-driven tool call and result replay",async()=>{
 const seen=[];const fake=async body=>{seen.push(JSON.parse(JSON.stringify(body)));return seen.length===1?{steps:[{type:"function_call",name:"summarize_payments",id:"call_1",arguments:{}}]}:{steps:[{type:"model_output",content:[{type:"text",text:"There are 90 synthetic payments."}]}]}};
 const r=await investigate({question:"How many payments?",key:"test",request:fake});
 assert.equal(r.trace.length,1);assert.match(r.answer,/90/);assert.equal(seen[0].store,false);assert.equal(seen[1].input.at(-1).type,"function_result");assert.equal(JSON.parse(seen[1].input.at(-1).result[0].text).total,90);assert.equal(seen[0].generation_config.tool_choice,"any");
});
test("missing keys and ungrounded output fail clearly",async()=>{
 await assert.rejects(investigate({question:"Inspect failures",key:""}),/not configured/);
 await assert.rejects(investigate({question:"Inspect failures",key:"test",request:async()=>({steps:[{type:"model_output",content:[{type:"text",text:"made up"}]}]})}),/did not retrieve/);
});
test("tool loop is bounded",async()=>{
 await assert.rejects(investigate({question:"Inspect failures",key:"test",request:async()=>({steps:[{type:"function_call",name:"summarize_payments",id:"call_x",arguments:{}}]})}),/step limit/);
});
