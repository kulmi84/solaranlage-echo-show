import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkedDisplay} from './display-text.mjs';
import {checkedDisplay as accountDisplay} from '../public-beta/display-text.mjs';
import {snapshot} from './formatting.mjs';
import {fullscreen} from './fullscreen.mjs';
import {UPDATE_MESSAGE} from './display-policy.mjs';
import {metrics} from '../public-beta/worker.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./time-fixtures.json',import.meta.url)));
const now=Date.parse('2026-12-05T12:00:00Z');
const options={requireDisplay:true,requireTime:true};
const row=(f,timed=true)=>({timezone:'Europe/Berlin',live_at:new Date(now).toISOString(),history_at:new Date(now).toISOString(),live_json:JSON.stringify({...f.raw,display:timed?f.timeDisplay:f.display}),history_json:JSON.stringify({...f.history,display:timed?f.historyTimeDisplay:f.historyDisplay})});

test('real HA v2 live/history texts survive account ingestion and exact Store rendering',()=>{
 for(const f of fixtures){
  for(const [raw,display] of [[f.raw,f.timeDisplay],[f.history,f.historyTimeDisplay]]){
   assert.deepEqual(checkedDisplay(display,raw,true),display);
   assert.deepEqual(accountDisplay(display,raw,true),display);
   assert.deepEqual(metrics({...raw,display}).display,display);
  }
  const r=row(f),s=snapshot(r,now,options),full=fullscreen(r,now,options);
  assert.equal(s.stamp,f.timeDisplay.time.small);assert.equal(s.updateMessage,'');
  assert.equal(s.solar,f.display.small.solar);assert.equal(s.sampleTime,now);
  assert.equal(full.live.status,f.timeDisplay.time.status);
  assert.equal(full.history.historyStatus,f.historyTimeDisplay.time.status);
  assert.equal(full.history.monthLabel,f.timeDisplay.time.monthLabel);
 }
});
test('old and absent time texts show only HACS notice without numeric fallback',()=>{
 for(const f of fixtures){const r=row(f,false);const s=snapshot(r,now,options),full=fullscreen(r,now,options);
  assert.equal(s.updateMessage,UPDATE_MESSAGE);assert.equal(s.solar,'');assert.equal(s.home,'');assert.equal(s.battery,'');assert.equal(s.stamp,'');
  assert.equal(full.live.notice,UPDATE_MESSAGE);assert.equal(full.live.live0v,'');assert.equal(full.live.live1v,'');
 }
});
test('old source dates stay visible unchanged; no automatic stale warning is produced',()=>{
 for(const f of fixtures){const r=row(f);for(const delta of [180001,22200001,86400000,40*86400000]){
  const s=snapshot(r,now+delta,options),full=fullscreen(r,now+delta,options);
  assert.equal(s.stamp,f.timeDisplay.time.small);assert.equal(s.stale,false);
  assert.equal(full.live.status,f.timeDisplay.time.status);assert.equal(full.live.stale,false);
  assert.equal(full.history.historyStatus,f.historyTimeDisplay.time.status);
  assert.doesNotMatch(JSON.stringify({s,full}),/VERALTET|Veraltet/);
  assert.equal(s.sampleTime,now);assert.equal(full.sampleTime,now);
 }}
});
test('malformed time strings reject v2; legacy v1 remains accepted without new flag',()=>{
 const f=fixtures[1];for(const time of [null,{}, {...f.timeDisplay.time,status:'<script>'},{...f.timeDisplay.time,at:'tomorrow'},{...f.timeDisplay.time,extra:'x'}]){
  assert.equal(checkedDisplay({...f.timeDisplay,time},f.raw,true),null);
 }
 assert.deepEqual(checkedDisplay(f.display,f.raw,true),f.display);
 assert.throws(()=>snapshot({...row(f),live_at:'2027-01-01T00:00:00Z'},now,options),/invalid_timestamp/);
});
