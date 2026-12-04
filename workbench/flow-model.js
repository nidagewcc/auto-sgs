/* 顺序节点与 recipe.steps 的无损转换；不依赖 X6 或浏览器 DOM。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorkbenchFlowModel = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var START = 'flow:start', END = 'flow:end';
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function nodeId(stepId) { return 'step:' + stepId; }
  function validPosition(value) {
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) && Math.abs(value.x) < 1000000 && Math.abs(value.y) < 1000000;
  }
  function kindOf(step) {
    if (!step || typeof step !== 'object') return 'legacy';
    if (step.type === 'waitImage') return 'waitImage';
    if (step.type === 'tap' && step.target && step.target.kind === 'image') return 'tapImage';
    if (step.type === 'waitMs') return 'waitMs';
    return 'legacy';
  }
  function makeStep(kind, id, tier) {
    var step = { id: id, note: '', tier: tier || 'B', enabled: true, optional: false };
    if (kind === 'waitImage') return Object.assign(step, { type: 'waitImage', ref: '', timeoutMs: 8000, threshold: 0.85 });
    if (kind === 'tapImage') return Object.assign(step, { type: 'tap', target: { kind: 'image', ref: '' } });
    if (kind === 'waitMs') return Object.assign(step, { type: 'waitMs', ms: 1000 });
    throw Error('只能新增等待画面出现、识别后点击或固定等待节点');
  }
  function fromSteps(steps, layout) {
    if (!Array.isArray(steps)) throw Error('步骤数据无效');
    var positions = layout && layout.version === 1 && layout.positions || {};
    var used = Object.create(null); used[START] = true; used[END] = true;
    var nodes = [{ id: START, kind: 'start', position: validPosition(positions[START]) ? clone(positions[START]) : { x: 190, y: 40 } }];
    var edges = [];
    steps.forEach(function (step, index) {
      if (!step || typeof step !== 'object' || typeof step.id !== 'string' || !step.id) throw Error('第 ' + (index + 1) + ' 步缺少稳定 ID');
      var id = nodeId(step.id);
      if (used[id]) throw Error('步骤 ID 重复：' + step.id);
      used[id] = true;
      nodes.push({ id: id, kind: kindOf(step), step: clone(step), position: validPosition(positions[id]) ? clone(positions[id]) : { x: 120, y: 190 + index * 180 } });
    });
    nodes.push({ id: END, kind: 'end', position: validPosition(positions[END]) ? clone(positions[END]) : { x: 190, y: 190 + steps.length * 180 } });
    for (var i = 1; i < nodes.length; i++) edges.push({ id: 'flow:edge:' + i, source: nodes[i - 1].id, target: nodes[i].id });
    return { nodes: nodes, edges: edges };
  }
  function terminal(edge, key) {
    var value = edge && edge[key];
    if (value && typeof value === 'object') value = value.cell || value.id;
    return typeof value === 'string' ? value : '';
  }
  function toSteps(flow) {
    if (!flow || !Array.isArray(flow.nodes) || !Array.isArray(flow.edges)) throw Error('画布数据无效');
    var nodes = Object.create(null), incoming = Object.create(null), outgoing = Object.create(null), startCount = 0, endCount = 0, stepCount = 0;
    flow.nodes.forEach(function (node) {
      if (!node || typeof node.id !== 'string' || nodes[node.id]) throw Error('画布节点 ID 重复或无效');
      var kind = node.kind || node.data && node.data.kind;
      nodes[node.id] = node;
      incoming[node.id] = [];
      outgoing[node.id] = [];
      if (kind === 'start') startCount++;
      else if (kind === 'end') endCount++;
      else stepCount++;
    });
    if (startCount !== 1 || endCount !== 1 || !nodes[START] || !nodes[END]) throw Error('画布必须有且只有一个开始和完成节点');
    var edgeIds = Object.create(null);
    flow.edges.forEach(function (edge) {
      var source = terminal(edge, 'source'), target = terminal(edge, 'target');
      if (!source || !target || !nodes[source] || !nodes[target]) throw Error('连线引用了不存在的节点');
      if (edge.id && edgeIds[edge.id]) throw Error('连线 ID 重复');
      if (edge.id) edgeIds[edge.id] = true;
      outgoing[source].push(target);
      incoming[target].push(source);
    });
    Object.keys(nodes).forEach(function (id) {
      var kind = nodes[id].kind || nodes[id].data && nodes[id].data.kind;
      var expectedIn = kind === 'start' ? 0 : 1, expectedOut = kind === 'end' ? 0 : 1;
      if (incoming[id].length !== expectedIn || outgoing[id].length !== expectedOut) throw Error('顺序主链必须连通，且每个节点只能有一个入口和一个出口');
    });
    var ordered = [], id = START, visited = Object.create(null);
    while (id !== END) {
      if (visited[id]) throw Error('画布不能包含循环');
      visited[id] = true;
      var node = nodes[id];
      if ((node.kind || node.data && node.data.kind) !== 'start') {
        var step = clone(node.step || node.data && node.data.step);
        if (!step || typeof step !== 'object') throw Error('动作节点缺少步骤数据');
        ordered.push(step);
      }
      id = outgoing[id][0];
      if (!id) throw Error('主链没有到达完成节点');
    }
    if (visited[END] || ordered.length !== stepCount) throw Error('存在未接入主链的动作节点');
    return ordered;
  }
  function reorderedIds(ids, source, target) {
    if (!Array.isArray(ids) || ids[0] !== START || ids[ids.length - 1] !== END) throw Error('主链顺序无效');
    if (ids.indexOf(source) < 0 || ids.indexOf(target) < 0) throw Error('连线节点不存在');
    if (source === END || target === START || source === target) throw Error('这条连线不会改变执行顺序');
    var result = ids.slice();
    if (target === END) {
      if (source === START) return result;
      result.splice(result.indexOf(source), 1);
      result.splice(result.length - 1, 0, source);
      return result;
    }
    result.splice(result.indexOf(target), 1);
    result.splice(result.indexOf(source) + 1, 0, target);
    return result;
  }
  function layoutOf(flow) {
    var positions = {};
    (flow.nodes || []).forEach(function (node) {
      var position = node.position || node.data && node.data.position;
      if (validPosition(position)) positions[node.id] = { x: Math.round(position.x), y: Math.round(position.y) };
    });
    return { version: 1, positions: positions };
  }
  function validateSteps(steps, elements) {
    var issues = [], refs = Object.create(null);
    (elements || []).forEach(function (element) { if (element && element.kind === 'template') refs[element.ref] = true; });
    if (!steps.length) issues.push('主链还没有动作节点');
    if (steps.length > 20) issues.push('当前运行器最多支持 20 个步骤');
    steps.forEach(function (step, index) {
      var prefix = '第 ' + (index + 1) + ' 步：', kind = kindOf(step);
      if (kind === 'legacy') {
        issues.push(prefix + '类型或定位方式尚未接入真实运行器，画布仅保留原数据');
        return;
      }
      if (step.enabled === false) return;
      if (step.optional === true) issues.push(prefix + '真实运行器不支持可选步骤');
      if (kind === 'waitMs') {
        if (!Number.isFinite(step.ms) || step.ms < 0 || step.ms > 60000) issues.push(prefix + '等待时间应为 0–60 秒');
        return;
      }
      var ref = kind === 'tapImage' ? step.target && step.target.ref : step.ref;
      if (!ref || refs[ref] !== true) issues.push(prefix + '请选择有效的参考图识别物');
      if (kind === 'waitImage') {
        if (!Number.isFinite(step.timeoutMs) || step.timeoutMs < 100 || step.timeoutMs > 60000) issues.push(prefix + '等待超时应为 0.1–60 秒');
        if (!Number.isFinite(step.threshold) || step.threshold <= 0 || step.threshold > 1) issues.push(prefix + '匹配阈值应大于 0 且不超过 1');
      }
    });
    if (steps.length && steps.every(function (step) { return step.enabled === false; })) issues.push('所有步骤均已禁用，没有可执行动作');
    return issues;
  }
  return { START: START, END: END, nodeId: nodeId, kindOf: kindOf, makeStep: makeStep, fromSteps: fromSteps, toSteps: toSteps, reorderedIds: reorderedIds, layoutOf: layoutOf, validateSteps: validateSteps };
}));
