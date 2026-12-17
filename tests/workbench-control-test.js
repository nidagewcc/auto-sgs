'use strict';
const assert = require('assert');
const { createControlServer } = require('../tools/workbench-control');
const token = 'a'.repeat(64);
let runStarted, resolveRun;
const started = new Promise(resolve => { runStarted = resolve; });
const pending = new Promise(resolve => { resolveRun = resolve; });
const calls = [];
async function execute(args) {
  calls.push(args);
  if (args[0] === 'recipe' && args[1] === 'run') { runStarted(); return pending; }
  if (args[0] === 'input') {
    return { code:0, stderr:'', stdout:JSON.stringify({ ok:true, accepted:true, action:args[1] }) + '\n' };
  }
  const command = args[1];
  return { code:0, stderr:'', stdout:JSON.stringify({ schema:'sgs-workbench/recipe-run', schemaVersion:1, rid:'r1234567890123abcd', result:'ok', state:command === 'check' ? 'checked' : command === 'run' ? 'succeeded' : 'stopped' }) + '\n' };
}
(async () => {
  const server = createControlServer({ config:{ token, port:1 }, execute });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port, url = 'http://127.0.0.1:' + port;
  try {
    let response = await fetch(url + '/api/status');
    assert.strictEqual(response.status, 403);
    response = await fetch(url + '/api/status', { headers:{ Origin:'https://example.com', 'X-AutoSGS-Token':token } });
    assert.strictEqual(response.status, 403);
    response = await fetch(url + '/api/status', { headers:{ Origin:'null', 'X-AutoSGS-Token':token } });
    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.headers.get('access-control-allow-origin'), 'null');
    function post(action, extra = {}) {
      return fetch(url + '/api/action', { method:'POST', headers:{ Origin:'null', 'Content-Type':'application/json', 'X-AutoSGS-Token':token }, body:JSON.stringify({ action, serial:'emulator-5554', sceneId:'scene_test', ...extra }) });
    }
    response = await post('input-tap', { x:202, y:156 });
    assert.strictEqual(response.status, 200);
    let payload = await response.json();
    assert.strictEqual(payload.input.action, 'tap');
    response = await post('input-swipe', { x1:460, y1:520, x2:80, y2:520, durationMs:350 });
    assert.strictEqual(response.status, 200);
    response = await post('input-tap', { x:'202;rm', y:156 });
    assert.strictEqual(response.status, 400);
    assert(calls.some(args => args.join(' ') === 'input tap --serial emulator-5554 --x 202 --y 156'));
    assert(calls.some(args => args.join(' ') === 'input swipe --serial emulator-5554 --x1 460 --y1 520 --x2 80 --y2 520 --duration 350'));
    const runningResponse = post('recipe-run');
    await started;
    response = await post('recipe-check');
    assert.strictEqual(response.status, 409);
    response = await post('recipe-stop');
    assert.strictEqual(response.status, 200);
    resolveRun({ code:0, stderr:'', stdout:JSON.stringify({ schema:'sgs-workbench/recipe-run', schemaVersion:1, rid:'r1234567890123abcd', result:'ok', state:'succeeded' }) + '\n' });
    response = await runningResponse;
    assert.strictEqual(response.status, 200);
    const result = await response.json(); assert.strictEqual(result.ok, true); assert.strictEqual(result.result.state, 'succeeded');
    response = await post('recipe-run'); // Start another pending run, then finish it normally.
    await new Promise(resolve => setImmediate(resolve));
    resolveRun({ code:0, stderr:'', stdout:JSON.stringify({ schema:'sgs-workbench/recipe-run', schemaVersion:1, rid:'r1234567890123abcd', result:'ok', state:'succeeded' }) + '\n' });
    await response;
    assert(calls.some(args => args.join(' ') === 'recipe stop --serial emulator-5554'));
    assert(calls.every(args => args.every(value => !/[;&]/.test(value))));
    console.log('workbench control auth, fixed commands, busy and stop-during-run: OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
