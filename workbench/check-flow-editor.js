'use strict';
const assert = require('assert');
const fs = require('fs');
const model = require('./flow-model.js');

class E {
  constructor(tag) { this.tagName = (tag || 'div').toUpperCase(); this.children = []; this.dataset = {}; this.classList = { add() {}, remove() {}, toggle() {} }; this.style = {}; this.value = ''; }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener(name, handler) { this['on' + name] = handler; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text || ''; }
}
function find(root, predicate) {
  if (predicate(root)) return root;
  for (const child of root.children || []) { const match = find(child, predicate); if (match) return match; }
  return null;
}
function all(root, predicate, output = []) { if (predicate(root)) output.push(root); (root.children || []).forEach(child => all(child, predicate, output)); return output; }

const listeners = {};
global.document = {
  createElement: tag => new E(tag),
  addEventListener: (name, handler) => { listeners[name] = handler; },
  removeEventListener: name => { delete listeners[name]; },
};
global.window = { setTimeout: fn => { fn(); } };
global.confirm = () => true;

let nextId = 0;
class Cell {
  constructor(meta) { this.id = meta.id || 'cell-' + (++nextId); this.data = meta.data || {}; this.attrs = meta.attrs || {}; this._position = { x: meta.x || 0, y: meta.y || 0 }; }
  getData() { return this.data; }
  replaceData(data) { this.data = data; }
  attr(value) { this.attrs = value; }
  getPosition() { return { ...this._position }; }
  position(x, y) { this._position = { x, y }; return this; }
  isNode() { return false; }
  isEdge() { return false; }
}
class Node extends Cell { isNode() { return true; } }
class Edge extends Cell {
  constructor(meta) { super(meta); this.source = meta.source; this.target = meta.target; }
  getSourceCellId() { return typeof this.source === 'string' ? this.source : this.source.cell; }
  getTargetCellId() { return typeof this.target === 'string' ? this.target : this.target.cell; }
  isEdge() { return true; }
}
class Graph {
  constructor(options) { this.options = options; this.nodes = new Map(); this.edges = new Map(); this.handlers = {}; Graph.instance = this; }
  on(name, handler) { this.handlers[name] = handler; }
  emit(name, args) { if (this.handlers[name]) this.handlers[name](args); }
  addNode(meta) { const node = meta instanceof Node ? meta : new Node(meta); this.nodes.set(node.id, node); return node; }
  addEdge(meta) { const edge = meta instanceof Edge ? meta : new Edge(meta); this.edges.set(edge.id, edge); return edge; }
  removeEdge(edge) { this.edges.delete(typeof edge === 'string' ? edge : edge.id); }
  removeNode(node) {
    const id = typeof node === 'string' ? node : node.id;
    this.nodes.delete(id);
    this.getEdges().filter(edge => edge.getSourceCellId() === id || edge.getTargetCellId() === id).forEach(edge => this.removeEdge(edge));
  }
  getNodes() { return Array.from(this.nodes.values()); }
  getEdges() { return Array.from(this.edges.values()); }
  getCellById(id) { return this.nodes.get(id) || this.edges.get(id); }
  zoomToFit() { this.emit('scale', { sx: 0.8 }); }
  centerContent() {}
  scale() { this.emit('scale', { sx: 1 }); }
  zoom() {}
  dispose() { this.disposed = true; }
}

