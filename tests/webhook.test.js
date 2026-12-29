"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {verifySignature,acceptTestEvent}=require("../webhook");
const {getTransaction}=require("../database");

const secret="local-test-webhook-secret";
const eventId=()=>"evt_"+crypto.randomUUID().replaceAll("-","");
function payload(paymentId,createdAt=1800000000){
 return Buffer.from(JSON.stringify({entity:"event",event:"payment.failed",created_at:createdAt,payload:{payment:{entity:{id:paymentId,amount:25000,currency:"INR",status:"failed",method:"upi",bank:"Test Bank",error_code:"BAD_REQUEST_ERROR",error_description:"Test-mode payment failed"}}}}));
}
function signature(raw){return crypto.createHmac("sha256",secret).update(raw).digest("hex");}

test("signature verification uses raw bytes and rejects mismatches",()=>{
 const raw=payload("pay_"+crypto.randomUUID().replaceAll("-",""));
 assert.equal(verifySignature(raw,signature(raw),secret),true);
 assert.equal(verifySignature(Buffer.from(raw.toString()+" "),signature(raw),secret),false);
 assert.equal(verifySignature(raw,"bad",secret),false);
});
test("test webhook ingest is signature-gated and idempotent",()=>{
 const paymentId="pay_"+crypto.randomUUID().replaceAll("-","");
 const raw=payload(paymentId),id=eventId(),sig=signature(raw);
 assert.throws(()=>acceptTestEvent({rawBody:raw,signature:sig,eventId:id,secret,mode:"live"}),/test/);
 assert.throws(()=>acceptTestEvent({rawBody:raw,signature:"0".repeat(64),eventId:id,secret,mode:"test"}),/Invalid Razorpay webhook signature/);
 const accepted=acceptTestEvent({rawBody:raw,signature:sig,eventId:id,secret,mode:"test"});
 assert.equal(accepted.duplicate,false);
 assert.equal(accepted.status,"Failed");
 const duplicate=acceptTestEvent({rawBody:raw,signature:sig,eventId:id,secret,mode:"test"});
 assert.equal(duplicate.duplicate,true);
 const row=getTransaction(paymentId,"razorpay_test");
 assert.equal(row.status,"Failed");
 assert.equal(row.source,"razorpay_test");
 assert.equal(row.amount,250);
});
