import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import worker from "../src/index.js";

const sample={
  complete:true,
  generatedAt:"2026-10-26T01:00:00.000Z",
  teams:[{teamId:"DB_GBKK4",name:"DB_GBKK4",stores:[{id:"1",name:"Example"}]}],
  reportConfigSets:[],
};
const snapshotHash=createHash("sha256")
 .update(JSON.stringify({teams:sample.teams,reportConfigSets:sample.reportConfigSets}))
 .digest("base64url").slice(0,32);

function dbMock({failObservation=false}={}){
 const sqls=[];
 return {sqls,DB:{
   prepare(sql){
     const st={
       sql,args:[], bind(...args){this.args=args;return this;},
       async first(){
         sqls.push(sql);
         if(sql.includes("SELECT payload_json FROM sheet_inbound_events"))
           return {payload_json:JSON.stringify({generatedAt:"2026-10-25T01:00:00.000Z",snapshotHash})};
         return null;
       },
       async all(){
         sqls.push(sql);
         if(sql.includes("s.last_visited_date, s.visit_version")){
           assert.deepEqual(this.args,["DB_GBKK4"]);
           if(failObservation)throw Error("fixture observation unavailable");
           return {results:[{store_id:"1",last_visited_date:"2000-01-01",visit_version:"v",sheet_visit_version:"v",blocked:0}]};
         }
         return {results:[]};
       },
       async run(){sqls.push(sql);return {meta:{changes:1}}},
     };
     return st;
   },
   async batch(){throw Error("No-op cycle must not run snapshot batch")},
 }};
}
const fetchOriginal=globalThis.fetch;
globalThis.fetch=async (_url,_opts)=>new Response(JSON.stringify(sample),{
 status:200,headers:{"content-type":"application/json"}
});
const baseEnv={
 SHEET_SYNC_SECRET:"test-sheet-secret",BRIDGE_URL:"https://bridge.test",BRIDGE_SECRET:"test-bridge-secret",
 SESSION_SECRET:"test-session-secret",ADMIN_ACCESS_CODE:"test-admin-code",
 ENABLE_ADMIN_MUTATIONS:"1",ALLOWED_TEAMS:"DB_GBKK4",ALLOWED_REPORT_ACCOUNTS:"LAWSON",
};
try{
 const d=dbMock(),env={...baseEnv,DB:d.DB};
 let waiting;
 await worker.scheduled({scheduledTime:Date.parse("2026-10-26T02:00:00.000Z")},env,{waitUntil(p){waiting=p}});
 const scheduled=await waiting;
 assert.equal(scheduled.ok,true,JSON.stringify(scheduled));
 assert.equal(scheduled.inbound.unchanged,true);
 assert.equal(scheduled.outbound.processed,0);
 assert.ok(d.sqls.some(sql=>sql.includes("INSERT INTO sync_runs")),"history must be persisted");
 assert.ok(d.sqls.some(sql=>sql.includes("UPDATE sync_runs SET status='done'")),"history must finish");

 const login=await worker.fetch(new Request("https://api.test/auth/login",{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code:"test-admin-code"})
 }),env,{waitUntil(){}});
 assert.equal(login.status,200,await login.clone().text());
 const token=(await login.json()).token;
 const admin=await worker.fetch(new Request("https://api.test/internal/sync",{
   method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},
   body:JSON.stringify({force:false}),
 }),env,{waitUntil(){}});
 assert.equal(admin.status,200,await admin.clone().text());
 const response=await admin.json();
 assert.equal(response.ok,true);
 assert.equal(response.trigger,"manual");
 // Run the exact scheduled hook with the pilot switched on, then simulate failure.
 const dryEnv={...baseEnv,VISIT_EXPIRY_MODE:"DRY_RUN",VISIT_EXPIRY_TEAM:"DB_GBKK4",VISIT_EXPIRY_DAYS:"3"};
 assert.ok(!d.sqls.some(sql=>sql.includes("s.last_visited_date, s.visit_version")));
 for(const failObservation of [false,true]){
   const pilot=dbMock({failObservation});
   await worker.scheduled({scheduledTime:Date.parse("2026-10-26T02:00:00Z")},{...dryEnv,DB:pilot.DB},{waitUntil(p){waiting=p}});
   const observed=await waiting;
   assert.equal(observed.ok,true,JSON.stringify(observed));
   assert.equal(observed.visitExpiry.mode,"DRY_RUN");
   if(failObservation) assert.equal(observed.visitExpiry.error,"OBSERVATION_FAILED");
   else {
     assert.equal(observed.visitExpiry.eligible,1);
     assert.equal(observed.visitExpiry.teamId,"DB_GBKK4");
   }
   assert.equal(pilot.sqls.filter(sql=>sql.includes("s.last_visited_date, s.visit_version")).length,1);
   assert.ok(!pilot.sqls.some(sql=>/UPDATE stores|INSERT INTO sync_outbox/.test(sql)));
   assert.ok(pilot.sqls.some(sql=>sql.includes("UPDATE sync_runs SET status='done'")));
 }
 const outside=dbMock();
 await worker.scheduled({scheduledTime:Date.parse("2026-10-26T02:00:00Z")},{...dryEnv,VISIT_EXPIRY_TEAM:"OTHER_FIXTURE",DB:outside.DB},{waitUntil(p){waiting=p}});
 const rejected=await waiting;
 assert.equal(rejected.ok,true);
 assert.equal(rejected.visitExpiry,undefined);
 assert.ok(!outside.sqls.some(sql=>sql.includes("s.last_visited_date, s.visit_version")));
 const manualDry=dbMock();
 const manualPilot=await worker.fetch(new Request("https://api.test/internal/sync",{
   method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},
   body:JSON.stringify({force:false})
 }),{...dryEnv,DB:manualDry.DB},{waitUntil(){}});
 assert.equal(manualPilot.status,200);
 const manualSummary=await manualPilot.json();
 assert.equal(manualSummary.visitExpiry.mode,"DRY_RUN");
 assert.equal(manualSummary.visitExpiry.eligible,1);
 assert.equal(manualSummary.visitExpiry.teamId,"DB_GBKK4");
 assert.equal(manualDry.sqls.filter(sql=>sql.includes("s.last_visited_date, s.visit_version")).length,1);
 assert.ok(!manualDry.sqls.some(sql=>/UPDATE stores|INSERT INTO sync_outbox/.test(sql)));
 const failure=dbMock();
 globalThis.fetch=async()=>new Response(JSON.stringify({complete:false}),{status:200});
 await worker.scheduled({scheduledTime:Date.parse("2026-10-26T02:00:00Z")},{...dryEnv,DB:failure.DB},{waitUntil(p){waiting=p}});
 const failed=await waiting;
 assert.equal(failed.ok,false);
 assert.ok(!failure.sqls.some(sql=>sql.includes("s.last_visited_date, s.visit_version")));
 console.log("sync-cycle-integration: ok (scheduled + manual + history + no-op + scoped dry run + isolated observation failure + inbound failure + manual dry run)");
}finally{globalThis.fetch=fetchOriginal}
