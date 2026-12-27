'use strict';

// Host-only contract tests: execute the actual task modules with virtual vision/time.
// No AutoJs, ADB, screenshots, device connections, or source rewriting.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
function test(name, body) {
    try { body(); passed++; console.log('ok - ' + name); }
    catch (error) { console.error('FAIL - ' + name); throw error; }
}
function load(id, additionalModules) {
    let now = 0;
    const clicks = [];
    const image = { recycle() {} };
    const vision = {
        frame: () => image,
        find: () => null,
        hasText: () => false,
        ocrRect: () => '',
        hasImage: () => false,
        waitImage: () => ({ x: 10, y: 20 }),
        waitText: () => true,
        isHome: () => true,
        tapImage(template) { clicks.push(['image', template]); return true; },
        clickPointAt(x, y) { clicks.push(['point', x, y]); },
        clickRect(rect) { clicks.push(['rect', rect.x, rect.y]); },
        tapRect(rect) { clicks.push(['tapRect', Array.from(rect)]); }
    };
    class Clock extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return now; }
    }
    const sgs = {
        tasks: {}, vision, debugShots: { save: () => null },
        log: { i() {}, w() {}, e() {} },
        TIMEOUT: { page: 1400, ui: 1400 }, ANCHOR: { image: 'home', region: [0, 0, 1, 1] }
    };
    const context = vm.createContext({
        sgs, Date: Clock,
        sleep(ms) { assert(Number.isFinite(ms) && ms >= 0); now += Math.max(ms, 1); },
        images: { clip: () => image, findColor: () => null }
    });
    for (const moduleId of [id].concat(additionalModules || [])) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/tasks', moduleId + '.js'), 'utf8'), context,
            { filename: 'src/tasks/' + moduleId + '.js' });
    }
    const taskName = id === 'xiaoqiao-emu' ? 'xiaoqiaoEmu' : id === 'mail-emu' ? 'mailEmu'
        : id === 'junqing-emu' ? 'junqingEmu' : id;
    return { task: sgs.tasks[taskName], vision, clicks, context, now: () => now };
}
function result(value, status) {
    assert(value && typeof value === 'object');
    assert.strictEqual(value.status, status);
    assert.strictEqual(typeof value.message, 'string');
    assert(value.message.length > 0);
}
function pointCount(f, point) {
    return f.clicks.filter(c => c[0] === 'point' && c[1] === point[0] && c[2] === point[1]).length;
}
const cancelled = new Error('test cancellation');
function expectCancelled(run) { assert.throws(run, error => error === cancelled); }

for (const id of ['mail', 'mail-emu', 'xiaoqiao', 'xiaoqiao-emu', 'junqing', 'junqing-emu', 'shanhe', 'summon-tiangong', 'summon-shenwai', 'zhuxian']) {
    test(id + ': initial options.checkCancelled prevents all clicks', () => {
        const f = load(id);
        expectCancelled(() => f.task.run({ checkCancelled() { throw cancelled; } }));
        assert.deepStrictEqual(f.clicks, []);
    });
}

for (const evidence of ['reward-template', 'reward-text', 'empty', 'none']) {
    test('mail: ' + evidence + ' determines result, clicking alone proves nothing', () => {
        const f = load('mail');
        let frames = 0, diagnostics = 0;
        f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/mail.png'; } };
        f.vision.find = template => evidence === 'reward-template' && template === f.task.REWARD && frames >= 3 ? { x: 1, y: 2 } : null;
        f.vision.hasText = (text, region) => evidence === 'reward-text' && text === '恭喜获得' && frames >= 3 && region === f.task.REWARD_REGION;
        f.vision.ocrRect = () => {
            if (evidence !== 'empty') return '';
            return frames >= 3 ? '暂 无 可 领 取 的 附 件' : '';
        };
        const frame = f.vision.frame;
        f.vision.frame = force => { frames++; return frame(force); };
        const r = f.task.run();
        result(r, evidence.startsWith('reward') ? 'success' : evidence === 'empty' ? 'skipped' : 'unconfirmed');
        assert.strictEqual(f.clicks.filter(c => c[0] === 'image' && c[1] === f.task.CLAIM).length, 2);
        assert.strictEqual(diagnostics, evidence === 'none' ? 1 : 0);
        assert(frames >= 3, 'evidence must be polled instead of read once');
    });
}
test('mail: delayed reward in widened region is accepted before closing mail', () => {
    const f = load('mail');
    let frames = 0;
    f.vision.find = (template, threshold, region) => template === f.task.REWARD && region === f.task.REWARD_WIDE_REGION && frames >= 2 ? { x: 1 } : null;
    const frame = f.vision.frame;
    f.vision.frame = force => { frames++; return frame(force); };
    result(f.task.run(), 'success');
});
test('mail-emu: recognized claim button allows current-page resume', () => {
    const f = load('mail-emu');
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    const queries = [];
    f.vision.frame = () => frame;
    f.vision.find = (template, threshold, region, img) => {
        queries.push({ template, threshold, region: Array.from(region), hasFrame: img === frame });
        return template === f.task.CLAIM ? { x: 177, y: 448 } : null;
    };
    assert.strictEqual(f.task.canStartFromCurrent(frame), true);
    assert.deepStrictEqual(queries, [{
        template: 'mail-emu/claim.png',
        threshold: 0.8,
        region: [70, 400, 280, 495],
        hasFrame: true
    }]);

    f.vision.find = () => null;
    assert.strictEqual(f.task.canStartFromCurrent(frame), false);
});

test('mail-emu: recognized reward layer allows current-page resume without claim', () => {
    const f = load('mail-emu');
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    f.vision.find = template => template === f.task.REWARD ? { x: 480, y: 90 } : null;
    assert.strictEqual(f.task.canStartFromCurrent(frame), true);
});

test('mail wrapper delegates current-page resume only for 960 frames', () => {
    const f = load('mail', ['mail-emu']);
    f.context.sgs.tasks.mailEmu.canStartFromCurrent = frame => frame.mail === true;
    assert.strictEqual(f.task.canStartFromCurrent(), false);
    const frame = { getWidth: () => 960, getHeight: () => 540, mail: true };
    f.vision.frame = () => frame;
    assert.strictEqual(f.task.canStartFromCurrent(), true);
});

