import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{publishFailureCode} from './worker.mjs';
test('bounded reasons distinguish expected failures without echoing arbitrary messages',()=>{
 assert.equal(publishFailureCode({code:'delivery_busy'}),'delivery_busy');
 assert.equal(publishFailureCode(new Error('D1_ERROR: daily write quota exceeded')),'d1_quota');
 assert.equal(publishFailureCode(new Error('D1_ERROR: too many queries')),'d1_query_limit');
 assert.equal(publishFailureCode(new Error('sensitive token: secret-value')),'unexpected');
 assert.equal(publishFailureCode(new Error('Too many API requests by single worker invocation.')),'subrequest_limit');
});
test('scheduled failure retains behavior and reports only a bounded reason',async()=>{
 const logs=[],old=console.log;console.log=x=>logs.push(JSON.parse(x));
 try{await worker.scheduled({scheduledTime:Date.now()},{FULLSCREEN_DATASTORE_ENABLED:'true',FULLSCREEN_STORE_ENABLED:'true',LIVE_PACKAGE_ID:'SolarAccountImageBuild1211',LIVE_DATASTORE_NAMESPACE:'SolarAccountImagesV3',PUBLISH_ENABLED:'true',DB:{prepare(){throw new Error('D1_ERROR: daily write quota exceeded; secret-value')}}});}finally{console.log=old;}
 assert.deepEqual(logs.filter(x=>x.event==='echo_values_publish'),[{event:'echo_values_publish',result:'failed',reason:'d1_quota'}]);
 assert.equal(logs.filter(x=>x.event==='echo_cron_work_diagnostic').length,1);
 assert.ok(!JSON.stringify(logs).includes('secret-value'));
});
