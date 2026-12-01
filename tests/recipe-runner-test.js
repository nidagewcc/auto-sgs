'use strict';
const assert = require('assert');
const planModule = require('../recipe/plan');
const interpreter = require('../recipe/interpreter');
const visionModule = require('../recipe/vision');
const PROFILE = 'emu-ld-960x540';
const ref = 'template_mail';
function fixture(steps) {
  const consumes = { stamina:false, energy:false, sycee:false, fodder:false, jadeOrPay:false };
  const scene = { id:'scene_test', consumes, branches:[], steps:steps || [
    { id:'wait', type:'waitImage', ref, timeoutMs:8000, threshold:0.85, enabled:true, optional:false },
    { id:'tap', type:'tap', target:{ kind:'image', ref }, enabled:true, optional:false }
  ], elements:[{ id:ref, kind:'template', bindings:{ [PROFILE]:{ rect:[344,413,369,430], threshold:0.85, template:{ asset:'assets/' + PROFILE + '/' + ref + '.png' } } } }] };
  const manifest = { schema:'sgs-workbench/recipe-package', schemaVersion:1, packageId:'pkg-20261201-213548',
    scenes:[{ id:'scene_test', profileStatus:{ [PROFILE]:'bound' } }],
    files:[{ path:'recipe.json', sha256:'a'.repeat(64), bytes:10 }, { path:'assets/' + PROFILE + '/' + ref + '.png', sha256:'b'.repeat(64), bytes:20 }] };
  return { manifest, recipe:{ scenes:[scene] } };
}
function validPlan(steps) { const f = fixture(steps); return planModule.build(f.manifest, f.recipe, 'scene_test'); }
const plan = validPlan();
assert.strictEqual(plan.steps.length, 2);
assert.strictEqual(plan.elements[ref].threshold, 0.85);
assert.throws(() => validPlan([]), /没有可执行步骤/);
assert.throws(() => validPlan([{ type:'tap', target:{ kind:'image', ref:'missing' } }]), /模板不存在/);
assert.throws(() => validPlan([{ type:'tap', target:{ kind:'point', x:10, y:10 } }]), /只允许点击识别成功的模板/);
assert.throws(() => validPlan([{ type:'swipe', from:{x:1,y:1}, to:{x:2,y:2} }]), /不支持的步骤/);
assert.throws(() => validPlan([{ type:'waitImage', ref, timeoutMs:8000, threshold:0 }]), /阈值无效/);
const consuming = fixture(); consuming.recipe.scenes[0].consumes.sycee = true;
assert.throws(() => planModule.build(consuming.manifest, consuming.recipe, 'scene_test'), /不消耗资源/);
function image(width, height) { return { width, height, recycled:0, getWidth() { return this.width; }, getHeight() { return this.height; }, recycle() { this.recycled++; } }; }
function makeVision(planValue, overrides = {}) {
  const calls = { clicks:[], frames:[], clips:[], finds:0 };
  let stopped = false;
  const io = {
    capture() { const frame = image(960,540); calls.frames.push(frame); return { image:frame, path:'/run/shot-' + calls.frames.length + '.png' }; },
    template(element) { if (!this.templates) this.templates = {}; if (!this.templates[element.id]) this.templates[element.id] = image(element.rect[2]-element.rect[0], element.rect[3]-element.rect[1]); return this.templates[element.id]; },
    clip(frame, x, y, w, h) { const clipped = image(w,h); calls.clips.push(clipped); return clipped; },
    findImage() { calls.finds++; return { x:0, y:0 }; },
    click(x,y) { calls.clicks.push([x,y]); return true; },
    currentPackage() { return 'com.sanguosha.mjz.mi'; },
    checkStop() { if (stopped) { const error = new Error('stopped'); error.code = 'STOPPED'; throw error; } },
    sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }, log() {}
  };
  Object.assign(io, overrides);
  return { vision:visionModule.create(io), calls, stop() { stopped = true; }, io };
}
const success = makeVision(plan);
const events = interpreter.execute(plan, success.vision);
assert.deepStrictEqual(success.calls.clicks, [[357,422]]);
assert.strictEqual(success.calls.finds, 2);
assert.strictEqual(events.filter(x => x.type === 'tap:done').length, 1);
assert(success.calls.frames.every(x => x.recycled === 1));
assert(success.calls.clips.every(x => x.recycled === 1));
const missing = makeVision(validPlan([{ type:'tap', target:{kind:'image',ref} }]), { findImage() { return null; } });
assert.throws(() => interpreter.execute(validPlan([{ type:'tap', target:{kind:'image',ref} }]), missing.vision), /未找到模板/);
assert.strictEqual(missing.calls.clicks.length, 0);
const transientPlan = validPlan([{ type:'tap', target:{kind:'image',ref} }]);
let transientAttempts = 0;
const transient = makeVision(transientPlan, { findImage() { return ++transientAttempts === 1 ? null : {x:0,y:0}; } });
interpreter.execute(transientPlan, transient.vision);
assert.deepStrictEqual(transient.calls.clicks, [[357,422]]);
assert.strictEqual(transientAttempts, 2);
const outside = makeVision(validPlan([{ type:'tap', target:{kind:'image',ref} }]), { currentPackage() { return 'com.android.launcher'; } });
assert.throws(() => interpreter.execute(validPlan([{ type:'tap', target:{kind:'image',ref} }]), outside.vision), /游戏不在前台/);
assert.strictEqual(outside.calls.clicks.length, 0);
const stoppedPlan = validPlan([{ type:'tap', target:{kind:'image',ref} }]);
const stopped = makeVision(stoppedPlan, { findImage() { stoppedControl.stop(); return {x:0,y:0}; } });
const stoppedControl = stopped;
assert.throws(() => interpreter.execute(stoppedPlan, stopped.vision), error => error.code === 'STOPPED');
assert.strictEqual(stopped.calls.clicks.length, 0);
const broken = makeVision(stoppedPlan, { findImage() { throw new Error('native find failed'); } });
assert.throws(() => interpreter.execute(stoppedPlan, broken.vision), /native find failed/);
assert.strictEqual(broken.calls.clicks.length, 0);
assert(broken.calls.frames.every(x => x.recycled === 1));
console.log('recipe plan/interpreter/vision: success and zero-click failure cases OK');