test('mail: unrelated OCR text remains unconfirmed and saves diagnostics', () => {
    const f = load('mail');
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/mail.png'; } };
    f.vision.ocrRect = () => '华容道战报';
    result(f.task.run(), 'unconfirmed');
    assert.strictEqual(diagnostics, 1);
});
test('mail: claimed check uses measured region and returns success with evidence', () => {
    const f = load('mail');
    let matched = 0;
    f.vision.find = (template, threshold, region) => {
        if (template !== 'daily_task/mail-claimed-check.png') return null;
        assert.strictEqual(threshold, 0.85);
        assert.deepStrictEqual(Array.from(region), [1050, 760, 1820, 1150]);
        matched++;
        return { x: 1307, y: 1022 };
    };
    const r = f.task.run();
    result(r, 'success');
    assert.match(r.message, /附件绿勾/);
    assert(matched > 0);
    assert.strictEqual(f.clicks.filter(c => c[0] === 'image' && c[1] === f.task.CLAIM).length, 2);
});
for (const text of ['没有邮件啦', '没有邮件啦~']) {
    test('mail: observed empty text ' + text + ' is skipped', () => {
        const f = load('mail');
        f.vision.ocrRect = () => text;
        result(f.task.run(), 'skipped');
    });
}
test('mail: OCR regions exclude the measured status bar', () => {
    const f = load('mail');
    const bar = [1104, 1166, 1818, 1279];
    let calls = 0;
    f.vision.ocrRect = region => {
        calls++;
        const intersects = region[0] < bar[2] && region[2] > bar[0] && region[1] < bar[3] && region[3] > bar[1];
        return intersects ? '没有邮件啦~' : '';
    };
    result(f.task.run(), 'unconfirmed');
    assert(calls > 0);
    assert.deepStrictEqual(Array.from(f.task.EMPTY_REGIONS, r => Array.from(r)), [[120, 260, 2200, 1150], [120, 700, 1060, 1150]]);
});
for (const mode of ['missing', 'low-score']) {
    test('mail: ' + mode + ' claimed template cannot authorize success', () => {
        const f = load('mail');
        let queries = 0;
        f.vision.find = (template, threshold) => {
            if (template !== f.task.CLAIMED) return null;
            queries++;
            return mode === 'low-score' && threshold < 0.85 ? { x: 1, y: 1 } : null;
        };
        result(f.task.run(), 'unconfirmed');
        assert(queries > 0);
    });
}
test('mail: cancellation after navigation prevents claim', () => {
    const f = load('mail');
    let ready = false;
    f.vision.waitImage = () => { ready = true; return {}; };
    expectCancelled(() => f.task.run({ checkCancelled() { if (ready) throw cancelled; } }));
    assert(!f.clicks.some(c => c[0] === 'image' && c[1] === f.task.CLAIM));
});

function mailEmu(mode, closeWorks = true, initialState = 'home', emptyText = '暂无可领取的附件') {
    const f = load('mail-emu');
    let state = initialState;
    let claimClicks = 0;
    let closeClicks = 0;
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/mail-emu.png'; } };

    f.vision.find = (template, threshold) => {
        if (template === f.task.ENTRY && state === 'home') return { x: 74, y: 99 };
        if (template === f.task.CLAIM && (state === 'mail' || state === 'reward')) return { x: 177, y: 448 };
        if (template === f.task.CLOSE && state === 'mail') return { x: 904, y: 92 };
        if (template === f.task.REWARD && state === 'reward' && mode === 'reward') return { x: 480, y: 105 };
        if (template === f.task.CONTINUE && state === 'reward') return { x: 480, y: 499 };
        if (template === f.task.HOME && state === 'home') return { x: 919, y: 502 };
        return null;
    };
    f.vision.ocrRect = region => {
        if (state === 'reward' && mode === 'reward-text' && region === f.task.REWARD_REGION) return '恭喜获得';
        if (state === 'mail' && mode === 'empty' && region === f.task.EMPTY_REGIONS[0]) return emptyText;
        return '';
    };
    f.vision.clickRect = p => {
        f.clicks.push(['rect', p.x, p.y]);
        if (p.x === 74 && p.y === 99 && state === 'home') state = 'mail';
        if (p.x === 177 && p.y === 448) {
            if (state === 'reward') throw new Error('claim clicked through reward overlay');
            claimClicks++;
            if (claimClicks === 1 && (mode === 'reward' || mode === 'reward-text')) state = 'reward';
        }
        if (p.x === 480 && p.y === 499 && state === 'reward') state = 'mail';
        if (p.x === 904 && p.y === 92) {
            closeClicks++;
            if (closeWorks) state = 'home';
        }
    };
    f.vision.clickPointAt = (x, y) => {
        f.clicks.push(['point', x, y]);
        if (state === 'reward') state = 'mail';
    };
    return {
        f,
        claimClicks: () => claimClicks,
        closeClicks: () => closeClicks,
        diagnostics: () => diagnostics,
        state: () => state,
    };
}

for (const mode of ['reward', 'reward-text']) {
    test('mail-emu: ' + mode + ' closes reward, verifies home and returns success', () => {
        const m = mailEmu(mode);
        result(m.f.task.run(), 'success');
        assert.strictEqual(m.claimClicks(), 2);
        assert.strictEqual(m.closeClicks(), 1);
        assert.strictEqual(m.state(), 'home');
        assert.strictEqual(m.diagnostics(), 0);
        assert(!m.f.clicks.some(c => c[0] === 'point'), 'recognized continue template should be used');
    });
}

test('mail-emu: pre-existing reward overlay is closed before any claim click', () => {
    const m = mailEmu('reward', true, 'reward');
    result(m.f.task.run(), 'success');
    assert.strictEqual(m.claimClicks(), 2);
    assert.strictEqual(m.state(), 'home');
});

for (const emptyText of ['暂无可领取的附件', '暂无可领的邮件']) {
    test('mail-emu: empty OCR ' + emptyText + ' is skipped without a second claim', () => {
        const m = mailEmu('empty', true, 'home', emptyText);
        result(m.f.task.run(), 'skipped');
        assert.strictEqual(m.claimClicks(), 1);
        assert.strictEqual(m.closeClicks(), 1);
        assert.strictEqual(m.diagnostics(), 0);
    });
}

test('mail-emu: clicking claim without reward or empty evidence is unconfirmed and diagnosed', () => {
    const m = mailEmu('none');
    result(m.f.task.run(), 'unconfirmed');
    assert.strictEqual(m.claimClicks(), 2);
    assert.strictEqual(m.closeClicks(), 1);
    assert.strictEqual(m.diagnostics(), 1);
});

test('mail-emu: failed close cannot be reported as home or success', () => {
    const m = mailEmu('empty', false);
    assert.throws(() => m.f.task.run(), /未能确认关闭/);
    assert.strictEqual(m.closeClicks(), 3);
    assert.strictEqual(m.state(), 'mail');
});

test('mail-emu: missing entry never uses full-screen or fixed-point click', () => {
    const f = load('mail-emu');
    const queries = [];
    f.vision.find = (template, threshold, region) => {
        queries.push({ template, region });
        return null;
    };
    assert.throws(() => f.task.run(), /未识别到邮件入口/);
    assert.deepStrictEqual(f.clicks, []);
    const entries = queries.filter(q => q.template === f.task.ENTRY);
    assert.strictEqual(entries.length, 3);
    assert(entries.every(q => JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_REGION)));
});

test('mail-emu: cancellation after claim match prevents the claim click', () => {
    const m = mailEmu('reward');
    const f = m.f;
    let armed = false;
    let matched = false;
    const open = f.task._open;
    const claim = f.task._claim;
    f.task._open = () => { open.call(f.task); armed = true; };
    f.task._claim = function () {
        const p = claim.apply(this, arguments);
        if (armed && p) matched = true;
        return p;
    };
    expectCancelled(() => f.task.run({ checkCancelled() { if (matched) throw cancelled; } }));
    assert.strictEqual(m.claimClicks(), 0);
});

test('mail-emu: 960 frame dispatches from original mail task', () => {
    const f = load('mail', ['mail-emu']);
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    f.vision.frame = () => frame;
    let received = null;
    f.context.sgs.tasks.mailEmu.run = options => { received = options; return { status: 'skipped' }; };
    const options = { checkCancelled() {} };
    assert.deepStrictEqual(f.task.run(options), { status: 'skipped' });
    assert.strictEqual(received, options);
});

