// Existing OAuth authority, bounded to this fullscreen, account and device.
// No widget registration, DataStore writes, refresh-token export or DB mutation.
import { hostingEnabled, hostingGrant } from '../hosting.mjs';
const PACKAGE='SolarAccountImageBuild1211', lifetime=86400000;
const utf8=s=>new TextEncoder().encode(s);
const fail=code=>{throw Object.assign(Error(code),{status:401,code});};
const store=env=>{if(env.STAGE!=='live'||env.WIDGET_PACKAGE_ID!==PACKAGE)fail('wrong_scope');};
const encode=b=>btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
async function key(env){return crypto.subtle.importKey('raw',utf8('solar:fullscreen:1\0'+env.REGISTRATION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function notRevoked(env,who,issued){
 const r=await env.DB.prepare('SELECT revoked_at FROM echo_value_revocations WHERE stage=? AND subject_hash=?').bind('live',who).first();
 if(r && r.revoked_at>=issued)fail('fullscreen_revoked');
}
export async function issueFullscreen(row,data,env,now,who,digest){
 store(env);await notRevoked(env,who,Date.parse(data.occurredAt));
 const claims={v:1,s:'live',p:PACKAGE,u:who,d:await digest(data.deviceId),h:row.id,g:await digest(row.write_hash),iat:now,exp:now+lifetime};
 if(hostingEnabled(env))claims.hg=row.hosting_generation===undefined
  ?(await hostingGrant(env,row.id))?.generation??null:row.hosting_generation;
 const body=encode(utf8(JSON.stringify(claims)));
 return body+'.'+encode(new Uint8Array(await crypto.subtle.sign('HMAC',await key(env),utf8(body))));
}
export async function resumeFullscreen(data,env,now,who,digest){
 return verifyFullscreen(data,env,now,who,digest,null);
}
// Only the scheduled publisher supplies a current server-stored lease. The
// original signed identity/iat remain the revocation and account-change anchor.
export async function resumeFullscreenDelivery(data,env,now,who,digest,deadline){
 if(!Number.isSafeInteger(deadline)||deadline<=now||deadline>now+lifetime)fail('fullscreen_delivery_expired');
 return verifyFullscreen(data,env,now,who,digest,deadline);
}
async function verifyFullscreen(data,env,now,who,digest,deadline){
 store(env);
 const token=data.fullscreenSession;
 if(typeof token!=='string'||token.length>2048||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]{43}$/.test(token))fail('fullscreen_session_required');
 const [body,signature]=token.split('.');let c;
 try{
  if(!await crypto.subtle.verify('HMAC',await key(env),decode(signature),utf8(body)))fail('fullscreen_session_invalid');
  c=JSON.parse(new TextDecoder().decode(decode(body)));
 }catch{fail('fullscreen_session_invalid');}
 if(c.v!==1||c.s!=='live'||c.p!==PACKAGE||c.u!==who||c.d!==await digest(data.deviceId)
    ||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.exp-c.iat!==lifetime
    ||c.iat>now+60000||(c.exp<=now && deadline===null)||typeof c.h!=='string'||!c.h||!/^[a-f0-9]{64}$/.test(c.g))fail('fullscreen_session_invalid');
 await notRevoked(env,who,c.iat);
 if(env.CONNECTION_STATUS_ENABLED==='true'){
  const state=await env.DB.prepare('SELECT * FROM echo_value_link_states WHERE stage=? AND subject_hash=?').bind('live',who).first();
  if(state && state.occurred_at>=c.iat && (state.status!=='linked'||state.household!==c.h||state.generation!==c.g))fail('fullscreen_account_changed');
 }
 const row=await env.DB.prepare('SELECT h.* FROM households h WHERE h.id=? AND h.disabled=0 AND (EXISTS(SELECT 1 FROM access_tokens a WHERE a.tenant=h.id AND a.expires>?) OR EXISTS(SELECT 1 FROM refresh_tokens r WHERE r.tenant=h.id AND r.expires>?))').bind(c.h,Math.floor(now/1000),Math.floor(now/1000)).first();
 if(!row||c.g!==await digest(row.write_hash))fail('fullscreen_grant_invalid');
 if(hostingEnabled(env)){
  const generation=(await hostingGrant(env,row.id))?.generation??null;
  if((c.hg??null)!==generation)fail('fullscreen_grant_invalid');
  row.hosting_generation=generation;
 }
 return row;
}
