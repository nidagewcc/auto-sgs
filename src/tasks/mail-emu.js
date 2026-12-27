// tasks/mail-emu.js —— 邮件全部领取（雷电模拟器 960×540）
// 由 mail.js 在检测到 960×540 横屏帧后派发；真机仍走原实现。
// 只领取邮件，不使用“一键删除”或单封删除，也没有玉璧/充值路径。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.mailEmu = {
    id: "mail-emu",
    name: "邮件全部领取·模拟器960",

    ENTRY: "mail-emu/entry.png",
    ENTRY_REGION: [30, 55, 120, 145],
    ENTRY_TH: 0.8,

    CLAIM: "mail-emu/claim.png",
    CLAIM_REGION: [70, 400, 280, 495],
    CLAIM_TH: 0.8,

    CLOSE: "mail-emu/close.png",
    CLOSE_REGION: [855, 45, 950, 145],
    CLOSE_TH: 0.8,

    REWARD: "mail-emu/reward.png",
    REWARD_REGION: [300, 45, 660, 160],
    REWARD_TH: 0.8,
    CONTINUE: "mail-emu/continue.png",
    CONTINUE_REGION: [290, 450, 670, 530],
    CONTINUE_TH: 0.8,
    BLANK_TAP: [120, 250],

    HOME: "mail-emu/home.png",
    HOME_REGION: [840, 440, 960, 540],
    HOME_TH: 0.8,

    // 左右两块列表/详情区域都避开顶部资源条和底部操作按钮。
    EMPTY_REGIONS: [[20, 110, 390, 425], [390, 110, 940, 425]],
    EMPTY_PATTERNS: [/暂无邮件/, /没有可领取的附件/, /暂无可领取的附件/, /没有可领取的邮件/, /暂无可领取的邮件/, /暂无可领的邮件/, /无可领取/, /没有邮件啦~?/],

    OPEN_WAIT_MS: 8000,
    EVIDENCE_WAIT_MS: 5000,
    EVIDENCE_POLL_MS: 500,
    UI_WAIT_MS: 3000,
    CLOSE_ATTEMPTS: 3,

    _cancel: null,
    _check: function () {
        if (this._cancel) this._cancel();
    },

    _text: function (region, img) {
        var v = sgs.vision;
        try {
            return String(v.ocrRect(region, img || v.frame(true)) || "").replace(/\s+/g, "");
        } catch (e) {
            sgs.log.w("邮件模拟器 OCR 失败：" + e);
            return "";
        }
    },

    _findEntry: function () {
        return sgs.vision.find(this.ENTRY, this.ENTRY_TH, this.ENTRY_REGION, sgs.vision.frame(true));
    },

    // 外层默认先做主城预检；若上一轮/人工把邮件列表或奖励浮层留在前台，
    // 只允许由本任务已建模的高阈值锚点接续，未知页面仍回退并安全失败。
    canStartFromCurrent: function (suppliedFrame) {
        try {
            var img = suppliedFrame || sgs.vision.frame(true);
            return !!img && (!!this._claim(img) || this._rewardFromImage(img));
        } catch (e) {
            sgs.log.w("邮件模拟器当前页面接续检查失败，回退主城预检：" + e);
            return false;
        }
    },

    _claim: function (img) {
        var v = sgs.vision;
        return v.find(this.CLAIM, this.CLAIM_TH, this.CLAIM_REGION, img || v.frame(true));
    },

    _findClose: function (img) {
        var v = sgs.vision;
        return v.find(this.CLOSE, this.CLOSE_TH, this.CLOSE_REGION, img || v.frame(true));
    },

    _home: function () {
        var v = sgs.vision;
        return !!v.find(this.HOME, this.HOME_TH, this.HOME_REGION, v.frame(true));
    },

    _waitClaim: function (timeoutMs) {
        var started = new Date().getTime();
        while (new Date().getTime() - started < timeoutMs) {
            this._check();
            var claim = this._claim();
            if (claim) return claim;
            sleep(600);
        }
        return null;
    },

    _open: function () {
        // 已经停在邮件列表时不重复点主城入口。
        if (this._claim()) return;
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            var entry = this._findEntry();
            if (entry) {
                this._check();
                sgs.vision.clickRect(entry);
                sgs.log.i("点击邮件模拟器入口（第 " + attempt + " 轮）");
                var claim = this._waitClaim(this.OPEN_WAIT_MS);
                if (claim) return claim;
            } else {
                sgs.log.w("第 " + attempt + " 次未识别到邮件入口");
            }
            if (attempt < 3) sleep(600);
        }
        throw new Error("未识别到邮件入口，或点击后未出现「全部领取」；未继续点击");
    },

    _rewardFromImage: function (img) {
        var v = sgs.vision;
        if (v.find(this.REWARD, this.REWARD_TH, this.REWARD_REGION, img)) return true;
        var text = this._text(this.REWARD_REGION, img);
        return text.indexOf("恭喜获得") >= 0 || text.indexOf("贡献获得") >= 0;
    },

    _readEvidence: function (img) {
        img = img || sgs.vision.frame(true);
        var reward = this._rewardFromImage(img);
        var empty = false;
        var raw = [];

        // 模拟器尚未采到独立的“已领绿勾”真帧。不能用附件标消失或按钮仍在
        // 反推全部领取成功，因此这里不伪造 claimed 证据。
        if (!reward) {
            for (var i = 0; i < this.EMPTY_REGIONS.length && !empty; i++) {
                var text = this._text(this.EMPTY_REGIONS[i], img);
                raw.push(text);
                for (var j = 0; j < this.EMPTY_PATTERNS.length; j++) {
                    if (this.EMPTY_PATTERNS[j].test(text)) {
                        empty = true;
                        break;
                    }
                }
            }
        }
        return { reward: reward, claimed: false, empty: empty, raw: raw };
    },

    _waitClaimEvidence: function () {
        var deadline = new Date().getTime() + this.EVIDENCE_WAIT_MS;
        var result = { reward: false, claimed: false, empty: false, raw: [] };
        while (true) {
            this._check();
            var current = this._readEvidence(sgs.vision.frame(true));
            result.raw = result.raw.concat(current.raw);
            if (current.reward) result.reward = true;
            if (current.empty) result.empty = true;
            if (current.reward || current.claimed || current.empty) return result;
            if (new Date().getTime() >= deadline) return result;
            sleep(this.EVIDENCE_POLL_MS);
        }
    },

    _saveClaimDiagnostic: function (raw) {
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), "mail_claim_unconfirmed");
            sgs.log.w("[mail-emu] 领取证据不足，已保存调试图 " + p + " OCR=" + JSON.stringify(raw));
        } catch (e) {
            sgs.log.w("[mail-emu] 领取证据不足，调试图保存失败 " + e);
        }
    },

    _rewardVisible: function () {
        return this._rewardFromImage(sgs.vision.frame(true));
    },

    _closeReward: function () {
        var v = sgs.vision;
        for (var attempt = 1; attempt <= 3; attempt++) {
            this._check();
            var img = v.frame(true);
            if (!this._rewardFromImage(img)) return;

            var cont = v.find(this.CONTINUE, this.CONTINUE_TH, this.CONTINUE_REGION, img);
            this._check();
            if (cont) {
                v.clickRect(cont);
            } else if (this._text(this.CONTINUE_REGION, img).indexOf("继续") >= 0) {
                // OCR 已明确看到“点击任意位置继续”，只点该提示区域。
                v.tapRect(this.CONTINUE_REGION);
            } else {
                // 奖励标题已由模板/OCR 确认；使用素材说明中的左侧空白遮罩，
                // 不在未知页面使用这个固定点。
                v.clickPointAt(this.BLANK_TAP[0], this.BLANK_TAP[1]);
            }

            var deadline = new Date().getTime() + this.UI_WAIT_MS;
            while (new Date().getTime() < deadline) {
                sleep(600);
                this._check();
                if (!this._rewardVisible()) {
                    sgs.log.i("邮件奖励浮层已关闭");
                    return;
                }
            }
            sgs.log.w("第 " + attempt + " 次点击后奖励浮层仍在");
        }
        if (this._rewardVisible()) throw new Error("邮件奖励浮层未能确认关闭，停止后续操作");
    },

    _closePanel: function () {
        for (var attempt = 1; attempt <= this.CLOSE_ATTEMPTS; attempt++) {
            this._check();
            // 领取按钮和 X 在奖励遮罩下仍可能匹配；先关掉奖励，禁止隔层点击。
            if (this._rewardVisible()) {
                this._closeReward();
                continue;
            }
            // 主城 + 领取按钮消失才视为关闭；单独“close 找不到”不能当证据。
            if (this._home() && !this._claim()) {
                sgs.log.i("邮件弹窗已关闭并确认回到主城");
                return;
            }

            var close = this._findClose();
            if (close) {
                this._check();
                sgs.vision.clickRect(close);
                sgs.log.i("点击邮件关闭 X（第 " + attempt + " 轮）");
            } else {
                sgs.log.w("第 " + attempt + " 次未识别到邮件关闭 X");
            }

            var deadline = new Date().getTime() + this.UI_WAIT_MS;
            while (new Date().getTime() < deadline) {
                sleep(500);
                this._check();
                if (this._home() && !this._claim()) {
                    sgs.log.i("邮件弹窗已关闭并确认回到主城");
                    return;
                }
            }
        }

        var stillOpen = !!this._claim();
        var home = this._home();
        if (stillOpen) throw new Error("邮件弹窗仍可识别到「全部领取」，未能确认关闭");
        if (!home) throw new Error("关闭邮件后未确认回到主城，停止后续任务");
    },

    run: function (options) {
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        this._cancel = check;
        this._check();

        progress("打开邮件", "识别左上信封与「全部领取」按钮");
        // 若上一轮停在奖励浮层，先恢复到邮件列表；不能隔着遮罩点领取。
        if (this._rewardVisible()) this._closeReward();
        this._open();

        progress("领取邮件", "点击全部领取，核对奖励或明确空态");
        var rewardSeen = false;
        var emptySeen = false;
        var evidenceRaw = [];

        for (var ci = 1; ci <= 2; ci++) {
            this._check();
            if (this._rewardVisible()) this._closeReward();
            var claim = this._claim();
            if (!claim) {
                if (ci === 1) throw new Error("未识别到「全部领取」按钮，领取结果未知");
                sgs.log.w("第 2 轮未检测到全部领取按钮，停止重试");
                break;
            }
            this._check();
            sgs.vision.clickRect(claim);
            sgs.log.i("点击「全部领取」（第 " + ci + " 轮）");

            var evidence = this._waitClaimEvidence();
            rewardSeen = rewardSeen || evidence.reward;
            emptySeen = emptySeen || evidence.empty;
            evidenceRaw = evidenceRaw.concat(evidence.raw);

            if (evidence.reward) this._closeReward();
            // 明确空态无需再点一次；无证据时允许第二轮捕捉延迟/多段奖励。
            if (evidence.empty) break;
            if (ci < 2) sleep(600);
        }

        if (!rewardSeen && !emptySeen) this._saveClaimDiagnostic(evidenceRaw);

        progress("返回主城", "关闭邮件窗口并复检主城锚点");
        this._closePanel();

        if (rewardSeen) return { status: "success", message: "已识别领取奖励、关闭邮件并返回主城" };
        if (emptySeen) return { status: "skipped", message: "已识别无可领取邮件，关闭窗口并返回主城" };
        return { status: "unconfirmed", message: "已点击领取并返回主城，但未确认奖励或空状态" };
    }
};