function xiaoqiao(mode, completionAfterReward) {
    const f = load('xiaoqiao');
    let state = mode;
    // Only navigation is stubbed; real run, reward recognition, color completion,
    // and _closeResult execute against a virtual screen that changes on clicks.
    f.task._openPanel = () => {};
    f.task._openDailyTab = () => ({ x: 1901, y: 941 });
    f.vision.hasText = text => text === '恭喜获得' && state === 'reward';
    f.context.images.findColor = () => state === 'done' ? { x: 1, y: 1 } : null;
    const click = f.vision.clickPointAt;
    f.vision.clickPointAt = (x, y) => {
        click(x, y);
        if (x === f.task.BLANK_TAP[0] && y === f.task.BLANK_TAP[1]) state = completionAfterReward ? 'done' : 'home';
        if (x === f.task.RESULT_CLOSE[0] && y === f.task.RESULT_CLOSE[1]) state = 'home';
    };
    return f;
}
for (const completed of [true, false]) {
    test('xiaoqiao: reward close completion=' + completed, () => {
        const f = xiaoqiao('reward', completed);
        result(f.task.run(), completed ? 'success' : 'unconfirmed');
        assert.strictEqual(pointCount(f, f.task.BLANK_TAP), 1);
        assert.strictEqual(pointCount(f, f.task.RESULT_CLOSE), completed ? 1 : 0);
        assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 1901 && c[2] === 941));
    });
}
test('xiaoqiao: idle wait closes panel and verifies home before skipping', () => {
    const f = xiaoqiao('home', false);
    let panel = true, homeChecks = 0, checks = 0;
    assert.strictEqual(f.task.IDLE_WAIT_MS, 60000);
    assert.strictEqual(f.task.POLL_MS, 8000);
    f.vision.hasImage = () => panel;
    f.vision.isHome = () => { homeChecks++; return !panel; };
    const click = f.vision.clickPointAt;
    f.vision.clickPointAt = (x, y) => {
        click(x, y);
        if (x === f.task.PANEL_CLOSE[0] && y === f.task.PANEL_CLOSE[1]) panel = false;
    };
    const r = f.task.run({ checkCancelled() { checks++; } });
    result(r, 'skipped');
    assert.strictEqual(r.message, '开启后 60 秒无执行信号，按官方新规则判定今日已完成并跳过');
    assert(f.now() >= 60000 && f.now() < 70000);
    assert.strictEqual(pointCount(f, f.task.PANEL_CLOSE), 1);
    assert(homeChecks > 0 && checks > 2);
});
for (const mode of ['panel-stuck', 'not-home']) {
    test('xiaoqiao: idle close failure ' + mode + ' throws', () => {
        const f = xiaoqiao('home', false);
        f.vision.hasImage = () => mode === 'panel-stuck';
        f.vision.isHome = () => false;
        assert.throws(() => f.task.run(), /面板未能关闭并回到主城/);
    });
}
for (const mode of ['reward', 'done']) {
    test('xiaoqiao: delayed ' + mode + ' before idle deadline keeps existing result path', () => {
        const f = xiaoqiao('home', false);
        f.task._findReward = () => mode === 'reward' && f.now() >= 48000;
        f.task._done = () => mode === 'done' && f.now() >= 48000;
        f.task._closeResult = () => true;
        result(f.task.run(), 'success');
        assert(f.now() >= 48000 && f.now() < 60000);
    });
}
test('xiaoqiao: 再次执行 confirmation continues beyond idle deadline', () => {
    const f = xiaoqiao('home', false);
    f.vision.hasText = text => text === '再次执行' && f.now() >= 48000;
    f.task._done = () => f.now() >= 80000;
    f.task._closeResult = () => true;
    result(f.task.run(), 'success');
    assert(f.now() >= 80000);
    assert.strictEqual(f.clicks.filter(c => c[0] === 'tapRect').length, 1);
});
test('xiaoqiao: direct completion green bar succeeds', () => {
    const f = xiaoqiao('done', false);
    result(f.task.run(), 'success');
    assert.strictEqual(pointCount(f, f.task.RESULT_CLOSE), 1);
});
for (const dialogTitle of ['军团一键援助', '挑战竞技场']) {
    test('xiaoqiao: completion green bar with ' + dialogTitle + ' closes dialog before home', () => {
        const f = xiaoqiao('done', false);
        let closed = false;
        f.vision.hasText = (text, region) => {
            if (text === dialogTitle && region === f.task.RESULT_TITLE_REGION) return !closed;
            return false;
        };
        const click = f.vision.clickPointAt;
        f.vision.clickPointAt = (x, y) => {
            click(x, y);
            if (x === f.task.RESULT_CLOSE[0] && y === f.task.RESULT_CLOSE[1]) closed = true;
        };
        const r = f.task.run();
        result(r, 'success');
        assert.strictEqual(closed, true);
        assert.strictEqual(pointCount(f, f.task.RESULT_CLOSE), 1);
    });
}
test('xiaoqiao: result dialog that remains open fails instead of false success', () => {
    const f = xiaoqiao('done', false);
    f.vision.hasText = (text, region) => text === '军团一键援助' && region === f.task.RESULT_TITLE_REGION;
    assert.throws(() => f.task.run(), /小乔结果弹窗未能关闭/);
});
test('xiaoqiao: high-score fallback template finds side entry without full-screen fallback', () => {
    const f = load('xiaoqiao');
    const queries = [];
    f.vision.find = (template, threshold, region) => {
        queries.push({ template, threshold, region });
        return template === f.task.ENTRY_FALLBACK && threshold === f.task.ENTRY_FALLBACK_TH
            && JSON.stringify(region) === JSON.stringify(f.task.ENTRY_LEFT) ? { x: 47, y: 485 } : null;
    };
    f.task._waitPanel = () => true;
    f.task._openDailyTab = () => ({ x: 1901, y: 941 });
    f.context.images.findColor = () => ({ x: 1, y: 1 });
    f.task._closeResult = () => true;
    f.task.run({ allowReset: false });
    assert(queries.some(q => q.template === f.task.ENTRY && q.threshold === f.task.ENTRY_TH));
    assert(queries.every(q => JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_LEFT)
        || JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_RIGHT)));
    assert.deepStrictEqual(f.clicks[0], ['point', 47, 485]);
});
test('xiaoqiao: low-score fallback cannot authorize a click', () => {
    const f = load('xiaoqiao');
    f.vision.find = (template, threshold) => template === f.task.ENTRY_FALLBACK && threshold < f.task.ENTRY_FALLBACK_TH
        ? { x: 10, y: 20 } : null;
    assert.throws(() => f.task.run());
    assert.deepStrictEqual(f.clicks, []);
});
test('xiaoqiao: cancellation after locating 开启 prevents spending click', () => {
    const f = xiaoqiao('home', false);
    let ready = false;
    f.task._openDailyTab = () => { ready = true; return { x: 1901, y: 941 }; };
    expectCancelled(() => f.task.run({ checkCancelled() { if (ready) throw cancelled; } }));
    assert.deepStrictEqual(f.clicks, []);
});
test('xiaoqiao: cancellation after 再次执行 confirmation recognition prevents confirm', () => {
    const f = xiaoqiao('home', false);
    let confirmReady = false;
    f.vision.hasText = text => text === '再次执行';
    f.vision.waitText = () => { confirmReady = true; return true; };
    expectCancelled(() => f.task.run({ checkCancelled() { if (confirmReady) throw cancelled; } }));
    assert.strictEqual(f.clicks.filter(c => c[0] === 'rect').length, 1);
    assert(!f.clicks.some(c => c[0] === 'tapRect'));
});

