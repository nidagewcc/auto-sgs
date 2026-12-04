/* 截图保存在 IndexedDB；localStorage 只保存配置和图片引用。 */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(root);else root.WorkbenchImageStore=factory(root);}(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  var DB_NAME='auto-sgs-workbench-images',STORE='frames',V3KEY='auto-sgs-workbench-v3',V4KEY='auto-sgs-workbench-v4';
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function validKey(key){return typeof key==='string'&&/^img_[a-z0-9_]+$/.test(key);}
  function imageKey(){return 'img_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12)+'_'+Math.random().toString(36).slice(2,12);}
  function walkFrames(project,visit){
    function scene(value){(value.frames||[]).forEach(visit);(value.snapshots||[]).forEach(function(item){if(item.recipe)scene(item.recipe);});}
    (project.sections||[]).forEach(function(section){(section.scenes||[]).forEach(scene);});
  }
  function create(env){
    var dbPromise=null,verified=new Map();
    function open(){
      if(dbPromise)return dbPromise;
      dbPromise=new Promise(function(resolve,reject){
        if(!env.indexedDB){reject(Error('当前浏览器不支持 IndexedDB，无法外置保存截图；请使用新版 Chrome 或 Edge'));return;}
        var request=env.indexedDB.open(DB_NAME,1);
        request.onupgradeneeded=function(){var db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'key'});};
        request.onsuccess=function(){resolve(request.result);};
        request.onerror=function(){reject(request.error||Error('截图数据库打开失败'));};
        request.onblocked=function(){reject(Error('截图数据库被其他页面占用，请关闭旧工作台页面后重试'));};
      });
      return dbPromise;
    }
    function request(idbRequest){return new Promise(function(resolve,reject){idbRequest.onsuccess=function(){resolve(idbRequest.result);};idbRequest.onerror=function(){reject(idbRequest.error||Error('截图数据库读写失败'));};});}
    function completed(tx){return new Promise(function(resolve,reject){tx.oncomplete=function(){resolve();};tx.onerror=function(){reject(tx.error||Error('截图数据库事务失败'));};tx.onabort=function(){reject(tx.error||Error('截图数据库事务已中止'));};});}
    async function withStore(mode,operation){
      var db=await open(),tx=db.transaction(STORE,mode),done=completed(tx);
      try{var result=await operation(tx.objectStore(STORE));await done;return result;}
      catch(error){try{tx.abort();}catch(_){}try{await done;}catch(_){}throw error;}
    }
    async function hydrateProject(project){
      var frames=[];walkFrames(project,function(frame){if(!frame.dataUrl&&validKey(frame.imageKey))frames.push(frame);});
      if(!frames.length)return project;
      await withStore('readonly',async function(store){
        for(var i=0;i<frames.length;i++){
          var record=await request(store.get(frames[i].imageKey));
          if(!record||typeof record.dataUrl!=='string'||record.dataUrl.indexOf('data:image/')!==0)throw Error('截图存储缺失：'+(frames[i].name||frames[i].id)+'；原配置未覆盖，请从已导出的配置恢复');
          frames[i].dataUrl=record.dataUrl;
        }
      });
      frames.forEach(function(frame){verified.set(frame.imageKey,frame.dataUrl);});
      return project;
    }
    async function ensureImages(project){
      while(true){
        var pending=[];walkFrames(project,function(frame){if(frame.dataUrl&&(!validKey(frame.imageKey)||verified.get(frame.imageKey)!==frame.dataUrl))pending.push(frame);});
        if(!pending.length){
          var trusted=[];walkFrames(project,function(frame){if(frame.dataUrl&&validKey(frame.imageKey)&&verified.get(frame.imageKey)===frame.dataUrl)trusted.push(frame);});
          if(!trusted.length)return;
          var missing=[];
          await withStore('readonly',async function(store){var keys=new Set(await request(store.getAllKeys()));trusted.forEach(function(frame){if(!keys.has(frame.imageKey))missing.push(frame);});});
          missing.forEach(function(frame){verified.delete(frame.imageKey);});
          var changed=false;walkFrames(project,function(frame){if(frame.dataUrl&&verified.get(frame.imageKey)!==frame.dataUrl)changed=true;});
          if(!changed)return;
          continue;
        }
        var confirmed=[];
        await withStore('readwrite',async function(store){
          for(var i=0;i<pending.length;i++){
            var frame=pending[i],key=frame.imageKey;
            if(validKey(key)){
              var old=await request(store.get(key));
              if(old&&old.dataUrl===frame.dataUrl){confirmed.push({key:key,dataUrl:frame.dataUrl});continue;}
            }
            key=imageKey();frame.imageKey=key;
            await request(store.put({key:key,dataUrl:frame.dataUrl}));
            confirmed.push({key:key,dataUrl:frame.dataUrl});
          }
        });
        confirmed.forEach(function(item){verified.set(item.key,item.dataUrl);});
      }
    }
    function compactProject(project){
      walkFrames(project,function(frame){if(frame.dataUrl&&!validKey(frame.imageKey))throw Error('截图尚未安全写入 IndexedDB：'+(frame.name||frame.id));});
      return JSON.parse(JSON.stringify(project,function(key,value){
        if(key==='dataUrl'&&typeof value==='string')return '';
        return value;
      }));
    }
    function parse(key){try{var raw=env.localStorage.getItem(key);return raw?JSON.parse(raw):null;}catch(_){return null;}}
    async function prune(current){
      var referenced=new Set();[current,parse(V3KEY),parse(V4KEY)].forEach(function(project){if(project)walkFrames(project,function(frame){if(validKey(frame.imageKey))referenced.add(frame.imageKey);});});
      var removed=[];
      await withStore('readwrite',async function(store){var keys=await request(store.getAllKeys());for(var i=0;i<keys.length;i++){if(!referenced.has(keys[i])){await request(store.delete(keys[i]));removed.push(keys[i]);}}});
      removed.forEach(function(key){verified.delete(key);});
    }
    async function saveProject(project,storageKey,encode){
      await ensureImages(project);
      var compact=compactProject(project),encoded=encode?encode(compact):compact;
      env.localStorage.setItem(storageKey,JSON.stringify(encoded));
      try{await prune(encoded);}catch(error){if(env.console&&env.console.warn)env.console.warn('截图引用已保存，未使用图片暂未清理：'+error.message);}
      return encoded;
    }
    return {hydrateProject:hydrateProject,saveProject:saveProject};
  }
  var api;
  function lazy(){if(!api)api=create(root);return api;}
  return {create:create,hydrateProject:function(project){return lazy().hydrateProject(project);},saveProject:function(project,key,encode){return lazy().saveProject(project,key,encode);}};
}));
