'use strict';
const assert=require('assert');
const WorkbenchImageStore=require('./image-store.js');
const V4='auto-sgs-workbench-v4';
function clone(value){return JSON.parse(JSON.stringify(value));}
function fakeIndexedDB(){
 const records=new Map();let timer=null;
 const db={objectStoreNames:{contains:()=>true},createObjectStore(){},transaction(){
  const tx={objectStore(){return store;},abort(){if(timer)clearTimeout(timer);timer=null;queueMicrotask(()=>tx.onabort&&tx.onabort());}};
  timer=setTimeout(()=>{timer=null;tx.oncomplete&&tx.oncomplete();},0);return tx;
 }};
 function request(operation){const req={};queueMicrotask(()=>{try{req.result=operation();if(req.onsuccess)req.onsuccess();}catch(error){req.error=error;if(req.onerror)req.onerror();}});return req;}
 const store={get:key=>request(()=>records.has(key)?clone(records.get(key)):undefined),put:value=>request(()=>{records.set(value.key,clone(value));}),delete:key=>request(()=>{records.delete(key);}),getAllKeys:()=>request(()=>Array.from(records.keys()))};
 return {open(){const req={};queueMicrotask(()=>{req.result=db;if(req.onupgradeneeded)req.onupgradeneeded();if(req.onsuccess)req.onsuccess();});return req;},records};
}
function project(dataA,dataB){const frame={id:'f1',name:'主城',dataUrl:dataA,profile:'emu-ld-960x540'};return {version:4,activeProfile:'emu-ld-960x540',sections:[{id:'daily',scenes:[{id:'s',name:'邮件',frames:[frame,{id:'f2',name:'邮件页',dataUrl:dataB}],steps:[],elements:[],snapshots:[{time:'昨天',recipe:{frames:[clone(frame)],elements:[],steps:[],snapshots:[]}}]}]},{id:'dunhuang',scenes:[]},{id:'event',scenes:[]}],active:{sectionId:'daily',sceneId:'s',frameId:'f1'}};}
(async()=>{
 const indexedDB=fakeIndexedDB(),data={'auto-sgs-workbench-v3':'{"version":3,"sections":[]}'},env={indexedDB,console,localStorage:{fail:false,getItem:key=>Object.prototype.hasOwnProperty.call(data,key)?data[key]:null,setItem(key,value){if(this.fail||String(value).includes('data:image/'))throw Error('quota');data[key]=String(value);}}};
 const store=WorkbenchImageStore.create(env),a='data:image/png;base64,'+'A'.repeat(200000),b='data:image/png;base64,'+'B'.repeat(200000),current=project(a,b);
 let encoderSawImage=false;
 await store.saveProject(current,V4,function(value){encoderSawImage=encoderSawImage||JSON.stringify(value).includes('data:image/');return clone(value);});
 assert.strictEqual(encoderSawImage,false,'编码回调不应再克隆整份截图正文');
 const compact=JSON.parse(data[V4]),scene=compact.sections[0].scenes[0],oldKey=scene.frames[0].imageKey;
 assert(data[V4].length<10000,'localStorage 不应再保存图片正文');assert(!data[V4].includes(a));assert.strictEqual(scene.frames[0].dataUrl,'');assert(oldKey);assert.strictEqual(current.sections[0].scenes[0].frames[0].dataUrl,a,'内存图片不得被压缩保存清除');assert.strictEqual(indexedDB.records.size,3,'场景和快照图片均应入库');
 const restored=clone(compact);await WorkbenchImageStore.create(env).hydrateProject(restored);assert.strictEqual(restored.sections[0].scenes[0].frames[0].dataUrl,a);assert.strictEqual(restored.sections[0].scenes[0].frames[1].dataUrl,b);assert.strictEqual(restored.sections[0].scenes[0].snapshots[0].recipe.frames[0].dataUrl,a);
 const recordCount=indexedDB.records.size;current.sections[0].scenes[0].steps.push({type:'waitMs',ms:100});await store.saveProject(current,V4,clone);assert.strictEqual(indexedDB.records.size,recordCount,'仅修改步骤不得重复写入截图');
 const beforeFailure=data[V4],changed='data:image/png;base64,'+'C'.repeat(200000);current.sections[0].scenes[0].frames[0].dataUrl=changed;env.localStorage.fail=true;await assert.rejects(store.saveProject(current,V4,clone),/quota/);assert.strictEqual(data[V4],beforeFailure,'配置写入失败不得覆盖旧引用');assert.strictEqual(indexedDB.records.get(oldKey).dataUrl,a,'失败保存不得覆盖旧截图');
 const afterFailure=clone(JSON.parse(beforeFailure));await WorkbenchImageStore.create(env).hydrateProject(afterFailure);assert.strictEqual(afterFailure.sections[0].scenes[0].frames[0].dataUrl,a,'失败后旧配置仍能恢复旧图');
 env.localStorage.fail=false;current.sections[0].scenes[0].frames[0].imageKey=oldKey;await store.saveProject(current,V4,clone);const latest=JSON.parse(data[V4]),newKey=latest.sections[0].scenes[0].frames[0].imageKey;assert.notStrictEqual(newKey,oldKey,'同引用的新图片内容必须使用新键');const changedReload=clone(latest);await WorkbenchImageStore.create(env).hydrateProject(changedReload);assert.strictEqual(changedReload.sections[0].scenes[0].frames[0].dataUrl,changed);
 indexedDB.records.delete(newKey);await store.saveProject(current,V4,clone);const repaired=clone(JSON.parse(data[V4]));await WorkbenchImageStore.create(env).hydrateProject(repaired);assert.strictEqual(repaired.sections[0].scenes[0].frames[0].dataUrl,changed,'页面打开期间图片被清理后，保存应从内存恢复记录再写引用');
 const removedKey=latest.sections[0].scenes[0].frames[1].imageKey;current.sections[0].scenes[0].frames.splice(1,1);await store.saveProject(current,V4,clone);assert(!indexedDB.records.has(removedKey),'不再被配置或快照引用的图片应清理');
 const missing=clone(JSON.parse(data[V4])),missingKey=missing.sections[0].scenes[0].frames[0].imageKey,beforeMissing=data[V4];indexedDB.records.delete(missingKey);await assert.rejects(WorkbenchImageStore.create(env).hydrateProject(missing),/截图存储缺失/);assert.strictEqual(data[V4],beforeMissing,'缺图时不得改写配置');
 console.log('PASS IndexedDB 截图迁移、重载、去重、失败原子性、内容变更和引用清理');
})().catch(error=>{console.error(error);process.exitCode=1;});
