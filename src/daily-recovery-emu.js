// daily-recovery-emu.js -- 960x540 模拟器的日常边界确认与有限恢复。
// 只识别邮件/小乔已有模板和明确文字；不使用真机 ROI、固定返回坐标或未知页盲点。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.dailyRecoveryEmu = (function () {
    function isEmulatorFrame(im) {
        return !!im && im.getWidth && im.getHeight
            && im.getWidth() === 960 && im.getHeight() === 540;
    }
    function throwCancelled(check) {
        if (check && check()) {
            var e = new Error("日常任务已取消");
            e.cancelled = true;
            throw e;
        }
    }
    function regionText(v, rect, im) {
        return rect ? String(v.ocrRect(rect, im) || "").replace(/\s+/g, "") : "";
    }
    function find(v, im, template, threshold, rect) {
        if (!template || !rect) return null;
        return v.find(template, threshold, rect, im);
    }
    function center(rect) {
        return [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
    }
    function externalApp() {
        if (typeof currentPackage !== "function" || !sgs.game || !sgs.game.PKG) return true;
        try { return currentPackage() !== sgs.game.PKG; } catch (e) { return true; }
    }
    function mailRewardVisible(v, m, im) {
        if (find(v, im, m.REWARD, m.REWARD_TH, m.REWARD_REGION)) return true;
        var text = regionText(v, m.REWARD_REGION, im);
        return text.indexOf("恭喜获得") >= 0 || text.indexOf("贡献获得") >= 0;
    }
    function inspect(im) {
        var v = sgs.vision, tasks = sgs.tasks || {}, m = tasks.mailEmu, x = tasks.xiaoqiaoEmu, j = tasks.junqingEmu;
        var state = { home: false, blocked: false };
        if (m) {
            state.mailClaim = find(v, im, m.CLAIM, m.CLAIM_TH, m.CLAIM_REGION);
            state.mailClose = find(v, im, m.CLOSE, m.CLOSE_TH, m.CLOSE_REGION);
            state.mailReward = mailRewardVisible(v, m, im);
            state.mailHome = !!find(v, im, m.HOME, m.HOME_TH, m.HOME_REGION);
            state.home = state.home || state.mailHome;
        }
        if (x) {
            state.xHome = !!find(v, im, x.HOME, x.HOME_TH, x.HOME_REGION);
            state.home = state.home || state.xHome;
            state.xKaiqi = find(v, im, x.KAIQI, x.KAIQI_TH, x.KAIQI_REGION);
            state.xPanel = regionText(v, x.TAB_REGION, im).indexOf("日常") >= 0 || !!state.xKaiqi;
            state.xDone = !!find(v, im, x.DONE, x.DONE_TH, x.DONE_REGION);
            state.xReward = /恭喜获得|贡献获得/.test(regionText(v, x.REWARD_REGION, im));
            state.xAgain = regionText(v, x.AGAIN_REGION, im).indexOf("再次执行") >= 0;
            state.xResultDialog = false;
            var resultText = regionText(v, x.RESULT_TITLE_REGION, im);
            for (var i = 0; i < x.RESULT_TITLES.length; i++) {
                if (resultText.indexOf(x.RESULT_TITLES[i]) >= 0) {
                    state.xResultDialog = true;
                    break;
                }
            }
        }
        if (j) {
            state.jHome = !!find(v, im, j.HOME, j.HOME_TH, j.HOME_REGION);
            state.home = state.home || state.jHome;
            state.jReward = !!find(v, im, j.REWARD, j.REWARD_TH, j.REWARD_REGION)
                || /恭喜获得/.test(regionText(v, j.REWARD_TEXT_REGION, im));
            state.jChallenge = find(v, im, j.CHALLENGE, j.CHALLENGE_TH, j.CHALLENGE_REGION);
            state.jPanel = regionText(v, j.PANEL_TEXT_REGION, im).indexOf("十万火急") >= 0
                || regionText(v, j.PANEL_TEXT_REGION, im).indexOf("紧急军情") >= 0
                || !!state.jChallenge;
            state.jClose = find(v, im, j.CLOSE, j.CLOSE_TH, j.CLOSE_REGION);
        }
        state.blocked = !!(state.mailClaim || state.mailClose || state.mailReward
            || state.xPanel || state.xDone || state.xReward || state.xAgain || state.xResultDialog
            || state.jPanel || state.jReward);
        return state;
    }
    function homeReady(im) {
        if (!isEmulatorFrame(im)) return false;
        var state = inspect(im);
        return state.home && !state.blocked;
    }
    function mailRewardPoint(v, m, im) {
        var cont = find(v, im, m.CONTINUE, m.CONTINUE_TH, m.CONTINUE_REGION);
        if (cont) return [cont.x, cont.y];
        // 只有奖励标题已由模板/OCR 确认，才允许点“继续”提示区或左侧空白。
        if (regionText(v, m.CONTINUE_REGION, im).indexOf("继续") >= 0) return center(m.CONTINUE_REGION);
        return m.BLANK_TAP;
    }
    function nextPoint(lastTaskId, state, im) {
        var v = sgs.vision, m = sgs.tasks && sgs.tasks.mailEmu, x = sgs.tasks && sgs.tasks.xiaoqiaoEmu,
            j = sgs.tasks && sgs.tasks.junqingEmu;
        // “再次执行”可能伴随消耗确认；恢复器绝不点确认，也不能隔着弹窗点面板 X。
        if (state.xAgain) return null;
        if (lastTaskId === "mail" && m) {
            // 奖励遮罩下仍可能识别到领取/关闭，奖励层必须优先处理。
            if (state.mailReward) return mailRewardPoint(v, m, im);
            if (state.mailClaim && state.mailClose) return [state.mailClose.x, state.mailClose.y];
        }
        if (lastTaskId === "xiaoqiao" && x) {
            if (state.xReward) return x.BLANK_TAP;
            if (state.xDone || state.xResultDialog) {
                var resultClose = find(v, im, x.RESULT_CLOSE, x.RESULT_CLOSE_TH, x.RESULT_CLOSE_REGION);
                return resultClose ? [resultClose.x, resultClose.y] : null;
            }
            if (state.xPanel) {
                var panelClose = find(v, im, x.PANEL_CLOSE, x.PANEL_CLOSE_TH, x.PANEL_CLOSE_REGION);
                return panelClose ? [panelClose.x, panelClose.y] : null;
            }
        }
        if (lastTaskId === "junqing" && j) {
            if (state.jReward) return j.BLANK_TAP;
            if (state.jPanel) {
                var junqingClose = state.jClose || find(v, im, j.CLOSE, j.CLOSE_TH, j.CLOSE_REGION);
                return junqingClose ? [junqingClose.x, junqingClose.y] : null;
            }
        }
        return null;
    }
    function ensureHome(lastTaskId, checkCancelled, firstFrame) {
        var v = sgs.vision, started = new Date().getTime(), consecutive = 0;
        var pendingFrame = firstFrame || null;
        function check() { throwCancelled(checkCancelled); }
        function pause() { sleep(700); check(); }
        for (var attempt = 0; attempt < 12 && new Date().getTime() - started < 30000; attempt++) {
            check();
            if (externalApp()) return false;
            var im = pendingFrame || v.frame(true);
            pendingFrame = null;
            check();
            if (!isEmulatorFrame(im) || externalApp()) return false;
            var state = inspect(im);
            check();
            if (externalApp()) return false;
            if (state.home && !state.blocked) {
                consecutive++;
                if (consecutive >= 2) return true;
                pause();
                continue;
            }
            consecutive = 0;
            var point = nextPoint(lastTaskId, state, im);
            if (!point) return false;
            check();
            if (externalApp()) return false;
            v.tap(point[0], point[1], 0);
            pause();
        }
        check();
        return false;
    }
    function supportsTask(id) { return id === "mail" || id === "xiaoqiao" || id === "junqing"; }
    return {
        isEmulatorFrame: isEmulatorFrame,
        homeReady: homeReady,
        ensureHome: ensureHome,
        supportsTask: supportsTask
    };
})();
