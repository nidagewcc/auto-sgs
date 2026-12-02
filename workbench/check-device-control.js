'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
class E{constructor(){this.children=[];this.dataset={};this.style={};this.value='';this.disabled=false;}addEventListener(name,fn){this['on'+name]=fn;}set textContent(value){this._text=String(value);}get textContent(){return this._text||'';}}
(async()=>{
 const nodes={},calls=[],responses=[],confirms=[];const document={getElementById:id=>nodes[id]||(nodes[id]=new E),querySelectorAll:()=>[]};
 responses.push({body:{ok:true}});
 const context={AutoSGSControlConfig:{url:'http://127.0.0.1:17863',token:'test'},WorkbenchApp:{getControlContext:()=>({sceneId:'scene_mail',sceneName:'邮件',profile:'emu-ld-960x540',readOnly:false}),getElementName:ref=>ref==='tpl_mail'?'邮件入口':ref,buildPackage:async()=>({format:'test'}),importFrames:async()=>1},document,localStorage:{getItem:()=>null,setItem(){}},fetch:async(url,options)=>{calls.push({url,options});const next=responses.shift();if(!next)throw Error('unexpected fetch');return {ok:next.httpOk!==false,json:async()=>next.body};},confirm:message=>{confirms.push(message);return true;},console,setTimeout};
 vm.runInNewContext(fs.readFileSync('workbench/device-control.js','utf8'),context);nodes.deviceSerial.value='emulator-5554';
 async function flush(){for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));}
 async function click(id,body){responses.push({body});nodes[id].onclick();await flush();}
 await flush();assert(nodes.controlService.textContent.includes('已连接'));assert(!nodes.controlScene.textContent.includes('内部 ID'));
 await click('controlStatus',{ok:false,instances:{code:1,stdout:'offline',stderr:'daemon started'},recipe:{code:0,stdout:'{"online":false,"busy":false}'}});assert(nodes.controlLog.textContent.includes('没有连接到在线模拟器'));assert(!nodes.controlLog.textContent.includes('daemon started'));
 await click('controlStatus',{ok:false,instances:{code:0,stdout:'[]'},recipe:{code:0,stdout:'{"online":false,"busy":false}'}});assert(nodes.controlLog.textContent.includes('_recipe.js'));
 await click('controlCheck',{ok:true,result:{state:'checked',error:null,match:null,events:[{type:'check',ref:'tpl_mail'}]}});assert(nodes.controlLog.textContent.includes('当前画面没有找到「邮件入口」'));assert(nodes.controlLog.textContent.includes('没有点击'));
 await click('controlCheck',{ok:true,result:{state:'checked',error:null,match:{x:357,y:422},events:[{type:'check',ref:'tpl_mail'}]}});assert(nodes.controlLog.textContent.includes('(357, 422)'));
 await click('controlDeploy',{ok:true,packageId:'pkg-20261202-120000',cleanupWarning:false});assert(nodes.controlLog.textContent.includes('当前场景已部署到模拟器'));assert(nodes.controlLog.textContent.includes('pkg-20261202-120000'));assert(calls.some(call=>call.options&&call.options.body&&call.options.body.includes('"action":"deploy"')));
 await click('controlRun',{ok:true,result:{state:'succeeded',error:null}});assert(nodes.controlLog.textContent.includes('场景运行完成'));assert(confirms[0].includes('尚未部署的修改不会生效'));
 await click('controlStop',{ok:true,result:{requested:true,alreadyPending:false}});assert(nodes.controlLog.textContent.includes('停止请求已发送'));assert(nodes.controlLog.textContent.includes('不关闭游戏或 AutoJs6'));
 assert(!nodes.controlLog.textContent.includes('"result"')&&!nodes.controlLog.textContent.includes('"ok"'),'结果区不得展示大 JSON');
 const html=fs.readFileSync('workbench/index.html','utf8');assert(html.includes('1. 部署当前场景到模拟器'));assert(html.includes('2. 检查首个参考图'));assert(html.includes('3. 运行已部署场景'));assert(html.includes('停止场景运行'));assert(!html.includes('<pre id="controlLog"'));
 console.log('PASS 设备场景操作文案、可读状态、检查语义和无 JSON 结果区');
})().catch(error=>{console.error(error);process.exitCode=1;});
