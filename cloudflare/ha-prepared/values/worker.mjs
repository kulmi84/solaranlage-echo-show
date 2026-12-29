import {preparedReading} from "../prepared-display.mjs";
import { hostingEnabled, hostingGrant, hostingReviewer, hostingStatus, requireHosting } from '../hosting.mjs';
import { demoValues } from '../account/reviewer.mjs';
import {loadDeliveryBackoff,readyDeliveryTargets,recordDeliveryResults} from './delivery-backoff.mjs';
// Prepared migration candidate. No automatic deployment or household backfill.
import {selfHostedReading} from './reader.mjs';
import {retryScope,retryClient,observeRetry,failedRetry,verifiedRetry,queueRetryResume,retryAuthority,flushRetrySignals} from './retry_pause.mjs';
import {snapshot, skillToken} from './formatting.mjs';
import {fullscreen} from './fullscreen.mjs';
import {storeDisplayRequired} from './display-policy.mjs';
import {issueFullscreen,resumeFullscreen} from './fullscreen_session.mjs';
import {deliveryEnabled,saveFullscreenDelivery,deliverySnapshot,publishFullscreenDelivery} from './fullscreen_delivery.mjs';
import {connectionClient,observeConnection,connectionState,connectionReply,setConnectionState,removeConnections,linkedConnectionRow,flushConnectionSignals} from './account_connection.mjs';
function valueSnapshot(row, now, env) {
  const options = {requireDisplay:storeDisplayRequired(env), requirePrepared:env.STORE_HA_PACKETS_REQUIRED==='true', requireTime:storeDisplayRequired(env) && env.STORE_HA_TIME_TEXT_REQUIRED==='true'};
  if(env.__CRON_DIAG)env.__CRON_DIAG.renderCalls++;
  const result = snapshot(row, now, options);
  if (env.FULLSCREEN_DATASTORE_ENABLED === 'true' && ((env.STAGE === 'development'
      && ['Solaranlage1811','SolaranlageDEV2311'].includes(env.WIDGET_PACKAGE_ID)) || (env.FULLSCREEN_STORE_ENABLED === 'true'
      && ['development','live'].includes(env.STAGE) && env.WIDGET_PACKAGE_ID === 'SolarAccountImageBuild1211'
      && env.DATASTORE_NAMESPACE === 'SolarAccountImagesV3'))) {
    try { result.fullscreen = fullscreen(row, now, options); } catch { /* Retain last valid fullscreen. */ }
  }
  return result;
}
export function storeFullscreenPublishProfile(env) {
  if (env.FULLSCREEN_DATASTORE_ENABLED !== 'true' || env.FULLSCREEN_STORE_ENABLED !== 'true'
      || env.LIVE_PACKAGE_ID !== 'SolarAccountImageBuild1211' || env.LIVE_DATASTORE_NAMESPACE !== 'SolarAccountImagesV3') return null;
  return {...env, STAGE:'live', WIDGET_PACKAGE_ID:env.LIVE_PACKAGE_ID, DATASTORE_NAMESPACE:env.LIVE_DATASTORE_NAMESPACE,
    DATASTORE_KEY:'snapshot', PUBLISH_MODE:'scheduled'};
}
export function fullscreenPublishProfile(env) {
  if (env.FULLSCREEN_DATASTORE_ENABLED !== 'true' || env.STAGE !== 'development'
      || env.TEST_PACKAGE_ID !== 'Solaranlage1811' || env.TEST_DATASTORE_NAMESPACE !== 'Solaranlage1811') return null;
  return {...env, WIDGET_PACKAGE_ID: env.TEST_PACKAGE_ID, DATASTORE_NAMESPACE: env.TEST_DATASTORE_NAMESPACE,
    DATASTORE_KEY: 'snapshot', PUBLISH_MODE: 'scheduled'};
}

