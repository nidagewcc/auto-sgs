'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../capture/runtime.js'), 'utf8');
function part(start, end) { const a = src.indexOf('    function ' + start + '('), b = src.indexOf('    function ' + end + '(', a + 1); assert(a >= 0 && b > a); return src.slice(a, b); }
const CAP = '/root/capture', INSTANCE = '/root/instance.txt';
function test(entries, scene, initial) {
  const records = new Map(), dirs = new Set([CAP]);
  for (const e of entries) { const base = CAP + '/' + e.scene; const dir = base + '/' + e.id; dirs.add(base); dirs.add(dir); records.set(dir + '/session-manifest.json', JSON.stringify({schema:'sgs-workbench/capture-session',schemaVersion:1,sceneId:e.scene,sessionId:e.id,instanceId:'ld-5554',state:e.state,frames:[],frameCount:0})); }
  const original = [...records.entries()]; let called = 0;
  const ctx = {CAP, INSTANCE, current:initial || null, dir:initial ? CAP + '/' + initial.sceneId + '/' + initial.sessionId : null, recoveryLocked:false,
    captureProtocol:{sceneId(s){if (!/^[a-z0-9_-]+$/.test(s)) throw Error('scene');}},
    safe(p){return p;}, files:{read(p){ if (p===INSTANCE) return 'ld-5554'; if (!records.has(p)) throw Error('missing'); return records.get(p); },listDir(p){return [...dirs].filter(x=>x.startsWith(p+'/') && !x.slice(p.length+1).includes('/')).map(x=>x.slice(p.length+1));}},
    java:{io:{File:function(p){this.isDirectory=()=>dirs.has(p);this.isFile=()=>records.has(p);}}},
    mkdir(p){dirs.add(p);},id(){return '20261129-123456-zzzz';},now(){return 'now';},paint(){},
    txOps(){return {loadNew(tx){return {sceneId:tx.sceneId,sessionId:tx.newSessionId,state:'recording'};}};},
    captureRetryTransaction:{runDurable(ops,tx){called++;assert(records.has(tx.oldDir+'/session-manifest.json')); records.set(tx.discardDir+'/session-manifest.json',records.get(tx.oldDir+'/session-manifest.json'));records.delete(tx.oldDir+'/session-manifest.json');}},
  };
  vm.createContext(ctx); vm.runInContext(part('retry','reconcileTx') + part('findActiveSessions','recoverInterrupted'),ctx);
  let error; try {ctx.retry(scene,{rid:'r123'},'token');} catch(e){error=e;}
  return {ctx,error,called,records,original};
}
const id1='20261129-120000-aaaa', id2='20261129-120001-bbbb';
for (const state of ['failed','recording']) { const r=test([{scene:'mail',id:id1,state}],'mail'); assert.ifError(r.error); assert.strictEqual(r.called,1); assert.strictEqual(r.ctx.current.sessionId,'20261129-123456-zzzz'); assert(r.records.has(CAP+'/mail/_discard/'+id1+'/session-manifest.json')); }
for (const [entries,scene,initial] of [
 [[{scene:'mail',id:id1,state:'failed'},{scene:'other',id:id2,state:'recording'}],'mail',null],
 [[{scene:'other',id:id2,state:'failed'}],'mail',null],
 [[{scene:'mail',id:id1,state:'failed'}],'mail',{sceneId:'other',sessionId:id2,state:'recording'}],
 [[], 'mail', null]
]) { const r=test(entries,scene,initial); assert(r.error); assert.strictEqual(r.called,0); assert.deepStrictEqual([...r.records.entries()],r.original); }
console.log('capture retry restart and global uniqueness: ok');
