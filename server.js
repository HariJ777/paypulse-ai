"use strict";
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const {investigate,DEFAULT_MODEL}=require("./agent");
// Local development .env, never served to clients.
if(fs.existsSync(path.join(__dirname,".env"))){
 for(const line of fs.readFileSync(path.join(__dirname,".env"),"utf8").split(/\r?\n/)){
  const m=line.match(/^\s*(GEMINI_API_KEY|GEMINI_MODEL|PORT)\s*=\s*(.*?)\s*$/);
  if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,"$2");
 }
}
const staticFiles={"/":"index.html","/index.html":"index.html","/styles.css":"styles.css","/app.js":"app.js","/engine.js":"engine.js","/model.js":"model.js"};
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};
const model=process.env.GEMINI_MODEL||DEFAULT_MODEL;
let active=0, timestamps=[];
function json(res,status,data){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(data));}
async function body(req){let raw="";for await(const chunk of req){raw+=chunk.toString();if(raw.length>4096){const e=new Error("Request too large.");e.status=413;throw e;}}try{return JSON.parse(raw)}catch{const e=new Error("Invalid JSON.");e.status=400;throw e;}}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(req.method==="GET"&&url.pathname==="/api/status")return json(res,200,{configured:!!process.env.GEMINI_API_KEY,model});
 if(req.method==="POST"&&url.pathname==="/api/investigate"){
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return json(res,415,{error:"JSON required."});
  // Require same-origin browser requests (curl and local tests may have no Origin).
  if(req.headers.origin&&req.headers.origin!=="http://"+req.headers.host)return json(res,403,{error:"Cross-origin requests are not accepted."});
  if(!process.env.GEMINI_API_KEY)return json(res,503,{error:"Set GEMINI_API_KEY in .env and restart the server."});
  timestamps=timestamps.filter(t=>Date.now()-t<60000);
  if(active>=1||timestamps.length>=4)return json(res,429,{error:"Local rate limit. Finish the current investigation or wait a minute."});
  timestamps.push(Date.now());active++;
  try{const data=await body(req);if(!data||typeof data!=="object"||Array.isArray(data))return json(res,400,{error:"JSON object required."});
   const out=await investigate({question:data.question,paymentId:data.paymentId,key:process.env.GEMINI_API_KEY,model});return json(res,200,out);
  }catch(e){return json(res,e.status||500,{error:e.status?e.message:"Unexpected investigation error."});}finally{active--;}
 }
 if(req.method==="GET"&&Object.hasOwn(staticFiles,url.pathname)){
  const f=path.join(__dirname,staticFiles[url.pathname]);
  res.writeHead(200,{"Content-Type":mime[path.extname(f)],"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});return fs.createReadStream(f).pipe(res);
 }
 return json(res,404,{error:"Not found."});
});
if(require.main===module){const port=Number(process.env.PORT||8000);server.listen(port,"127.0.0.1",()=>console.log("PayPulse: http://127.0.0.1:"+port+" (Gemini "+(process.env.GEMINI_API_KEY?"configured":"not configured")+")"));}
module.exports=server;
