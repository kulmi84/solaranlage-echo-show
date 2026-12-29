import {resumeFullscreenDelivery} from './fullscreen_session.mjs';
export const deliveryEnabled=env=>env.FULLSCREEN_PUSH_ENABLED==='true' && env.STAGE==='live'
 && env.WIDGET_PACKAGE_ID==='SolarAccountImageBuild1211';
export const deliveryKey='fullscreen';
export async function saveFullscreenDelivery(env,data,who,capability,now){
 if(!deliveryEnabled(env))return;
 // Called under the same stage lease as publishing. A delayed old launch cannot
 // move this device back to a previous account. No widget rows are touched.
 await env.DB.prepare('INSERT INTO echo_fullscreen_deliveries(device_id,subject_hash,capability,occurred_at,issued_at,expires_at) VALUES(?,?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET subject_hash=excluded.subject_hash,capability=excluded.capability,occurred_at=excluded.occurred_at,issued_at=excluded.issued_at,expires_at=excluded.expires_at WHERE excluded.occurred_at>echo_fullscreen_deliveries.occurred_at')
  .bind(data.deviceId,who,capability,Date.parse(data.occurredAt),now,now+86400000).run();
 const current=await env.DB.prepare('SELECT * FROM echo_fullscreen_deliveries WHERE device_id=?').bind(data.deviceId).first();
 if(!current || current.subject_hash!==who || current.capability!==capability)
  throw Object.assign(Error('stale_event'),{status:409,code:'stale_event'});
}
export async function deliverySnapshot(env,row,capability,now,digest,valueSnapshot){
 if(!deliveryEnabled(env))return {};
 const snapshot={...valueSnapshot(row,now,env),binding:await digest(capability),deliveryExpiresAt:now+86400000};
 if(!snapshot.fullscreen)return {};
 return {fullscreenStore:{namespace:'SolarAccountImagesV3',key:deliveryKey,snapshot}};
}
export async function publishFullscreenDelivery(env,now,digest,valueSnapshot,deliver,readSource=row=>row){
 if(!deliveryEnabled(env))return {enabled:false,accepted:0,failed:0};
 const rows=(await env.DB.prepare('SELECT * FROM echo_fullscreen_deliveries WHERE expires_at>? ORDER BY issued_at LIMIT 100').bind(now).all()).results;
 let accepted=0,failed=0,skipped=0;
 for(const lease of rows){
  try{
   // Re-use the exact independent reader's HMAC, grant, generation, account
   // change and revocation validation on EVERY scheduled delivery.
   const row=await resumeFullscreenDelivery({deviceId:lease.device_id,fullscreenSession:lease.capability},env,now,lease.subject_hash,digest,lease.expires_at);
   // Renew one hour before expiry, only after all CURRENT authority checks.
   // Never select expired leases and never advance the original revocation iat.
   if(lease.expires_at-now<=3600000){
    await env.DB.prepare('UPDATE echo_fullscreen_deliveries SET expires_at=? WHERE device_id=? AND subject_hash=? AND capability=? AND expires_at=? AND expires_at>?')
     .bind(now+86400000,lease.device_id,lease.subject_hash,lease.capability,lease.expires_at,now).run();
   }
   const {fullscreenStore}=await deliverySnapshot(env,await readSource(row,lease.subject_hash),lease.capability,now,digest,valueSnapshot);
   if(!fullscreenStore)continue;
   const current=await env.DB.prepare('SELECT * FROM echo_fullscreen_deliveries WHERE device_id=? AND subject_hash=? AND capability=? AND issued_at=? AND expires_at>?')
    .bind(lease.device_id,lease.subject_hash,lease.capability,lease.issued_at,now).first();
   if(!current)continue;
   fullscreenStore.snapshot.deliveryExpiresAt=current.expires_at;
   const result=await deliver([lease.device_id],deliveryKey,[fullscreenStore.snapshot]);
   accepted+=result.accepted;failed+=result.failed;skipped+=result.skipped||0;
  }catch(error){
   if(env.__CRON_DIAG && error?.code && ['fullscreen_revoked','fullscreen_account_changed','fullscreen_grant_invalid','fullscreen_session_invalid','fullscreen_session_required','fullscreen_delivery_expired','wrong_scope'].includes(error.code)) {
    const k=error.code;env.__CRON_DIAG.rejections[k]=(env.__CRON_DIAG.rejections[k]||0)+1;
   }
   if(env.__CRON_DIAG && !error?.code){const k=error?.name==='TimeoutError'||error?.name==='AbortError'?'fullscreen_timeout':'fullscreen_unexpected';env.__CRON_DIAG.rejections[k]=(env.__CRON_DIAG.rejections[k]||0)+1;}
   failed++;
  }
 }
 return {enabled:true,selected:rows.length,accepted,failed,...(env.__CRON_DELIVERY_BACKOFF?{skipped}: {})};
}
