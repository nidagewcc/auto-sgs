(function () {
  'use strict';
  var config = globalThis.AutoSGSControlConfig;
  var ids = ['controlStatus', 'controlCaptureStart', 'controlCaptureStop', 'controlDeploy', 'controlCheck', 'controlRun', 'controlStop'];
  var buttons = ids.map(function (id) { return document.getElementById(id); });
  var serialInput = document.getElementById('deviceSerial'), service = document.getElementById('controlService');
  var status = document.getElementById('controlStatusText'), log = document.getElementById('controlLog');
  var online = false, busy = false;
  var stateKey = 'auto-sgs-device-control-v1';
  function readState() { try { return JSON.parse(localStorage.getItem(stateKey) || '{}'); } catch (_) { return {}; } }
  function writeState(patch) { var state = readState(); Object.keys(patch).forEach(function (key) { state[key] = patch[key]; }); localStorage.setItem(stateKey, JSON.stringify(state)); }
  var saved = readState(); if (saved.serial) serialInput.value = saved.serial;
  function context(requireScene) {
    var value = globalThis.WorkbenchApp && WorkbenchApp.getControlContext();
    if (requireScene && (!value || !value.sceneId)) throw new Error('请先选择一个场景');
    if (requireScene && (value.profile !== 'emu-ld-960x540' || value.readOnly)) throw new Error('请先切换到可编辑的模拟器配置');
    return { serial: serialInput.value.trim(), sceneId: value && value.sceneId, sceneName: value && value.sceneName };
  }
  function updateScene() {
    var value = globalThis.WorkbenchApp && WorkbenchApp.getControlContext();
    document.getElementById('controlScene').textContent = value && value.sceneId ? '当前场景：' + value.sceneName + '\n内部 ID：' + value.sceneId : '当前没有选中场景';
  }
  function printable(value) {
    if (!value) return value;
    var copy = Object.assign({}, value);
    if (copy.frames) copy.frames = copy.frames.map(function (frame) { return { name: frame.name }; });
    return copy;
  }
  function paintButtons() {
    buttons.forEach(function (button) { button.disabled = !online || (busy && button.id !== 'controlStop'); });
    serialInput.disabled = busy;
  }
  function show(value) { log.textContent = typeof value === 'string' ? value : JSON.stringify(printable(value), null, 2); }
  async function ping() {
    if (!config || !config.url || !config.token) {
      service.textContent = '本机控制台未启动。请双击项目根目录的「启动工作台.cmd」。';
      online = false; paintButtons(); return;
    }
    try {
      var response = await fetch(config.url + '/api/status', { headers: { 'X-AutoSGS-Token': config.token }, cache: 'no-store' });
      var result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || '控制台不可用');
      online = true; service.textContent = '本机控制台已连接（仅监听 127.0.0.1）';
    } catch (error) { online = false; service.textContent = '本机控制台未连接：' + error.message + '。请双击「启动工作台.cmd」。'; }
    paintButtons();
  }
  async function perform(action, body, after) {
    if (!online || (busy && action !== 'recipe-stop')) return null;
    var ownsBusy = action !== 'recipe-stop';
    if (ownsBusy) { busy = true; paintButtons(); }
    status.textContent = '正在执行：' + action + '，请勿重复点击。'; show('执行中…');
    try {
      var payload = typeof body === 'function' ? await body() : body;
      var response = await fetch(config.url + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AutoSGS-Token': config.token }, body: JSON.stringify(Object.assign({ action: action }, payload)) });
      var result = await response.json(); show(result);
      if (!response.ok) throw new Error(result.error || '设备操作失败');
      if (result.ok && after) await after(result);
      status.textContent = result.ok ? '操作完成：' + action : '操作未完成，请查看下方结果。';
      return result;
    } catch (error) {
      status.textContent = '操作失败：' + error.message;
      if (!log.textContent || log.textContent === '执行中…') show({ error: error.message });
      return null;
    } finally { if (ownsBusy) busy = false; paintButtons(); updateScene(); }
  }
  serialInput.onchange = function () { writeState({ serial: serialInput.value.trim() }); };
  document.getElementById('controlStatus').onclick = function () { perform('device-status', function () { return context(false); }); };
  document.getElementById('controlCaptureStart').onclick = function () {
    var requested = null;
    perform('capture-start', function () { requested = context(true); return requested; }, async function (result) {
      writeState({ capture: { serial: requested.serial, sceneId: result.receipt.sceneId || requested.sceneId } });
      status.textContent = '采集已开始，请回游戏点悬浮「截图」。';
    });
  };
  document.getElementById('controlCaptureStop').onclick = function () {
    var capture = readState().capture;
    perform('capture-stop', function () { var current = context(true); return capture || current; }, async function (result) {
      var current = context(true);
      if (current.sceneId === result.sceneId && result.frames && result.frames.length) {
        var count = await WorkbenchApp.importFrames(result.frames);
        status.textContent = '已结束采集，并导入 ' + count + ' 张截图。';
      } else status.textContent = '截图已拉取；当前选中场景不同，未自动导入。目录：' + result.directory;
      writeState({ capture: null });
    });
  };
  document.getElementById('controlDeploy').onclick = function () {
    perform('deploy', async function () {
      var current = context(true), pkg = await WorkbenchApp.buildPackage();
      return { serial: current.serial, sceneId: current.sceneId, package: pkg };
    }, async function (result) { status.textContent = '已部署 ' + result.packageId + (result.cleanupWarning ? '；旧版本清理有警告，详见日志。' : ''); });
  };
  document.getElementById('controlCheck').onclick = function () { perform('recipe-check', function () { return context(true); }); };
  document.getElementById('controlRun').onclick = function () {
    var current;
    try { current = context(true); } catch (error) { status.textContent = error.message; return; }
    if (!confirm('将真实运行设备上已部署的「' + current.sceneName + '」配方，可能点击游戏。若刚修改过步骤，请先取消并重新部署。是否继续？')) return;
    perform('recipe-run', current);
  };
  document.getElementById('controlStop').onclick = function () { perform('recipe-stop', function () { return context(false); }); };
  document.querySelectorAll('[data-tab="device"]').forEach(function (button) { button.addEventListener('click', updateScene); });
  updateScene(); paintButtons(); ping();
}());
