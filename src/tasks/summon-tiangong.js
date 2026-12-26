// tasks/summon-tiangong.js —— 召唤殿·天工降世免费敲击（雷电模拟器 960×540）
// 窄链路：主城召唤入口 -> 召唤殿 -> 天工降世 -> 仅在「免费次数：1」时敲击一次。
// 不碰敲击 10/100 次、绿环消耗、商店/礼包；奖励浮层必须 OCR 确认后才点空白关闭。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks["summon-tiangong"] = {
    id: "summon-tiangong",
    name: "召唤殿·天工免费敲击·模拟器960",

    HOME_ENTRY: "summon-emu/home-entry.png",
    HOME_ENTRY_REGION: [470, 495, 570, 540],
    HOME_ENTRY_TH: 0.8,

    HALL_TITLE: "summon-emu/hall-title.png",
    HALL_TITLE_REGION: [100, 0, 195, 42],
    HALL_TITLE_TH: 0.9,
    TIANGONG_ENTRY: "summon-emu/tiangong-entry.png",
    TIANGONG_ENTRY_REGION: [360, 70, 490, 180],
    TIANGONG_ENTRY_TH: 0.8,

    PANEL_TITLE: "summon-emu/panel-title.png",
    PANEL_TITLE_REGION: [100, 0, 245, 42],
    PANEL_TITLE_TH: 0.9,
    ONCE_BUTTON: "summon-emu/once-button.png",
    ONCE_REGION: [330, 415, 455, 500],
    ONCE_TH: 0.9,
    FREE_LABEL: "summon-emu/free-label.png",
    FREE_REGION: [300, 485, 470, 525],
    FREE_TH: 0.9,
    COOLDOWN_LABEL: "summon-emu/cooldown-label.png",
    COOLDOWN_REGION: [300, 505, 490, 540],
    COOLDOWN_TH: 0.85,

    BACK: "summon-emu/back.png",
    BACK_REGION: [10, 0, 91, 44],
    BACK_TH: 0.9,
    REWARD_TEXT_REGION: [280, 35, 680, 130],
    BLANK_TAP: { x: 120, y: 250 },

    OPEN_WAIT_MS: 10000,
    OUTCOME_WAIT_MS: 20000,
    CLOSE_WAIT_MS: 20000,
    POLL_MS: 500,
    CLOSE_ATTEMPTS: 2,

    _cancel: null,
    _check: function () {
        if (this._cancel) this._cancel();
    },
    _validFrame: function (img) {
        return !!img && img.getWidth && img.getHeight
            && img.getWidth() === 960 && img.getHeight() === 540;
    },
    _foreground: function () {
        try { return currentPackage() === sgs.game.PKG; }
        catch (e) { return false; }
    },
    _text: function (region, img) {
        try {
            return String(sgs.vision.ocrRect(region, img || sgs.vision.frame(true)) || "")
                .replace(/\s+/g, "");
        } catch (e) {
            sgs.log.w("天工降世 OCR 失败：" + e);
            return "";
        }
    },
    _find: function (template, threshold, region, img) {
        return sgs.vision.find(template, threshold, region, img || sgs.vision.frame(true));
    },
    _home: function (img) {
        return this._validFrame(img) && this._foreground()
            && sgs.dailyRecovery.homeReady(img);
    },
    _hallOpen: function (img) {
        img = img || sgs.vision.frame(true);
        return this._validFrame(img) && this._foreground()
            && !!this._find(this.HALL_TITLE, this.HALL_TITLE_TH, this.HALL_TITLE_REGION, img)
            && !!this._find(this.TIANGONG_ENTRY, this.TIANGONG_ENTRY_TH, this.TIANGONG_ENTRY_REGION, img);
    },
    _panelOpen: function (img) {
        img = img || sgs.vision.frame(true);
        return this._validFrame(img) && this._foreground()
            && !!this._find(this.PANEL_TITLE, this.PANEL_TITLE_TH, this.PANEL_TITLE_REGION, img)
            && !!this._find(this.ONCE_BUTTON, this.ONCE_TH, this.ONCE_REGION, img);
    },
    _rewardOpen: function (img) {
        img = img || sgs.vision.frame(true);
        return this._panelOpen(img)
            && this._text(this.REWARD_TEXT_REGION, img).indexOf("恭喜获得") >= 0;
    },
    _freeButton: function (img) {
        img = img || sgs.vision.frame(true);
        if (!this._panelOpen(img)) return null;
        var label = this._find(this.FREE_LABEL, this.FREE_TH, this.FREE_REGION, img);
        var button = this._find(this.ONCE_BUTTON, this.ONCE_TH, this.ONCE_REGION, img);
        return label && button ? button : null;
    },
    _cooling: function (img) {
        img = img || sgs.vision.frame(true);
        return this._panelOpen(img)
            && !!this._find(this.COOLDOWN_LABEL, this.COOLDOWN_TH, this.COOLDOWN_REGION, img);
    },
    _click: function (point) {
        this._check();
        if (!this._foreground()) throw new Error("天工降世操作前游戏已离开前台");
        sgs.vision.tap(point.x, point.y, 0);
    },
    _waitUntil: function (predicate, timeoutMs) {
        var deadline = new Date().getTime() + timeoutMs;
        while (new Date().getTime() < deadline) {
            this._check();
            var value = predicate.call(this, sgs.vision.frame(true));
            if (value) return value;
            sleep(this.POLL_MS);
        }
        return null;
    },
    _openHall: function () {
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._hallOpen(img)) return true;
            if (!this._home(img)) {
                this._saveState("tiangong_before_home_unknown");
                throw new Error("进入召唤殿前未确认主城");
            }
            var entry = this._find(this.HOME_ENTRY, this.HOME_ENTRY_TH, this.HOME_ENTRY_REGION, img);
            if (!entry) {
                sgs.log.w("第 " + attempt + " 轮未识别到主城召唤入口");
                if (attempt < 3) sleep(600);
                continue;
            }
            this._click(entry);
            sgs.log.i("点击主城召唤入口（第 " + attempt + " 轮）");
            if (this._waitUntil(this._hallOpen, this.OPEN_WAIT_MS)) return true;
            this._saveState("summon_hall_unknown");
            throw new Error("点击召唤入口后未确认召唤殿");
        }
        return false;
    },
    _openTiangong: function () {
        for (var attempt = 1; attempt <= 2; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._panelOpen(img)) return true;
            if (!this._hallOpen(img)) {
                this._saveState("tiangong_entry_not_in_hall");
                return false;
            }
            var entry = this._find(this.TIANGONG_ENTRY, this.TIANGONG_ENTRY_TH, this.TIANGONG_ENTRY_REGION, img);
            if (!entry) {
                sgs.log.w("第 " + attempt + " 轮未识别到天工降世入口");
                if (attempt < 2) sleep(600);
                continue;
            }
            this._click(entry);
            sgs.log.i("点击召唤殿天工降世入口（第 " + attempt + " 轮）");
            if (this._waitUntil(this._panelOpen, this.OPEN_WAIT_MS)) return true;
            this._saveState("tiangong_panel_unknown");
            throw new Error("点击天工降世入口后未确认锻造面板");
        }
        return false;
    },
    _closeReward: function () {
        for (var attempt = 1; attempt <= 2; attempt++) {
            var img = sgs.vision.frame(true);
            if (!this._rewardOpen(img)) return true;
            this._click(this.BLANK_TAP);
            sgs.log.i("确认天工奖励浮层并点击空白继续（第 " + attempt + " 轮）");
            if (this._waitUntil(function (next) { return !this._rewardOpen(next); }, this.OPEN_WAIT_MS)) {
                return true;
            }
        }
        this._saveState("tiangong_reward_stuck");
        return false;
    },
    _performFreeOnce: function () {
        var button = this._waitUntil(this._freeButton, this.OPEN_WAIT_MS);
        if (!button) {
            if (this._cooling(sgs.vision.frame(true))) return "cooldown";
            this._saveState("tiangong_free_state_unknown");
            return "unknown";
        }
        // 点击前取新帧复核：免费文字、单次圆钮和无奖励遮罩必须同时成立。
        var fresh = sgs.vision.frame(true);
        button = this._freeButton(fresh);
        if (!button || this._rewardOpen(fresh)) return "unknown";
        this._click(button);
        sgs.log.i("天工降世识别到免费次数 1，点击单次敲击");

        var outcome = this._waitUntil(function (img) {
            if (this._rewardOpen(img)) return "reward";
            if (this._cooling(img)) return "cooldown";
            return null;
        }, this.OUTCOME_WAIT_MS);

        if (outcome === "reward") {
            sgs.log.i("天工降世免费敲击出现恭喜获得奖励浮层");
            if (!this._closeReward()) return "reward-stuck";
            if (this._waitUntil(this._cooling, this.OPEN_WAIT_MS)) return "rewarded";
            return "reward-close-unknown";
        }
        if (outcome === "cooldown") {
            sgs.log.i("天工降世免费敲击后进入冷却");
            return "cooldown";
        }
        this._saveState("tiangong_free_outcome_unknown");
        return "unknown";
    },
    _closeTiangong: function () {
        for (var attempt = 1; attempt <= this.CLOSE_ATTEMPTS; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._hallOpen(img) || this._home(img)) return true;
            if (this._rewardOpen(img)) {
                if (!this._closeReward()) return false;
                continue;
            }
            if (!this._panelOpen(img)) break;
            var back = this._find(this.BACK, this.BACK_TH, this.BACK_REGION, img);
            if (!back) break;
            this._click(back);
            sgs.log.i("点击天工降世返回箭头（第 " + attempt + " 轮）");
            var arrived = this._waitUntil(function (next) {
                return this._hallOpen(next) || this._home(next);
            }, this.CLOSE_WAIT_MS);
            if (arrived) return true;
        }
        this._saveState("tiangong_return_unknown");
        return false;
    },
    _closeHall: function () {
        for (var attempt = 1; attempt <= this.CLOSE_ATTEMPTS; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._home(img)) return true;
            if (!this._hallOpen(img)) break;
            var back = this._find(this.BACK, this.BACK_TH, this.BACK_REGION, img);
            if (!back) break;
            this._click(back);
            sgs.log.i("点击召唤殿返回箭头（第 " + attempt + " 轮）");
            if (this._waitUntil(this._home, this.CLOSE_WAIT_MS)) {
                sgs.log.i("召唤殿已关闭并确认回到主城");
                return true;
            }
        }
        this._saveState("summon_return_unknown");
        return false;
    },
    _saveState: function (tag) {
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), tag);
            sgs.log.w("天工降世已保存调试图 " + p);
        } catch (e) {
            sgs.log.w("天工降世调试图保存失败：" + e);
        }
    },
    run: function (options) {
        this._cancel = options && options.checkCancelled;
        var progress = options && options.onProgress ? options.onProgress : function () {};
        this._check();
        if (!this._validFrame(sgs.vision.frame(true))) {
            throw new Error("天工降世模拟器任务仅支持 960×540 横屏帧");
        }

        progress("进入召唤殿", "识别主城底部召唤酒坛入口");
        if (!this._openHall()) {
            return { status: "skipped", message: "未识别到主城召唤入口" };
        }

        progress("打开天工降世", "只进入已采集的免费敲击面板");
        if (!this._openTiangong()) {
            if (!this._closeHall()) throw new Error("未识别天工入口后未能安全返回主城");
            return { status: "unconfirmed", message: "已进入召唤殿，但未确认天工降世入口" };
        }

        progress("处理免费敲击", "仅在免费次数明确时点击一次");
        var action = this._performFreeOnce();
        var message;
        var status;
        if (action === "rewarded") {
            status = "success";
            message = "天工降世免费敲击完成，奖励浮层已确认并回到冷却面板";
        } else if (action === "cooldown") {
            status = "skipped";
            message = "天工降世免费次数已用完，当前为冷却态，未点击付费或十连按钮";
        } else {
            status = "unconfirmed";
            message = "天工降世免费操作结果未确认，未继续点击十连/购买";
        }

        progress("返回主城", "先退出天工面板，再退出召唤殿");
        if (!this._closeTiangong() || !this._closeHall()) {
            throw new Error("天工降世结束后未能安全返回主城");
        }
        return { status: status, message: message };
    }
};
