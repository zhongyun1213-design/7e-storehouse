import test from 'node:test';
import assert from 'node:assert/strict';
import { receiveNotices } from '../worker/src/whatsapp.js';

const env = {WA_INGEST:'fake', GH_GIST:'demo', GH_TOKEN:'fake'};
const row = {id:'a'.repeat(32), title:'提交报告', body:'private', key:'fake'};
const request = (data, token='fake') => new Request('https://example.org/whatsapp', {
  method:'POST', headers:{Authorization:'Bearer '+token}, body:JSON.stringify(data)
});

test('rejects unknown agents, malformed IDs and public gists', async () => {
  const reject = () => { throw Error('unexpected network'); };
  assert.equal((await receiveNotices(request([row],'no'),env,reject)).status,403);
  assert.equal((await receiveNotices(request([{...row,id:'bad'}]),env,reject)).status,400);
  assert.equal((await receiveNotices(request([row]),env,()=>Response.json({public:true,files:{'polyu-memo.json':{}}}))).status,409);
});

test('inbox updates deduplicate retries and never write raw text or edit the plan', async () => {
  const files = {'polyu-memo.json':{content:'{}'}};
  let writes=0;
  const send = async (_,opts) => {
    if(opts.method==='PATCH'){
      writes++;
      const patch=JSON.parse(opts.body).files;
      assert.deepEqual(Object.keys(patch),['polyu-whatsapp.json']);
      Object.assign(files,patch);
    }
    return Response.json({public:false,files});
  };
  for(const rows of [[],[row,row],[row]]) assert.equal((await receiveNotices(request(rows),env,send)).status,200);
  assert.equal(writes,1);
  const data=JSON.parse(files['polyu-whatsapp.json'].content);
  assert.equal(data.length,1);
  assert.deepEqual(Object.keys(data[0]).sort(),['at','date','id','reason','time','title']);
});
