'use strict';
const assert = require('assert');
const inputModule = require('../tools/bridge-input');

function fixture(width = 540, height = 960) {
  const commands = [];
  const input = inputModule.create((args) => commands.push(args), 'emulator-5554', {
    frame: () => ({ width, height }),
  });
  return { input, commands };
}

{
  const { input, commands } = fixture();
  const result = input.tap({ x: '202', y: 156 });
  assert.deepStrictEqual(commands, [[
    '-s', 'emulator-5554', 'shell', 'input', 'tap', '202', '156',
  ]]);
  assert.strictEqual(result.accepted, true);
  assert.strictEqual(result.effective, 'unconfirmed');
}

{
  const { input, commands } = fixture();
  const result = input.swipe({ x1: 100, y1: 700, x2: 100, y2: 300, durationMs: '350' });
  assert.deepStrictEqual(commands[0].slice(-6), ['swipe', '100', '700', '100', '300', '350']);
  assert.strictEqual(result.durationMs, 350);
  input.swipe({ x1: 1, y1: 2, x2: 3, y2: 4 });
  assert.strictEqual(commands[1][commands[1].length - 1], '300');
}

for (const serial of ['192.168.3.16:5555', '192.168.3.16', 'real-device', '../bad']) {
  assert.throws(() => inputModule.assertEmulatorSerial(serial), /只允许本机模拟器/);
}
assert.strictEqual(inputModule.assertEmulatorSerial('127.0.0.1:5555'), '127.0.0.1:5555');
assert.strictEqual(inputModule.assertEmulatorSerial('emulator-5554'), 'emulator-5554');

{
  const { input, commands } = fixture();
  assert.throws(() => input.tap({ x: 540, y: 100 }), /x必须是/);
  assert.throws(() => input.tap({ x: 10, y: -1 }), /y必须是/);
  assert.throws(() => input.tap({ x: '1;rm', y: 100 }), /x必须是/);
  assert.throws(() => input.swipe({ x1: 1, y1: 1, x2: 1, y2: 1 }), /起点和终点不能相同/);
  assert.throws(() => input.swipe({ x1: 1, y1: 1, x2: 2, y2: 2, durationMs: 10 }), /durationMs/);
  assert.strictEqual(commands.length, 0);
}

console.log('bridge input emulator-only validation and fixed adb arguments: OK');
