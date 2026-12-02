'use strict';
const assert = require('assert');
const model = require('./flow-model.js');

const steps = [
  { id: 'wait', type: 'waitImage', ref: 'mail', timeoutMs: 8000, threshold: 0.85, note: '等邮件入口', tier: 'B', enabled: true, optional: false },
  { id: 'open', type: 'tap', target: { kind: 'image', ref: 'mail' }, note: '打开邮件', custom: { keep: true } },
  { id: 'pause', type: 'waitMs', ms: 1200 },
  { id: 'old-text', type: 'waitText', textRef: 'old', text: '旧文字', region: [0, 0, 10, 10], timeoutMs: 1000 },
  { id: 'old-point', type: 'tap', target: { kind: 'point', ref: 'point', x: 1, y: 2 } },
];
const original = JSON.parse(JSON.stringify(steps));
const flow = model.fromSteps(steps);
assert.strictEqual(flow.nodes.length, steps.length + 2);
assert.strictEqual(flow.edges.length, steps.length + 1);
assert.deepStrictEqual(model.toSteps(flow), original, '支持及旧版步骤均须无损往返');
assert.deepStrictEqual(steps, original, '转换不得修改原步骤');
assert.strictEqual(model.kindOf(steps[0]), 'waitImage');
assert.strictEqual(model.kindOf(steps[1]), 'tapImage');
assert.strictEqual(model.kindOf(steps[2]), 'waitMs');
assert.strictEqual(model.kindOf(steps[3]), 'legacy');
assert.strictEqual(model.kindOf(steps[4]), 'legacy', '固定坐标点击只能作为旧步骤保留');

flow.nodes.find(n => n.id === model.nodeId('open')).position = { x: 321.4, y: 654.6 };
const layout = model.layoutOf(flow);
const restored = model.fromSteps(steps, layout);
assert.deepStrictEqual(restored.nodes.find(n => n.id === model.nodeId('open')).position, { x: 321, y: 655 });
assert.strictEqual(model.fromSteps(steps, { version: 1, positions: { 'step:open': { x: Infinity, y: 0 } } }).nodes[2].position.y, 370);

const ids = [model.START, 'step:a', 'step:b', 'step:c', model.END];
assert.deepStrictEqual(model.reorderedIds(ids, 'step:a', 'step:c'), [model.START, 'step:a', 'step:c', 'step:b', model.END]);
assert.deepStrictEqual(model.reorderedIds(ids, model.START, 'step:c'), [model.START, 'step:c', 'step:a', 'step:b', model.END]);
assert.deepStrictEqual(model.reorderedIds(ids, 'step:b', model.END), [model.START, 'step:a', 'step:c', 'step:b', model.END]);
assert.deepStrictEqual(model.reorderedIds(ids, model.START, model.END), ids, '开始到完成不表示把开始移到最后');
assert.throws(() => model.reorderedIds(ids, 'step:a', model.START), /不会改变/);
assert.throws(() => model.reorderedIds(ids, model.END, 'step:a'), /不会改变/);
assert.throws(() => model.reorderedIds(ids, 'step:a', 'step:a'), /不会改变/);

const reorderedFlow = model.fromSteps([
  { id: 'a', type: 'waitMs', ms: 1 }, { id: 'b', type: 'waitMs', ms: 2 }, { id: 'c', type: 'waitMs', ms: 3 },
]);
const reordered = model.reorderedIds(reorderedFlow.nodes.map(n => n.id), 'step:a', 'step:c');
const nodeById = Object.fromEntries(reorderedFlow.nodes.map(n => [n.id, n]));
const rebuilt = {
  nodes: reorderedFlow.nodes,
  edges: reordered.slice(1).map((id, index) => ({ id: 'e' + index, source: { cell: reordered[index] }, target: { cell: id } })),
};
assert.deepStrictEqual(model.toSteps(rebuilt).map(s => s.id), ['a', 'c', 'b'], '连线顺序必须决定输出步骤顺序');
assert.strictEqual(nodeById['step:c'].step.ms, 3);

