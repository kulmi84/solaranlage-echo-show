import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {skillToken,snapshot} from './formatting.mjs';
import {snapshot as oldSnapshot} from './formatting-before-corrections.test-fixture.mjs';
import {loadDeliveryBackoff,recordDeliveryResults,readyDeliveryTargets} from './delivery-backoff.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./time-fixtures.json',import.meta.url)));
const now=Date.parse('2026-12-05T12:00:00Z');
const row=(f,live=f.timeDisplay)=>({timezone:'Europe/Berlin',live_at:new Date(now).toISOString(),history_at:new Date(now).toISOString(),live_json:JSON.stringify({...f.raw,display:live}),history_json:JSON.stringify({...f.history,display:f.historyTimeDisplay})});

test('one invocation token is shared concurrently, separate invocations and ordinary requests remain separate',async()=>{
 let calls=0;const send=async()=>{calls++;return Response.json({access_token:'synthetic'})};
 const env={__CRON_TOKEN_CACHE:{promise:null}};
 assert.deepEqual(await Promise.all(Array.from({length:7},()=>skillToken({...env},send))),Array(7).fill('synthetic'));assert.equal(calls,1);
 await skillToken({__CRON_TOKEN_CACHE:{promise:null}},send);assert.equal(calls,2);
 await skillToken({},send);await skillToken({},send);assert.equal(calls,4);
 const failed={__CRON_TOKEN_CACHE:{promise:null}};await assert.rejects(skillToken(failed,async()=>{throw Error('offline')}));
 await skillToken(failed,send);assert.equal(calls,5);
});

test('missing optional sensors stay dashes with valid HA v2, legacy Store remains update-only, DEV keeps prior validation',()=>{
 const f=structuredClone(fixtures[1]);f.raw.home_w=null;f.raw.battery_soc=null;
 f.timeDisplay.small.home='—';f.timeDisplay.small.battery='—';f.timeDisplay.power.home_w='—';f.timeDisplay.battery='—';
 const r=row(f),options={requireDisplay:true,requireTime:true};
 const s=snapshot(r,now,options);assert.equal(s.home,'—');assert.equal(s.battery,'—');assert.equal(s.updateMessage,'');
 const legacy=snapshot(row(f,null),now,options);assert.ok(legacy.updateMessage);assert.equal(legacy.home,'');assert.equal(legacy.battery,'');
 assert.throws(()=>snapshot(r,now),/invalid_measurement/);
 for(const bad of [-1,1e8,'1',false]){const data=JSON.parse(r.live_json);data.home_w=bad;assert.throws(()=>snapshot({...r,live_json:JSON.stringify(data)},now,options),/invalid_measurement/);}
});

test('healthy visible outputs remain byte-for-byte identical for old/new/mixed display formats and delayed reads',()=>{
 for(const f of fixtures)for(const d of [f.timeDisplay,f.display,null])for(const offset of [0,60000,180001,86400000]){
  const r=row(f,d);let expected;try{expected=oldSnapshot(r,now+offset,{requireDisplay:true,requireTime:true});}catch{continue;}
  assert.deepEqual(snapshot(r,now+offset,{requireDisplay:true,requireTime:true}),expected);
 }
});

test('real SQLite backoff persists, isolates namespaces, leaves normal targets at one minute and clears on success',async()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('./backoff-schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){const q={bind(...a){q.a=a;return q;},async all(){return {results:db.prepare(sql).all()}},async run(){return {meta:{changes:Number(db.prepare(sql).run(...q.a).changes)}}}};return q;}};
 const env={DB,DATASTORE_NAMESPACE:'live'};env.__CRON_DELIVERY_BACKOFF=await loadDeliveryBackoff(env,now);
 await recordDeliveryResults(env,['bad','healthy'],[{deviceId:'bad',type:'PENDING_REQUEST_COUNT_EXCEEDS_LIMIT'},{deviceId:'healthy',type:'SUCCESS'},{deviceId:'unrelated',type:'PENDING_REQUEST_COUNT_EXCEEDS_LIMIT'}]);
 assert.deepEqual(readyDeliveryTargets(env,['bad','healthy']),['healthy']);assert.deepEqual(readyDeliveryTargets({...env,DATASTORE_NAMESPACE:'other'},['bad']),['bad']);
 assert.equal(db.prepare('SELECT count(*) AS n FROM echo_delivery_backoff').get().n,1);
 const restarted={DB,DATASTORE_NAMESPACE:'live',__CRON_DELIVERY_BACKOFF:await loadDeliveryBackoff(env,now+59999)};assert.deepEqual(readyDeliveryTargets(restarted,['bad']),[]);
 restarted.__CRON_DELIVERY_BACKOFF=await loadDeliveryBackoff(env,now+60000);assert.deepEqual(readyDeliveryTargets(restarted,['bad']),['bad']);
 for(const delay of [120000,240000,480000,900000,900000]){const at=restarted.__CRON_DELIVERY_BACKOFF.now;await recordDeliveryResults(restarted,['bad'],[{deviceId:'bad',type:'PENDING_REQUEST_COUNT_EXCEEDS_LIMIT'}]);assert.equal(db.prepare('SELECT retry_at FROM echo_delivery_backoff').get().retry_at,at+delay);restarted.__CRON_DELIVERY_BACKOFF=await loadDeliveryBackoff(env,at+delay);}
 await recordDeliveryResults(restarted,['bad'],[{deviceId:'bad',type:'SUCCESS'}]);assert.equal(db.prepare('SELECT count(*) AS n FROM echo_delivery_backoff').get().n,0);db.close();
});
