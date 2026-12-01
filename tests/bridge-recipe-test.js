'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const controlModule = require('../tools/bridge-recipe');
const ROOT = '/storage/emulated/0/Download/autosgs-logs';
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'recipe-control-'));
let heartbeat = { at:Date.now(), busy:false, runId:null }, token = '', stopPublished = false, resultPending = true, writes = 0, control;
function adb(args) {
  const cmd = args[3];
  if (cmd.includes("realpath '" + ROOT + "'")) return Buffer.from(ROOT + '\n');
  if (cmd.includes('recipe-heartbeat.txt')) return Buffer.from(JSON.stringify(heartbeat));
  if (cmd.includes('recipe-task.txt.publish-lock')) {
    writes++; const match = /printf '%s' '(recipe:[^']+)'/.exec(cmd); assert(match); token = match[1]; return Buffer.from('WRITTEN\n');
  }
  if (cmd.includes('recipe-stop.txt.publish-lock')) { stopPublished = true; return Buffer.from('WRITTEN\n'); }
  if (cmd.includes("rm '" + ROOT + "/recipe-stop.txt'")) return Buffer.from('EMPTY\n');
  if (cmd.includes('/result.json')) {
    if (resultPending) return Buffer.from('');
    const parts = token.split(':'), rid = parts[3];
    return Buffer.from(JSON.stringify({ schema:'sgs-workbench/recipe-run', schemaVersion:1, rid, token, command:parts[2], sceneId:parts[1], result:'ok', state:parts[2] === 'check' ? 'checked' : 'succeeded' }));
  }
  if (cmd.includes("cat '" + ROOT + "/recipe-task.txt'")) return Buffer.from('');
  throw new Error('unexpected adb command: ' + cmd);
}
control = controlModule.create(adb, 'emulator-5554', 'ld-5554', base, { wait() {
  // A stop command must not block behind the run command's PC lock or polling.
  resultPending = false;
  control.stop();
} });
const result = control.run('run', 'scene_test');
assert.strictEqual(result.state, 'succeeded');
assert.strictEqual(stopPublished, true);
assert.strictEqual(writes, 1);
assert.strictEqual(control.status().online, true);
heartbeat.at = 0;
assert.throws(() => control.run('check', 'scene_test'), error => error.code === 9);
assert.throws(() => control.run('run', '../bad'), error => error.code === 2);
fs.rmSync(base, { recursive:true, force:true });
console.log('bridge recipe publish/result/stop lock release: OK');
