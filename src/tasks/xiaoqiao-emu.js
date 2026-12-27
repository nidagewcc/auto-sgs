// tasks/xiaoqiao-emu.js —— 小乔助手·日常功能（雷电模拟器 960×540）
// 由 xiaoqiao.js 在检测到 960×540 横屏帧后派发；真机仍走原实现。
// 开启可能消耗元宝购买体力/精力丹，属于已授权消耗；没有玉璧/充值路径。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.xiaoqiaoEmu = {
    id: "xiaoqiao-emu",
    name: "小乔助手·模拟器960",

    // 旧右侧模板包含较多主城窗格背景，0.85 阈值会在球已移到左缘时误匹配静态背景；
    // 提高到 0.95，只接受历史右侧球帧那种近乎完全一致的命中。
    ENTRY: "xiaoqiao-emu/entry.png",
    ENTRY_REGION: [885, 150, 960, 270],
    ENTRY_TH: 0.95,

    // 用户可把悬浮球拖到左边缘，球体会被屏边裁成窄条。该模板只包含左缘脸部碎片，
    // 离线正负帧分离明显，因此优先于较脆的旧右侧背景模板；搜索限定左边缘窄带，
    // 并沿纵向覆盖不同贴边高度，不写死历史 y 坐标。
    ENTRY_LEFT: "xiaoqiao-emu/entry-left-edge.png",
    ENTRY_LEFT_REGION: [0, 70, 45, 470],
    ENTRY_LEFT_TH: 0.85,

    TAB_REGION: [670, 165, 770, 225],
    TAB_CHECK: "日常",
    KAIQI: "xiaoqiao-emu/kaiqi.png",
    KAIQI_REGION: [670, 320, 780, 425],
    KAIQI_TH: 0.8,

    // 只匹配“执行完成”文字，不能把 25% 进度条当成完成。
    DONE: "xiaoqiao-emu/done.png",
    DONE_REGION: [300, 440, 680, 500],
    DONE_TH: 0.85,

    CONFIRM: "xiaoqiao-emu/confirm.png",
    CONFIRM_REGION: [490, 330, 640, 398],
    CONFIRM_TH: 0.85,
    AGAIN_REGION: [300, 205, 660, 320],

    RESULT_CLOSE: "xiaoqiao-emu/result-close.png",
    RESULT_CLOSE_REGION: [720, 5, 795, 80],
    RESULT_CLOSE_TH: 0.85,
    PANEL_CLOSE: "xiaoqiao-emu/panel-close.png",
    PANEL_CLOSE_REGION: [770, 80, 845, 155],
    PANEL_CLOSE_TH: 0.85,
    HOME: "xiaoqiao-emu/home.png",
    HOME_REGION: [850, 445, 960, 540],
    HOME_TH: 0.8,

    RESULT_TITLE_REGION: [280, 35, 680, 125],
    RESULT_TITLES: ["军团一键援助", "挑战竞技场", "执行结果", "日常结果"],
    REWARD_REGION: [280, 35, 680, 130],
    BLANK_TAP: [120, 250],

    POLL_MS: 8000,
    IDLE_WAIT_MS: 60000,
    RUN_TIMEOUT: 420000,
    UI_WAIT_MS: 3000,
    PANEL_WAIT_MS: 8000,

    _cancel: null,
    _check: function () {
        if (this._cancel) this._cancel();
    },

    _text: function (region) {
        var v = sgs.vision;
        try {
            return String(v.ocrRect(region, v.frame(true)) || "").replace(/\s+/g, "");
        } catch (e) {
            sgs.log.w("小乔模拟器 OCR 失败：" + e);
            return "";
        }
    },

    _findAvatar: function () {
        var v = sgs.vision;
        var img = v.frame(true);
        var candidates = [
            { name: "左侧贴边", template: this.ENTRY_LEFT, threshold: this.ENTRY_LEFT_TH, region: this.ENTRY_LEFT_REGION },
            { name: "右侧贴边", template: this.ENTRY, threshold: this.ENTRY_TH, region: this.ENTRY_REGION }
        ];
        for (var i = 0; i < candidates.length; i++) {
            var candidate = candidates[i];
            var p = v.find(candidate.template, candidate.threshold, candidate.region, img);
            if (p) {
                sgs.log.i("小乔模拟器入口命中（" + candidate.name + "），中心 " + p.x + "," + p.y);
                return p;
            }
        }
        return null;
    },

    // 悬浮球可被用户拖到左边缘并被主城立绘/活动层遮成窄条；若面板已经打开，
    // 用高特异的面板 X 锚点接续，避免外层主城预检把已知面板误拦。
    _panelCloseVisible: function (img) {
        var v = sgs.vision;
        img = img || v.frame(true);
        return !!(img && v.find(this.PANEL_CLOSE, this.PANEL_CLOSE_TH, this.PANEL_CLOSE_REGION, img));
    },

    canStartFromCurrent: function (suppliedFrame) {
        try {
            return this._panelCloseVisible(suppliedFrame);
        } catch (e) {
            sgs.log.w("小乔当前面板接续检查失败，回退主城预检：" + e);
            return false;
        }
    },

    _panelOpenExplicit: function () {
        return this._text(this.TAB_REGION).indexOf(this.TAB_CHECK) >= 0;
    },

    _waitPanel: function (timeoutMs) {
        var started = new Date().getTime();
        while (new Date().getTime() - started < timeoutMs) {
            this._check();
            if (this._panelOpenExplicit() || this._panelCloseVisible()) return true;
            sleep(600);
        }
        return false;
    },

    _openPanel: function () {
        if (this._panelOpenExplicit() || this._panelCloseVisible()) return;
        var started = new Date().getTime();
        var avatar = null;
        while (!avatar && new Date().getTime() - started < this.PANEL_WAIT_MS) {
            this._check();
            avatar = this._findAvatar();
            if (!avatar) sleep(700);
        }
        if (!avatar) throw new Error("未识别到小乔模拟器入口，未点击");
        this._check();
        sgs.vision.clickRect(avatar);
        if (!this._waitPanel(this.PANEL_WAIT_MS)) throw new Error("点击小乔入口后未确认助手面板");
    },

    _openDailyTab: function () {
        var v = sgs.vision;
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            if (!this._panelOpenExplicit()) throw new Error("找不到“日常功能”Tab，停止点击");
            // OCR 已确认当前区域就是日常功能 Tab；这里只点击该已识别区域的中心。
            v.tapRect(this.TAB_REGION);
            var btn = v.waitImage(this.KAIQI, this.PANEL_WAIT_MS, this.KAIQI_REGION, this.KAIQI_TH);
            if (btn) return btn;
            sgs.log.w("第 " + attempt + " 次未识别到小乔“开启”按钮");
        }
        throw new Error("连续 3 次未出现小乔“开启”按钮");
    },

    _done: function () {
        return !!sgs.vision.find(this.DONE, this.DONE_TH, this.DONE_REGION, sgs.vision.frame(true));
    },

    _findReward: function () {
        var text = this._text(this.REWARD_REGION);
        return text.indexOf("恭喜获得") >= 0 || text.indexOf("贡献获得") >= 0;
    },

    _resultDialogOpen: function () {
        var text = this._text(this.RESULT_TITLE_REGION);
        for (var i = 0; i < this.RESULT_TITLES.length; i++) {
            if (text.indexOf(this.RESULT_TITLES[i]) >= 0) return this.RESULT_TITLES[i];
        }
        return "";
    },

    _panelOpen: function () {
        return sgs.vision.hasImage(this.KAIQI, this.KAIQI_REGION, this.KAIQI_TH);
    },

    _home: function () {
        return !!sgs.vision.find(this.HOME, this.HOME_TH, this.HOME_REGION, sgs.vision.frame(true));
    },

    _tapResultClose: function () {
        var p = sgs.vision.find(this.RESULT_CLOSE, this.RESULT_CLOSE_TH,
            this.RESULT_CLOSE_REGION, sgs.vision.frame(true));
        if (!p) return false;
        this._check();
        sgs.vision.clickRect(p);
        return true;
    },

    _tapPanelClose: function () {
        var p = sgs.vision.find(this.PANEL_CLOSE, this.PANEL_CLOSE_TH,
            this.PANEL_CLOSE_REGION, sgs.vision.frame(true));
        if (!p) return false;
        this._check();
        sgs.vision.clickRect(p);
        return true;
    },

    _waitResultGone: function () {
        var started = new Date().getTime();
        while (new Date().getTime() - started < this.UI_WAIT_MS) {
            this._check();
            sleep(600);
            if (!this._done() && !this._resultDialogOpen()) return true;
        }
        return !this._done() && !this._resultDialogOpen();
    },

    _closeResult: function () {
        var v = sgs.vision;
        var completionSeen = false;
        sleep(800);

        // 未采集到奖励弹窗真帧：只有 OCR 明确命中奖励标题后才允许点空白。
        for (var r = 0; r < 3 && this._findReward(); r++) {
            this._check();
            v.clickPointAt(this.BLANK_TAP[0], this.BLANK_TAP[1]);
            var rewardStarted = new Date().getTime();
            while (new Date().getTime() - rewardStarted < this.UI_WAIT_MS && this._findReward()) {
                this._check();
                sleep(600);
            }
        }
        if (this._findReward()) {
            for (var rx = 0; rx < 3 && this._findReward(); rx++) {
                if (!this._tapResultClose()) break;
                var rewardCloseStarted = new Date().getTime();
                while (new Date().getTime() - rewardCloseStarted < this.UI_WAIT_MS && this._findReward()) {
                    this._check();
                    sleep(600);
                }
            }
            if (this._findReward()) throw new Error("小乔奖励弹窗未能关闭");
        }

        for (var c = 0; c < 3; c++) {
            var done = this._done();
            var dialog = this._resultDialogOpen();
            if (!done && !dialog) break;
            if (done) completionSeen = true;
            sgs.log.i(dialog ? "关闭小乔结果弹窗：" + dialog : "关闭小乔执行完成窗");
            if (!this._tapResultClose()) {
                sleep(700);
                continue;
            }
            this._waitResultGone();
        }
        if (this._done() || this._resultDialogOpen()) {
            throw new Error("小乔结果弹窗或执行完成条未能确认关闭");
        }

        for (var p = 0; p < 3; p++) {
            this._check();
            var panel = this._panelOpen();
            if (!panel && this._home()) {
                sgs.log.i("小乔模拟器已确认回到主城");
                return completionSeen;
            }
            if (panel) {
                if (!this._tapPanelClose()) {
                    sleep(700);
                    continue;
                }
                var panelStarted = new Date().getTime();
                while (new Date().getTime() - panelStarted < this.UI_WAIT_MS && this._panelOpen()) {
                    this._check();
                    sleep(600);
                }
            } else {
                sleep(700);
            }
        }
        if (this._panelOpen()) throw new Error("小乔助手面板未能关闭");
        if (!this._home()) throw new Error("关闭小乔后未确认回到主城");
        return completionSeen;
    },

    run: function (options) {
        var v = sgs.vision;
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        this._cancel = check;
        check();

        progress("打开助手", "识别右侧小乔入口与日常功能 Tab");
        this._openPanel();
        var btn = this._openDailyTab();
        check();
        v.clickRect(btn);
        sgs.log.i("已点击小乔模拟器“开启”，等待执行结果");

        progress("等待完成", "等待“执行完成”或奖励/再次执行确认");
        var startedAt = new Date().getTime();
        var deadline = startedAt + this.RUN_TIMEOUT;
        var idleDeadline = startedAt + this.IDLE_WAIT_MS;
        var againConfirmed = false;

        while (new Date().getTime() < deadline) {
            check();
            if (this._findReward()) {
                progress("核对结果", "识别到奖励弹窗，关闭并核对回城");
                var rewardClosed = this._closeResult();
                return {
                    status: rewardClosed ? "success" : "unconfirmed",
                    message: rewardClosed ? "已确认执行完成并返回主城" : "已关闭奖励弹窗，但完成状态未确认"
                };
            }
            if (this._done()) {
                progress("关闭结果", "已识别“执行完成”，关闭结果窗和助手面板");
                var closed = this._closeResult();
                if (!closed) return { status: "unconfirmed", message: "已见执行完成，但关闭或回城状态未确认" };
                return { status: "success", message: "已识别执行完成并返回主城" };
            }
            if (!againConfirmed && this._text(this.AGAIN_REGION).indexOf("再次执行") >= 0) {
                var confirm = v.waitImage(this.CONFIRM, this.PANEL_WAIT_MS, this.CONFIRM_REGION, this.CONFIRM_TH);
                if (!confirm) throw new Error("“再次执行”弹窗未识别到确认按钮");
                check();
                v.clickRect(confirm);
                againConfirmed = true;
                deadline = new Date().getTime() + this.RUN_TIMEOUT;
                sgs.log.i("已确认小乔“再次执行”，重新计时");
            }
            if (!againConfirmed && new Date().getTime() >= idleDeadline) {
                sgs.log.i("小乔模拟器 60 秒无执行信号，按无任务跳过");
                this._closeResult();
                return { status: "skipped", message: "开启后 60 秒无执行信号，按今日无新任务跳过" };
            }
            var remain = deadline - new Date().getTime();
            if (!againConfirmed) remain = Math.min(remain, idleDeadline - new Date().getTime());
            sleep(Math.min(this.POLL_MS, remain > 0 ? remain : 1));
        }
        throw new Error("小乔模拟器未识别到执行完成信号");
    }
};