function boot(steps, saveHandler) {
  const ids = {}, palette = ['waitImage', 'tapImage', 'waitMs'].map(kind => { const button = new E('button'); button.dataset.flowAdd = kind; return button; });
  ['#flowArrange', '#flowFit', '#flowActual', '#flowZoomIn', '#flowZoomOut', '#flowTemplateSelect', '#flowQuickPair'].forEach(selector => { ids[selector] = new E(selector === '#flowTemplateSelect' ? 'select' : 'button'); });
  const root = { querySelectorAll: selector => selector === '[data-flow-add]' ? palette : [], querySelector: selector => ids[selector] };
  const nodes = { container: new E(), inspector: new E(), issues: new E(), status: new E(), zoom: new E() };
  const changes = [];
  const scene = {
    name: '邮件', tier: 'B', steps,
    frames: [
      { id: 'frame', name: '主城截图', dataUrl: 'data:image/png;base64,frame', profile: 'emu-ld-960x540' },
      { id: 'real-frame', name: '真机截图', dataUrl: 'data:image/png;base64,real', profile: 'device-real-2772x1280' },
    ],
    elements: [
      { ref: 'mail', label: '邮件入口', kind: 'template', frameId: 'frame', bindings: { 'emu-ld-960x540': { status: 'bound', frameId: 'frame' } } },
      { ref: 'real-only', label: '真机专用图', kind: 'template', frameId: 'real-frame', bindings: { 'device-real-2772x1280': { status: 'bound', frameId: 'real-frame' } } },
    ],
  };
  let generatedCount = 0;
  const editor = require('./flow-editor.js').create({
    model, X6: { Graph, Shape: { Edge } }, root, container: nodes.container, inspector: nodes.inspector, issues: nodes.issues, status: nodes.status, zoom: nodes.zoom,
    scene, profile: 'emu-ld-960x540', createId: prefix => { generatedCount++; return generatedCount === 1 ? prefix + '-generated' : prefix + '-generated-' + generatedCount; }, onChange: change => { changes.push(change); return saveHandler ? saveHandler(change) : Promise.resolve(true); },
  });
  return { editor, graph: Graph.instance, scene, changes, nodes, palette, ids, templateSelect: ids['#flowTemplateSelect'], quickPair: ids['#flowQuickPair'] };
}

const initial = [
  { id: 'wait', type: 'waitImage', ref: 'mail', timeoutMs: 8000, threshold: 0.85, note: '' },
  { id: 'open', type: 'tap', target: { kind: 'image', ref: 'mail' }, note: '' },
  { id: 'pause', type: 'waitMs', ms: 1000, note: '' },
];
const ui = boot(JSON.parse(JSON.stringify(initial)));
assert.strictEqual(ui.graph.options.autoResize, ui.nodes.container, 'X6 必须监听实际画布容器，而不是包含工具栏的父级');
assert.deepStrictEqual(ui.graph.options.panning.eventTypes, ['leftMouseDown', 'rightMouseDown'], '空白处应可直接左键或右键拖动');
assert.strictEqual(ui.graph.options.panning.modifiers, undefined, '画布平移不应强制按住空格');
assert.strictEqual(ui.graph.options.moveThreshold, 3, '轻微抖动不应被识别为节点拖动');
assert.strictEqual(ui.graph.getNodes().length, 5);
assert.strictEqual(ui.graph.getEdges().length, 4);
assert.deepStrictEqual(ui.editor.getSteps(), initial);
assert(ui.nodes.status.textContent.includes('主链已载入'));
assert(find(ui.nodes.issues, node => (node.textContent || '').includes('主链结构完整')), '有效主链应显示结构检查通过');