function xiaoqiaoEmu(initialState) {
    const f = load('xiaoqiao-emu');
    let state = initialState || 'done';
    let panel = true;
    let resultOpen = state === 'done';
    let confirmClicks = 0;
    const frame = { recycle() {}, getWidth: () => 960, getHeight: () => 540 };
    f.vision.frame = () => frame;
    f.task._openPanel = () => {};
    f.task._openDailyTab = () => ({ x: 723, y: 371 });
    f.task._home = () => !panel;
    f.vision.ocrRect = region => {
        if (region === f.task.TAB_REGION) return '日常功能';
        if (region === f.task.AGAIN_REGION && state === 'again' && f.now() >= 48000) return '再次执行';
        if (region === f.task.RESULT_TITLE_REGION && resultOpen) return '军团一键援助';
        if (region === f.task.REWARD_REGION && state === 'reward') return '恭喜获得';
        return '';
    };
    f.vision.find = template => {
        if (template === f.task.DONE) return state === 'done' && resultOpen ? { x: 480, y: 469 } : null;
        if (template === f.task.RESULT_CLOSE) return resultOpen ? { x: 758, y: 42 } : null;
        if (template === f.task.PANEL_CLOSE) return panel ? { x: 808, y: 118 } : null;
        if (template === f.task.HOME) return !panel ? { x: 920, y: 502 } : null;
        return null;
    };
    f.vision.hasImage = () => panel;
    f.vision.waitImage = template => template === f.task.CONFIRM && state === 'again'
        ? { x: 565, y: 364 }
        : null;
    const clickRect = f.vision.clickRect;
    f.vision.clickRect = p => {
        clickRect(p);
        if (p.x === 758 && p.y === 42) resultOpen = false;
        if (p.x === 808 && p.y === 118) panel = false;
        if (p.x === 565 && p.y === 364) {
            confirmClicks++;
            state = 'done';
            resultOpen = true;
        }
    };
    return Object.assign(f, {
        confirmClicks: () => confirmClicks,
        panelOpen: () => panel,
        resultOpen: () => resultOpen,
    });
}

test('xiaoqiao-emu: 960 frame dispatches to emulator implementation', () => {
    const f = load('xiaoqiao', ['xiaoqiao-emu']);
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    f.vision.frame = () => frame;
    let received = null;
    f.context.sgs.tasks.xiaoqiaoEmu.run = options => { received = options; return { status: 'skipped' }; };
    const options = { marker: true };
    assert.deepStrictEqual(f.task.run(options), { status: 'skipped' });
    assert.strictEqual(received, options);
    assert.deepStrictEqual(f.clicks, []);
});

test('xiaoqiao-emu: recognized panel close anchor allows current-page resume', () => {
    const f = load('xiaoqiao-emu');
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    const queries = [];
    f.vision.frame = () => frame;
    f.vision.find = (template, threshold, region, img) => {
        queries.push({ template, threshold, region: Array.from(region), hasFrame: img === frame });
        return template === f.task.PANEL_CLOSE ? { x: 808, y: 118 } : null;
    };
    assert.strictEqual(f.task.canStartFromCurrent(frame), true);
    assert.deepStrictEqual(queries, [{
        template: 'xiaoqiao-emu/panel-close.png',
        threshold: 0.85,
        region: [770, 80, 845, 155],
        hasFrame: true
    }]);

    f.vision.find = () => null;
    assert.strictEqual(f.task.canStartFromCurrent(frame), false);
});

test('xiaoqiao-emu: open panel anchor skips missing entry search', () => {
    const f = load('xiaoqiao-emu');
    f.task._panelOpenExplicit = () => false;
    f.task._panelCloseVisible = () => true;
    f.vision.find = () => { throw new Error('entry search must not run'); };
    assert.doesNotThrow(() => f.task._openPanel());
});

test('xiaoqiao wrapper delegates current-page resume only for 960 frames', () => {
    const f = load('xiaoqiao', ['xiaoqiao-emu']);
    f.context.sgs.tasks.xiaoqiaoEmu.canStartFromCurrent = frame => frame.panel === true;
    assert.strictEqual(f.task.canStartFromCurrent(), false);
    const frame = { getWidth: () => 960, getHeight: () => 540, panel: true };
    f.vision.frame = () => frame;
    assert.strictEqual(f.task.canStartFromCurrent(), true);
});

test('xiaoqiao-emu: completion closes result and panel with recognized template clicks', () => {
    const f = xiaoqiaoEmu('done');
    const r = f.task.run();
    result(r, 'success');
    assert.strictEqual(f.resultOpen(), false);
    assert.strictEqual(f.panelOpen(), false);
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 758 && c[2] === 42));
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 808 && c[2] === 118));
});

test('xiaoqiao-emu: 25 percent progress is not completion and idle path skips safely', () => {
    const f = xiaoqiaoEmu('running');
    const r = f.task.run();
    result(r, 'skipped');
    assert(f.now() >= 60000 && f.now() < 70000);
    assert(!f.clicks.some(c => c[0] === 'rect' && c[1] === 758 && c[2] === 42));
    assert.strictEqual(f.panelOpen(), false);
});

test('xiaoqiao-emu: 再次执行 confirmation is recognized before click', () => {
    const f = xiaoqiaoEmu('again');
    const r = f.task.run();
    result(r, 'success');
    assert.strictEqual(f.confirmClicks(), 1);
    assert(f.now() >= 48000);
});

test('xiaoqiao-emu: cancellation after confirm recognition prevents spending click', () => {
    const f = xiaoqiaoEmu('again');
    let confirmReady = false;
    const waitImage = f.vision.waitImage;
    f.vision.waitImage = (...args) => {
        const p = waitImage(...args);
        if (p) confirmReady = true;
        return p;
    };
    expectCancelled(() => f.task.run({ checkCancelled() { if (confirmReady) throw cancelled; } }));
    assert.strictEqual(f.confirmClicks(), 0);
});

test('xiaoqiao-emu: specific left-edge candidate is preferred before legacy right template', () => {
    const f = load('xiaoqiao-emu');
    const queries = [];
    f.vision.find = (template, threshold, region, img) => {
        queries.push({ template, threshold, region: Array.from(region), hasFrame: !!img });
        return template === f.task.ENTRY_LEFT ? { x: 10, y: 161 } : { x: 934, y: 205 };
    };

    const point = f.task._findAvatar();
    assert.deepStrictEqual(point, { x: 10, y: 161 });
    assert.deepStrictEqual(queries, [
        { template: f.task.ENTRY_LEFT, threshold: 0.85, region: [0, 70, 45, 470], hasFrame: true }
    ]);
    assert.deepStrictEqual(f.clicks, []);
});

test('xiaoqiao-emu: legacy right candidate is only queried after left edge misses', () => {
    const f = load('xiaoqiao-emu');
    const queries = [];
    f.vision.find = (template, threshold, region, img) => {
        queries.push({ template, threshold, region: Array.from(region), hasFrame: !!img });
        return template === f.task.ENTRY ? { x: 934, y: 205 } : null;
    };

    const point = f.task._findAvatar();
    assert.deepStrictEqual(point, { x: 934, y: 205 });
    assert.deepStrictEqual(queries, [
        { template: f.task.ENTRY_LEFT, threshold: 0.85, region: [0, 70, 45, 470], hasFrame: true },
        { template: f.task.ENTRY, threshold: 0.95, region: [885, 150, 960, 270], hasFrame: true }
    ]);
    assert.deepStrictEqual(f.clicks, []);
});

