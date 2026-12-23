// tasks/shanhe.js —— 山河绘卷安全巡检（雷电模拟器 960×540）
// 已采集路径：主城入口 -> 奖励墙 -> 置灰「全部领取」-> 返回主城。
// 高亮领取态和结算未采集，未知领取状态保存诊断后退出。
// 严禁购买等级、进阶画卷、玉璧及充值操作。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.shanhe = {
    id: "shanhe",
    name: "山河绘卷·安全巡检·模拟器960",
    ENTRY: "shanhe-emu/entry.png",
    ENTRY_REGION: [700, 15, 805, 95],
    ENTRY_TH: 0.8,
    PANEL_TITLE: "shanhe-emu/title.png",
    PANEL_TITLE_REGION: [103, 0, 245, 42],
    WALL: "shanhe-emu/wall-basic.png",
    WALL_REGION: [332, 151, 433, 293],
    PANEL_TH: 0.92,
    PANEL_WAIT_MS: 8000,
    CLAIM_DISABLED: "shanhe-emu/claim-disabled.png",
    CLAIM_REGION: [770, 465, 940, 535],
    CLAIM_DISABLED_TH: 0.9,
    BACK: "shanhe-emu/back-arrow.png",
    BACK_REGION: [10, 0, 91, 44],
    BACK_TH: 0.9,
    // 实测点击返回后奖励墙仍可能停留数秒，等待过渡结束再判断回城。
    UI_WAIT_MS: 20000,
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
    _panelOpen: function (img) {
        if (!this._validFrame(img) || !this._foreground()) return false;
        var v = sgs.vision;
        if (!v.find(this.PANEL_TITLE, this.PANEL_TH, this.PANEL_TITLE_REGION, img)
            || !v.find(this.WALL, this.PANEL_TH, this.WALL_REGION, img)) return false;
        // 相关系数匹配可能命中遮罩下变暗的图案。检查返回箭头金色主体的亮度。
        // 原始墙面 (52,10) RGB=(252,236,160)，物品信息遮罩下为 (50,47,32)。
        try {
            var c = images.pixel(img, 52, 10);
            return ((c >> 16) & 255) >= 200 && ((c >> 8) & 255) >= 160;
        } catch (e) { return false; }
    },
    _claimDisabled: function (img) {
        var match = sgs.vision.find(this.CLAIM_DISABLED, this.CLAIM_DISABLED_TH, this.CLAIM_REGION, img);
        if (!match) return false;
        // 灰白底在按钮两侧均为中性灰，避免仅凭轮廓匹配误判点亮的金色按钮。
        try {
            for (var i = -1; i <= 1; i += 2) {
                var c = images.pixel(img, match.x + i * 50, match.y);
                var r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                if (Math.min(r, g, b) < 180 || Math.max(r, g, b) - Math.min(r, g, b) > 12) return false;
            }
            return true;
        } catch (e) { return false; }
    },
    _home: function (img) {
        return this._validFrame(img) && this._foreground()
            && sgs.dailyRecovery.homeReady(img);
    },
    _click: function (point) {
        this._check();
        if (!this._foreground()) throw new Error("山河绘卷操作前游戏已离开前台");
        sgs.vision.tap(point.x, point.y, 0);
    },
    _waitPanel: function () {
        var deadline = new Date().getTime() + this.PANEL_WAIT_MS;
        while (new Date().getTime() < deadline) {
            this._check();
            if (this._panelOpen(sgs.vision.frame(true))) return true;
            sleep(500);
        }
        return false;
    },
    _openPanel: function () {
        var v = sgs.vision;
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            var img = v.frame(true);
            if (this._panelOpen(img)) return true;
            if (!this._home(img)) {
                this._saveUnknownState("shanhe_page_unknown");
                throw new Error("山河绘卷入口查找前未确认主城");
            }
            var entry = v.find(this.ENTRY, this.ENTRY_TH, this.ENTRY_REGION, img);
            if (!entry) {
                sgs.log.w("第 " + attempt + " 轮未识别到山河绘卷入口");
                if (attempt < 3) sleep(600);
                continue;
            }
            this._click(entry);
            sgs.log.i("点击山河绘卷入口（第 " + attempt + " 轮）");
            if (this._waitPanel()) return true;
            this._saveUnknownState("shanhe_panel_unknown");
            throw new Error("点击山河绘卷入口后未确认奖励墙");
        }
        return false;
    },
    _closePanel: function () {
        var v = sgs.vision;
        for (var attempt = 1; attempt <= this.CLOSE_ATTEMPTS; attempt++) {
            this._check();
            var img = v.frame(true);
            if (this._home(img)) return true;
            if (!this._panelOpen(img)) break;
            var back = v.find(this.BACK, this.BACK_TH, this.BACK_REGION, img);
            if (!back) break;
            this._click(back);
            sgs.log.i("点击山河绘卷返回箭头（第 " + attempt + " 轮）");
            var deadline = new Date().getTime() + this.UI_WAIT_MS;
            while (new Date().getTime() < deadline) {
                sleep(500);
                this._check();
                if (this._home(v.frame(true))) {
                    sgs.log.i("山河绘卷已关闭并确认回到主城");
                    return true;
                }
            }
        }
        this._saveUnknownState("shanhe_return_unknown");
        return false;
    },
    _saveUnknownState: function (tag) {
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), tag);
            sgs.log.w("山河绘卷已保存调试图 " + p);
        } catch (e) {
            sgs.log.w("山河绘卷调试图保存失败：" + e);
        }
    },
    run: function (options) {
        this._cancel = options && options.checkCancelled;
        var progress = options && options.onProgress ? options.onProgress : function () {};
        this._check();
        if (!this._validFrame(sgs.vision.frame(true))) {
            throw new Error("山河绘卷模拟器任务仅支持 960×540 横屏帧");
        }
        progress("打开山河绘卷", "识别书卷入口并确认奖励墙");
        if (!this._openPanel()) {
            return { status: "skipped", message: "未识别到山河绘卷入口" };
        }
        progress("检查奖励状态", "检查置灰「全部领取」");
        this._check();
        var panel = sgs.vision.frame(true);
        if (!this._panelOpen(panel)) {
            this._saveUnknownState("shanhe_panel_unknown");
            throw new Error("山河绘卷奖励墙状态变化，停止操作");
        }
        var disabled = this._claimDisabled(panel);
        if (!disabled) this._saveUnknownState("shanhe_claim_unknown");
        else sgs.log.i("山河绘卷「全部领取」为置灰态，本轮无可领取奖励");
        progress("返回主城", "识别返回箭头并复检主城");
        if (!this._closePanel()) throw new Error("山河绘卷未能安全返回主城");
        if (!disabled) {
            return { status: "unconfirmed", message: "已退出山河绘卷并确认回城；领取状态待确认" };
        }
        return { status: "skipped", message: "山河绘卷全部领取为置灰态，已退出并确认回到主城" };
    }
};
