import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {snapshot as oldSmall} from './formatting.mjs';
import {fullscreen as oldFull} from './fullscreen.mjs';
import {snapshot as small} from './formatting.mjs';
import {fullscreen as full} from './fullscreen.mjs';
import account,{metrics,hash} from '../public-beta/worker.mjs';
import {checkedDisplay} from './display-text.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./display-fixtures.json',import.meta.url)));
const at='2026-12-05T12:00:00.000Z', now=Date.parse(at);
const clone=x=>JSON.parse(JSON.stringify(x));
function row(f,live=true,history=true){
 return {timezone:'Europe/Berlin',live_at:at,history_at:at,
 live_json:JSON.stringify({...f.raw,...(live?{display:f.display}:{})}),
 history_json:JSON.stringify({...f.history,...(history?{display:f.historyDisplay}:{})})};
}
test('real HACS outputs validated on ingestion, same raw measurements preserved',()=>{
 for(const f of fixtures){
  for(const [raw,display] of [[f.raw,f.display],[f.history,f.historyDisplay]]){
   const before=metrics(raw), after=metrics({...raw,display});
   assert.deepEqual(after.display,display);
   delete after.display;assert.deepEqual(after,before);
  }
 }
});
test('identical small/fullscreen outputs: old, new, mixed, stale, day/month/year rollover and timezones',()=>{
 for(const f of fixtures) for(const [l,h] of [[false,false],[true,false],[false,true],[true,true]])
 for(const tz of ['Europe/Berlin','UTC','America/New_York'])
 for(const offset of [0,180001,22200001,86400000,27*86400000]){
  const actual={...row(f,l,h),timezone:tz}, before={...row(f,false,false),timezone:tz};
  assert.deepEqual(small(actual,now+offset),oldSmall(before,now+offset));
  assert.deepEqual(full(actual,now+offset),oldFull(before,now+offset));
 }
});
test('malformed, unknown, incomplete, oversized, markup and numerically wrong texts fall back',()=>{
 const f=fixtures[1];
 const variants=[null,[],{version:99}, {...f.display,extra:true}, {...f.display,small:{}},
 {...f.display,energy_date:'2026-01-01'}, {...f.display,battery:'<script>'},
 {...f.display,battery:'9'.repeat(5000)}, {...f.display,small:{...f.display.small,solar:'999 W'}}];
 for(const display of variants){
  assert.equal(checkedDisplay(display,f.raw,true),null);
  assert.deepEqual(metrics({...f.raw,display}),metrics(f.raw));
 }
});
test('bad stored text uses legacy fallback; missing fields never become zero',()=>{
 const f=fixtures[0], invalid=clone(f.display);invalid.power.home_w='<img>';
 const r=row({...f,display:invalid});
 assert.deepEqual(small(r,now),oldSmall(row(f,false),now));
 assert.deepEqual(full(r,now),oldFull(row(f,false),now));
 assert.equal(full(row(f),now).live.live0d,'PV —');
 assert.equal(full(row(f),now).live.daily1v,'—');
});
test('invalid raw data and future timestamps still rejected',()=>{
 const f=fixtures[1];
 for(const power_w of [-1,1e8,'2',true]) assert.throws(()=>metrics({...f.raw,power_w,display:f.display}));
 const r={...row(f),live_at:'2027-01-01T00:00:00Z'};
 assert.throws(()=>small(r,now),/invalid_timestamp/);
 assert.throws(()=>full(r,now),/invalid_timestamp/);
});
test('old upload removes previous optional format atomically; one existing write, no new query',async()=>{
 const token='a'.repeat(64), write_hash=await hash(token);
 for(const display of [fixtures[1].display,undefined,{version:99}]){
  const calls=[];let stored;
  const db={prepare(sql){return {bind(...args){calls.push(sql);return {
   async first(){return {id:'house',write_hash,live_at:null};},
   async run(){stored=JSON.parse(args[0]);return {meta:{changes:1}};}
  };}};}};
  const request=new Request('https://relay.example/v1/pv',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({...fixtures[1].raw,...(display?{display}:{})})});
  const result=await account.fetch(request,{DB:db,LIMITER:{limit:async()=>({success:true})}});
  assert.equal(result.status,200);
  assert.equal(calls.length,2);
  assert.equal(calls.filter(s=>s.startsWith('UPDATE')).length,1);
  assert.equal(Object.hasOwn(stored,'display'),display?.version===1);
 }
});
test('missing credentials and revoked household still prevent optional text writes',async()=>{
 for(const authorization of ['', 'Bearer '+'a'.repeat(64)]){
  let writes=0;
  const DB={prepare(){return {bind(){return {async first(){return null;},async run(){writes++;}};}};}};
  const req=new Request('https://relay.example/v1/pv',{method:'POST',headers:{Authorization:authorization},body:JSON.stringify({...fixtures[1].raw,display:fixtures[1].display})});
  assert.equal((await account.fetch(req,{DB,LIMITER:{limit:async()=>({success:true})}})).status,401);assert.equal(writes,0);
 }
});
test('sample age derives only from server timestamp; uploaded status cannot override it',()=>{
 const f=fixtures[1], r=row(f);const content=JSON.parse(r.live_json);
 content.display.stale=false;content.display.sampleTime=now+1e10;r.live_json=JSON.stringify(content);
 const result=small(r,now+180001);
 assert.equal(result.sampleTime,now);assert.equal(result.stale,true);assert.match(result.stamp,/Veraltet/);
});
