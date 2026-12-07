import {readFileSync} from "node:fs";
import {summarizeVisitExpiry, VISIT_EXPIRY_SELECT, PILOT_TEAM} from "../src/visit-expiry.js";
if(process.argv[2]==="query"){console.log(VISIT_EXPIRY_SELECT.replace("?", "'"+PILOT_TEAM+"'"));}
else {
 const response=JSON.parse(readFileSync(process.argv[2],"utf8").replace(/^\uFEFF/,""));
 const rows=response[0].results,meta=response[0].meta;
 if(!response[0].success || meta.rows_written!==0 || meta.changed_db!==false)throw Error("Unexpected query result");
 console.log(JSON.stringify({now:new Date().toISOString(),rowsRead:meta.rows_read,rowsWritten:meta.rows_written,changedDb:meta.changed_db,sqlDurationMs:meta.timings?.sql_duration_ms,results:[3,4].map(days=>summarizeVisitExpiry(rows,{teamId:PILOT_TEAM,days}))},null,2));
}
