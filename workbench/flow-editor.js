/* ProcessOn 式顺序主链编辑器。真实执行协议仍由 flow-model 输出 recipe.steps。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorkbenchFlowEditor = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var KIND_NAMES = { start: '开始', end: '完成', waitImage: '等待画面出现', tapImage: '识别后点击', waitMs: '固定等待', legacy: '旧版步骤（保留）' };
  var KIND_ICONS = { start: '▶', end: '■', waitImage: '⌖', tapImage: '↖', waitMs: '◷', legacy: '◇' };
  var LEGACY_NAMES = { tap: '点击', waitText: '等待文字', swipe: '滑动', snapshot: '记录快照' };
  function dimensions(kind) { return kind === 'start' || kind === 'end' ? { width: 180, height: 64 } : { width: 320, height: 148 }; }
  function edgeAttributes() { return { line: { stroke: '#68858f', strokeWidth: 1.8, cursor: 'pointer', targetMarker: { name: 'block', width: 9, height: 7 } } }; }
  function edgeLabel() {
    return {
      position: 0.5,
      attrs: {
        label: { text: '＋', fontSize: 13, fill: '#9dc9bc', pointerEvents: 'none' },
        body: { refX: -9, refY: -9, refWidth: 18, refHeight: 18, rx: 9, ry: 9, fill: '#17262d', stroke: '#42635b', strokeWidth: 1, cursor: 'pointer' }
      }
    };
  }
  function create(options) {
    var model = options.model, X6 = options.X6;
    if (!model || !X6 || !X6.Graph) throw Error('节点画布组件未加载');
    var scene = options.scene, container = options.container, inspector = options.inspector;
    var quickSelect = options.root.querySelector('#flowTemplateSelect'), quickPair = options.root.querySelector('#flowQuickPair');
    var initial = model.fromSteps(scene.steps || [], scene.flowLayout);
    var selectedId = null, mutating = false, currentIds = [], destroyed = false, boundControls = [], changeSerial = 0;
    var graph = new X6.Graph({
      container: container,
      autoResize: container,
      background: { color: '#0f171d' },
      grid: { visible: true, type: 'dot', size: 24, args: { color: '#263741', thickness: 1 } },
      panning: { enabled: true, eventTypes: ['leftMouseDown', 'rightMouseDown'] },
      mousewheel: { enabled: true, modifiers: null, minScale: 0.25, maxScale: 2, zoomAtMousePosition: true },
      moveThreshold: 3,
      clickThreshold: 2,
      connecting: {
        snap: { radius: 32 }, allowBlank: false, allowLoop: false, allowNode: false, allowPort: true, allowEdge: false, allowMulti: true,
        highlight: true, router: 'normal', connector: 'rounded',
        validateMagnet: function (args) { return args.magnet.getAttribute('port') === 'out'; },
        validateConnection: function (args) {
          if (!args.sourceCell || !args.targetCell || args.sourcePort !== 'out' || args.targetPort !== 'in') return false;
          if (args.sourceCell.id === model.END || args.targetCell.id === model.START || args.sourceCell.id === args.targetCell.id) return false;
          return true;
        },
        createEdge: function () {
          return new X6.Shape.Edge({ zIndex: 0, attrs: edgeAttributes() });
        }
      }
    });

    function nodeData(node) { return node.getData() || {}; }
    function stepRef(step) { return step.type === 'tap' ? step.target && step.target.ref : step.ref; }
    function availableTemplates() {
      if (options.getElements) return options.getElements();
      var profile = options.profile || 'device-real-2772x1280';
      return (scene.elements || []).filter(function (element) {
        return element.kind === 'template' && element.frameId !== undefined && (scene.frames || []).some(function (frame) { return frame.id === element.frameId && (frame.profile || 'device-real-2772x1280') === profile; });
      });
    }
    function templateByRef(ref) { return availableTemplates().find(function (element) { return element.ref === ref; }); }
    function selectedTemplateRef() { var ref = quickSelect && quickSelect.value; return ref && templateByRef(ref) ? ref : ''; }
    function populateTemplateSelect() {
      if (!quickSelect) return;
      quickSelect.textContent = '';
      var empty = document.createElement('option');
      empty.value = '';
      empty.textContent = '选择截图中的参考图…';
      quickSelect.appendChild(empty);
      var templates = availableTemplates();
      templates.forEach(function (element) {
        var frame = frameFor(element), option = document.createElement('option');
        option.value = element.ref;
        option.textContent = (element.label || element.ref) + (frame ? ' · ' + frame.name : '');
        quickSelect.appendChild(option);
      });
      quickSelect.disabled = templates.length === 0;
      if (quickPair) quickPair.disabled = templates.length === 0;
    }
    function frameFor(element) { return element && (scene.frames || []).find(function (frame) { return frame.id === element.frameId; }); }
    function bindingState(element) {
      var binding = element && element.bindings && element.bindings[options.profile || 'device-real-2772x1280'];
      if (binding) return binding.status === 'bound' ? { label: '已绑定', className: 'bound' } : { label: '待绑定', className: 'draft' };
      return element && element.frameId !== undefined ? { label: '待绑定', className: 'draft' } : { label: '未绑定', className: 'missing' };
    }
    function trimText(value, max) {
      var chars = Array.from(String(value == null ? '' : value));
      return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
    }
    function describe(view) {
      var kind = view.kind, step = view.step, icon = KIND_ICONS[kind] || '◇';
      if (kind === 'start') return { kind: KIND_NAMES[kind], title: '进入场景', detail: '', frame: '', thumb: '', icon: icon };
      if (kind === 'end') return { kind: KIND_NAMES[kind], title: '流程结束', detail: '', frame: '', thumb: '', icon: icon };
      if (kind === 'waitMs') return { kind: KIND_NAMES[kind], title: (Number(step.ms) / 1000) + ' 秒', detail: step.note || '固定等待，不识别画面', frame: '', thumb: '', icon: icon };
      if (kind === 'legacy') return { kind: KIND_NAMES[kind], title: LEGACY_NAMES[step.type] || step.type || '未知动作', detail: step.note || '请在高级手动编辑器中修改', frame: '', thumb: '', icon: icon, legacy: true };
      var ref = stepRef(step), element = templateByRef(ref), frame = frameFor(element), state = element && bindingState(element);
      var frameName = frame ? frame.name : '';
      if (frameName && state && state.label !== '已绑定') frameName += ' · ' + state.label;
      return {
        kind: KIND_NAMES[kind], title: element ? element.label || element.ref : '请选择参考图',
        detail: step.note || (element ? kind === 'waitImage' ? '找到后继续 · 最长 ' + (Number(step.timeoutMs) / 1000) + ' 秒' : '识别成功后点击模板中心' : '当前引用缺失或尚未选择'),
        frame: frameName, thumb: frame && frame.dataUrl || '', icon: icon,
        missing: !element
      };
    }
    function markup() {
      return [
        { tagName: 'rect', selector: 'body' }, { tagName: 'rect', selector: 'accent' },
        { tagName: 'rect', selector: 'thumbFrame' }, { tagName: 'image', selector: 'thumb' },
        { tagName: 'text', selector: 'icon' }, { tagName: 'text', selector: 'kind' },
        { tagName: 'text', selector: 'title' },
        { tagName: 'text', selector: 'detail' }, { tagName: 'text', selector: 'frame' }
      ];
    }
    function ports(kind) {
      var items = [];
      if (kind !== 'start') items.push({ id: 'in', group: 'in' });
      if (kind !== 'end') items.push({ id: 'out', group: 'out' });
      return {
        groups: {
          in: { position: 'top', attrs: { circle: { r: 6, magnet: 'passive', fill: '#142129', stroke: '#8ab4aa', strokeWidth: 2 } } },
          out: { position: 'bottom', attrs: { circle: { r: 6, magnet: true, fill: '#6db29f', stroke: '#c2e3d9', strokeWidth: 2, style: { cursor: 'crosshair' } } } }
        }, items: items
      };
    }
    function nodeAttrs(view, selected) {
      var info = describe(view), terminal = view.kind === 'start' || view.kind === 'end', size = dimensions(view.kind);
      var hasThumb = !!info.thumb && !terminal, textX = hasThumb ? 136 : 18;
      return {
        body: { width: size.width, height: size.height, rx: terminal ? 18 : 11, ry: terminal ? 18 : 11, fill: terminal ? '#19312d' : selected ? '#22363b' : '#1c2932', stroke: selected ? '#72cfb5' : info.missing || info.legacy ? '#bd875d' : terminal ? '#3c6459' : '#3a4e58', strokeWidth: selected ? 2.5 : 1.2 },
        accent: { x: 0, y: 12, width: 3, height: terminal ? 0 : size.height - 24, visibility: terminal ? 'hidden' : 'visible', fill: info.missing || info.legacy ? '#bd875d' : '#65b9a4' },
        thumbFrame: { x: 16, y: 70, width: 104, height: 60, rx: 6, ry: 6, visibility: hasThumb ? 'visible' : 'hidden', fill: '#0c151b', stroke: '#344a55', strokeWidth: 1 },
        thumb: { x: 18, y: 72, width: 100, height: 56, visibility: hasThumb ? 'visible' : 'hidden', preserveAspectRatio: 'xMidYMid slice', 'xlink:href': info.thumb || '' },
        icon: { x: 18, y: 27, text: terminal ? '' : info.icon, fontSize: 18, fill: info.missing ? '#d7a06f' : '#82c9b5' },
        kind: { x: terminal ? size.width / 2 : 46, y: terminal ? 25 : 25, text: info.kind, textAnchor: terminal ? 'middle' : 'start', fontSize: 11, fill: '#91a6b0' },
        title: { x: terminal ? size.width / 2 : 18, y: terminal ? 49 : 56, text: trimText(info.title, terminal ? 10 : 17), textAnchor: terminal ? 'middle' : 'start', fontSize: terminal ? 14 : 16, fontWeight: 600, fill: '#edf3f5' },
        detail: { x: terminal ? -100 : textX, y: terminal ? -20 : 92, text: terminal ? '' : trimText(info.detail, hasThumb ? 14 : 24), visibility: terminal ? 'hidden' : 'visible', fontSize: 11, fill: info.missing ? '#e0ad7d' : '#a9bac2' },
        frame: { x: terminal ? -100 : textX, y: terminal ? -20 : 119, text: terminal || !info.frame ? '' : '截图：' + trimText(info.frame, 11), visibility: terminal ? 'hidden' : 'visible', fontSize: 10, fill: '#748e99' }
      };
    }
    function makeNode(view) {
      var size = dimensions(view.kind);
      return {
        id: view.id, shape: 'rect', x: view.position.x, y: view.position.y, width: size.width, height: size.height,
        zIndex: 1, data: { kind: view.kind, step: view.step }, markup: markup(), attrs: nodeAttrs(view, false), ports: ports(view.kind)
      };
    }
    function flowData() {
      return {
        nodes: graph.getNodes().map(function (node) {
          var data = nodeData(node);
          return { id: node.id, kind: data.kind, step: data.step, position: node.getPosition() };
        }),
        edges: graph.getEdges().map(function (edge) { return { id: edge.id, source: edge.getSourceCellId(), target: edge.getTargetCellId() }; })
      };
    }
    function renderIssues(steps) {
      var issues = model.validateSteps(steps, availableTemplates());
      options.issues.textContent = '';
      if (!issues.length) {
        var ok = document.createElement('div'); ok.className = 'flow-check ok'; ok.textContent = '✓ 主链结构完整，步骤类型可接入当前运行器'; options.issues.appendChild(ok); return;
      }
      var panel = document.createElement('details'); panel.className = 'flow-issues-panel';
      var summary = document.createElement('summary');
      summary.textContent = '⚠ ' + issues.length + ' 项需要检查 · ' + issues[0];
      summary.title = issues.join('\n');
      var list = document.createElement('div'); list.className = 'flow-issue-list';
      issues.forEach(function (message) {
        var row = document.createElement('div'); row.className = 'flow-issue-row'; row.textContent = message; list.appendChild(row);
      });
      var emptyCount = steps.filter(function (step) {
        return (model.kindOf(step) === 'waitImage' || model.kindOf(step) === 'tapImage') && !stepRef(step);
      }).length;
      if (emptyCount) {
        var cleanup = document.createElement('button'); cleanup.type = 'button'; cleanup.className = 'flow-cleanup-empty';
        cleanup.textContent = '删除 ' + emptyCount + ' 个未选择参考图的节点';
        cleanup.onclick = removeEmptyImageNodes;
        list.appendChild(cleanup);
      }
      panel.appendChild(summary); panel.appendChild(list); options.issues.appendChild(panel);
    }
    function commit(message, flags) {
      if (destroyed) return;
      flags = flags || {};
      var data = flowData(), steps = model.toSteps(data), serial = ++changeSerial, result;
      currentIds = [model.START].concat(steps.map(function (step) { return model.nodeId(step.id); }), [model.END]);
      try { result = options.onChange({ steps: steps, layout: model.layoutOf(data), layoutOnly: !!flags.layoutOnly }); }
      catch (error) { options.status.textContent = '保存失败：' + error.message; return; }
      if (!flags.layoutOnly) renderIssues(steps);
      message = message || '主链已更新';
      if (result && typeof result.then === 'function') {
        options.status.textContent = '正在保存：' + message;
        result.then(function (ok) {
          if (destroyed || serial !== changeSerial) return;
          options.status.textContent = ok ? message + ' · 已保存' : '保存失败，原数据未覆盖；请导出配置备份后再试';
        }, function (error) {
          if (!destroyed && serial === changeSerial) options.status.textContent = '保存失败：' + error.message + '；请导出配置备份';
        });
      } else options.status.textContent = message;
    }
    function edgeBetween(source, target, index) {
      return { id: 'flow:edge:' + Date.now().toString(36) + ':' + index, source: { cell: source, port: 'out' }, target: { cell: target, port: 'in' }, zIndex: 0, attrs: edgeAttributes(), labels: [edgeLabel()] };
    }
    function reflow(ids) {
      ids.forEach(function (id, index) {
        var node = graph.getCellById(id);
        if (!node || !node.isNode()) return;
        var kind = nodeData(node).kind, terminal = kind === 'start' || kind === 'end';
        node.position(terminal ? 190 : 120, index === 0 ? 40 : 190 + (index - 1) * 180);
      });
    }
    function applyOrder(ids, message) {
      mutating = true;
      try {
        graph.getEdges().forEach(function (edge) { graph.removeEdge(edge); });
        for (var i = 1; i < ids.length; i++) graph.addEdge(edgeBetween(ids[i - 1], ids[i], i));
        currentIds = ids.slice();
        reflow(currentIds);
      } finally { mutating = false; }
      commit(message);
    }
    function renderNode(node) {
      var data = nodeData(node);
      node.attr(nodeAttrs({ kind: data.kind, step: data.step }, node.id === selectedId));
    }
    function clearInspector() {
      inspector.textContent = '';
      var empty = document.createElement('div'); empty.className = 'flow-inspector-empty';
      var icon = document.createElement('span'); icon.textContent = '⌁'; empty.appendChild(icon);
      var title = document.createElement('h2'); title.textContent = '选择一个节点'; empty.appendChild(title);
      var hint = document.createElement('p'); hint.textContent = '在画布中点击动作节点，即可配置识别物、动作和参数。'; empty.appendChild(hint);
      inspector.appendChild(empty);
    }
    function inspectorHeading(titleText, detail) {
      var heading = document.createElement('div'); heading.className = 'flow-inspector-heading';
      var kicker = document.createElement('span'); kicker.textContent = '节点设置'; heading.appendChild(kicker);
      var title = document.createElement('h3'); title.textContent = titleText; heading.appendChild(title);
      if (detail) { var p = document.createElement('p'); p.textContent = detail; heading.appendChild(p); }
      inspector.appendChild(heading);
    }
    function field(labelText, control, parent) {
      var label = document.createElement('label'), caption = document.createElement('span');
      caption.className = 'flow-field-label'; caption.textContent = labelText;
      label.appendChild(caption); label.appendChild(control); (parent || inspector).appendChild(label); return control;
    }
    function input(value, type) { var el = document.createElement('input'); el.type = type || 'text'; el.value = value == null ? '' : value; return el; }
    function paragraph(text, className, parent) { var p = document.createElement('p'); p.className = className || 'hint'; p.textContent = text; (parent || inspector).appendChild(p); return p; }
    function nodeRouteName(id) {
      if (id === model.START) return '开始';
      if (id === model.END) return '完成';
      var node = graph.getCellById(id);
      if (!node || !node.isNode()) return '未知节点';
      var data = nodeData(node), info = describe({ kind: data.kind, step: data.step });
      return KIND_NAMES[data.kind] + ' · ' + info.title;
    }
    function renderOrderControls(node) {
      var index = currentIds.indexOf(node.id), bar = document.createElement('div');
      bar.className = 'flow-order-bar';
      var up = document.createElement('button'), down = document.createElement('button');
      up.type = 'button'; up.textContent = '↑ 上移'; up.disabled = index <= 1;
      down.type = 'button'; down.textContent = '↓ 下移'; down.disabled = index < 1 || index >= currentIds.length - 2;
      up.onclick = function () { moveNode(node, -1); };
      down.onclick = function () { moveNode(node, 1); };
      bar.appendChild(up); bar.appendChild(down); inspector.appendChild(bar);
    }
    function renderEdgeInspector(edge) {
      inspector.textContent = '';
      var source = edge.getSourceCellId(), target = edge.getTargetCellId();
      inspectorHeading('在两步之间插入', '点击下方动作即可插入到当前连线位置');
      var route = document.createElement('div'); route.className = 'flow-edge-route';
      route.textContent = nodeRouteName(source) + '  →  ' + nodeRouteName(target);
      inspector.appendChild(route);
      paragraph('新节点会插入这两步之间，后续动作自动顺延。', 'flow-edge-hint');
      var list = document.createElement('div'); list.className = 'flow-insert-list';
      [['waitImage', '等待画面出现'], ['tapImage', '识别后点击'], ['waitMs', '固定等待']].forEach(function (item) {
        var button = document.createElement('button'); button.type = 'button'; button.className = 'flow-insert-action';
        button.textContent = '＋ ' + item[1];
        button.onclick = function () { addNode(item[0], { afterId: source, ref: selectedTemplateRef(), message: '已在连线中插入“' + item[1] + '”' }); };
        list.appendChild(button);
      });
      inspector.appendChild(list);
      paragraph('提示：也可以选中动作节点，使用“上移 / 下移”调整顺序。', 'flow-binding-hint');
    }
    function updateStep(node, update, message) {
      var data = nodeData(node), step = JSON.parse(JSON.stringify(data.step));
      update(step);
      node.replaceData({ kind: model.kindOf(step), step: step });
      renderNode(node);
      renderInspector(node);
      commit(message || '节点设置已更新');
    }
    function templateSelect(node, step) {
      var select = document.createElement('select'), ref = stepRef(step) || '';
      var empty = document.createElement('option'); empty.value = ''; empty.textContent = '请选择参考图'; select.appendChild(empty);
      if (ref && !templateByRef(ref)) {
        var missing = document.createElement('option'); missing.value = ref; missing.textContent = '引用缺失：' + ref; select.appendChild(missing);
      }
      availableTemplates().forEach(function (element) {
        var option = document.createElement('option'), frame = frameFor(element);
        option.value = element.ref; option.textContent = (element.label || element.ref) + (frame ? ' · ' + frame.name : ''); select.appendChild(option);
      });
      select.value = ref;
      select.onchange = function () {
        updateStep(node, function (next) { if (next.type === 'tap') next.target.ref = select.value; else next.ref = select.value; }, '已选择参考图');
      };
      return select;
    }
    function renderInspector(node) {
      inspector.textContent = '';
      if (!node) { clearInspector(); return; }
      var data = nodeData(node), kind = data.kind, step = data.step;
      inspectorHeading(KIND_NAMES[kind] || '动作节点', kind === 'start' || kind === 'end' ? '主链的固定端点' : '配置当前动作，修改后自动保存');
      if (kind === 'start' || kind === 'end') {
        var terminal = document.createElement('div'); terminal.className = 'flow-empty-preview';
        terminal.textContent = kind === 'start' ? '流程从这里开始\n开始节点不能删除，也不能作为连线终点' : '所有动作完成后到达这里\n完成节点不能删除，也不能引出连线';
        inspector.appendChild(terminal); return;
      }
      renderOrderControls(node);
      if (kind === 'waitImage' || kind === 'tapImage') {
        field('参考图识别物', templateSelect(node, step));
        var element = templateByRef(stepRef(step)), frame = frameFor(element);
        if (element && frame) {
          var preview = document.createElement('div'); preview.className = 'flow-preview-card';
          if (frame.dataUrl) {
            var img = document.createElement('img'); img.className = 'flow-node-preview'; img.src = frame.dataUrl; img.alt = '来源截图：' + frame.name; preview.appendChild(img);
          }
          var meta = document.createElement('div'); meta.className = 'flow-preview-meta';
          var name = document.createElement('span'); name.className = 'flow-preview-name'; name.textContent = frame.name || '来源截图'; meta.appendChild(name);
          var state = bindingState(element), badge = document.createElement('span'); badge.className = 'flow-binding-badge ' + state.className; badge.textContent = state.label; meta.appendChild(badge);
          preview.appendChild(meta); inspector.appendChild(preview);
          paragraph(frame.dataUrl ? '如需修改绑定，请在截图画布中调整。' : '来源截图正文尚未载入，请回到截图画布检查。', 'flow-binding-hint');
        } else {
          var missing = document.createElement('div'); missing.className = 'flow-empty-preview';
          missing.textContent = element ? '尚未找到来源截图，请检查识别物绑定。' : '选择一个参考图识别物后，可在这里查看来源截图和绑定状态。';
          inspector.appendChild(missing);
        }
      }
      if (kind === 'waitMs') {
        var seconds = input(Number(step.ms) / 1000, 'number'); seconds.min = '0'; seconds.max = '60'; seconds.step = '0.1';
        seconds.onchange = function () {
          var value = Number(seconds.value);
          if (!Number.isFinite(value) || value < 0 || value > 60) { options.status.textContent = '等待时间应为 0–60 秒'; renderNode(node); return; }
          updateStep(node, function (next) { next.ms = Math.round(value * 1000); }, '等待时间已更新');
        };
        field('等待时长（秒）', seconds);
      }
      if (kind === 'waitImage') {
        var advanced = document.createElement('details'); advanced.className = 'flow-parameters';
        var summary = document.createElement('summary'); summary.textContent = '识别参数'; advanced.appendChild(summary);
        var timeout = input(Number(step.timeoutMs) / 1000, 'number'); timeout.min = '0.1'; timeout.max = '60'; timeout.step = '0.1';
        timeout.onchange = function () {
          var value = Number(timeout.value);
          if (!Number.isFinite(value) || value < 0.1 || value > 60) { options.status.textContent = '等待超时应为 0.1–60 秒'; return; }
          updateStep(node, function (next) { next.timeoutMs = Math.round(value * 1000); }, '等待超时已更新');
        };
        field('最长等待（秒）', timeout, advanced);
        var threshold = input(step.threshold, 'number'); threshold.min = '0.01'; threshold.max = '1'; threshold.step = '0.01';
        threshold.onchange = function () {
          var value = Number(threshold.value);
          if (!Number.isFinite(value) || value <= 0 || value > 1) { options.status.textContent = '匹配阈值应大于 0 且不超过 1'; return; }
          updateStep(node, function (next) { next.threshold = value; }, '匹配阈值已更新');
        };
        field('匹配阈值', threshold, advanced); paragraph('通常保持 0.85；只有当前步骤的等待识别使用此值。', 'hint', advanced); inspector.appendChild(advanced);
      }
      if (kind === 'legacy') paragraph('此步骤来自旧版手动编辑器。移动、连线和删除会保留顺序，但具体参数请到“高级：手动编辑步骤”修改。真实运行器目前不会执行此类型。', 'flow-legacy-note');
      var note = input(step.note || '');
      note.onchange = function () { updateStep(node, function (next) { next.note = note.value.trim(); }, '节点说明已更新'); };
      field('这一步在干嘛（可选）', note);
      if (step.enabled === false || step.optional === true) paragraph((step.enabled === false ? '此旧步骤当前为禁用状态。' : '') + (step.optional === true ? ' 此旧步骤被标为可选，真实运行器会拒绝。' : ''), 'flow-legacy-note');
      var remove = document.createElement('button'); remove.className = 'flow-delete'; remove.textContent = '删除此节点';
      remove.onclick = function () { removeNode(node); }; inspector.appendChild(remove);
    }
    function selectNode(id) {
      var previous = selectedId && graph.getCellById(selectedId);
      selectedId = id;
      if (previous && previous.isNode()) renderNode(previous);
      var node = id && graph.getCellById(id);
      if (node && node.isNode()) { renderNode(node); renderInspector(node); }
      else renderInspector(null);
    }
    function removeNode(node) {
      if (!node || node.id === model.START || node.id === model.END) return;
      if (!globalThis.confirm('删除选中的动作节点？前后节点会自动连接。')) return;
      var index = currentIds.indexOf(node.id);
      if (index < 1 || index >= currentIds.length - 1) { options.status.textContent = '节点不在当前主链中，未删除'; return; }
      mutating = true;
      try { graph.removeNode(node); } finally { mutating = false; }
      selectedId = null;
      applyOrder(currentIds.filter(function (id) { return id !== node.id; }), '节点已删除，前后节点已自动连接');
      selectNode(currentIds[Math.max(0, index - 1)]);
    }
    function removeEmptyImageNodes() {
      var emptyIds = model.toSteps(flowData()).filter(function (step) {
        var kind = model.kindOf(step);
        return (kind === 'waitImage' || kind === 'tapImage') && !stepRef(step);
      }).map(function (step) { return model.nodeId(step.id); });
      if (!emptyIds.length) return;
      if (!globalThis.confirm('删除这 ' + emptyIds.length + ' 个尚未选择参考图的动作节点？截图、识别物和其他步骤不会删除。')) return;
      mutating = true;
      try { emptyIds.forEach(function (id) { var node = graph.getCellById(id); if (node) graph.removeNode(node); }); }
      finally { mutating = false; }
      selectedId = null;
      applyOrder(currentIds.filter(function (id) { return emptyIds.indexOf(id) < 0; }), '已删除 ' + emptyIds.length + ' 个未配置参考图的节点');
      selectNode(model.END);
    }
    function moveNode(node, direction) {
      if (!node) return;
      var id = node.id, index = currentIds.indexOf(id), target = index + direction;
      if (index < 1 || index > currentIds.length - 2 || target < 1 || target > currentIds.length - 2) {
        options.status.textContent = '已经到主链边界，不能继续向这个方向移动';
        return;
      }
      var ids = currentIds.slice();
      ids[index] = ids[target]; ids[target] = id;
      applyOrder(ids, '执行顺序已调整');
      selectNode(id);
    }
    function addNodes(specs, addOptions) {
      addOptions = addOptions || {};
      var missingRef = specs.some(function (spec) {
        var kind = typeof spec === 'string' ? spec : spec.kind;
        if (kind !== 'waitImage' && kind !== 'tapImage') return false;
        var ref = typeof spec === 'object' && spec.ref || addOptions.ref || '';
        return !ref || !templateByRef(ref);
      });
      if (missingRef) {
        options.status.textContent = '请先在左侧选择一个参考图识别物，再添加等待或点击节点';
        if (quickSelect && quickSelect.focus) quickSelect.focus();
        return [];
      }
      var ids = currentIds.slice(), insertAt = ids.length - 1;
      if (addOptions.afterId && ids.indexOf(addOptions.afterId) >= 0) insertAt = ids.indexOf(addOptions.afterId) + 1;
      if (addOptions.beforeId && ids.indexOf(addOptions.beforeId) >= 0) insertAt = ids.indexOf(addOptions.beforeId);
      var entries = specs.map(function (spec) {
        var kind = typeof spec === 'string' ? spec : spec.kind;
        var ref = typeof spec === 'object' && spec.ref || addOptions.ref || '';
        var step = model.makeStep(kind, options.createId('step'), scene.tier || 'B');
        if (ref && (kind === 'waitImage' || kind === 'tapImage')) {
          if (kind === 'waitImage') step.ref = ref;
          else step.target.ref = ref;
        }
        return { id: model.nodeId(step.id), kind: kind, step: step };
      });
      mutating = true;
      try {
        entries.forEach(function (entry, index) {
          graph.addNode(makeNode({ id: entry.id, kind: entry.kind, step: entry.step, position: { x: 120, y: 40 + (insertAt + index) * 180 } }));
        });
      } finally { mutating = false; }
      var newIds = entries.map(function (entry) { return entry.id; });
      ids.splice.apply(ids, [insertAt, 0].concat(newIds));
      applyOrder(ids, addOptions.message || '已添加动作节点，请完成设置');
      var selected = addOptions.selectLast ? newIds[newIds.length - 1] : newIds[0];
      selectNode(selected);
      if (graph.centerCell) graph.centerCell(graph.getCellById(selected));
      return newIds;
    }
    function addNode(kind, addOptions) { return addNodes([{ kind: kind }], addOptions)[0]; }
    function addPair() {
      var ref = selectedTemplateRef();
      if (!ref) { options.status.textContent = '请先在左侧选择一个参考图识别物'; return; }
      addNodes([{ kind: 'waitImage', ref: ref }, { kind: 'tapImage', ref: ref }], { message: '已生成“等待画面出现 → 识别后点击”' });
    }
    function arrange() {
      mutating = true;
      try { reflow(currentIds); }
      finally { mutating = false; }
      commit('已按执行顺序整理节点位置');
      window.setTimeout(fit, 0);
    }
    function fit() { if (!destroyed) { graph.zoomToFit({ padding: 45, minScale: 0.25, maxScale: 1 }); graph.centerContent(); } }
    function actual() { if (!destroyed) { graph.scale(1); graph.centerContent(); } }
    function zoom(factor) { if (!destroyed) graph.zoom(factor); }

    graph.on('node:click', function (args) { selectNode(args.node.id); });
    graph.on('blank:click', function () { selectNode(null); });
    graph.on('edge:click', function (args) {
      var previous = selectedId && graph.getCellById(selectedId);
      if (previous && previous.isNode()) renderNode(previous);
      selectedId = null;
      renderEdgeInspector(args.edge);
      options.status.textContent = '正在编辑这条连线：可在两步之间插入动作';
    });
    graph.on('edge:connected', function (args) {
      if (mutating) return;
      if (args.isNew === false) { applyOrder(currentIds, '已恢复原主链；请从节点底部圆点拖出新连线来调整顺序'); return; }
      var source = args.edge.getSourceCellId(), target = args.edge.getTargetCellId(), ids;
      try { ids = model.reorderedIds(currentIds, source, target); }
      catch (error) { mutating = true; try { graph.removeEdge(args.edge); } finally { mutating = false; } options.status.textContent = error.message; return; }
      var unchanged = ids.every(function (id, index) { return id === currentIds[index]; });
      applyOrder(ids, unchanged ? '这两个节点原本就是相邻顺序' : '已按新连线调整执行顺序');
    });
    graph.on('node:moved', function () { if (!mutating) commit('节点位置已保存；执行顺序仍由连线决定', { layoutOnly: true }); });
    graph.on('scale', function (args) { options.zoom.textContent = Math.round(args.sx * 100) + '%'; });
    function keydown(event) {
      if ((event.key === 'Delete' || event.key === 'Backspace') && !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) {
        var node = selectedId && graph.getCellById(selectedId);
        if (node && node.isNode() && node.id !== model.START && node.id !== model.END) { event.preventDefault(); removeNode(node); }
      }
    }
    document.addEventListener('keydown', keydown);

    mutating = true;
    try {
      initial.nodes.forEach(function (view) { graph.addNode(makeNode(view)); });
      currentIds = initial.nodes.map(function (node) { return node.id; });
      for (var i = 1; i < currentIds.length; i++) graph.addEdge(edgeBetween(currentIds[i - 1], currentIds[i], i));
    } finally { mutating = false; }
    function bindClick(element, handler) { element.onclick = handler; boundControls.push(element); }
    populateTemplateSelect();
    if (quickSelect) {
      quickSelect.onchange = function () {
        var ref = selectedTemplateRef();
        if (ref) options.status.textContent = '已选择参考图；可生成“等待 → 点击”，或添加单个动作';
      };
      boundControls.push(quickSelect);
    }
    if (quickPair) bindClick(quickPair, addPair);
    Array.prototype.forEach.call(options.root.querySelectorAll('[data-flow-add]'), function (button) {
      bindClick(button, function () {
        var kind = button.dataset.flowAdd;
        addNode(kind, { ref: selectedTemplateRef(), message: '已添加“' + KIND_NAMES[kind] + '”节点' });
      });
    });
    bindClick(options.root.querySelector('#flowArrange'), arrange);
    bindClick(options.root.querySelector('#flowFit'), fit);
    bindClick(options.root.querySelector('#flowActual'), actual);
    bindClick(options.root.querySelector('#flowZoomIn'), function () { zoom(0.15); });
    bindClick(options.root.querySelector('#flowZoomOut'), function () { zoom(-0.15); });
    clearInspector();
    renderIssues(model.toSteps(flowData()));
    options.zoom.textContent = '100%';
    options.status.textContent = '主链已载入；点击节点编辑，点击节点间的 ＋ 连线可插入动作';
    window.setTimeout(fit, 0);

    return {
      addNode: addNode,
      fit: fit,
      getSteps: function () { return model.toSteps(flowData()); },
      destroy: function () { if (destroyed) return; destroyed = true; document.removeEventListener('keydown', keydown); boundControls.forEach(function (element) { element.onclick = null; element.onchange = null; }); boundControls = []; inspector.textContent = ''; graph.dispose(); }
    };
  }
  return { create: create };
}));
