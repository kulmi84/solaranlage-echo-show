// Only bounded literal validation and packet selection. No display calculations.
import {UPDATE_MESSAGE,HISTORY_MESSAGE} from './values/display-policy.mjs';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const exact=(o,keys)=>record(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const literal=s=>typeof s==='string'&&s.length<=160&&!/[<>\x00-\x1f\x7f]|\$\{|#\{/.test(s);
const strings=(o,keys)=>exact(o,keys)&&keys.every(k=>literal(o[k]));
const liveKeys=['live0v','live0d','live0e','live1v','live2v','live2e','live3v','live3d','live3e',
 'daily0v','daily1v','daily2v','daily2e','daily3v','daily3e','status','notice'];
const historyKeys=['historyStatus','notice',...['month','year'].flatMap(p=>['0v','1v','2v','2e','3v','3e'].map(s=>p+s))];
const validHistory=o=>strings(o,historyKeys)&&o.notice==='';
const validLive=o=>record(o)&&o.stale===false&&exact(o,[...liveKeys,'stale'])&&liveKeys.every(k=>literal(o[k]))&&o.notice==='';
const expiry=(o,keys)=>exact(o,keys)&&keys.every(k=>Number.isSafeInteger(o[k])&&o[k]>0&&o[k]<=8640000000000000);

export function checkedPrepared(input,kind) {
 try {
  if(!record(input)||JSON.stringify(input).length>6000||input.version!==1||input.kind!==kind)return null;
  if(kind==='history'){
   if(!exact(input,['version','kind','expires','variants'])||!expiry(input.expires,['month','year'])
    ||!exact(input.variants,['0','1','2','3'])||!Object.values(input.variants).every(validHistory))return null;
  }else if(kind==='live'){
   if(!exact(input,['version','kind','expires','small','live','dayExpired','labels','emptyHistory','unavailableHistory','reader'])
    ||!expiry(input.expires,['day'])||!validLive(input.live)||!validLive(input.dayExpired)||!validHistory(input.emptyHistory)||!validHistory(input.unavailableHistory)
    ||!strings(input.labels,['monthLabel','yearLabel'])||!strings(input.reader,['local_date','received_local'])
    ||!exact(input.small,['solar','home','battery','stamp','stale','updateMessage'])||input.small.stale!==false
    ||!['solar','home','battery','stamp','updateMessage'].every(k=>literal(input.small[k]))||input.small.updateMessage!=='')return null;
  }else return null;
  return input;
 }catch{return null;}
}

export function preparedSnapshot(row,data,now,{requireDisplay=false}={}) {
 const p=checkedPrepared(data.prepared,'live');
 if(!p)return null;
 const sampleTime=Date.parse(row.live_at);
 if(!Number.isFinite(sampleTime)||sampleTime>now+60000)throw Error('invalid_timestamp');
 const result={...p.small,sampleTime};
 if(requireDisplay)result.displayPolicy=1;else delete result.updateMessage;
 return result;
}

export function updateSnapshot(row,now){
 const sampleTime=Date.parse(row.live_at);
 if(!Number.isFinite(sampleTime)||sampleTime>now+60000)throw Error('invalid_timestamp');
 return {solar:'',home:'',battery:'',stamp:'',stale:false,sampleTime,displayPolicy:1,updateMessage:UPDATE_MESSAGE};
}
function updateHistory(message){
 return Object.fromEntries(historyKeys.map(k=>[k,k==='notice'?message:'']));
}
export function updateFullscreen(row,now){
 const {sampleTime}=updateSnapshot(row,now);
 return {schema:1,sampleTime,historyTime:0,displayPolicy:1,
  live:{...Object.fromEntries(liveKeys.map(k=>[k,k==='notice'?UPDATE_MESSAGE:''])),stale:false},
  history:{monthLabel:'',yearLabel:'',...updateHistory(UPDATE_MESSAGE)}};
}

export function preparedReading(row,now){
 const raw=JSON.parse(row.live_json), p=checkedPrepared(raw.prepared,'live');
 if(!p)return null;
 return {...raw,received_at:row.live_at,...p.reader,
  // An old HA date must never make yesterday's energy current in voice reads.
  local_date:now<p.expires.day?p.reader.local_date:'',
  history:row.history_json?{...JSON.parse(row.history_json),received_at:row.history_at}:null};
}

export function preparedFullscreen(row,data,now,{requireDisplay=false}={}) {
 const p=checkedPrepared(data.prepared,'live');
 if(!p)return null;
 const sampleTime=Date.parse(row.live_at);
 if(!Number.isFinite(sampleTime)||sampleTime>now+60000)throw Error('invalid_timestamp');
 let history=p.emptyHistory,historyTime=0;
 let historyPrepared=null;
 if(row.history_json){try{
  const raw=JSON.parse(row.history_json), h=checkedPrepared(raw.prepared,'history');
  historyPrepared=h;
  const received=Date.parse(row.history_at);
  if(!Number.isFinite(received)||received>now+60000)throw Error('invalid_history');
  if(!h){history=updateHistory(HISTORY_MESSAGE);historyTime=received;}
  else {
   const variant=(now>=h.expires.month?1:0)|(now>=h.expires.year?2:0);
   history=h.variants[variant]; historyTime=received;
  }
 }catch{history={...p.unavailableHistory,...(historyPrepared?{historyStatus:historyPrepared.variants[3].historyStatus}:{})};historyTime=0;}}
 const live={...(now>=p.expires.day?p.dayExpired:p.live)};
 history={...p.labels,...history};
 if(!requireDisplay){delete live.notice;delete history.notice;}
 return {schema:1,sampleTime,historyTime,live,history,...(requireDisplay?{displayPolicy:1}:{})};
}