test('xiaoqiao-emu: missing entry never falls back to full-screen or fixed-point click', () => {
    const f = load('xiaoqiao-emu');
    f.task._panelCloseVisible = () => false;
    const queries = [];
    f.vision.find = (template, threshold, region) => {
        if (template === f.task.ENTRY || template === f.task.ENTRY_LEFT) {
            queries.push({ template, region: Array.from(region) });
        }
        return null;
    };
    assert.throws(() => f.task.run(), /未识别到小乔模拟器入口/);
    assert.deepStrictEqual(f.clicks, []);
    assert(queries.length > 0);
    assert(queries.some(q => q.template === f.task.ENTRY &&
        JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_REGION)));
    assert(queries.some(q => q.template === f.task.ENTRY_LEFT &&
        JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_LEFT_REGION)));
    assert(queries.every(q =>
        JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_REGION) ||
        JSON.stringify(q.region) === JSON.stringify(f.task.ENTRY_LEFT_REGION)));
});

test('junqing: genuinely missing entry skips without challenge', () => {
    const f = load('junqing');
    f.vision.tapImage = template => { assert.strictEqual(template, f.task.ENTRY); return false; };
    result(f.task.run(), 'skipped');
    assert.deepStrictEqual(f.clicks, []);
});
for (const done of [1, 2, 3]) {
    test('junqing: ' + done + '/3 killed evidence', () => {
        const f = load('junqing');
        let closed = false;
        f.task._openPanel = () => true;
        f.vision.ocrRect = () => closed ? '' : '敌军入侵，十万火急';
        f.vision.hasText = (text, region) => text === '击杀' && f.task.DONE_REGIONS.indexOf(region) < done;
        f.vision.find = template => template === f.task.ONECLICK ? { x: 2550, y: 1234 } : null;
        const click = f.vision.clickPointAt;
        f.vision.clickPointAt = (x, y) => { click(x, y); if (x === f.task.CLOSE_X[0] && y === f.task.CLOSE_X[1]) closed = true; };
        result(f.task.run(), done === 3 ? 'success' : 'unconfirmed');
        assert.strictEqual(pointCount(f, [2550, 1234]), 1);
    });
}
test('junqing: reward overlay can temporarily hide panel title before killed check', () => {
    const f = load('junqing');
    let phase = 'panel', rewardVisible = true, closed = false;
    f.task._openPanel = () => true;
    f.vision.find = template => template === f.task.ONECLICK ? { x: 2550, y: 1234 } : null;
    f.vision.hasText = (text, region) => {
        if (text === '恭喜获得') return rewardVisible;
        if (text === '击杀') return !rewardVisible && f.task.DONE_REGIONS.includes(region);
        return false;
    };
    f.vision.ocrRect = () => phase === 'panel' && !rewardVisible ? '敌军入侵，十万火急' : '';
    const click = f.vision.clickPointAt;
    f.vision.clickPointAt = (x, y) => {
        click(x, y);
        if (x === f.task.BLANK[0] && y === f.task.BLANK[1]) rewardVisible = false;
        if (x === f.task.CLOSE_X[0] && y === f.task.CLOSE_X[1]) { phase = 'home'; closed = true; }
    };
    f.vision.waitImage = () => closed ? { x: 1 } : null;
    result(f.task.run(), 'success');
    assert.strictEqual(rewardVisible, false);
    assert.strictEqual(pointCount(f, [2550, 1234]), 1);
});
test('junqing: cancellation after panel navigation prevents challenge', () => {
    const f = load('junqing');
    let ready = false;
    f.task._openPanel = () => { ready = true; return true; };
    expectCancelled(() => f.task.run({ checkCancelled() { if (ready) throw cancelled; } }));
    assert.deepStrictEqual(f.clicks, []);
});

test('junqing: cancellation during native image matching prevents spending click', () => {
    const f = load('junqing');
    let stopped = false;
    f.task._openPanel = () => true;
    f.vision.find = () => { stopped = true; return { x: 2550, y: 1234 }; };
    expectCancelled(() => f.task.run({ checkCancelled() { if (stopped) throw cancelled; } }));
    assert.deepStrictEqual(f.clicks, []);
});

function junqingEmu(initialState) {
    const f = load('junqing-emu');
    let state = initialState === 'done' || initialState === 'reward' ? 'panel' : (initialState || 'home');
    let reward = initialState === 'reward';
    let done = initialState === 'done';
    const frame = { recycle() {}, getWidth: () => 960, getHeight: () => 540 };
    f.vision.frame = () => frame;
    f.vision.ocrRect = region => {
        if (region === f.task.PANEL_TEXT_REGION && state === 'panel') return '敌军入侵十万火急';
        if (region === f.task.REWARD_TEXT_REGION && reward) return '恭喜获得';
        return '';
    };
    f.vision.find = template => {
        if (template === f.task.ENTRY) return state === 'home' ? { x: 472, y: 422 } : null;
        if (template === f.task.CHALLENGE) return state === 'panel' && !done && !reward ? { x: 906, y: 488 } : null;
        if (template === f.task.REWARD) return reward ? { x: 480, y: 50 } : null;
        if (template === f.task.CLEARED) return state === 'panel' && done ? { x: 270, y: 410 } : null;
        if (template === f.task.CLOSE) return state === 'panel' && !reward ? { x: 912, y: 80 } : null;
        if (template === f.task.HOME) return state === 'home' ? { x: 919, y: 502 } : null;
        return null;
    };
    f.vision.matchCandidates = (template, threshold, region, img, limit) => {
        assert.strictEqual(template, f.task.ENTRY);
        assert.strictEqual(threshold, f.task.ENTRY_CANDIDATE_TH);
        assert.strictEqual(limit, 50);
        const hit = f.vision.find(template, f.task.ENTRY_TH, region, img);
        return hit ? [{ x: hit.x, y: hit.y, score: 0.91 }] : [];
    };
    const clickRect = f.vision.clickRect;
    f.vision.clickRect = (p) => {
        clickRect(p);
        if (p.x === 472 && p.y === 422) state = 'panel';
        if (p.x === 906 && p.y === 488) { state = 'panel'; reward = true; }
        if (p.x === 912 && p.y === 80) state = 'home';
    };
    const clickPointAt = f.vision.clickPointAt;
    f.vision.clickPointAt = (x, y) => {
        clickPointAt(x, y);
        if (x === f.task.BLANK_TAP[0] && y === f.task.BLANK_TAP[1]) { reward = false; done = true; }
    };
    return Object.assign(f, { state: () => state, reward: () => reward, done: () => done });
}

test('junqing-emu: reward and three cleared badges close safely', () => {
    const f = junqingEmu('home');
    const r = f.task.run();
    result(r, 'success');
    assert.equal(f.reward(), false);
    assert.equal(f.state(), 'home');
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 906 && c[2] === 488));
    assert(f.clicks.some(c => c[0] === 'point' && c[1] === 120 && c[2] === 250));
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 912 && c[2] === 80));
});

test('junqing-emu: already cleared skips without challenge', () => {
    const f = junqingEmu('done');
    const r = f.task.run();
    result(r, 'skipped');
    assert(!f.clicks.some(c => c[0] === 'rect' && c[1] === 906 && c[2] === 488));
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 912 && c[2] === 80));
});

test('junqing-emu: missing entry never uses a fixed fallback click', () => {
    const f = junqingEmu('home');
    f.vision.find = template => template === f.task.HOME ? { x: 919, y: 502 } : null;
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/junqing-emu.png'; } };
    const r = f.task.run();
    result(r, 'skipped');
    assert.equal(diagnostics, 1);
    assert.deepEqual(f.clicks, []);
});