ui.templateSelect.value = 'mail';
ui.palette[0].onclick();
assert.strictEqual(ui.editor.getSteps().length, 4);
assert.strictEqual(ui.editor.getSteps()[3].type, 'waitImage');
assert.strictEqual(ui.editor.getSteps()[3].ref, 'mail', '选择参考图后添加的节点应直接携带有效引用');
assert.strictEqual(ui.graph.getEdges().length, 5, '新增节点必须自动接到完成前');
const generated = ui.graph.getCellById(model.nodeId('step-generated'));
assert(generated, '新增节点已加入画布');
assert.deepStrictEqual(generated.getPosition(), { x: 120, y: 730 }, '新动作应与居中的完成节点对齐');
assert.strictEqual(generated.attrs.body.width, 320);
assert.strictEqual(generated.attrs.body.height, 148);
assert.strictEqual(ui.graph.getCellById(model.START).attrs.body.width, 180);
assert.strictEqual(ui.graph.getEdges()[0].attrs.line.stroke, '#68858f');
const reference = find(ui.nodes.inspector, node => node.tagName === 'SELECT');
assert(reference, '新增参考图节点应显示识别物选择框');
assert.deepStrictEqual(all(reference, node => node.tagName === 'OPTION').map(option => option.value), ['', 'mail'], '模拟器画布不得提供真机专属识别物');
reference.value = 'mail'; reference.onchange();
assert.strictEqual(ui.editor.getSteps()[3].ref, 'mail');
assert.strictEqual(generated.attrs.thumb.visibility, 'visible');
assert.strictEqual(generated.attrs.body.stroke, '#72cfb5');
assert(!Object.prototype.hasOwnProperty.call(generated.attrs, 'status'), '节点卡不再显示独立的右上角绑定状态');
assert(generated.attrs.frame.text.includes('截图：'), '来源截图名称应保留在节点内容区内');
assert(find(ui.nodes.inspector, node => node.className === 'flow-preview-card'), '参考图检查器应显示独立截图预览卡');
assert(find(ui.nodes.inspector, node => node.className === 'flow-binding-badge bound' && node.textContent === '已绑定'), '预览卡应显示当前设备绑定状态');
assert(ui.changes.length >= 2, '添加和属性修改都应交给工作台保存');

const reorderEdge = new Edge({ id: 'user-edge', source: { cell: model.nodeId('wait'), port: 'out' }, target: { cell: model.nodeId('pause'), port: 'in' } });
ui.graph.addEdge(reorderEdge); ui.graph.emit('edge:connected', { edge: reorderEdge });
assert.deepStrictEqual(ui.editor.getSteps().map(step => step.id), ['wait', 'pause', 'open', 'step-generated'], '新连线应把目标节点移动到来源节点之后');
assert.strictEqual(ui.graph.getEdges().length, 5, '重排后不得留下分叉或多余连线');
assert.strictEqual(ui.graph.getEdges().some(edge => edge.id === 'user-edge'), false, '临时交互线应重建为规范主链');
const beforeReconnect = ui.editor.getSteps().map(step => step.id);
const reconnected = ui.graph.getEdges()[0];
reconnected.source = { cell: model.nodeId('open'), port: 'out' }; reconnected.target = { cell: model.nodeId('wait'), port: 'in' };
ui.graph.emit('edge:connected', { edge: reconnected, isNew: false });
assert.deepStrictEqual(ui.editor.getSteps().map(step => step.id), beforeReconnect, '旧连线重接必须恢复原主链，不得被误当成重排命令');

const pause = ui.graph.getCellById(model.nodeId('pause'));
ui.graph.emit('node:click', { node: pause });
const seconds = find(ui.nodes.inspector, node => node.tagName === 'INPUT' && node.type === 'number');
assert(seconds); seconds.value = '2.5'; seconds.onchange();
assert.strictEqual(ui.editor.getSteps().find(step => step.id === 'pause').ms, 2500);
pause.position(333, 444); ui.graph.emit('node:moved', { node: pause });
assert.deepStrictEqual(ui.changes[ui.changes.length - 1].layout.positions[model.nodeId('pause')], { x: 333, y: 444 });
assert.strictEqual(ui.changes[ui.changes.length - 1].layoutOnly, true, '单纯移动节点应走轻量布局保存');

ui.graph.emit('node:click', { node: ui.graph.getCellById(model.nodeId('open')) });
const remove = find(ui.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '删除此节点');
assert(remove); remove.onclick();
assert.deepStrictEqual(ui.editor.getSteps().map(step => step.id), ['wait', 'pause', 'step-generated']);
assert.strictEqual(ui.graph.getCellById(model.nodeId('open')), undefined);
assert.strictEqual(ui.graph.getEdges().length, 4, '删除节点后必须自动补线');

