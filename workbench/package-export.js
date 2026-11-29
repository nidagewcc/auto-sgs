/* 离线工程交换文件：不计算哈希，不执行设备操作。 */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.WorkbenchPackageExport=factory();}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function timestamp(now){function p(n){return String(n).padStart(2,'0');}return now.getFullYear()+p(now.getMonth()+1)+p(now.getDate())+'-'+p(now.getHours())+p(now.getMinutes())+p(now.getSeconds());}
  async function build(project,sectionId,sceneId,crop,now){
    var profile=project.activeProfile,sec=project.sections.find(function(s){return s.id===sectionId;}),scene=sec&&sec.scenes.find(function(s){return s.id===sceneId;});
    if(!scene)throw Error('请先选择场景');
    var profiles=clone(project.profiles||[]),selected=profiles.find(function(p){return p.id===profile;});
    if(!selected||profile!=='emu-ld-960x540')throw Error('请选择模拟器配置导出');
    var assets={},counts={bound:0,draft:0,missing:0}, elements=[];
    for(var i=0;i<scene.elements.length;i++){
      var source=scene.elements[i],binding=source.bindings&&source.bindings[profile],status=binding&&binding.status==='bound'?'bound':binding?'draft':'missing';counts[status]++;
      var element={id:source.ref,kind:source.kind,bindings:{}};
      if(source.text!==undefined)element.text=source.text;
      if(binding){var b=clone(binding);delete b.status;delete b.frameId;delete b.filename;delete b.assetRef;
        if(source.kind==='template'&&status==='bound'){
          if(!/^[a-z0-9._-]+$/.test(source.ref||''))throw Error('素材标识无效');
          var frame=(scene.frames||[]).find(function(f){return f.id===binding.frameId&&f.profile===profile;});
          if(!frame||!frame.dataUrl||!Array.isArray(binding.rect))throw Error('参考图缺少截图或区域：'+source.ref);
          var key='assets/'+profile+'/'+source.ref+'.png';assets[key]=await crop(frame,binding.rect,selected.frame);b.template={asset:key};
        }
        element.bindings[profile]=b;
      }
      elements.push(element);
    }
    var status=counts.missing?'missing':counts.draft?'draft':'bound';
    var consumes=scene.consumes;
    if(!consumes||consumes.jadeOrPay!==false)throw Error('场景缺少明确的资源与付费安全声明');
    var exportedAt=(now||new Date()).toISOString(),packageId='pkg-'+timestamp(now||new Date());
    var manifest={schema:'sgs-workbench/recipe-package',schemaVersion:1,packageId:packageId,exportedAt:exportedAt,profiles:profiles,scenes:[{id:scene.id,name:scene.name,section:sec.id,profileStatus:{},consumes:clone(consumes)}]};
    manifest.scenes[0].profileStatus[profile]=status;
    var s={id:scene.id,name:scene.name,section:sec.id,consumes:clone(consumes),elements:elements,steps:clone(scene.steps||[]),branches:clone(scene.branches||[])};
    return {format:'sgs-workbench/engineer-package',formatVersion:1,manifest:manifest,recipe:{scenes:[s]},assets:assets,profileCounts:counts};
  }
  return {build:build};
}));