const utf8 = value => new TextEncoder().encode(value);
export const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8(value))),b=>b.toString(16).padStart(2,'0')).join('');
const reply = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail = (status,code) => {throw Object.assign(Error(code),{status,code});};
async function internal(request,env) {
  if (typeof env.REGISTRATION_SECRET!=='string' || env.REGISTRATION_SECRET.length<32) fail(503,'not_configured');
  const actual=await digest(request.headers.get('X-Solar-Registration')||'');
  const expected=await digest(env.REGISTRATION_SECRET);
  let diff=0; for(let i=0;i<actual.length;i++) diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
  if(diff) fail(401,'unauthorized');
}
async function body(request) {
  const reader=request.body?.getReader(); if(!reader) fail(400,'invalid_body');
  let size=0;const chunks=[];
  while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;
    if(size>8192){await reader.cancel();fail(413,'too_large');}chunks.push(part.value);}
  const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{fail(400,'invalid_body');}
}
function scope(data,env,now,maxAgeMs=300000) {
  if(!['live','development'].includes(env.STAGE) || !env.WIDGET_PACKAGE_ID || (typeof env.SUBJECT_HASH_KEY!=='string' || env.SUBJECT_HASH_KEY.length<32)) fail(503,'not_configured');
  if(data.stage!==env.STAGE || data.packageId!==env.WIDGET_PACKAGE_ID) fail(403,'wrong_scope');
  if(typeof data.userId!=='string'||!/^amzn1\.ask\.account\.[A-Za-z0-9_.-]{1,400}$/.test(data.userId))fail(400,'invalid_user');
  const occurred=Date.parse(data.occurredAt);
  if(!Number.isFinite(occurred)||occurred>now+60000||occurred<now-maxAgeMs)fail(400,'invalid_event_time');
  return occurred;
}
async function subject(user,env) {
  const key=await crypto.subtle.importKey('raw',utf8(env.SUBJECT_HASH_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,utf8(user))),b=>b.toString(16).padStart(2,'0')).join('');
}
function device(data,requireInstance=true) {
  if(typeof data.deviceId!=='string'||!/^amzn1\.ask\.device\.[A-Za-z0-9_.-]{1,500}$/.test(data.deviceId))fail(400,'invalid_device');
  if(requireInstance && (typeof data.instanceId!=='string'||!data.instanceId||data.instanceId.length>500))fail(400,'instance_required');
}
export async function linked(request,env,now) {
  const auth=request.headers.get('Authorization')||'';
  if(!/^Bearer [a-f0-9]{64}$/.test(auth))fail(401,'unauthorized');
  const planColumn=hostingEnabled(env)?',(SELECT generation FROM hosting_grants WHERE tenant=h.id) AS hosting_generation':'';
  const row=await env.DB.prepare('SELECT h.*'+planColumn+' FROM households h JOIN access_tokens a ON h.id=a.tenant WHERE a.hash=? AND a.expires>? AND h.disabled=0')
    .bind(await digest(auth.slice(7)),Math.floor(now/1000)).first();
  if(!row)fail(401,'unauthorized');
  return row;
}
async function hostingRequest(request,env,now){
  await internal(request,env);
  if(!hostingEnabled(env))fail(404,'not_found');
  const data=await body(request);
  scope(data,env,now);
  const row=await linked(request,env,now);
  return reply(await hostingStatus(env,{tenant:row.id,subject:await subject(data.userId,env),
    generation:row.hosting_generation,origin:data.amazonOrigin,token:data.amazonToken,now,passive:data.passive===true,operation:data.operation,locale:data.locale}));
}
async function hostingReading(row,env,now,who,options){
  const tenant=row.id??row.household;
  const plan=await requireHosting(env,tenant,now,who,row.hosting_generation);
  if (hostingReviewer(tenant,env,now)) {
    const data=demoValues(now), stamp=new Date(now).toISOString();
    return {...row,live_json:JSON.stringify(data.live),history_json:JSON.stringify(data.history),live_at:stamp,history_at:stamp};
  }
  return plan==='hosted'?row:selfHostedReading(row,env,now,options);
}
async function recheckHosted(row,data,env,now,who){
  if(!row?.hosting_generation||!data.hostingCheck)return;
  try{
    await hostingStatus(env,{tenant:row.id,subject:who,generation:row.hosting_generation,
      origin:data.hostingCheck.origin,token:data.hostingCheck.token,locale:data.hostingCheck.locale,now,passive:true});
  }catch{
    // An Amazon outage cannot withdraw previously verified access.
  }
}
async function registerUnlocked(request,env,now=Date.now(),send,verifiedLinkRow=null,verifiedFullscreen=false) {
  await internal(request,env);const data=await body(request),occurred=scope(data,env,now);device(data);
  let row=verifiedLinkRow || await linked(request,env,now);
  const who=await subject(data.userId,env),generation=await digest(row.write_hash);
  const previous=env.PUBLISH_MODE==='inline'?await env.DB.prepare('SELECT subject_hash,household,generation FROM echo_value_devices WHERE stage=? AND device_id=?').bind(env.STAGE,data.deviceId).first():null;
  const revoked=await env.DB.prepare('SELECT revoked_at FROM echo_value_revocations WHERE stage=? AND subject_hash=?').bind(env.STAGE,who).first();
  if(revoked && occurred<=revoked.revoked_at)fail(409,'stale_event');
  let observation;
  if(connectionClient(data,env)){
    observation=await observeConnection(env.DB,env,data,who,occurred,digest);
    if(!observation.active)fail(409,'stale_event');
    if(retryClient(data,env))await observeRetry(env.DB,env,who,data);
    const known=await connectionState(env.DB,env,who);
    if(known && occurred<known.occurred_at)fail(409,'stale_event');
  }
  if(verifiedLinkRow && await hostingGrant(env,row.id))fail(401,'linked_access_required');
  await recheckHosted(row,data,env,now,who);
  row=await hostingReading(row,env,now,who);
  let initial;try{initial={...valueSnapshot(row,now,env),binding:await digest(JSON.stringify([env.STAGE,who,row.id,generation]))};}catch{}
  const changed=previous&&(previous.subject_hash!==who||previous.household!==row.id||previous.generation!==generation);
  // If the new household has no reading, clear before committing its ownership.
  // A failed clear therefore remains retryable as a household change.
  if(changed&&!initial&&env.PUBLISH_MODE==='inline'&&env.PUBLISH_ENABLED==='true')
    await deliver(env,[data.deviceId],[emptySnapshot()],send);
  const results=await env.DB.batch([
    env.DB.prepare('INSERT INTO echo_value_devices(stage,device_id,subject_hash,household,generation,active,updated_at) SELECT ?,?,?,?,?,1,? WHERE NOT EXISTS(SELECT 1 FROM echo_value_revocations WHERE stage=? AND subject_hash=? AND revoked_at>=?) ON CONFLICT(stage,device_id) DO UPDATE SET subject_hash=excluded.subject_hash,household=excluded.household,generation=excluded.generation,active=1,updated_at=excluded.updated_at WHERE excluded.updated_at>=echo_value_devices.updated_at').bind(env.STAGE,data.deviceId,who,row.id,generation,occurred,env.STAGE,who,occurred),
    env.DB.prepare('DELETE FROM echo_value_usages WHERE stage=? AND device_id=? AND subject_hash<>? AND EXISTS(SELECT 1 FROM echo_value_devices d WHERE d.stage=? AND d.device_id=? AND d.subject_hash=? AND d.updated_at=?)').bind(env.STAGE,data.deviceId,who,env.STAGE,data.deviceId,who,occurred),
    env.DB.prepare('INSERT INTO echo_value_usages(stage,device_id,instance_id,package_id,subject_hash,active,updated_at) SELECT ?,?,?,?,?,1,? WHERE EXISTS(SELECT 1 FROM echo_value_devices WHERE stage=? AND device_id=? AND subject_hash=? AND updated_at=?) ON CONFLICT(stage,device_id,instance_id) DO UPDATE SET package_id=excluded.package_id,subject_hash=excluded.subject_hash,active=1,updated_at=excluded.updated_at WHERE excluded.updated_at>echo_value_usages.updated_at OR (excluded.updated_at=echo_value_usages.updated_at AND echo_value_usages.active=1)').bind(env.STAGE,data.deviceId,data.instanceId,data.packageId,who,occurred,env.STAGE,data.deviceId,who,occurred)
  ]);
  if(!results[0].meta.changes||!results[2].meta.changes)fail(409,'stale_event');

  let connection;
  if(connectionClient(data,env)){
    const previousState=await connectionState(env.DB,env,who);
    if((!verifiedLinkRow || verifiedFullscreen) && (previousState?.status!=='linked' || previousState.household!==row.id || previousState.generation!==generation))await setConnectionState(env.DB,env,who,'linked',occurred,{id:row.id,generation},'token');
    connection=connectionReply(observation,await connectionState(env.DB,env,who));
    if(retryClient(data,env))connection=await verifiedRetry(env.DB,env,who,data,connection);
  }
  let delivery;
  if(env.PUBLISH_MODE==='inline'&&env.PUBLISH_ENABLED==='true'){
    const contents=[...(changed&&initial?[emptySnapshot()]:[]),...(initial?[initial]:[])];
    if(contents.length)delivery=await deliver(env,[data.deviceId],contents,send);
  }
  if(data.resumeWidgetRetries===true && initial && retryScope(env))await wakeRetryWidgets(env,who,data.deviceId,occurred,{stage:env.STAGE,packageId:env.WIDGET_PACKAGE_ID,instanceId:data.instanceId,household:row.id,generation},now,send);
  const fullscreenAuth=data.fullscreenStart===true && env.STAGE==='live' && env.WIDGET_PACKAGE_ID==='SolarAccountImageBuild1211' && !verifiedLinkRow
    ? {...await fullscreenStart(row,data,env,now,who),pv:reading(row,now)} : {};
  return reply({...fullscreenAuth,registered:true,binding:await digest(JSON.stringify([env.STAGE,who,row.id,generation])),...(initial?{snapshot:initial}:{}),...(delivery?{delivery}:{}),...(connection?{connection}:{})});
}
async function refreshRegisteredUnlocked(request,env,now,send) {
  await internal(request,env);
  const dev1811=env.STAGE==='development'&&['Solaranlage1811','SolaranlageDEV2311'].includes(env.WIDGET_PACKAGE_ID)&&env.WIDGET_PACKAGE_ID===env.TEST_PACKAGE_ID;
  if(!dev1811&&(env.STAGE!=='live'||env.WIDGET_PACKAGE_ID!==env.LIVE_PACKAGE_ID))fail(403,'wrong_scope');
  if(env.PUBLISH_ENABLED!=='true')fail(503,'publishing_disabled');
  const retryRequest=request.clone();
  const data=await body(request),occurred=scope(data,env,now);device(data);
  const who=await subject(data.userId,env);
  let connection;
  if(connectionClient(data,env)){
    const observation=await observeConnection(env.DB,env,data,who,occurred,digest);
    if(!observation.active)fail(409,'stale_event');
    if(retryClient(data,env))await observeRetry(env.DB,env,who,data);
    const state=await connectionState(env.DB,env,who);
    if(state && occurred<state.occurred_at)fail(409,'stale_event');
    connection=connectionReply(observation,state);
    if(state?.status==='unlinked')return reply({registered:false,connection});
  }
  // The legacy read cannot create, reactivate, move or extend a registration. Its
  // authority is the exact prior OAuth-verified account/device/package usage.
  // DEV's restored account association is valid until explicit unlink/removal
  // or household credential rotation. An unrelated OAuth access-token expiry
  // must not silently revoke the authenticated Echo's existing association.
  // Live requires a current OAuth grant, including a still-valid refresh grant.
  // Expiry of only the short-lived access token is not an unlink.
  const grant=dev1811?'':' AND (EXISTS(SELECT 1 FROM access_tokens a WHERE a.tenant=h.id AND a.expires>?) OR EXISTS(SELECT 1 FROM refresh_tokens a WHERE a.tenant=h.id AND a.expires>?))';
  const params=[env.STAGE,data.deviceId,who,data.instanceId,env.WIDGET_PACKAGE_ID,occurred];
  if(!dev1811)params.push(Math.floor(now/1000),Math.floor(now/1000));
  const hostingColumn=hostingEnabled(env)?',(SELECT generation FROM hosting_grants WHERE tenant=h.id) AS hosting_generation':'';
  const row=await env.DB.prepare('SELECT h.*,d.generation AS registered_generation'+hostingColumn+' FROM echo_value_devices d JOIN echo_value_usages u ON u.stage=d.stage AND u.device_id=d.device_id AND u.subject_hash=d.subject_hash JOIN households h ON h.id=d.household WHERE d.stage=? AND d.device_id=? AND d.subject_hash=? AND d.active=1 AND u.instance_id=? AND u.package_id=? AND u.active=1 AND h.disabled=0 AND NOT EXISTS(SELECT 1 FROM echo_value_revocations r WHERE r.stage=d.stage AND r.subject_hash=d.subject_hash AND (r.revoked_at>=d.updated_at OR r.revoked_at>=?))'+grant).bind(...params).first();
  if(!row){
    // Opt-in exception: a fresh verified account-link event plus this fresh
    // exact widget event can establish a NEW registration. Old bindings alone
    // remain insufficient; removal/revocation/history are never erased.
    if(connection){
      const authorized=await linkedConnectionRow(env.DB,env,who,occurred,digest,now);
      if(authorized)return registerUnlocked(retryRequest,env,now,send,authorized);
      if(retryClient(data,env)){
        const fromFullscreen=await retryAuthority(env.DB,env,who,data,occurred,digest,now);
        if(fromFullscreen)return registerUnlocked(retryRequest,env,now,send,fromFullscreen,true);
        connection=await failedRetry(env.DB,env,who,data,occurred,connection);
        return reply({registered:false,connection});
      }
    }
    fail(401,'verified_registration_required');
  }
  const generation=await digest(row.write_hash);
  if(generation!==row.registered_generation)fail(401,'registration_generation_changed');
  await recheckHosted(row,data,env,now,who);
  const measurement=await hostingReading(row,env,now,who);
  let current;try{current=valueSnapshot(measurement,now,env);}catch{fail(503,'snapshot_unavailable');}
  const binding=await digest(JSON.stringify([env.STAGE,who,row.id,generation]));
  if(retryClient(data,env))connection=await verifiedRetry(env.DB,env,who,data,connection);
  // Preserve the original DEV registration delivery path after OAuth expiry.
  // The same scoped reading supplies both the response and one atomic object.
  // Live uses the same atomic delivery after its existing authorization checks.
  // No additional household or image request; inactive bindings stay rejected.
  const delivery=env.PUBLISH_MODE==='inline'
    ?await deliver(env,[data.deviceId],[{...current,binding}],send):null;
  console.log(JSON.stringify({event:'registered_refresh',result:'reply_ready',trigger:['mount','reveal','minute'].includes(data.trigger)?data.trigger:'other',sampleAgeSeconds:Math.round((now-current.sampleTime)/1000)}));
  if(delivery)console.log(JSON.stringify({event:dev1811?'dev_refresh_delivery':'live_refresh_delivery',accepted:delivery.accepted,failed:delivery.failed,trigger:['mount','reveal','minute'].includes(data.trigger)?data.trigger:'other'}));
  const storePresentation = env.__STORE_DISPLAY_PRESENTATION === true
    ? {...snapshot(measurement,now,{requireDisplay:true,requirePrepared:env.STORE_HA_PACKETS_REQUIRED==='true',requireTime:env.STORE_HA_TIME_TEXT_REQUIRED==='true'}),fullscreen:fullscreen(measurement,now,{requireDisplay:true,requirePrepared:env.STORE_HA_PACKETS_REQUIRED==='true',requireTime:env.STORE_HA_TIME_TEXT_REQUIRED==='true'}),binding} : null;
  return reply({registered:true,refreshed:true,binding,snapshot:{...current,binding},pv:reading(measurement,now),...(storePresentation?{storePresentation}:{}),...(delivery?{delivery}:{}),...(connection?{connection}:{})});
}
async function removeUnlocked(request,env,now=Date.now()) {
  await internal(request,env);const data=await body(request),occurred=scope(data,env,now);device(data,data.removeAll!==true);
  const who=await subject(data.userId,env);
  await env.DB.prepare('UPDATE echo_value_usages SET active=0,updated_at=? WHERE stage=? AND device_id=? AND package_id=? AND (?=1 OR instance_id=?) AND subject_hash=? AND updated_at<=?')
    .bind(occurred,env.STAGE,data.deviceId,env.WIDGET_PACKAGE_ID,data.removeAll===true?1:0,data.instanceId||'',who,occurred).run();
  await removeConnections(env.DB,env,data,who,occurred);
  return reply({removed:true});
}
async function unlinkUnlocked(request,env,now=Date.now(),send) {
  await internal(request,env);const data=await body(request),occurred=scope(data,env,now,90*60000);
  const who=await subject(data.userId,env);
  const targets=env.PUBLISH_MODE==='inline'?(await env.DB.prepare('SELECT device_id FROM echo_value_devices WHERE stage=? AND subject_hash=? AND updated_at<=?').bind(env.STAGE,who,occurred).all()).results.map(x=>x.device_id):[];
  await env.DB.batch([
    env.DB.prepare('INSERT INTO echo_value_revocations(stage,subject_hash,revoked_at) VALUES(?,?,?) ON CONFLICT(stage,subject_hash) DO UPDATE SET revoked_at=MAX(revoked_at,excluded.revoked_at)').bind(env.STAGE,who,occurred),
    env.DB.prepare('UPDATE echo_value_devices SET active=0,updated_at=? WHERE stage=? AND subject_hash=? AND updated_at<=?').bind(occurred,env.STAGE,who,occurred),
    env.DB.prepare('UPDATE echo_value_usages SET active=0,updated_at=? WHERE stage=? AND subject_hash=? AND updated_at<=?').bind(occurred,env.STAGE,who,occurred)
  ]);
  await setConnectionState(env.DB,env,who,'unlinked',occurred);
  try{
    if(targets.length)await deliver(env,targets,[emptySnapshot()],send);
  }finally{await connectionSignals(env,now,send);}
  return reply({unlinked:true});
}
async function relinkUnlocked(request,env,now,send){
 await internal(request,env);const data=await body(request),occurred=scope(data,env,now,90*60000);
 const row=await linked(request,env,now),who=await subject(data.userId,env),generation=await digest(row.write_hash);
 if(env.PUBLISH_MODE==='inline'){
  const targets=(await env.DB.prepare('SELECT device_id FROM echo_value_devices WHERE stage=? AND subject_hash=? AND active=1 AND updated_at<=? AND NOT EXISTS(SELECT 1 FROM echo_value_revocations r WHERE r.stage=? AND r.subject_hash=? AND r.revoked_at>=?)').bind(env.STAGE,who,occurred,env.STAGE,who,occurred).all()).results.map(x=>x.device_id);
  if(targets.length){let next;try{next={...valueSnapshot(await selfHostedReading(row,env,now),now,env),binding:await digest(JSON.stringify([env.STAGE,who,row.id,generation]))};}catch{}
   // Clear first under the lease. Failed delivery must not commit a new owner.
   await deliver(env,targets,[emptySnapshot(),...(next?[next]:[])],send);
  }
 }
 await env.DB.prepare('UPDATE echo_value_devices SET household=?,generation=?,updated_at=? WHERE stage=? AND subject_hash=? AND active=1 AND updated_at<=? AND NOT EXISTS(SELECT 1 FROM echo_value_revocations r WHERE r.stage=? AND r.subject_hash=? AND r.revoked_at>=?)').bind(row.id,generation,occurred,env.STAGE,who,occurred,env.STAGE,who,occurred).run();
 await setConnectionState(env.DB,env,who,'linked',occurred,{id:row.id,generation},'event');
 await connectionSignals(env,now,send);
 return reply({relinked:true});
}
export async function read(request,env,now=Date.now()) {
  const row=await hostingReading(await linked(request,env,now),env,now);if(!row.live_json)fail(404,'no_data');
  const value=reading(row,now);
  if(env.STORE_DISPLAY_TEXT_REQUIRED==='true' && request.headers.get('X-Solar-Store-Display')==='1')
    value.storePresentation={...snapshot(row,now,{requireDisplay:true,requirePrepared:env.STORE_HA_PACKETS_REQUIRED==='true',requireTime:env.STORE_HA_TIME_TEXT_REQUIRED==='true'}),fullscreen:fullscreen(row,now,{requireDisplay:true,requirePrepared:env.STORE_HA_PACKETS_REQUIRED==='true',requireTime:env.STORE_HA_TIME_TEXT_REQUIRED==='true'})};
  return reply(value);
}
function reading(row,now){
  const ready=preparedReading(row,now);if(ready)return ready;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:row.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=key=>parts.find(p=>p.type===key).value;
  return {...JSON.parse(row.live_json),received_at:row.live_at,local_date:part('year')+'-'+part('month')+'-'+part('day'),
    received_local:new Intl.DateTimeFormat('en-GB',{timeZone:row.timezone,hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(row.live_at)),
    history:row.history_json?{...JSON.parse(row.history_json),received_at:row.history_at}:null};
}
function emptySnapshot(){return {solar:'—',home:'—',battery:'—',stamp:'',sampleTime:0,stale:false,binding:''};}
export function deliveryFailureSummary(targets, results) {
 const allowed=['DEVICE_UNAVAILABLE','DEVICE_PERMANENTLY_UNAVAILABLE','INVALID_TARGET','DATASTORE_UNAVAILABLE','DATA_STORE_SUPPORT_REQUIRED','STORAGE_LIMIT_EXCEEDED','DATASTORE_INTERNAL_ERROR'];
 const counts={};
 for(const target of targets){
  const matches=Array.isArray(results)?results.filter(x=>x?.deviceId===target):[];
  if(matches.some(x=>x.type==='SUCCESS'))continue;
  const rawType=matches[0]?.type;
  const type=matches.length && (allowed.includes(rawType)||(typeof rawType==='string'&&/^[A-Z_]{1,60}$/.test(rawType)))?rawType:matches.length?'other':'missing_result';
  counts[type]=(counts[type]||0)+1;
 }
 return counts;
}
function reportDeliveryRejections(env,targets,results) {
 if(!env.__CRON_DIAG)return;
 const reasons=deliveryFailureSummary(targets,results);
 for(const [key,n] of Object.entries(reasons))env.__CRON_DIAG.rejections[key]=(env.__CRON_DIAG.rejections[key]||0)+n;
}
async function deliver(env,targets,contents,send){
 const allTargets=targets;targets=readyDeliveryTargets(env,targets);
 if(!targets.length && allTargets.length)return {accepted:0,failed:0,skipped:allTargets.length};
 if(!targets.length)return {accepted:0,failed:0};
 if(!env.DATASTORE_NAMESPACE||!env.DATASTORE_KEY)fail(503,'not_configured');
 const token=await skillToken(env,send);let accepted=0;
 for(let i=0;i<targets.length;i+=20){const batch=targets.slice(i,i+20);
  const response=await send('https://api.eu.amazonalexa.com/v1/datastore/commands',{
   method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
   body:JSON.stringify({target:{type:'DEVICES',items:batch},commands:contents.map(content=>({type:'PUT_OBJECT',namespace:env.DATASTORE_NAMESPACE,key:env.DATASTORE_KEY,content}))})});
  if(!response.ok){if(env.__CRON_DIAG)env.__CRON_DIAG.httpFailures[response.status]=(env.__CRON_DIAG.httpFailures[response.status]||0)+1;fail(503,'delivery_failed');}const result=await boundedResponse(response);
  reportDeliveryRejections(env,batch,result.results);
  await recordDeliveryResults(env,batch,result.results);
  accepted+=new Set((result.results||[]).filter(x=>batch.includes(x.deviceId)&&x.type==='SUCCESS').map(x=>x.deviceId)).size;
 }
 if(accepted!==targets.length)fail(503,'delivery_failed');
 return {accepted,failed:0,...(allTargets.length!==targets.length?{skipped:allTargets.length-targets.length}:{})};
}
async function wakeRetryWidgets(env,who,deviceId,occurred,source,now,send){
  try{
    const queued=await queueRetryResume(env.DB,env,who,deviceId,occurred,source,digest,now);
    if(queued)await flushRetrySignals(env.DB,env,now,digest,(deviceId,key,content)=>deliver({...env,DATASTORE_KEY:key},[deviceId],[content],send));
  }catch{console.log(JSON.stringify({event:'widget_retry_wake',result:'retry_later'}));}
}
async function connectionSignals(env,now,send){
  const write=(deviceId,key,content)=>deliver({...env,DATASTORE_KEY:key},[deviceId],[content],send);
  await flushConnectionSignals(env.DB,env,now,write);
  await flushRetrySignals(env.DB,env,now,digest,write);
}
async function publishUnlocked(env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)) {
  if(env.PUBLISH_ENABLED!=='true')return {enabled:false,accepted:0,failed:0,households:0};
  if(!env.WIDGET_PACKAGE_ID||!env.DATASTORE_NAMESPACE||!env.DATASTORE_KEY||!['live','development'].includes(env.STAGE))fail(503,'not_configured');
  await connectionSignals(env,now,send);
  const sourceCache=new Map();
  const independent=await publishFullscreenDelivery(env,now,digest,valueSnapshot,
    (targets,key,contents)=>deliver({...env,DATASTORE_KEY:key},targets,contents,send),
    (row,who)=>hostingReading(row,env,now,who,{cache:sourceCache}));
  if(independent.enabled)console.log(JSON.stringify({event:'echo_independent_fullscreen_publish',...independent}));
  const cursor=await env.DB.prepare('SELECT device_id FROM echo_value_publish_cursor WHERE stage=?').bind(env.STAGE).first();
  const started=Date.now();
  const {results}=await env.DB.prepare('SELECT d.device_id,d.household,d.subject_hash,d.updated_at,d.generation,h.write_hash,h.timezone,h.live_at,h.live_json,h.history_at,h.history_json FROM echo_value_devices d JOIN households h ON h.id=d.household WHERE d.stage=? AND d.active=1 AND h.disabled=0 AND EXISTS(SELECT 1 FROM echo_value_usages u WHERE u.stage=d.stage AND u.device_id=d.device_id AND u.subject_hash=d.subject_hash AND u.active=1 AND u.package_id=?) ORDER BY CASE WHEN d.device_id>? THEN 0 ELSE 1 END,d.device_id LIMIT 100').bind(env.STAGE,env.WIDGET_PACKAGE_ID,cursor?.device_id||'').all();
  const groups=new Map();let failed=0,skipped=0;
  for(const row of results){if(await digest(row.write_hash)!==row.generation)continue;
    const groupKey=JSON.stringify([row.household,row.subject_hash]);
    if(!groups.has(groupKey))groups.set(groupKey,{row,devices:[]});
    groups.get(groupKey).devices.push(row);}
  if(!groups.size)return {enabled:true,accepted:0,failed:0,households:0};
  const token=await skillToken(env,async(url,init)=>{const response=await send(url,init);if(!response.ok)return response;return Response.json(await boundedResponse(response));});let accepted=0;
  for(const {row,devices} of groups.values()){
    let content;try{content={...valueSnapshot(await hostingReading(row,env,now,row.subject_hash,{cache:sourceCache}),now,env),binding:await digest(JSON.stringify([env.STAGE,row.subject_hash,row.household,row.generation]))};}catch(error){if(env.__CRON_DIAG){const k='render_'+publishFailureCode(error);env.__CRON_DIAG.rejections[k]=(env.__CRON_DIAG.rejections[k]||0)+devices.length;}failed+=devices.length;continue;}
    for(let at=0;at<devices.length;at+=20){
      if(Date.now()-started>40000)break;
      const selected=devices.slice(at,at+20),targets=[];
      // The stage lease blocks concurrent adapter mutations. Re-read ownership and
      // household generation as a second guard before crossing the Amazon boundary.
      const freshRows=(await env.DB.prepare('SELECT d.device_id,d.subject_hash,d.household,d.generation,d.updated_at,h.write_hash,h.disabled FROM echo_value_devices d JOIN households h ON h.id=d.household WHERE d.stage=? AND d.device_id IN ('+selected.map(()=>'?').join(',')+') AND d.active=1 AND EXISTS(SELECT 1 FROM echo_value_usages u WHERE u.stage=d.stage AND u.device_id=d.device_id AND u.active=1 AND u.subject_hash=d.subject_hash AND u.package_id=?)').bind(env.STAGE,...selected.map(r=>r.device_id),env.WIDGET_PACKAGE_ID).all()).results;
      for(const expected of selected){
        const fresh=freshRows.find(r=>r.device_id===expected.device_id);
        if(fresh && !fresh.disabled && fresh.subject_hash===expected.subject_hash && fresh.household===expected.household && fresh.updated_at===expected.updated_at && fresh.generation===expected.generation && fresh.generation===await digest(fresh.write_hash))targets.push(expected.device_id);
      }
      const ready=readyDeliveryTargets(env,targets);skipped+=targets.length-ready.length;targets.splice(0,targets.length,...ready);
      if(!targets.length)continue;
      try{
        const response=await send('https://api.eu.amazonalexa.com/v1/datastore/commands',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
          body:JSON.stringify({target:{type:'DEVICES',items:targets},commands:[{type:'PUT_OBJECT',namespace:env.DATASTORE_NAMESPACE,key:env.DATASTORE_KEY,content}]})});
        if(!response.ok){if(env.__CRON_DIAG)env.__CRON_DIAG.httpFailures[response.status]=(env.__CRON_DIAG.httpFailures[response.status]||0)+1;throw Error('delivery_failed');}
        const body=await boundedResponse(response);
        reportDeliveryRejections(env,targets,body.results);
        await recordDeliveryResults(env,targets,body.results);
        const ok=new Set((body.results||[]).filter(r=>targets.includes(r.deviceId)&&r.type==='SUCCESS').map(r=>r.deviceId));
        accepted+=ok.size;failed+=targets.length-ok.size;
      }catch(error){if(env.__CRON_DIAG){const k='widget_'+publishFailureCode(error);env.__CRON_DIAG.rejections[k]=(env.__CRON_DIAG.rejections[k]||0)+targets.length;}failed+=targets.length;}
    }
  }
  if(results.length)await env.DB.prepare('INSERT INTO echo_value_publish_cursor(stage,device_id) VALUES(?,?) ON CONFLICT(stage) DO UPDATE SET device_id=excluded.device_id').bind(env.STAGE,results[results.length-1].device_id).run();
  return {enabled:true,accepted,failed,households:groups.size,selected:results.length,...(env.__CRON_DELIVERY_BACKOFF?{skipped}: {})};
}
// A finite lease serializes all mutations and outbound writes for this stage.
// No retry inside a cron run: failures retain the previous object; next minute retries.
async function boundedResponse(response){
 const reader=response.body?.getReader();if(!reader)throw Error('empty_response');
 let size=0;const chunks=[];
 while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>65536){await reader.cancel();throw Error('response_too_large');}chunks.push(r.value);}
 const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
 return JSON.parse(new TextDecoder().decode(bytes));
}
async function locked(env,action){
 const owner=crypto.randomUUID(),clock=Date.now();
 const result=await env.DB.prepare('INSERT INTO echo_value_locks(stage,owner,expires) VALUES(?,?,?) ON CONFLICT(stage) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE echo_value_locks.expires<?').bind(env.STAGE,owner,clock+180000,clock).run();
 if(!result.meta.changes)fail(503,'delivery_busy');
 const guarded=async(url,init)=>{
   const lease=await env.DB.prepare('SELECT owner,expires FROM echo_value_locks WHERE stage=?').bind(env.STAGE).first();
   if(!lease||lease.owner!==owner||lease.expires<Date.now()+30000)throw Error('lease_expired');
   return env.__send(url,init);
 };
 try{return await action(guarded);}finally{await env.DB.prepare('DELETE FROM echo_value_locks WHERE stage=? AND owner=?').bind(env.STAGE,owner).run();}
}
export async function register(request,env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 await internal(request,env);return locked({...env,__send:send},guarded=>registerUnlocked(request,env,now,guarded));
}
export async function refreshRegistered(request,env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 await internal(request,env);return locked({...env,__send:send},guarded=>refreshRegisteredUnlocked(request,env,now,guarded));
}
export async function readVoice(request,env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 await internal(request,env);const data=await body(request);scope(data,env,now);device(data,false);
 const tokenHousehold=request.headers.has('Authorization')?await linked(request,env,now):null;
 const who=await subject(data.userId,env);
 await recheckHosted(tokenHousehold,data,env,now,who);
 if(tokenHousehold)await requireHosting(env,tokenHousehold.id,now,who,tokenHousehold.hosting_generation);
 const rows=(await env.DB.prepare('SELECT d.stage,d.household,d.generation,h.write_hash,u.instance_id,u.package_id FROM echo_value_devices d JOIN echo_value_usages u ON u.stage=d.stage AND u.device_id=d.device_id AND u.subject_hash=d.subject_hash JOIN households h ON h.id=d.household WHERE d.device_id=? AND d.subject_hash=? AND d.active=1 AND u.active=1 AND h.disabled=0 AND ((d.stage=\'live\' AND u.package_id=?) OR (d.stage=\'development\' AND u.package_id=?)) AND NOT EXISTS(SELECT 1 FROM echo_value_revocations r WHERE r.stage=d.stage AND r.subject_hash=d.subject_hash AND r.revoked_at>=d.updated_at) AND (EXISTS(SELECT 1 FROM access_tokens a WHERE a.tenant=h.id AND a.expires>?) OR EXISTS(SELECT 1 FROM refresh_tokens a WHERE a.tenant=h.id AND a.expires>?))').bind(data.deviceId,who,env.LIVE_PACKAGE_ID||'',env.TEST_PACKAGE_ID||'',Math.floor(now/1000),Math.floor(now/1000)).all()).results;
 const valid=[];for(const row of rows)if(row.generation===await digest(row.write_hash))valid.push(row);
 if(!valid.length){
  if(data.fullscreenStart===true && tokenHousehold && env.STAGE==='live' && env.WIDGET_PACKAGE_ID==='SolarAccountImageBuild1211'){
    const measurement=await hostingReading(tokenHousehold,env,now,who);
    return reply({registered:false,...await fullscreenStartLocked(measurement,data,env,now,who),pv:reading(measurement,now)});
  }
  fail(401,'verified_registration_required');
 }
 if(tokenHousehold && valid.some(row=>row.household!==tokenHousehold.id))fail(401,'account_binding_mismatch');
 if(new Set(valid.map(r=>JSON.stringify([r.household,r.generation]))).size!==1)fail(409,'ambiguous_registration');
 valid.sort((a,b)=>(a.stage==='live'?0:1)-(b.stage==='live'?0:1)||a.instance_id.localeCompare(b.instance_id));
 const target=valid[0],selected={...env,__selfHostCache:new Map(),STAGE:target.stage,WIDGET_PACKAGE_ID:target.package_id,DATASTORE_NAMESPACE:target.stage==='live'?env.LIVE_DATASTORE_NAMESPACE:env.TEST_DATASTORE_NAMESPACE,DATASTORE_KEY:'snapshot',
   __STORE_DISPLAY_PRESENTATION:storeDisplayRequired(env) && target.package_id!=='SolarAccountImageBuild1211'};
 // Resolve only an already verified exact account/device association. The normal
 // refresh revalidates it under its stage lock before reading or delivering data.
 const scoped=new Request(request.url,{method:'POST',headers:request.headers,body:JSON.stringify({...data,stage:target.stage,packageId:target.package_id,instanceId:target.instance_id})});
 const result=await(await refreshRegistered(scoped,selected,now,send)).json();
 if(data.resumeWidgetRetries===true && retryScope(env) && result.registered===true && result.snapshot?.binding===result.binding){
  try{await locked({...env,__send:send},guarded=>wakeRetryWidgets(env,who,data.deviceId,Date.parse(data.occurredAt),{stage:target.stage,packageId:target.package_id,instanceId:target.instance_id,household:target.household,generation:target.generation},now,guarded));}
  catch{console.log(JSON.stringify({event:'widget_retry_wake',result:'retry_later'}));}
 }
 const fullscreenAuth=data.fullscreenStart===true && tokenHousehold && env.STAGE==='live' && env.WIDGET_PACKAGE_ID==='SolarAccountImageBuild1211'
  ? await fullscreenStartLocked(await hostingReading(tokenHousehold,selected,now,who),data,env,now,who) : {};
 return reply({...result,...fullscreenAuth,resolvedStage:target.stage,resolvedPackageId:target.package_id,instanceId:target.instance_id});
}
export async function readFullscreen(request,env,now=Date.now()){
 await internal(request,env);const data=await body(request);scope(data,env,now);device(data,false);
 const who=await subject(data.userId,env),row=await resumeFullscreen(data,env,now,who,digest);
 if(request.headers.has('Authorization') && (await linked(request,env,now)).id!==row.id)fail(401,'account_binding_mismatch');
 await recheckHosted(row,data,env,now,who);
 const measurement=await hostingReading(row,env,now,who);
 return reply({fullscreenAuthorized:true,fullscreenSession:data.fullscreenSession,pv:reading(measurement,now),
  ...await deliverySnapshot(env,measurement,data.fullscreenSession,now,digest,valueSnapshot)});
}
async function fullscreenStart(row,data,env,now,who){
 const capability=await issueFullscreen(row,data,env,now,who,digest);
 await saveFullscreenDelivery(env,data,who,capability,now);
 return {fullscreenAuthorized:true,fullscreenSession:capability,
  ...await deliverySnapshot(env,row,capability,now,digest,valueSnapshot)};
}
async function fullscreenStartLocked(row,data,env,now,who){
 return deliveryEnabled(env)?locked(env,()=>fullscreenStart(row,data,env,now,who))
  :fullscreenStart(row,data,env,now,who);
}
export async function remove(request,env,now=Date.now()){
 await internal(request,env);return locked(env,()=>removeUnlocked(request,env,now));
}
export async function unlink(request,env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 await internal(request,env);return locked({...env,__send:send},guarded=>unlinkUnlocked(request,env,now,guarded));
}
export async function relink(request,env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 await internal(request,env);return locked({...env,__send:send},guarded=>relinkUnlocked(request,env,now,guarded));
}
export async function publish(env,now=Date.now(),send=(url,init)=>globalThis.fetch(url,init)){
 if(env.PUBLISH_MODE==='inline')return {enabled:false,accepted:0,failed:0,households:0,reason:'inline_mode'};
 if(env.PUBLISH_ENABLED!=='true')return {enabled:false,accepted:0,failed:0,households:0};
 return locked({...env,__send:send},guarded=>publishUnlocked(env,now,guarded));
}
export function resolveStage(request,env){
 const stage=request.headers.get('X-Solar-Stage')||env.STAGE;
 if(stage===env.STAGE){
  const pkg=request.headers.get('X-Solar-Package');
  if(stage==='development'&&pkg==='SolaranlageDEV2311'&&env.TEST_PACKAGE_ID==='Solaranlage1811'&&env.TEST_DATASTORE_NAMESPACE==='Solaranlage1811')
   return {...env,WIDGET_PACKAGE_ID:pkg,TEST_PACKAGE_ID:pkg,DATASTORE_NAMESPACE:'Solaranlage1811',DATASTORE_KEY:'snapshot'};
  if(stage==='development'&&pkg&&pkg===env.TEST_PACKAGE_ID&&env.TEST_DATASTORE_NAMESPACE)
   return {...env,WIDGET_PACKAGE_ID:pkg,DATASTORE_NAMESPACE:env.TEST_DATASTORE_NAMESPACE,DATASTORE_KEY:'snapshot'};
  if(stage==='development'&&pkg&&pkg===env.LIVE_PACKAGE_ID&&env.LIVE_DATASTORE_NAMESPACE)
   return {...env,WIDGET_PACKAGE_ID:pkg,DATASTORE_NAMESPACE:env.LIVE_DATASTORE_NAMESPACE,DATASTORE_KEY:env.LIVE_DATASTORE_KEY||'snapshot'};
  if(!pkg||pkg===env.WIDGET_PACKAGE_ID)return env;
  fail(403,'wrong_scope');
 }
 if(stage==='live'&&env.LIVE_PACKAGE_ID&&env.LIVE_DATASTORE_NAMESPACE)
  return {...env,STAGE:'live',WIDGET_PACKAGE_ID:env.LIVE_PACKAGE_ID,DATASTORE_NAMESPACE:env.LIVE_DATASTORE_NAMESPACE,DATASTORE_KEY:env.LIVE_DATASTORE_KEY||'snapshot'};
 fail(403,'wrong_scope');
}
export function publishFailureCode(error) {
 const allowed=['delivery_busy','lease_expired','not_configured','invalid_timestamp','invalid_measurement'];
 if (allowed.includes(error?.code)) return error.code;
 const message=[error?.message,error?.cause?.message].filter(x=>typeof x==='string').join(' ').toLowerCase();
 if(message.includes('lease_expired'))return 'lease_expired';
 if(/too many.*(?:subrequest|api request)|subrequest.*limit/.test(message))return 'subrequest_limit';
 if(message.includes('d1') || message.includes('sqlite')) {
  if(/daily|quota|rows written|write.*limit|exceeded.*limit/.test(message))return 'd1_quota';
  if(/too many.*quer|quer.*limit/.test(message))return 'd1_query_limit';
  return 'd1_error';
 }
 if(/lwa_\d{3}|invalid_lwa_response/.test(message))return 'amazon_auth';
 if(error?.name==='TimeoutError'||error?.name==='AbortError')return 'timeout';
 if(error?.name==='TypeError' && /fetch|network|connection/.test(message))return 'network';
 return 'unexpected';
}
export default {
  async fetch(request,env){
    try{
      const path=new URL(request.url).pathname;
      if(path.startsWith('/internal/'))env=resolveStage(request,env);
      if(path==='/v1/pv'&&request.method==='GET')return await read(request,env);
      if(path==='/internal/hosting'&&request.method==='POST')return await hostingRequest(request,env,Date.now());
      if(path==='/internal/register'&&request.method==='POST')return await register(request,env);
      if(path==='/internal/refresh'&&request.method==='POST')return await refreshRegistered(request,env);
      if(path==='/internal/voice'&&request.method==='POST')return await readVoice(request,env);
      if(path==='/internal/fullscreen'&&request.method==='POST')return await readFullscreen(request,env);
      if(path==='/internal/remove'&&request.method==='POST')return await remove(request,env);
      if(path==='/internal/unlink'&&request.method==='POST')return await unlink(request,env);
      if(path==='/internal/relink'&&request.method==='POST')return await relink(request,env);
      return reply({error:'not_found'},404);
    }catch(error){
      if(new URL(request.url).pathname==='/internal/refresh'){
        const allowed=['unauthorized','wrong_scope','not_configured','invalid_user','invalid_device','instance_required','invalid_event_time','verified_registration_required','registration_generation_changed','publishing_disabled','snapshot_unavailable','delivery_busy','stale_event'];
        console.log(JSON.stringify({event:'registered_refresh',result:'rejected',code:allowed.includes(error.code)?error.code:'unavailable',status:error.status||503}));
      }
      return reply({error:error.code||'unavailable'},error.status||503);
    }
  },
  async scheduled(controller,env){
    try{
      const store=storeFullscreenPublishProfile(env);
      if(store) {
        const diagnostic={authRequests:0,commandRequests:0,renderCalls:0,httpFailures:{},rejections:{}};
        store.__CRON_DIAG=diagnostic;
        store.__CRON_TOKEN_CACHE={promise:null};
        if(env.DELIVERY_PENDING_BACKOFF_ENABLED==='true')store.__CRON_DELIVERY_BACKOFF=await loadDeliveryBackoff(store,Date.now());
        const observedSend=(url,init)=>{
          if(url==='https://api.amazon.com/auth/o2/token')diagnostic.authRequests++;
          else if(url==='https://api.eu.amazonalexa.com/v1/datastore/commands')diagnostic.commandRequests++;
          return globalThis.fetch(url,init);
        };
        try {console.log(JSON.stringify({event:'echo_values_store_fullscreen_publish',...await publish(store,controller.scheduledTime,observedSend)}));}
        finally {console.log(JSON.stringify({event:'echo_cron_work_diagnostic',...diagnostic}));}
      }
    }
    catch(error){console.log(JSON.stringify({event:'echo_values_publish',result:'failed',reason:publishFailureCode(error)}));}
  }
};