ui.graph.emit('node:click', { node: ui.graph.getCellById(model.START) });
assert.strictEqual(find(ui.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '删除此节点'), null, '开始节点不能删除');
ui.ids['#flowArrange'].onclick();
assert.deepStrictEqual(ui.graph.getCellById(model.START).getPosition(), { x: 190, y: 40 });
assert.strictEqual(ui.editor.getSteps().length, 3, '自动整理不得改变步骤');
assert.strictEqual(ui.nodes.zoom.textContent, '80%');
ui.editor.destroy();
assert(ui.graph.disposed);
assert(ui.palette.every(button => button.onclick === null) && Object.values(ui.ids).every(button => button.onclick === null), '关闭画布必须释放静态按钮对场景和 Graph 的引用');
assert.strictEqual(ui.templateSelect.onchange, null, '关闭画布必须释放参考图选择框');
assert.strictEqual(listeners.keydown, undefined, '关闭画布必须移除键盘监听');

const legacy = { id: 'legacy', type: 'waitText', textRef: 'text', text: '完成', region: [0, 0, 10, 10], timeoutMs: 1000, extra: { keep: true } };
const old = boot([legacy]);
assert.deepStrictEqual(old.editor.getSteps(), [legacy], '旧版步骤在编辑器操作前后均须保留');
assert(find(old.nodes.issues, node => (node.textContent || '').includes('尚未接入真实运行器')));
old.graph.emit('node:click', { node: old.graph.getCellById(model.nodeId('legacy')) });
assert(find(old.nodes.inspector, node => (node.textContent || '').includes('高级：手动编辑步骤')));
old.editor.destroy();

const quick = boot([]);
assert.deepStrictEqual(all(quick.templateSelect, node => node.tagName === 'OPTION').map(option => option.value), ['', 'mail'], '快速生成列表应列出当前设备的全部模板');
quick.quickPair.onclick();
assert.strictEqual(quick.editor.getSteps().length, 0, '未选择参考图时不得生成空白等待和点击');
quick.palette[0].onclick();
assert.strictEqual(quick.editor.getSteps().length, 0, '单个图片动作同样不得在未选择参考图时生成空引用节点');
assert(quick.nodes.status.textContent.includes('请先在左侧选择'), '未选参考图应给出明确提示');
quick.templateSelect.value = 'mail';
const quickChanges = quick.changes.length;
quick.quickPair.onclick();
const pairSteps = quick.editor.getSteps();
assert.deepStrictEqual(pairSteps.map(step => step.type), ['waitImage', 'tap'], '一次生成等待并点击两个动作');
assert.deepStrictEqual(pairSteps.map(step => step.type === 'tap' ? step.target.ref : step.ref), ['mail', 'mail'], '快速生成的两个节点必须自动填入选中的参考图');
assert.strictEqual(quick.changes.length, quickChanges + 1, '一对节点应一次性提交保存，避免中间状态');
assert.strictEqual(quick.graph.getEdges().length, 3, '快速生成后仍应是一条完整顺序主链');
quick.editor.destroy();

const insertion = boot(JSON.parse(JSON.stringify(initial)));
insertion.graph.emit('edge:click', { edge: insertion.graph.getEdges()[1] });
assert(find(insertion.nodes.inspector, node => (node.textContent || '').includes('在两步之间插入')), '点击连线应打开连线插入面板');
const insertWait = find(insertion.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '＋ 固定等待');
assert(insertWait, '连线面板应提供固定等待插入');
insertWait.onclick();
assert.deepStrictEqual(insertion.editor.getSteps().map(step => step.id), ['wait', 'step-generated', 'open', 'pause'], '新动作应插入到所选连线的两个节点之间');
assert.strictEqual(insertion.graph.getEdges().length, 5, '插入后不得产生分叉或断链');
assert.deepStrictEqual(insertion.graph.getCellById(model.nodeId('step-generated')).getPosition(), { x: 120, y: 370 }, '插入后应重新整齐排列主链');
insertion.editor.destroy();

