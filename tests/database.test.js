"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const database=require("../database");

test("historical SQLite query supports status filters and bounded pagination",()=>{
 const page=database.getTransactions({source:"historical",status:"Failed",limit:7,offset:0});
 assert.equal(page.source,"sikhonow_historical");assert.equal(page.total,86);assert.equal(page.rows.length,7);
 assert.ok(page.rows.every(row=>row.status==="Failed"));
 assert.throws(()=>database.getTransactions({source:"historical",status:"FAILED"}),/Invalid status/);
 assert.throws(()=>database.getTransactions({source:"invalid"}),/Source must/);
});
test("source data remains separated and analytics totals reconcile",()=>{
 const history=database.analytics("historical"),demo=database.analytics("synthetic");
 assert.equal(history.totals.total,3000);assert.equal(history.totals.failed,86);assert.equal(history.totals.captured+history.totals.failed+history.totals.pending,history.totals.total);
 assert.equal(demo.totals.total,90);assert.notEqual(history.source,demo.source);
});
test("source-specific audit persistence rejects unknown transactions",()=>{
 assert.throws(()=>database.recordAudit({source:"historical",action:"review",transactionId:"not-real"}),/not found/);
 const stored=database.recordAudit({source:"historical",action:"automated test audit record",transactionId:"T000001",details:{test:true}});
 assert.ok(stored.auditId>0);assert.equal(database.getAuditRows({source:"historical"}).rows[0].action,"automated test audit record");
});
