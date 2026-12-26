// tasks/summon-shenwai.js —— 召唤殿·身外化身免费转盘（雷电模拟器 960×540）
// 窄链路：主城召唤入口 -> 召唤殿 -> 身外化身铜镜 -> 仅在「免费次数：1」时转一次。
// 不碰转 10 次、令牌消耗、变身卡商店、特惠礼包；奖励浮层必须由模板确认后才点空白关闭。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks["summon-shenwai"] = {
    id: "summon-shenwai",
    name: "召唤殿·身外化身免费转盘·模拟器960",

    HOME_ENTRY: "summon-emu/home-entry.png",
    HOME_ENTRY_REGION: [470, 495, 570, 540],
    HOME_ENTRY_TH: 0.8,

    HALL_TITLE: "summon-emu/hall-title.png",
    HALL_TITLE_REGION: [100, 0, 195, 42],
    HALL_TITLE_TH: 0.9,
    SHENWAI_ENTRY: "summon-emu/shenwai-entry.png",
    // 用悬浮球下方的铜镜底座定位；实测入口在模板中心上方 25 像素。
    SHENWAI_ENTRY_REGION: [805, 315, 945, 455],
    SHENWAI_ENTRY_TH: 0.9,

    PANEL_TITLE: "summon-emu/shenwai-title.png",
    PANEL_TITLE_REGION: [95, 0, 255, 45],
    PANEL_TITLE_TH: 0.9,
    ONCE_BUTTON: "summon-emu/shenwai-once.png",
    ONCE_REGION: [320, 325, 475, 395],
    ONCE_TH: 0.9,
    FREE_LABEL: "summon-emu/shenwai-free.png",
    FREE_REGION: [290, 272, 430, 310],
    FREE_TH: 0.9,
    // 只裁「免费冷却：」前缀，时长会变化，不能把 1天23小时 固化进模板。
    COOLDOWN_LABEL: "summon-emu/shenwai-cooldown.png",
    COOLDOWN_REGION: [780, 505, 875, 540],
    COOLDOWN_TH: 0.9,
    REWARD_TITLE: "summon-emu/shenwai-reward.png",
    REWARD_REGION: [300, 50, 665, 150],
    REWARD_TH: 0.9,

    BACK: "summon-emu/back.png",
    BACK_REGION: [10, 0, 91, 44],
    BACK_TH: 0.9,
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
    // 外层执行器默认要求主城；若上一轮安全失败后停在本任务已建模的召唤殿/面板，
    // 允许任务自身的状态机接续返回，避免被主城预检永久拦在已知子页面。
    canStartFromCurrent: function () {
        var img = sgs.vision.frame(true);
        return this._validFrame(img) && this._foreground()
            && (this._hallOpen(img) || this._panelOpen(img) || this._rewardOpen(img));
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
            && !!this._find(this.SHENWAI_ENTRY, this.SHENWAI_ENTRY_TH, this.SHENWAI_ENTRY_REGION, img);
    },
    _panelOpen: function (img) {
        img = img || sgs.vision.frame(true);
        return this._validFrame(img) && this._foreground()
            && !!this._find(this.PANEL_TITLE, this.PANEL_TITLE_TH, this.PANEL_TITLE_REGION, img)
            && !!this._find(this.ONCE_BUTTON, this.ONCE_TH, this.ONCE_REGION, img);
    },
    _rewardOpen: function (img) {
        img = img || sgs.vision.frame(true);
        return this._validFrame(img) && this._foreground()
            && !!this._find(this.PANEL_TITLE, this.PANEL_TITLE_TH, this.PANEL_TITLE_REGION, img)
            && !!this._find(this.REWARD_TITLE, this.REWARD_TH, this.REWARD_REGION, img);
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
        if (!this._foreground()) throw new Error("身外化身操作前游戏已离开前台");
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
            // 已在身外化身面板/奖励层时，交给 _openShenwai 做状态识别与收尾。
            if (this._hallOpen(img) || this._panelOpen(img) || this._rewardOpen(img)) return true;
            if (!this._home(img)) {
                this._saveState("shenwai_before_home_unknown");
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
    _openShenwai: function () {
        for (var attempt = 1; attempt <= 2; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._panelOpen(img) || this._rewardOpen(img)) return true;
            if (!this._hallOpen(img)) {
                this._saveState("shenwai_entry_not_in_hall");
                return false;
            }
            var entry = this._find(this.SHENWAI_ENTRY, this.SHENWAI_ENTRY_TH, this.SHENWAI_ENTRY_REGION, img);
            if (!entry) {
                sgs.log.w("第 " + attempt + " 轮未识别到身外化身铜镜入口");
                if (attempt < 2) sleep(600);
                continue;
            }
            this._click({ x: entry.x, y: entry.y - 25 });
            sgs.log.i("点击召唤殿身外化身铜镜入口（第 " + attempt + " 轮）");
            if (this._waitUntil(function (next) {
                return this._panelOpen(next) || this._rewardOpen(next);
            }, this.OPEN_WAIT_MS)) return true;
            this._saveState("shenwai_panel_unknown");
            throw new Error("点击身外化身入口后未确认八卦轮盘面板");
        }
        return false;
    },
    _closeReward: function () {
        for (var attempt = 1; attempt <= 2; attempt++) {
            var img = sgs.vision.frame(true);
            if (!this._rewardOpen(img)) return true;
            this._click(this.BLANK_TAP);
            sgs.log.i("确认身外化身奖励浮层并点击空白继续（第 " + attempt + " 轮）");
            if (this._waitUntil(function (next) { return !this._rewardOpen(next); }, this.OPEN_WAIT_MS)) {
                return true;
            }
        }
        this._saveState("shenwai_reward_stuck");
        return false;
    },
    _performFreeOnce: function () {
        var state = this._waitUntil(function (img) {
            if (this._rewardOpen(img)) return "reward";
            if (this._cooling(img)) return "cooldown";
            if (this._freeButton(img)) return "free";
            return null;
        }, this.OPEN_WAIT_MS);
        if (state === "cooldown") return "cooldown";
        if (state === "reward") {
            if (!this._closeReward()) throw new Error("未能关闭身外化身的已有奖励浮层");
            if (this._waitUntil(this._cooling, this.OPEN_WAIT_MS)) return "cooldown";
        }
        if (state !== "free") {
            this._saveState("shenwai_free_state_unknown");
            return "unknown";
        }
        // 点击前重新截屏，同时排除冷却与奖励遮罩。
        var fresh = sgs.vision.frame(true);
        var button = this._freeButton(fresh);
        if (!button || this._cooling(fresh) || this._rewardOpen(fresh)) {
            this._saveState("shenwai_free_state_changed");
            return "unknown";
        }
        this._click(button);
        sgs.log.i("身外化身识别到免费次数 1，点击转 1 次");

        if (this._waitUntil(this._rewardOpen, this.OUTCOME_WAIT_MS)) {
            sgs.log.i("身外化身免费转盘出现恭喜获得奖励浮层");
            if (!this._closeReward()) throw new Error("未能关闭身外化身免费转盘奖励浮层");
            if (this._waitUntil(this._cooling, this.OPEN_WAIT_MS)) return "rewarded";
        }
        this._saveState("shenwai_free_outcome_unknown");
        return "unknown";
    },
    _closeShenwai: function () {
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
            sgs.log.i("点击身外化身返回箭头（第 " + attempt + " 轮）");
            var arrived = this._waitUntil(function (next) {
                return this._hallOpen(next) || this._home(next);
            }, this.CLOSE_WAIT_MS);
            if (arrived) return true;
        }
        this._saveState("shenwai_return_unknown");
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
            sgs.log.w("身外化身已保存调试图 " + p);
        } catch (e) {
            sgs.log.w("身外化身调试图保存失败：" + e);
        }
    },
    run: function (options) {
        this._cancel = options && options.checkCancelled;
        var progress = options && options.onProgress ? options.onProgress : function () {};
        this._check();
        if (!this._validFrame(sgs.vision.frame(true))) {
            throw new Error("身外化身模拟器任务仅支持 960×540 横屏帧");
        }

        progress("进入召唤殿", "识别主城底部召唤酒坛入口");
        if (!this._openHall()) {
            return { status: "skipped", message: "未识别到主城召唤入口" };
        }

        progress("打开身外化身", "只进入已采集的免费八卦轮盘面板");
        if (!this._openShenwai()) {
            if (!this._closeHall()) throw new Error("未识别身外化身入口后未能安全返回主城");
            return { status: "unconfirmed", message: "已进入召唤殿，但未确认身外化身入口" };
        }

        progress("处理免费转盘", "仅在免费次数明确时点击转一次");
        var action = this._performFreeOnce();
        var message;
        var status;
        if (action === "rewarded") {
            status = "success";
            message = "身外化身免费转盘完成，奖励浮层已确认并回到冷却面板";
        } else if (action === "cooldown") {
            status = "skipped";
            message = "身外化身免费次数已用完，当前为冷却态，未点击转十次、令牌或商店礼包";
        } else {
            status = "unconfirmed";
            message = "身外化身免费操作结果未确认，未继续点击十连/商店/购买";
        }

        progress("返回主城", "先退出身外化身面板，再退出召唤殿");
        if (!this._closeShenwai() || !this._closeHall()) {
            throw new Error("身外化身结束后未能安全返回主城");
        }
        return { status: status, message: message };
    }
};
