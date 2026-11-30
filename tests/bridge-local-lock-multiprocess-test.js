'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { fork } = require('child_process');
const lock = require('../tools/bridge-local-lock');

if (process.argv[2] === '--child') {
  let handle;
  process.on('message', (message) => {
    if (message === 'go') {
      try { handle = lock.acquire(process.argv[3], { action: 'test' }); process.send({ result: 'acquired' }); }
      catch (e) { process.send({ result: 'rejected', code: e.code }); }
    } else if (message === 'finish') {
      if (handle) lock.release(handle);
      process.disconnect();
    }
  });
  process.send({ result: 'ready' });
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-lock-process-'));
  const dir = path.join(root, 'capture.lockd');
  const children = Array.from({ length: 6 }, () => fork(__filename, ['--child', dir], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }));
  const wait = (child, wanted) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('子进程等待超时: ' + wanted)), 15000);
    child.on('message', function onMessage(value) {
      if (wanted === 'result' ? value.result !== 'ready' : value.result === wanted) {
        clearTimeout(timeout); child.removeListener('message', onMessage); resolve(value);
      }
    });
    child.once('error', reject);
  });
  (async () => {
    try {
      await Promise.all(children.map(c => wait(c, 'ready')));
      const results = children.map(c => wait(c, 'result'));
      children.forEach(c => c.send('go'));
      const values = await Promise.all(results);
      assert.strictEqual(values.filter(v => v.result === 'acquired').length, 1);
      assert.strictEqual(values.filter(v => v.result === 'rejected' && v.code === 10).length, 5);
      assert(fs.existsSync(path.join(dir, 'meta.json')));
      const winner = children[values.findIndex(v => v.result === 'acquired')];
      const exits = children.map(c => new Promise(resolve => c.once('exit', resolve)));
      winner.kill(); // Simulate termination without running release/finally.
      await exits[children.indexOf(winner)];
      assert.throws(() => lock.acquire(dir), e => e.code === 10 && e.message.includes('lock release'));
      lock.manualRelease(dir); // No other bridge command is running in this isolated test.
      children.filter(c => c !== winner).forEach(c => c.send('finish'));
      await Promise.all(exits);
      assert(!fs.existsSync(dir));
      const fresh = lock.acquire(dir, { action: 'after-termination' });
      lock.release(fresh);
      fs.rmdirSync(root);
      console.log('bridge-local-lock-multiprocess-test ok: 1 acquired, 5 rejected');
    } catch (e) {
      console.error(e.stack || e);
      children.forEach(c => { if (c.connected) c.kill(); });
      process.exitCode = 1;
    }
  })();
}