function invalid(mutate, pattern) {
  const candidate = JSON.parse(JSON.stringify(flow));
  mutate(candidate);
  assert.throws(() => model.toSteps(candidate), pattern);
}
invalid(f => { f.edges.pop(); }, /主链|出口|完成/);
invalid(f => { f.edges.push({ id: 'branch', source: model.START, target: model.nodeId('open') }); }, /只能有一个入口和一个出口/);
invalid(f => { f.nodes.push({ id: 'orphan', kind: 'waitMs', step: { id: 'orphan', type: 'waitMs', ms: 1 } }); }, /入口.*出口/);
invalid(f => { f.nodes[1].id = 'duplicate'; f.nodes[2].id = 'duplicate'; }, /重复|不存在/);
invalid(f => { f.nodes = f.nodes.filter(n => n.id !== model.END); }, /开始和完成/);
invalid(f => { f.edges = [{ id: 'loop', source: model.nodeId('wait'), target: model.nodeId('wait') }]; }, /入口.*出口|循环/);
invalid(f => { f.edges[0].target = 'not-found'; }, /不存在的节点/);
assert.throws(() => model.fromSteps([{ id: 'same', type: 'waitMs', ms: 1 }, { id: 'same', type: 'waitMs', ms: 2 }]), /ID 重复/);

const elements = [{ ref: 'mail', kind: 'template' }];
assert.deepStrictEqual(model.validateSteps(steps.slice(0, 3), elements), []);
assert(model.validateSteps(steps, elements).some(x => x.includes('尚未接入真实运行器')));
assert(model.validateSteps([{ id: 'x', type: 'waitImage', ref: 'missing', timeoutMs: 0, threshold: 2 }], elements).length >= 3);
assert(model.validateSteps([{ id: 'x', type: 'waitMs', ms: 60001 }], []).some(x => x.includes('0–60')));
assert(model.validateSteps([{ id: 'x', type: 'tap', target: { kind: 'image', ref: 'mail' }, optional: true }], elements).some(x => x.includes('可选')));
assert(model.validateSteps([{ id: 'x', type: 'waitMs', ms: 1, enabled: false }], []).some(x => x.includes('没有可执行')));
assert(model.validateSteps(Array.from({ length: 21 }, (_, i) => ({ id: 's' + i, type: 'waitMs', ms: 1 })), []).some(x => x.includes('20')));
assert(model.validateSteps([], []).some(x => x.includes('没有动作')));
const disabledWithStaleFields = [
  { id: 'valid', type: 'waitMs', ms: 10 },
  { id: 'disabled', type: 'waitImage', ref: 'deleted', timeoutMs: -1, threshold: 9, optional: true, enabled: false },
];
assert.deepStrictEqual(model.validateSteps(disabledWithStaleFields, elements), [], '运行器会跳过禁用步骤，不应要求修复其无效旧参数');
for (const inherited of ['toString', '__proto__', 'constructor']) {
  const badRef = [{ id: 'bad', type: 'tap', target: { kind: 'image', ref: inherited } }];
  assert(model.validateSteps(badRef, []).some(x => x.includes('有效的参考图')), inherited + ' 不得继承 Object.prototype 被误判为有效引用');
}

for (const kind of ['waitImage', 'tapImage', 'waitMs']) {
  const step = model.makeStep(kind, 'new-id', 'B');
  assert.strictEqual(step.id, 'new-id');
  assert.strictEqual(step.enabled, true);
  assert.strictEqual(step.optional, false);
  assert.strictEqual(step.tier, 'B');
  assert.notStrictEqual(step.target && step.target.kind, 'point', '新节点绝不允许固定坐标点击');
}
assert.throws(() => model.makeStep('swipe', 'x'), /只能新增/);
console.log('PASS 节点/步骤无损往返、连线重排、布局、非法主链拒绝和运行器边界检查');
