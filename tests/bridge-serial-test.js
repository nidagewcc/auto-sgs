'use strict';
const assert = require('assert');
const { idFor, parseDevices } = require('../tools/bridge-serial');
assert.strictEqual(idFor('emulator-5554'), 'ld-5554');
assert.strictEqual(idFor('127.0.0.1:5555'), 'ld-5554');
assert.strictEqual(idFor('192.168.1.20:65535'), 'ld-65534');
for (const value of [undefined, '', 'emulator-0', 'emulator-65536', 'emulator-05554', '127.0.0.1:1', '127.0.0.1:0', '127.0.0.1:65536', '256.0.0.1:5555', '127.00.0.1:5555', '127.0.0.1:5555;id', 'host:5555', '::1:5555']) {
  assert.throws(() => idFor(value), /serial/);
}
assert.deepStrictEqual(parseDevices('List of devices attached\nemulator-5554 device product:test\n127.0.0.1:5555 device transport_id:1\n192.168.0.1:5557 offline\n256.0.0.1:5555 device\nphone123 device\n'), [
  { serial: 'emulator-5554', instanceId: 'ld-5554', state: 'device' },
  { serial: '127.0.0.1:5555', instanceId: 'ld-5554', state: 'device' },
  { serial: '192.168.0.1:5557', instanceId: 'ld-5556', state: 'offline' }
]);
console.log('bridge serial tests passed');
