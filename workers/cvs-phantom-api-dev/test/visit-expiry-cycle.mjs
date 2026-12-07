import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import worker from "../src/index.js";
import {bangkokCalendarDate} from "../src/visit-expiry.js";
const db=new DatabaseSync(":memory:");
const dir=new URL("../migrations/",import.meta.url);
for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())db.exec(readFileSync(new URL(f,dir),"utf8"));
const DB={prepare(sql){return {sql,args:[],bind(...args){this.args=args;return this},async all(){return {results:db.prepare(sql).all(...this.args)}},async first(){return db.prepare(sql).get(...this.args)},async run(){return {meta:{changes:Number(db.prepare(sql).run(...this.args).changes)}}}}},async batch(stmts){db.exec("BEGIN");try{const r=stmts.map(s=>({meta:{changes:Number(db.prepare(s.sql).run(...s.args).changes)}}));db.exec("COMMIT");return r}catch(e){db.exec("ROLLBACK");throw e}}};
const hash=s=>createHash("sha256").update(s).digest("base64url").slice(0,32);
const date=n=>bangkokCalendarDate(new Date(Date.now()-n*86400000));
const store=(id,age)=>({id,name:"Store "+id,locationRaw:"13.7,100.5",account:"LAWSON",number:id,account_name:"Branch",noted:"do not change",route:"5",visited:true,lastVisitedDate:date(age)});
const teams=[{teamId:"DB_GBKK4",name:"DB_GBKK4",stores:[store("01",5),store("02",3),store("03",2),store("04",0)]},{teamId:"OTHER_FIXTURE",name:"OTHER_FIXTURE",stores:[store("01",7)]}];
const env={DB,SHEET_SYNC_SECRET:"test-only-sheet",BRIDGE_URL:"https://bridge.test",BRIDGE_SECRET:"test-only-bridge",SESSION_SECRET:"test-only-session",ADMIN_ACCESS_CODE:"test-only-admin",ENABLE_ADMIN_MUTATIONS:"1",ALLOWED_TEAMS:"DB_GBKK4,OTHER_FIXTURE",ALLOWED_REPORT_ACCOUNTS:"LAWSON",VISIT_EXPIRY_MODE:"ON",VISIT_EXPIRY_TEAM:"DB_GBKK4",VISIT_EXPIRY_DAYS:"3",VISIT_EXPIRY_BATCH_SIZE:"5"};
let capable=false,actions=[],expiryCount=0;
const original=globalThis.fetch;
globalThis.fetch=async (_url,opts)=>{
 const body=JSON.parse(opts.body);actions.push(body.action);
 if(body.action==="getFreshSheetSnapshot")return new Response(JSON.stringify({complete:true,generatedAt:new Date().toISOString(),...(capable?{visitExpiryBatchVersion:1}:{}),teams,reportConfigSets:[]}),{status:200});
 if(body.action==="expireVisitsBatch"){
  assert.equal(body.params.sheet,"DB_GBKK4");expiryCount++;
  return new Response(JSON.stringify({ok:true,results:body.params.targets.map(t=>{
   const p=teams[0].stores.find(s=>s.id===t.id);
   assert.ok(p);assert.equal(t.baseVersion,hash((p.visited?1:0)+"|"+p.lastVisitedDate));
   p.visited=false;return {id:p.id,status:"applied",visited:false,lastVisitedDate:p.lastVisitedDate,visitVersion:hash("0|"+p.lastVisitedDate)};
  })}),{status:200});
 }
 throw Error("Unexpected bridge action "+body.action);
};
async function cycle(){
 let waiting;await worker.scheduled({scheduledTime:Date.parse("2026-12-10T02:00:00Z")},env,{waitUntil(p){waiting=p}});
 const res=await waiting;assert.equal(res.ok,true,JSON.stringify(res));return res;
}
try{
 const r=await cycle();
 assert.equal(r.visitExpiry.deferred,"BRIDGE_NOT_READY");assert.equal(expiryCount,0);
 capable=true;
 const r2=await cycle();
 assert.equal(r2.visitExpiry.queued,2,JSON.stringify(r2));assert.equal(r2.outbound.processed,2);
 assert.equal(expiryCount,1);assert.equal(r2.pending,0);
 const rows=db.prepare("SELECT * FROM stores ORDER BY team_id,store_id").all();
 assert.deepEqual(rows.map(x=>[x.team_id,x.store_id,x.visited]),[["DB_GBKK4","01",0],["DB_GBKK4","02",0],["DB_GBKK4","03",1],["DB_GBKK4","04",1],["OTHER_FIXTURE","01",1]]);
 assert.ok(rows.every(x=>x.visit_version===x.sheet_visit_version && x.noted==="do not change"&&x.route==="5"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE event_type='visit_expired' AND team_id='DB_GBKK4'").get().n,2);
 const before=JSON.stringify(rows);
 const r3=await cycle();assert.equal(r3.visitExpiry.queued,0);assert.equal(expiryCount,1);
 assert.equal(JSON.stringify(db.prepare("SELECT * FROM stores ORDER BY team_id,store_id").all()),before);
 console.log("visit-expiry-cycle PASS: actual scheduled Worker + SQLite migrations + snapshot capability gate + batch projection + next-hour reconciliation + no unrelated store writes");
}finally{globalThis.fetch=original;db.close();}