test('junqing-emu: ambiguous similarly scored icons never authorize entry click', () => {
    const f = junqingEmu('home');
    f.vision.matchCandidates = () => [
        { x: 529, y: 422, score: 0.8227 },
        { x: 357, y: 422, score: 0.8190 },
        { x: 472, y: 422, score: 0.8114 }
    ];
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/junqing-ambiguous.png'; } };
    const r = f.task.run();
    result(r, 'skipped');
    assert.strictEqual(diagnostics, 1);
    assert.deepStrictEqual(f.clicks, []);
});

test('junqing-emu: sufficiently separated best candidate can open confirmed panel', () => {
    const f = junqingEmu('home');
    f.vision.matchCandidates = () => [
        { x: 472, y: 422, score: 0.9122 },
        { x: 357, y: 422, score: 0.7941 }
    ];
    const r = f.task.run();
    result(r, 'success');
    assert(f.clicks.some(c => c[0] === 'rect' && c[1] === 472 && c[2] === 422));
});

test('junqing-emu: missing multi-candidate support fails closed without click', () => {
    const f = junqingEmu('home');
    f.vision.matchCandidates = null;
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, []);
});

test('junqing-emu: cancellation after challenge recognition prevents stamina click', () => {
    const f = junqingEmu('home');
    let challengeSeen = false;
    const original = f.vision.find;
    f.vision.find = template => {
        const hit = original(template);
        if (template === f.task.CHALLENGE && hit) challengeSeen = true;
        return hit;
    };
    expectCancelled(() => f.task.run({ checkCancelled() { if (challengeSeen) throw cancelled; } }));
    assert(!f.clicks.some(c => c[0] === 'rect' && c[1] === 906 && c[2] === 488));
});

test('junqing: 960 frame dispatches to new emulator implementation', () => {
    const f = load('junqing', ['junqing-emu']);
    const frame = { getWidth: () => 960, getHeight: () => 540 };
    f.vision.frame = () => frame;
    let received = null;
    f.context.sgs.tasks.junqingEmu.run = options => { received = options; return { status: 'skipped' }; };
    const options = { marker: true };
    assert.deepEqual(f.task.run(options), { status: 'skipped' });
    assert.strictEqual(received, options);
});

function shanhe(state, claimMode = 'disabled') {
    const f = load('shanhe');
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/shanhe.png'; } };
    f.vision.frame = () => ({ getWidth: () => 960, getHeight: () => 540 });
    f.context.sgs.game = { PKG: 'game' };
    f.context.currentPackage = () => 'game';
    f.context.sgs.dailyRecovery = { homeReady: () => state === 'home' };
    f.context.images.pixel = (img, x, y) => y === 499
        ? (claimMode === 'colored' ? 0xffcc66 : 0xe1e1e1)
        : (state === 'popup' ? 0x322f20 : 0xfceca0);
    f.vision.find = (template, threshold, region) => {
        if (template === f.task.ENTRY && state === 'home') {
            assert.strictEqual(threshold, f.task.ENTRY_TH);
            assert.deepStrictEqual(JSON.parse(JSON.stringify(Array.from(region))),
                JSON.parse(JSON.stringify(f.task.ENTRY_REGION)));
            return { x: 752, y: 55 };
        }
        if (template === f.task.PANEL_TITLE && ['wall', 'popup', 'tasks'].includes(state)) return { x: 174, y: 18 };
        if (template === f.task.WALL && ['wall', 'popup'].includes(state)) return { x: 382, y: 222 };
        if (template === f.task.CLAIM_DISABLED && state === 'wall' && claimMode !== 'unknown') {
            assert.strictEqual(threshold, f.task.CLAIM_DISABLED_TH);
            return { x: 859, y: 499 };
        }
        if (template === f.task.BACK && state !== 'home') return { x: 51, y: 19 };
        return null;
    };
    f.vision.tap = (x, y, jitter) => {
        assert.strictEqual(jitter, 0);
        f.clicks.push(['point', x, y]);
        if (x === 752 && y === 55) state = 'wall';
        if (x === 51 && y === 19) state = 'home';
    };
    f.setState = next => { state = next; };
    Object.defineProperty(f, 'diagnostics', { get: () => diagnostics });
    return f;
}

test('shanhe: disabled claim state opens recognized panel and returns home safely', () => {
    const f = shanhe('home');
    const r = f.task.run();
    result(r, 'skipped');
    assert.match(r.message, /置灰/);
    assert.deepStrictEqual(f.clicks, [['point', 752, 55], ['point', 51, 19]]);
    assert.strictEqual(f.diagnostics, 0);
});

test('shanhe: missing entry skips without clicks', () => {
    const f = shanhe('home');
    f.vision.find = () => null;
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, []);
});

test('shanhe: unrecognized claim state is diagnosed and closed without claim click', () => {
    const f = shanhe('home', 'unknown');
    const r = f.task.run();
    result(r, 'unconfirmed');
    assert.strictEqual(f.diagnostics, 1);
    assert.deepStrictEqual(f.clicks, [['point', 752, 55], ['point', 51, 19]]);
});

test('shanhe: colored claim button cannot be classified as disabled by shape alone', () => {
    const f = shanhe('home', 'colored');
    result(f.task.run(), 'unconfirmed');
    assert.strictEqual(f.diagnostics, 1);
    assert.deepStrictEqual(f.clicks, [['point', 752, 55], ['point', 51, 19]]);
});

test('shanhe: non-960 frame refuses to run', () => {
    const f = shanhe('home');
    f.vision.frame = () => ({ getWidth: () => 1280, getHeight: () => 720, recycle() {} });
    assert.throws(() => f.task.run(), /仅支持 960×540/);
    assert.deepStrictEqual(f.clicks, []);
});

for (const state of ['popup', 'tasks', 'unknown']) {
    test('shanhe: does not use a generic back arrow on ' + state, () => {
        const f = shanhe(state);
        assert.strictEqual(f.task._closePanel(), false);
        assert.deepStrictEqual(f.clicks, []);
        assert.strictEqual(f.diagnostics, 1);
    });
}

test('shanhe: missing frame cannot authorize entry or return', () => {
    const f = shanhe('home');
    f.vision.frame = () => null;
    assert.throws(() => f.task.run(), /仅支持 960×540/);
    assert.deepStrictEqual(f.clicks, []);
});

test('shanhe: unknown page after entry is diagnosed as failure', () => {
    const f = shanhe('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => { tap(...args); f.setState('unknown'); };
    assert.throws(() => f.task.run(), /未确认奖励墙/);
    assert.deepStrictEqual(f.clicks, [['point', 752, 55]]);
    assert.strictEqual(f.diagnostics, 1);
});

test('shanhe: delayed return transition is allowed to finish without extra clicks', () => {
    const f = shanhe('home');
    const homeReady = f.context.sgs.dailyRecovery.homeReady;
    const tap = f.vision.tap;
    let returnedAt = null;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 51) returnedAt = f.now();
    };
    f.context.sgs.dailyRecovery.homeReady = () => homeReady()
        && (returnedAt === null || f.now() - returnedAt >= 10000);
    result(f.task.run(), 'skipped');
    assert.deepStrictEqual(f.clicks, [['point', 752, 55], ['point', 51, 19]]);
});

