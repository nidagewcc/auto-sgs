'use strict';

// Host-only checks for multi-template candidate parsing and ROI coordinates.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
function test(name, body) {
    body();
    passed++;
    console.log('ok - ' + name);
}

function load(matchTemplate) {
    const calls = { clip: [], match: [] };
    const tpl = { getWidth: () => 60, getHeight: () => 60 };
    const image = { getWidth: () => 960, getHeight: () => 540 };
    const clipped = { clipped: true };
    const context = {
        sgs: {
            THRESHOLD: { image: 0.8 },
            log: { w() {} }
        },
        images: {
            clip(...args) { calls.clip.push(args); return clipped; },
            matchTemplate(...args) { calls.match.push(args); return matchTemplate(...args); }
        },
        log() {}
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/vision.js'), 'utf8'), context,
        { filename: 'src/vision.js' });
    const vision = context.sgs.vision;
    vision.loadTpl = () => tpl;
    return { vision, image, calls, context };
}

test('matchCandidates converts top-left ROI hits to sorted centers', () => {
    const f = load(() => ({
        matches: [
            { x: 10, y: 20, similarity: 0.81 },
            { x: 100, y: 30, similarity: 0.91 }
        ]
    }));
    const out = f.vision.matchCandidates('entry', 0.55, [300, 350, 700, 500], f.image, 50);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(out.map(x => [x.x, x.y, x.score]))),
        [[430, 410, 0.91], [340, 400, 0.81]]);
    assert.deepStrictEqual(f.calls.clip[0].slice(0, 4), [f.image, 300, 350, 400]);
    assert.strictEqual(f.calls.match[0][0].clipped, true);
    assert.strictEqual(f.calls.match[0][2].threshold, 0.55);
    assert.strictEqual(f.calls.match[0][2].max, 50);
});

test('matchCandidates accepts a matches function and raw result array', () => {
    const f = load(() => ({
        matches() { return [{ x: 2, y: 3, similarity: 0.7 }]; }
    }));
    const out = f.vision.matchCandidates('entry', 0.55, null, f.image);
    assert.strictEqual(out[0].x, 32);
    assert.strictEqual(out[0].y, 33);

    const raw = load(() => [{ x: 4, y: 5, similarity: 0.6 }]);
    assert.strictEqual(raw.vision.matchCandidates('entry', 0.55, null, raw.image)[0].x, 34);

    const javaList = load(() => ({
        matches: {
            size() { return 1; },
            get(i) {
                assert.strictEqual(i, 0);
                return { point: { x: 8, y: 9 }, similarity: 0.65 };
            }
        }
    }));
    const javaHit = javaList.vision.matchCandidates('entry', 0.55, null, javaList.image)[0];
    assert.strictEqual(javaHit.x, 38);
    assert.strictEqual(javaHit.y, 39);
    assert.strictEqual(javaHit.score, 0.65);
});

test('matchCandidates fails closed when similarity or API is unavailable', () => {
    const missingScore = load(() => [{ x: 1, y: 2 }]);
    assert.strictEqual(missingScore.vision.matchCandidates('entry', 0.55, null, missingScore.image), null);

    const missingPoint = load(() => [{ similarity: 0.9 }]);
    assert.strictEqual(missingPoint.vision.matchCandidates('entry', 0.55, null, missingPoint.image), null);

    const unsupported = load(() => { throw new Error('must not be called'); });
    delete unsupported.context.images.matchTemplate;
    assert.strictEqual(unsupported.vision.matchCandidates('entry', 0.55, null, unsupported.image), null);
});

console.log(`vision-candidates: ${passed} tests passed`);
