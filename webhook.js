"use strict";
const crypto=require("node:crypto");
const database=require("./database");

function verifySignature(rawBody,signature,secret){
 if(!Buffer.isBuffer(rawBody)||typeof signature!=="string"||typeof secret!=="string"||!secret)return false;
 if(!/^[a-f0-9]{64}$/i.test(signature))return false;
 const expected=crypto.createHmac("sha256",secret).update(rawBody).digest();
 const received=Buffer.from(signature,"hex");
 return received.length===expected.length&&crypto.timingSafeEqual(expected,received);
}
async function readRawBody(req,maxBytes=1024*1024){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>maxBytes)throw Object.assign(new Error("Webhook body is too large."),{status:413});chunks.push(chunk);}
 return Buffer.concat(chunks,size);
}
function acceptTestEvent({rawBody,signature,eventId,secret,mode}){
 if(mode!=="test")throw Object.assign(new Error("Razorpay webhook endpoint is disabled unless RAZORPAY_WEBHOOK_MODE=test."),{status:503});
 if(!secret)throw Object.assign(new Error("Razorpay test webhook secret is not configured."),{status:503});
 if(!verifySignature(rawBody,signature,secret))throw Object.assign(new Error("Invalid Razorpay webhook signature."),{status:401});
 let event;try{event=JSON.parse(rawBody.toString("utf8"));}catch{throw Object.assign(new Error("Webhook payload is not valid JSON."),{status:400});}
 if(event.entity!=="event")throw Object.assign(new Error("Unexpected webhook envelope."),{status:400});
 const digest=crypto.createHash("sha256").update(rawBody).digest("hex");
 return database.ingestRazorpayTestEvent({eventId,event,rawDigest:digest});
}
module.exports={verifySignature,readRawBody,acceptTestEvent};
