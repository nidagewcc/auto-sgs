'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const KEY = 'auto-sgs-workbench-v4', EMU = 'emu-ld-960x540', REAL = 'device-real-2772x1280';
class E {
  constructor() { this.children = []; this.dataset = {}; this.classList = { add() {}, toggle() {}, remove() {} }; this.style = {}; this.value = ''; this.tagName = 'DIV'; this.open = false; }
  appendChild(x) { this.children.push(x); return x; }
  insertBefore(x) { this.children.unshift(x); return x; }
  addEventListener(k, f) { this['on' + k] = f; }
  getContext() { return new Proxy({}, { get: () => () => {} }); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; }
  setPointerCapture() {}
  setAttribute(k, v) { this[k] = v; }
  showModal() { this.open = true; }
  close() { this.open = false; if (this.onclose) this.onclose(); }
  set textContent(v) { this._text = v; this.children = []; }
  get textContent() { return this._text; }
}
function seed() {
  return { version: 4, profiles: [{ id: REAL, frame: { width: 2772, height: 1280 } }, { id: EMU, frame: { width: 960, height: 540 } }], activeProfile: EMU,
    sections: [{ id: 'daily', name: '日常', scenes: [{ version: 3, id: 's', name: '邮件', tier: 'B', entry: {}, onFail: 'abort', frames: [], elements: [], steps: [{ id: 'a', type: 'waitMs', ms: 100 }, { id: 'b', type: 'waitMs', ms: 200 }], branches: [], snapshots: [] }] }, { id: 'dunhuang', name: '敦煌', scenes: [] }, { id: 'event', name: '活动', scenes: [] }], active: { sectionId: 'daily', sceneId: 's', frameId: null } };
}
(async () => {
  const raw = JSON.stringify(seed()), data = { [KEY]: raw }, nodes = {}, alerts = [], calls = [], windowHandlers = {};
  let controlled = false, flowOptions = null, destroyed = 0, created = 0;
  const localStorage = { get length() { return Object.keys(data).length; }, key: i => Object.keys(data)[i], getItem: key => Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null, setItem: (key, value) => { data[key] = String(value); } };
  function persist(call, project) { const output = call.encode(project); localStorage.setItem(call.key, JSON.stringify(output)); }
  const imageStore = {
    hydrateProject: async project => project,
    saveProject: (project, key, encode) => {
      const call = { project, key, encode }; calls.push(call);
      if (!controlled) { persist(call, project); return Promise.resolve(); }
      return new Promise((resolve, reject) => {
        call.finish = () => { try { persist(call, project); resolve(); } catch (error) { reject(error); } };
        call.fail = reject;
      });
    },
  };
  const document = { activeElement: null, addEventListener() {}, getElementById: id => nodes[id] || (nodes[id] = new E()), createElement: () => new E(), querySelectorAll: () => [], querySelector: () => new E() };
  const ctx = {
    WorkbenchGeometry: require('./profile-geometry.js'), WorkbenchImageStore: imageStore, WorkbenchFlowModel: require('./flow-model.js'), AutoSGSX6: {},
    WorkbenchFlowEditor: { create: options => { created++; flowOptions = options; return { destroy: () => { destroyed++; } }; } },
    document, localStorage, console, alert: x => alerts.push(x), confirm: () => true, prompt: () => null, Image: function () {}, FileReader: class {}, setTimeout, Blob, URL, Math, Date, JSON, Number, Array, Promise, Set, Map,
    window: { addEventListener: (name, handler) => { windowHandlers[name] = handler; } },
  };
  await vm.runInNewContext(fs.readFileSync('workbench/app.js', 'utf8'), ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.strictEqual(nodes.openFlow.disabled, false);
  nodes.openFlow.onclick();
  assert(flowOptions && nodes.flowDialog.open && created === 1, '节点画布应通过现有应用入口打开');
  const reordered = [flowOptions.scene.steps[1], flowOptions.scene.steps[0]];
  assert.strictEqual(await flowOptions.onChange({ steps: reordered, layout: { version: 1, positions: {} } }), true);
  let saved = JSON.parse(data[KEY]);
  assert.deepStrictEqual(Array.from(saved.sections[0].scenes[0].steps, step => step.id), ['b', 'a'], '画布 onChange 必须保存新步骤顺序');
  assert(saved.sections[0].scenes[0].flowLayout, '节点布局应保存在工作台配置中');

  controlled = true;
  nodes.description.value = '等待中的普通保存'; nodes.description.oninput();
  await new Promise(resolve => setImmediate(resolve));
  const ordinary = calls[calls.length - 1];
  assert(ordinary.finish, '普通保存应停在可控异步存储中');
  nodes.profileSelect.value = REAL;
  const switching = nodes.profileSelect.onchange();
  assert.strictEqual(destroyed, 1, '设备切换必须先关闭旧画布');
  ordinary.finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.strictEqual(JSON.parse(data[KEY]).activeProfile, EMU, '较后的设备切换不得篡改更早普通保存的配置标识');
  const switchSave = calls[calls.length - 1];
  assert(switchSave.fail && switchSave !== ordinary, '设备切换应进入自己的保存请求');
  controlled = false;
  switchSave.fail(Error('模拟切换保存失败'));
  await switching;
  await new Promise(resolve => setImmediate(resolve));
  assert(alerts.some(message => message.includes('切换失败')));
  assert.strictEqual(JSON.parse(data[KEY]).activeProfile, EMU, '切换失败及后续刷新后仍应保持原设备配置');
  nodes.openFlow.onclick();
  assert.strictEqual(created, 2, '旧画布销毁后应能重新打开，不得残留失效实例');

  controlled = true;
  const pendingSave = flowOptions.onChange({ steps: reordered, layout: { version: 1, positions: {} } });
  await new Promise(resolve => setImmediate(resolve));
  let prevented = false;
  windowHandlers.beforeunload({ preventDefault: () => { prevented = true; } });
  assert(prevented, '有未保存节点修改时必须触发离开警告');
  controlled = false;
  calls[calls.length - 1].finish();
  assert.strictEqual(await pendingSave, true);
  prevented = false;
  windowHandlers.beforeunload({ preventDefault: () => { prevented = true; } });
  assert.strictEqual(prevented, false, '保存完成后不应继续阻止离开页面');
  console.log('PASS 工作台画布保存接线、设备切换竞态、旧实例销毁和未保存离开警告');
})().catch(error => { console.error(error); process.exitCode = 1; });