test('shanhe: unknown page after return is not clicked again', () => {
    const f = shanhe('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => { tap(...args); if (args[0] === 51) f.setState('unknown'); };
    assert.throws(() => f.task.run(), /未能安全返回主城/);
    assert.deepStrictEqual(f.clicks, [['point', 752, 55], ['point', 51, 19]]);
    assert.strictEqual(f.diagnostics, 1);
});

test('shanhe: cancellation after entry prevents return click', () => {
    const f = shanhe('home');
    expectCancelled(() => f.task.run({ checkCancelled() { if (f.clicks.length) throw cancelled; } }));
    assert.deepStrictEqual(f.clicks, [['point', 752, 55]]);
});

function summonTiangong(state = 'home') {
    const f = load('summon-tiangong');
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/tiangong.png'; } };
    f.context.sgs.game = { PKG: 'game' };
    f.context.currentPackage = () => 'game';
    f.context.sgs.dailyRecovery = { homeReady: () => state === 'home' };
    f.vision.frame = () => ({ getWidth: () => 960, getHeight: () => 540 });
    f.vision.ocrRect = region => region === f.task.REWARD_TEXT_REGION && state === 'reward' ? '恭喜获得' : '';
    f.vision.find = (template, threshold, region) => {
        if (template === f.task.HOME_ENTRY && state === 'home') return { x: 520, y: 520 };
        if (template === f.task.HALL_TITLE && state === 'hall') return { x: 146, y: 18 };
        if (template === f.task.TIANGONG_ENTRY && state === 'hall') return { x: 426, y: 126 };
        if (template === f.task.PANEL_TITLE && ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 171, y: 17 };
        if (template === f.task.ONCE_BUTTON && ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 392, y: 461 };
        if (template === f.task.FREE_LABEL && state === 'panel-free') return { x: 392, y: 506 };
        if (template === f.task.COOLDOWN_LABEL && ['panel-cool', 'reward'].includes(state)) return { x: 395, y: 528 };
        if (template === f.task.BACK && ['hall', 'panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 50, y: 18 };
        return null;
    };
    f.vision.tap = (x, y, jitter) => {
        assert.strictEqual(jitter, 0);
        f.clicks.push(['point', x, y]);
        if (x === 520 && y === 520) state = 'hall';
        if (x === 426 && y === 126) state = 'panel-free';
        if (x === 392 && y === 461) state = 'reward';
        if (x === 120 && y === 250 && state === 'reward') state = 'panel-cool';
        if (x === 50 && y === 18) {
            state = ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state) ? 'hall' : 'home';
        }
    };
    f.setState = next => { state = next; };
    Object.defineProperty(f, 'diagnostics', { get: () => diagnostics });
    return f;
}

test('summon-tiangong: free attempt gets reward, closes it and returns home', () => {
    const f = summonTiangong('home');
    const r = f.task.run();
    result(r, 'success');
    assert.match(r.message, /免费敲击完成/);
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 426, 126], ['point', 392, 461],
        ['point', 120, 250], ['point', 50, 18], ['point', 50, 18]
    ]);
    assert.strictEqual(f.diagnostics, 0);
});

test('summon-tiangong: cooldown state skips without the single-use button click', () => {
    const f = summonTiangong('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 426) f.setState('panel-cool');
    };
    const r = f.task.run();
    result(r, 'skipped');
    assert.match(r.message, /冷却/);
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 426, 126], ['point', 50, 18], ['point', 50, 18]
    ]);
    assert.ok(!f.clicks.some(c => c[1] === 392));
});

test('summon-tiangong: missing home entry skips without clicks', () => {
    const f = summonTiangong('home');
    f.vision.find = () => null;
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, []);
});

test('summon-tiangong: unknown panel state is diagnosed and returns without mining', () => {
    const f = summonTiangong('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 426) f.setState('panel-unknown');
    };
    const r = f.task.run();
    result(r, 'unconfirmed');
    assert.strictEqual(f.diagnostics, 1);
    assert.ok(!f.clicks.some(c => c[1] === 392));
    assert.deepStrictEqual(f.clicks.slice(-2), [['point', 50, 18], ['point', 50, 18]]);
});

test('summon-tiangong: pre-existing reward overlay is closed before cooldown skip', () => {
    const f = summonTiangong('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 426) f.setState('reward');
    };
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 426, 126], ['point', 120, 250],
        ['point', 50, 18], ['point', 50, 18]
    ]);
});

test('summon-tiangong: cancellation before free click prevents spending action', () => {
    const f = summonTiangong('home');
    expectCancelled(() => f.task.run({
        checkCancelled() { if (f.clicks.length >= 2) throw cancelled; }
    }));
    assert.deepStrictEqual(f.clicks, [['point', 520, 520], ['point', 426, 126]]);
});

test('summon-tiangong: non-960 frame refuses to run', () => {
    const f = summonTiangong('home');
    f.vision.frame = () => ({ getWidth: () => 540, getHeight: () => 960 });
    assert.throws(() => f.task.run(), /仅支持 960×540/);
    assert.deepStrictEqual(f.clicks, []);
});

function summonShenwai(state = 'home') {
    const f = load('summon-shenwai');
    let diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/shenwai.png'; } };
    f.context.sgs.game = { PKG: 'game' };
    f.context.currentPackage = () => 'game';
    f.context.sgs.dailyRecovery = { homeReady: () => state === 'home' };
    f.vision.frame = () => ({ getWidth: () => 960, getHeight: () => 540 });
    f.vision.find = template => {
        if (template === f.task.HOME_ENTRY && state === 'home') return { x: 520, y: 520 };
        if (template === f.task.HALL_TITLE && state === 'hall') return { x: 146, y: 18 };
        if (template === f.task.SHENWAI_ENTRY && state === 'hall') return { x: 875, y: 385 };
        if (template === f.task.PANEL_TITLE && ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 173, y: 22 };
        if (template === f.task.ONCE_BUTTON && ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 403, y: 360 };
        if (template === f.task.FREE_LABEL && state === 'panel-free') return { x: 359, y: 292 };
        if (template === f.task.COOLDOWN_LABEL && ['panel-cool', 'reward'].includes(state)) return { x: 828, y: 523 };
        if (template === f.task.REWARD_TITLE && state === 'reward') return { x: 482, y: 105 };
        if (template === f.task.BACK && ['hall', 'panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state)) return { x: 50, y: 18 };
        return null;
    };
    f.vision.tap = (x, y, jitter) => {
        assert.strictEqual(jitter, 0);
        f.clicks.push(['point', x, y]);
        if (x === 520 && y === 520) state = 'hall';
        if (x === 875 && y === 360) state = 'panel-free';
        if (x === 403 && y === 360) state = 'reward';
        if (x === 120 && y === 250 && state === 'reward') state = 'panel-cool';
        if (x === 50 && y === 18) {
            state = ['panel-free', 'reward', 'panel-cool', 'panel-unknown'].includes(state) ? 'hall' : 'home';
        }
    };
    f.setState = next => { state = next; };
    Object.defineProperty(f, 'diagnostics', { get: () => diagnostics });
    return f;
}

test('summon-shenwai: free attempt gets reward, closes it and returns home', () => {
    const f = summonShenwai('home');
    const r = f.task.run();
    result(r, 'success');
    assert.match(r.message, /免费转盘完成/);
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 875, 360], ['point', 403, 360],
        ['point', 120, 250], ['point', 50, 18], ['point', 50, 18]
    ]);
    assert.strictEqual(f.diagnostics, 0);
});

test('summon-shenwai: cooldown state skips without the single spin click', () => {
    const f = summonShenwai('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 875) f.setState('panel-cool');
    };
    const r = f.task.run();
    result(r, 'skipped');
    assert.match(r.message, /冷却/);
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 875, 360], ['point', 50, 18], ['point', 50, 18]
    ]);
    assert.ok(!f.clicks.some(c => c[1] === 403 && c[2] === 360));
});

test('summon-shenwai: missing home entry skips without clicks', () => {
    const f = summonShenwai('home');
    f.vision.find = () => null;
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, []);
});

