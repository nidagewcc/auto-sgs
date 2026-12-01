'use strict';
// Validate the deployed package again on the device. Deployment checks are not
// a reason to trust mutable files when a recipe is about to click the game.
var PROFILE = 'emu-ld-960x540';
var WIDTH = 960, HEIGHT = 540;
var CONSUMES = ['stamina', 'energy', 'sycee', 'fodder', 'jadeOrPay'];
function fail(message) { throw new Error(message); }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function finite(value) { return typeof value === 'number' && isFinite(value); }
function safeInteger(value) { return finite(value) && Math.floor(value) === value && Math.abs(value) <= 9007199254740991; }
function id(value, name) { if (typeof value !== 'string' || !/^[a-z0-9._-]{1,80}$/.test(value)) fail(name + '无效'); return value; }
function threshold(value) { if (typeof value !== 'number' || !isFinite(value) || value <= 0 || value > 1) fail('模板阈值无效'); return value; }
function assetPath(value) {
  if (typeof value !== 'string' || value.length > 200 || value.indexOf('\\') >= 0) fail('模板路径无效');
  var parts = value.split('/');
  for (var i = 0; i < parts.length; i++) if (!/^[a-z0-9._-]+$/.test(parts[i]) || parts[i] === '.' || parts[i] === '..') fail('模板路径无效');
  if (parts.length !== 3 || parts[0] !== 'assets' || parts[1] !== PROFILE) fail('模板不属于模拟器配置');
  return value;
}
function build(manifest, recipe, sceneId) {
  id(sceneId, '场景 ID');
  if (!object(manifest) || manifest.schema !== 'sgs-workbench/recipe-package' || manifest.schemaVersion !== 1 || !/^pkg-\d{8}-\d{6}$/.test(manifest.packageId || '')) fail('配方 manifest 无效');
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.scenes) || !object(recipe) || !Array.isArray(recipe.scenes)) fail('配方清单无效');
  var files = {}, fileList = [];
  for (var i = 0; i < manifest.files.length; i++) {
    var file = manifest.files[i];
    if (!object(file) || typeof file.path !== 'string' || files[file.path] || !/^[0-9a-f]{64}$/.test(file.sha256 || '') || !safeInteger(file.bytes) || file.bytes < 0) fail('配方文件清单无效');
    if (file.path === 'recipe.json') fileList.push(file);
    else assetPath(file.path);
    files[file.path] = file;
  }
  fileList = Object.keys(files).map(function (key) { return files[key]; });
  if (!files['recipe.json']) fail('配方缺少 recipe.json');
  var summary = null, scene = null;
  for (i = 0; i < manifest.scenes.length; i++) if (manifest.scenes[i] && manifest.scenes[i].id === sceneId) summary = manifest.scenes[i];
  for (i = 0; i < recipe.scenes.length; i++) if (recipe.scenes[i] && recipe.scenes[i].id === sceneId) scene = recipe.scenes[i];
  if (!summary || !scene || !summary.profileStatus || summary.profileStatus[PROFILE] !== 'bound') fail('场景不存在或未绑定模拟器');
  for (i = 0; i < CONSUMES.length; i++) if (!scene.consumes || scene.consumes[CONSUMES[i]] !== false) fail('最小运行器只接受不消耗资源的场景');
  if (!Array.isArray(scene.elements) || !Array.isArray(scene.steps) || !Array.isArray(scene.branches) || scene.branches.length) fail('场景包含不支持的分支或列表');
  if (scene.steps.length > 20) fail('最小运行器最多支持 20 个步骤');
  var elements = {}, order = [];
  for (i = 0; i < scene.elements.length; i++) {
    var element = scene.elements[i];
    if (!object(element) || elements[element.id]) fail('识别物 ID 重复或无效');
    id(element.id, '识别物 ID');
    if (element.kind !== 'template' || !object(element.bindings) || !object(element.bindings[PROFILE])) fail('最小运行器只接受模板识别物');
    var binding = element.bindings[PROFILE], rect = binding.rect;
    if (!Array.isArray(rect) || rect.length !== 4) fail('模板区域无效');
    for (var j = 0; j < 4; j++) if (!safeInteger(rect[j]) || rect[j] < 0 || rect[j] >= (j % 2 ? HEIGHT : WIDTH)) fail('模板区域越界');
    if (rect[2] <= rect[0] || rect[3] <= rect[1]) fail('模板区域为空');
    var asset = binding.template && assetPath(binding.template.asset);
    if (!asset || !files[asset]) fail('模板素材不在文件清单中: ' + element.id);
    var normalized = { id: element.id, rect: rect.slice(), threshold: threshold(binding.threshold), asset: asset };
    elements[element.id] = normalized; order.push(normalized);
  }
  var steps = [];
  for (i = 0; i < scene.steps.length; i++) {
    var step = scene.steps[i];
    if (!object(step) || ['waitImage', 'tap', 'waitMs'].indexOf(step.type) < 0) fail('不支持的步骤类型: ' + (step && step.type));
    if (step.enabled === false) continue;
    if (step.optional === true) fail('最小运行器不执行可选步骤');
    var copy = { id: step.id || String(i + 1), type: step.type, index: i };
    if (step.type === 'waitMs') {
      if (!finite(step.ms) || step.ms < 0 || step.ms > 60000) fail('等待时间无效');
      copy.ms = step.ms;
    } else {
      var ref = step.type === 'tap' ? step.target && step.target.ref : step.ref;
      if (step.type === 'tap' && (!step.target || step.target.kind !== 'image')) fail('只允许点击识别成功的模板');
      if (!elements[ref]) fail('步骤引用的模板不存在: ' + ref);
      copy.ref = ref;
      copy.threshold = step.type === 'waitImage' ? threshold(step.threshold) : elements[ref].threshold;
      if (step.type === 'waitImage' && (!finite(step.timeoutMs) || step.timeoutMs < 100 || step.timeoutMs > 60000)) fail('等待模板超时无效');
      if (step.type === 'waitImage') copy.timeoutMs = step.timeoutMs;
    }
    steps.push(copy);
  }
  if (!steps.length) fail('场景没有可执行步骤');
  return { packageId: manifest.packageId, sceneId: sceneId, elements: elements, elementOrder: order, steps: steps, files: fileList };
}
module.exports = { build: build, PROFILE: PROFILE, WIDTH: WIDTH, HEIGHT: HEIGHT, assetPath: assetPath };
