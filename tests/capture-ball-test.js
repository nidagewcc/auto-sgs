'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const state = require('../capture/state');
const source = fs.readFileSync(require('path').join(__dirname, '../capture/runtime.js'), 'utf8');
function section(a,b) { const i=source.indexOf(a),j=source.indexOf(b,i+a.length); assert(i>=0&&j>i); return source.slice(i,j); }
assert(source.includes("box.setText('截图')"));
const touch=section('onTouch:function (v, event) {','\n            }}));').replace('onTouch:function','function');
let shots=0, moves=0, saved=[];
const ctx={lp:{x:10,y:10},sx:0,sy:0,bx:0,by:0,moved:false,maxX:100,maxY:100,Math,px:x=>x,threads:{start:f=>f()},shot:()=>shots++,wm:{updateViewLayout(){moves++;}},prefs:{edit(){return {putInt(k,v){saved.push([k,v]);return this;},apply(){}};}}};
vm.createContext(ctx); const onTouch=vm.runInContext('('+touch+'})',ctx);
function ev(a,x=0,y=0){return {getAction:()=>a,getRawX:()=>x,getRawY:()=>y};}
onTouch({},ev(0)); onTouch({},ev(1)); onTouch({},ev(0)); onTouch({},ev(1)); assert.equal(shots,2,'each undragged release invokes only shot');
onTouch({},ev(0)); onTouch({},ev(2,30,20)); onTouch({},ev(1,30,20)); assert.equal(moves,1); assert.equal(shots,2); assert.deepEqual(saved,[['x',40],['y',30]]);
const shotSource=section('    function shot() {','    function cleanReceipts()');
let order=[], files=new Set(), geometry=true, shellFail=false, recording;
const c={mutex:{tryLock:()=>true,unlock:()=>order.push('unlock')},recoveryLocked:false,current:null,dir:'/d',captureState:state,now:()=>'',safe:x=>x,java:{io:{File:function(p){this.exists=()=>files.has(p);this.isFile=()=>files.has(p);this.delete=()=>files.delete(p);this.renameTo=dest=>{if(!files.has(p)||files.has(dest.path))return false;files.delete(p);files.add(dest.path);return true;};this.path=p;}}},setBallVisible:v=>order.push(v?'show':'hide'),sleep:()=>order.push('wait'),shell:()=>{order.push('capture');files.add('/d/001.png.tmp');if(shellFail) throw Error('shell');return {code:0};},pngGeometry:()=>geometry ? {width:960,height:540} : {width:540,height:960},save:()=>order.push('save'),paint(){},toast:x=>order.push('toast:'+x),console,markFailed:()=>order.push('failed')};
vm.createContext(c); vm.runInContext(shotSource,c);
c.shot(); assert.deepEqual(order,['toast:未开始采集','unlock']); assert.equal(files.size,0);
recording=state.start('s','ld-5554','id',''); c.current=recording; order=[]; geometry=false; c.shot(); assert.equal(c.current.state,'recording'); assert.equal(c.current.frameCount,0); assert.deepEqual(c.current.rejected,[{at:'',reason:'geometry',width:540,height:960}]); assert(order.includes('save')); assert.equal(files.size,0); assert(order.includes('toast:截图尺寸不符，请切换横屏')); assert(!order.includes('failed'));
order=[]; geometry=true; c.shot(); assert.deepEqual(order,['hide','wait','capture','show','save','toast:s 已存 001','unlock']); assert(files.has('/d/001.png'));
files.clear(); c.current=recording; order=[]; shellFail=true; c.shot(); assert.deepEqual(order,['hide','wait','capture','show','failed','unlock']); assert.equal(files.size,0);
files.clear(); order=[]; shellFail=false; c.setBallVisible=v=>{order.push(v?'show':'hide');if(v)throw Error('restore');}; c.shot(); assert.deepEqual(order,['hide','wait','capture','show','show','failed','unlock']); assert.equal(files.size,0);
console.log('capture button, rejection and hide/restore: ok');
