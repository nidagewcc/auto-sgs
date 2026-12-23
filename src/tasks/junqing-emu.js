// tasks/junqing-emu.js —— 紧急军情·一键挑战（雷电模拟器 960×540）
// 由 junqing.js 在检测到 960×540 帧时派发。只使用当前模拟器帧模板和 OCR，不复用旧真机 ROI。
// 一键挑战会消耗体力，奖励/已击杀证据必须确认后才返回成功。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.junqingEmu = {
    id: "junqing-emu",
    name: "紧急军情·一键挑战·模拟器960",

    // 日常入口会按可用项目数量换位。只在中下方安全整排寻找军情图标，
    // 不假定它固定在第三列，也不把相邻桃源居/征战图标当入口。
    // 旧 60×60 模板包含所有金色圆钮共有的外圈和蓝底，相邻图标也能超过 0.8。
    // 32×32 中央特征只保留军情图标本体；历史真入口约 0.91+，已确认误报低于 0.46。
    ENTRY: "junqing-emu/entry-glyph.png",
    ENTRY_REGION: [300, 350, 700, 500],
    ENTRY_TH: 0.8,
    // 即使使用中央特征，也保留多候选分差保护；无法明确唯一时宁可跳过。
    ENTRY_CANDIDATE_TH: 0.55,
    ENTRY_MIN_SCORE_GAP: 0.06,
    ENTRY_NMS_DISTANCE: 42,

    CHALLENGE: "junqing-emu/challenge.png",
    CHALLENGE_REGION: [820, 410, 960, 540],
    CHALLENGE_TH: 0.8,

    CLOSE: "junqing-emu/close.png",
    CLOSE_REGION: [875, 35, 945, 115],
    CLOSE_TH: 0.8,

    REWARD: "junqing-emu/reward.png",
    REWARD_REGION: [240, 0, 720, 140],
    REWARD_TH: 0.8,
    REWARD_TEXT_REGION: [280, 0, 680, 125],
    BLANK_TAP: [120, 250],

    CLEARED: "junqing-emu/cleared.png",
    CLEARED_REGIONS: [
        [220, 370, 330, 455],
        [395, 370, 505, 455],
        [570, 370, 680, 455]
    ],
    CLEARED_TH: 0.8,

    PANEL_TEXT_REGION: [250, 45, 720, 145],
    PANEL_TEXTS: ["敌军入侵", "十万火急", "紧急军情", "一键挑战"],
    HOME: "mail-emu/home.png",
    HOME_REGION: [840, 440, 960, 540],
    HOME_TH: 0.8,

    OPEN_WAIT_MS: 8000,
    OUTCOME_WAIT_MS: 30000,
    POLL_MS: 900,
    UI_WAIT_MS: 3000,
    CLOSE_ATTEMPTS: 3,

    _cancel: null,
    _check: function () {
        if (this._cancel) this._cancel();
    },
    _text: function (region, img) {
        try { return String(sgs.vision.ocrRect(region, img || sgs.vision.frame(true)) || "").replace(/\s+/g, ""); }
        catch (e) { sgs.log.w("军情模拟器 OCR 失败：" + e); return ""; }
    },
    _find: function (template, threshold, region, img) {
        return sgs.vision.find(template, threshold, region, img || sgs.vision.frame(true));
    },
    _findEntry: function (img) {
        if (!sgs.vision || typeof sgs.vision.matchCandidates !== "function") {
            sgs.log.w("当前 vision 不支持军情多候选校验，不点击入口");
            return null;
        }
        var candidates = sgs.vision.matchCandidates(
            this.ENTRY, this.ENTRY_CANDIDATE_TH, this.ENTRY_REGION, img, 50);
        if (!candidates || !candidates.length) {
            sgs.log.i("军情入口没有达到候选阈值 " + this.ENTRY_CANDIDATE_TH + " 的图像响应");
            return null;
        }

        // 同一图标的相邻像素响应不是第二个入口；只保留相距足够远的候选。
        var distinct = [];
        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i], duplicate = false;
            for (var j = 0; j < distinct.length; j++) {
                if (Math.abs(c.x - distinct[j].x) < this.ENTRY_NMS_DISTANCE
                    && Math.abs(c.y - distinct[j].y) < this.ENTRY_NMS_DISTANCE) {
                    duplicate = true;
                    break;
                }
            }
            if (!duplicate) distinct.push(c);
        }
        var details = [];
        for (var k = 0; k < Math.min(4, distinct.length); k++) {
            details.push(distinct[k].score.toFixed(3) + "@" + distinct[k].x + "," + distinct[k].y);
        }
        sgs.log.i("军情入口候选（前四）：" + details.join("；"));
        if (!distinct.length || distinct[0].score < this.ENTRY_TH) return null;
        if (distinct.length > 1) {
            var gap = distinct[0].score - distinct[1].score;
            if (gap < this.ENTRY_MIN_SCORE_GAP) {
                sgs.log.w("军情入口候选不唯一，最高分=" + distinct[0].score.toFixed(3)
                    + "，次高分=" + distinct[1].score.toFixed(3)
                    + "，分差=" + gap.toFixed(3) + "；本轮不点击");
                return null;
            }
        }
        return distinct[0];
    },
    _panelOpen: function (img) {
        img = img || sgs.vision.frame(true);
        var text = this._text(this.PANEL_TEXT_REGION, img);
        for (var i = 0; i < this.PANEL_TEXTS.length; i++) {
            if (text.indexOf(this.PANEL_TEXTS[i]) >= 0) return true;
        }
        return !!this._find(this.CHALLENGE, this.CHALLENGE_TH, this.CHALLENGE_REGION, img);
    },
    _home: function (img) {
        return !!this._find(this.HOME, this.HOME_TH, this.HOME_REGION, img || sgs.vision.frame(true));
    },
    _rewardVisible: function (img) {
        img = img || sgs.vision.frame(true);
        if (this._find(this.REWARD, this.REWARD_TH, this.REWARD_REGION, img)) return true;
        return this._text(this.REWARD_TEXT_REGION, img).indexOf("恭喜获得") >= 0;
    },
    _doneCount: function (img) {
        img = img || sgs.vision.frame(true);
        var count = 0;
        for (var i = 0; i < this.CLEARED_REGIONS.length; i++) {
            if (this._find(this.CLEARED, this.CLEARED_TH, this.CLEARED_REGIONS[i], img)) count++;
        }
        return count;
    },
    _waitPanel: function () {
        var deadline = new Date().getTime() + this.OPEN_WAIT_MS;
        while (new Date().getTime() < deadline) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._panelOpen(img)) return true;
            sleep(600);
        }
        return false;
    },
    _openPanel: function () {
        var img = sgs.vision.frame(true);
        if (this._panelOpen(img)) return true;
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            img = sgs.vision.frame(true);
            var entry = this._findEntry(img);
            if (!entry) {
                sgs.log.w("第 " + attempt + " 轮未识别到紧急军情入口");
                if (attempt < 3) sleep(700);
                continue;
            }
            this._check();
            sgs.vision.clickRect(entry);
            sgs.log.i("点击紧急军情模拟器入口（第 " + attempt + " 轮）");
            if (this._waitPanel()) return true;
            // 点击后没有确认军情标题/一键挑战按钮时，不能把未知页面当作成功。
            // 后续由日常恢复器处理已知军情页，未知页直接停止，避免继续消费点击。
            sgs.log.w("点击入口后未确认紧急军情列表");
            return false;
        }
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), "junqing_emu_entry_missing");
            sgs.log.w("未确认紧急军情面板，已保存调试图 " + p);
        } catch (e) { sgs.log.w("军情入口调试图保存失败 " + e); }
        return false;
    },
    _closeReward: function () {
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (!this._rewardVisible(img)) return true;
            // 只有奖励模板/OCR 已确认时才点击素材记录的遮罩空白区。
            sgs.vision.clickPointAt(this.BLANK_TAP[0], this.BLANK_TAP[1]);
            var deadline = new Date().getTime() + this.UI_WAIT_MS;
            while (new Date().getTime() < deadline) {
                this._check();
                sleep(600);
                if (!this._rewardVisible(sgs.vision.frame(true))) return true;
            }
            sgs.log.w("军情奖励浮层仍在，第 " + attempt + " 次关闭未确认");
        }
        return !this._rewardVisible(sgs.vision.frame(true));
    },
    _closePanel: function () {
        for (var attempt = 1; attempt <= this.CLOSE_ATTEMPTS; attempt++) {
            this._check();
            var img = sgs.vision.frame(true);
            if (this._home(img) && !this._panelOpen(img)) return true;
            var close = this._find(this.CLOSE, this.CLOSE_TH, this.CLOSE_REGION, img);
            if (!close) {
                sgs.log.w("第 " + attempt + " 次未识别到军情关闭 X");
                sleep(700);
                continue;
            }
            this._check();
            sgs.vision.clickRect(close);
            sgs.log.i("点击军情关闭 X（第 " + attempt + " 轮）");
            var deadline = new Date().getTime() + this.UI_WAIT_MS;
            while (new Date().getTime() < deadline) {
                this._check();
                sleep(600);
                var next = sgs.vision.frame(true);
                if (this._home(next) && !this._panelOpen(next)) return true;
            }
        }
        return false;
    },
    run: function (options) {
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        this._cancel = check;
        check();
        progress("打开军情", "识别主城入口并确认军情列表");
        if (!this._openPanel()) return { status: "skipped", message: "未确认紧急军情入口或列表，未发起挑战" };

        var panel = sgs.vision.frame(true);
        var doneBefore = this._doneCount(panel);
        if (doneBefore === this.CLEARED_REGIONS.length) {
            sgs.log.i("紧急军情三关均已击杀，跳过本轮挑战");
            if (!this._closePanel()) throw new Error("已完成军情但未确认返回主城");
            return { status: "skipped", message: "三关均已识别为已击杀，未重复消耗体力" };
        }

        check();
        var challenge = this._find(this.CHALLENGE, this.CHALLENGE_TH, this.CHALLENGE_REGION, panel);
        if (!challenge) throw new Error("未识别到紧急军情“一键挑战”按钮，未发起挑战");
        check();
        sgs.vision.clickRect(challenge);
        sgs.log.i("点击紧急军情“一键挑战”");
        progress("核对挑战", "等待奖励或三关已击杀证据");

        var rewardSeen = false, done = doneBefore;
        var deadline = new Date().getTime() + this.OUTCOME_WAIT_MS;
        while (new Date().getTime() < deadline) {
            check();
            var img = sgs.vision.frame(true);
            if (this._rewardVisible(img)) {
                rewardSeen = true;
                if (!this._closeReward()) throw new Error("军情奖励浮层未能确认关闭");
                continue;
            }
            if (this._panelOpen(img)) {
                done = this._doneCount(img);
                if (done === this.CLEARED_REGIONS.length) break;
            }
            sleep(this.POLL_MS);
        }

        if (rewardSeen || done === this.CLEARED_REGIONS.length) {
            progress("返回主城", "已取得奖励/击杀证据，关闭军情列表");
            if (!this._closePanel()) throw new Error("军情列表未能关闭并确认回到主城");
            if (done === this.CLEARED_REGIONS.length) {
                return { status: "success", message: "已确认三关击杀并返回主城" };
            }
            return { status: "unconfirmed", message: "已确认奖励并返回主城，但未确认三关均显示已击杀" };
        }

        if (!this._closePanel()) throw new Error("军情结果未知且未能安全返回主城");
        return { status: "unconfirmed", message: "未确认军情奖励或三关击杀结果，已停止并返回主城" };
    }
};
