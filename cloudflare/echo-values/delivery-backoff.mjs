// Temporary delivery scheduling only; never grants, removes or reactivates access.
const identity=(namespace,device)=>JSON.stringify([namespace,device]);
export async function loadDeliveryBackoff(env,now) {
 const rows=(await env.DB.prepare('SELECT namespace,device_id,attempts,retry_at FROM echo_delivery_backoff').all()).results;
 return {now,entries:new Map(rows.map(r=>[identity(r.namespace,r.device_id),r]))};
}
export function readyDeliveryTargets(env,targets) {
 const state=env.__CRON_DELIVERY_BACKOFF;
 if(!state)return targets;
 return targets.filter(device=>(state.entries.get(identity(env.DATASTORE_NAMESPACE,device))?.retry_at||0)<=state.now);
}
export async function recordDeliveryResults(env,targets,results) {
 const state=env.__CRON_DELIVERY_BACKOFF;
 if(!state || !Array.isArray(results))return;
 for(const device of targets){
  const found=results.filter(x=>x?.deviceId===device),key=identity(env.DATASTORE_NAMESPACE,device),previous=state.entries.get(key);
  if(found.some(x=>x.type==='SUCCESS')){
   if(previous){await env.DB.prepare('DELETE FROM echo_delivery_backoff WHERE namespace=? AND device_id=? AND retry_at=?').bind(env.DATASTORE_NAMESPACE,device,previous.retry_at).run();state.entries.delete(key);}
  } else if(found.some(x=>x.type==='PENDING_REQUEST_COUNT_EXCEEDS_LIMIT')){
   const attempts=Math.min((previous?.attempts||0)+1,5),retry_at=state.now+Math.min(60000*2**(attempts-1),900000);
   await env.DB.prepare('INSERT INTO echo_delivery_backoff(namespace,device_id,attempts,retry_at) VALUES(?,?,?,?) ON CONFLICT(namespace,device_id) DO UPDATE SET attempts=excluded.attempts,retry_at=excluded.retry_at').bind(env.DATASTORE_NAMESPACE,device,attempts,retry_at).run();
   state.entries.set(key,{namespace:env.DATASTORE_NAMESPACE,device_id:device,attempts,retry_at});
  }
 }
}