test('summon-shenwai: recognized hall can resume without clicking city entry', () => {
    const f = summonShenwai('hall');
    assert.strictEqual(f.task.canStartFromCurrent(), true);
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 875) f.setState('panel-cool');
    };
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, [
        ['point', 875, 360], ['point', 50, 18], ['point', 50, 18]
    ]);
});

test('summon-shenwai: recognized cooldown panel can resume and return home', () => {
    const f = summonShenwai('panel-cool');
    assert.strictEqual(f.task.canStartFromCurrent(), true);
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, [
        ['point', 50, 18], ['point', 50, 18]
    ]);
});

test('summon-shenwai: unknown panel state is diagnosed and returns without spinning', () => {
    const f = summonShenwai('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 875) f.setState('panel-unknown');
    };
    const r = f.task.run();
    result(r, 'unconfirmed');
    assert.strictEqual(f.diagnostics, 1);
    assert.ok(!f.clicks.some(c => c[1] === 403 && c[2] === 360));
    assert.deepStrictEqual(f.clicks.slice(-2), [['point', 50, 18], ['point', 50, 18]]);
});

test('summon-shenwai: pre-existing reward overlay is closed before cooldown skip', () => {
    const f = summonShenwai('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 875) f.setState('reward');
    };
    const r = f.task.run();
    result(r, 'skipped');
    assert.deepStrictEqual(f.clicks, [
        ['point', 520, 520], ['point', 875, 360], ['point', 120, 250],
        ['point', 50, 18], ['point', 50, 18]
    ]);
});

test('summon-shenwai: cancellation before free click prevents spending action', () => {
    const f = summonShenwai('home');
    expectCancelled(() => f.task.run({
        checkCancelled() { if (f.clicks.length >= 2) throw cancelled; }
    }));
    assert.deepStrictEqual(f.clicks, [['point', 520, 520], ['point', 875, 360]]);
});

test('summon-shenwai: non-960 frame refuses to run', () => {
    const f = summonShenwai('home');
    f.vision.frame = () => ({ getWidth: () => 540, getHeight: () => 960 });
    assert.throws(() => f.task.run(), /仅支持 960×540/);
    assert.deepStrictEqual(f.clicks, []);
});

test('summon-shenwai: cooldown after a spin without reward evidence is unconfirmed', () => {
    const f = summonShenwai('home');
    const tap = f.vision.tap;
    f.vision.tap = (...args) => {
        tap(...args);
        if (args[0] === 403) f.setState('panel-cool');
    };
    result(f.task.run(), 'unconfirmed');
    assert.strictEqual(pointCount(f, [403, 360]), 1);
    assert.strictEqual(pointCount(f, [120, 250]), 0);
    assert.strictEqual(f.diagnostics, 1);
});

function zhuxian(attempts, rewardText) {
    const f = load('zhuxian');
    let reset = false, diagnostics = 0;
    f.context.sgs.debugShots = { save: () => { diagnostics++; return '/debug/report.png'; } };
    f.vision.hasText = text => ['主线副本', '排行榜', '扫荡', '重置副本'].includes(text);
    f.vision.ocrRect = region => {
        if (region === f.task.ATTEMPT_REGION) return '次数 ' + (reset ? 5 : attempts) + '/5';
        if (rewardText && region === f.task.REPORT_SUM_REGION) return rewardText;
        return '';
    };
    Object.defineProperty(f, 'diagnostics', { get: () => diagnostics });
    f.task._waitPanel = () => true;
    f.task._waitReport = () => 'report';
    f.task._panelOpen = () => false;
    const click = f.vision.clickPointAt;
    f.vision.clickPointAt = (x, y) => {
        click(x, y);
        if (x === f.task.RESET_CONFIRM[0] && y === f.task.RESET_CONFIRM[1]) reset = true;
    };
    return f;
}
test('zhuxian: options.allowReset=false overrides object true at zero attempts', () => {
    const f = zhuxian(0, '总计获得');
    assert.strictEqual(f.task.allowReset, true);
    const r = f.task.run({ allowReset: false });
    result(r, 'skipped');
    assert.strictEqual(r.reset, false);
    assert.strictEqual(r.attemptsBefore, 0);
    assert.strictEqual(r.swept, 0);
    assert.strictEqual(pointCount(f, f.task.ENTER_ZHENGZHAN), 1);
    assert.strictEqual(pointCount(f, f.task.BOSS_BODY), 1);
    assert.strictEqual(pointCount(f, f.task.SWEEP_BTN), 0);
    assert.strictEqual(pointCount(f, f.task.RESET_CONFIRM), 0);
});
for (const rewardText of ['总计获得', '累计获得', '共获得', '']) {
    test('zhuxian: existing attempts with report evidence=' + JSON.stringify(rewardText), () => {
        const f = zhuxian(3, rewardText);
        const r = f.task.run({ allowReset: false });
        result(r, rewardText ? 'success' : 'unconfirmed');
        assert.strictEqual(r.swept, 3);
        assert.strictEqual(r.attemptsBefore, 3);
        assert.strictEqual(r.reset, false);
        assert.strictEqual(pointCount(f, f.task.SWEEP_BTN), 1);
        assert.strictEqual(pointCount(f, f.task.RESET_CONFIRM), 0);
    });
}
test('zhuxian: recognizes shifted reward text in wide or body regions without accepting unrelated text', () => {
    for (const [region, keyword] of [
        ['REPORT_SUM_WIDE_REGION', '累计获得'],
        ['REPORT_BODY_REGION', '共获得']
    ]) {
        const f = zhuxian(3, '');
        f.vision.ocrRect = r => r === f.task.ATTEMPT_REGION ? '次数 3/5' : r === f.task[region] ? keyword : '';
        const r = f.task.run({ allowReset: false });
        result(r, 'success');
    }
    const f = zhuxian(3, '');
    f.vision.ocrRect = r => r === f.task.ATTEMPT_REGION ? '次数 3/5' : r === f.task.REPORT_BODY_REGION ? '战报奖励' : '';
    result(f.task.run({ allowReset: false }), 'unconfirmed');
});
test('zhuxian: unconfirmed report saves one diagnostic frame and preserves OCR evidence', () => {
    const f = zhuxian(3, '');
    const r = f.task.run({ allowReset: false });
    assert.strictEqual(f.diagnostics, 1);
    assert.match(r.message, /收益汇总未确认/);
});
for (const target of ['reset-button', 'reset-confirm', 'sweep']) {
    test('zhuxian: cancellation immediately before ' + target, () => {
        const f = zhuxian(target === 'sweep' ? 3 : 0, '总计获得');
        let cancel = false;
        const ocr = f.vision.ocrRect;
        f.vision.ocrRect = region => {
            const text = ocr(region);
            if (target === 'reset-button' && region === f.task.ATTEMPT_REGION) cancel = true;
            return text;
        };
        const hasText = f.vision.hasText;
        f.vision.hasText = (text, region) => {
            if ((target === 'reset-confirm' && text === '重置副本') || (target === 'sweep' && text === '扫荡')) cancel = true;
            return hasText(text, region);
        };
        expectCancelled(() => f.task.run({ checkCancelled() { if (cancel) throw cancelled; } }));
        assert.strictEqual(pointCount(f, f.task.SWEEP_BTN), target === 'reset-confirm' ? 1 : 0);
        assert.strictEqual(pointCount(f, f.task.RESET_CONFIRM), 0);
    });
}
console.log('Passed ' + passed + ' task result/cancellation tests (virtual time and vision only).');