const moving = boot(JSON.parse(JSON.stringify(initial)));
const pauseNode = moving.graph.getCellById(model.nodeId('pause'));
moving.graph.emit('node:click', { node: pauseNode });
const up = find(moving.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '↑ 上移');
const down = find(moving.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '↓ 下移');
assert(up && down && up.disabled === false && down.disabled === true, '节点检查器应提供边界正确的上移/下移按钮');
up.onclick();
assert.deepStrictEqual(moving.editor.getSteps().map(step => step.id), ['wait', 'pause', 'open'], '上移应交换相邻动作并保存新顺序');
const downAfter = find(moving.nodes.inspector, node => node.tagName === 'BUTTON' && node.textContent === '↓ 下移');
downAfter.onclick();
assert.deepStrictEqual(moving.editor.getSteps().map(step => step.id), initial.map(step => step.id), '下移应恢复原顺序');
moving.editor.destroy();

const messy = boot([
  { id: 'empty-wait', type: 'waitImage', ref: '', timeoutMs: 8000, threshold: 0.85 },
  { id: 'empty-tap', type: 'tap', target: { kind: 'image', ref: '' } },
  { id: 'pause', type: 'waitMs', ms: 1000 },
]);
const cleanup = find(messy.nodes.issues, node => node.tagName === 'BUTTON' && node.textContent === '删除 2 个未选择参考图的节点');
assert(cleanup, '警告区应提供空引用节点的批量清理入口');
cleanup.onclick();
assert.deepStrictEqual(messy.editor.getSteps().map(step => step.id), ['pause'], '批量清理只应删除未选择参考图的动作');
assert.strictEqual(messy.graph.getEdges().length, 2, '清理后主链仍应完整连通');
messy.editor.destroy();

const html = fs.readFileSync('workbench/index.html', 'utf8');
assert(html.indexOf('vendor/x6.bundle.js') < html.indexOf('flow-model.js'));
assert(html.indexOf('flow-model.js') < html.indexOf('flow-editor.js'));
assert(html.indexOf('flow-editor.js') < html.indexOf('app.js'));
assert(html.includes('id="flowDialog"') && html.includes('id="flowTemplateSelect"') && html.includes('id="flowQuickPair"') && html.includes('data-flow-add="waitImage"') && html.includes('data-flow-add="tapImage"') && html.includes('data-flow-add="waitMs"'));
assert(!html.includes('data-flow-add="tapPoint"'), '画布不得提供固定坐标点击');
console.log('PASS 参考图快速生成、连线插入、上移下移、节点添加、参数设置、重排、删除补线、布局和资源清理');

(async () => {
  let resolveSave;
  const pending = boot([{ id: 'wait', type: 'waitMs', ms: 100 }], () => new Promise(resolve => { resolveSave = resolve; }));
  pending.palette[2].onclick();
  assert(pending.nodes.status.textContent.includes('正在保存'), '保存 Promise 未完成时画布必须显示正在保存');
  resolveSave(true); await new Promise(resolve => setImmediate(resolve));
  assert(pending.nodes.status.textContent.includes('已保存'), '保存完成后画布必须显示已保存');
  pending.editor.destroy();

  const failed = boot([{ id: 'wait', type: 'waitMs', ms: 100 }], () => Promise.resolve(false));
  failed.palette[2].onclick(); await new Promise(resolve => setImmediate(resolve));
  assert(failed.nodes.status.textContent.includes('保存失败'), '存储失败必须在画布弹窗内可见');
  failed.editor.destroy();

  const thrown = boot([{ id: 'wait', type: 'waitMs', ms: 100 }], () => { throw Error('测试存储故障'); });
  thrown.palette[2].onclick();
  assert(thrown.nodes.status.textContent.includes('测试存储故障'));
  thrown.editor.destroy();
  console.log('PASS 当前设备识别物过滤、旧线重接保护、自动尺寸目标和画布保存状态反馈');
})().catch(error => { console.error(error); process.exitCode = 1; });
