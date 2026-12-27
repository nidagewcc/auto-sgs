// tasks/mail.js —— 邮件全部领取（AutoX 版，流程与 EC 版一致）
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.mail = {
    id: "mail",
    name: "邮件全部领取",

    ENTRY: "daily_task/youjian.png",
    ENTRY_REGION: [60, 150, 520, 400],
    CLAIM: "daily_task/quanbulingqu.png",
    CLAIM_REGION: [400, 900, 1000, 1200],
    CLOSE: "daily_task/close.png",
    CLOSE_REGION: [2200, 80, 2500, 360],
    REWARD: "daily_task/reward_popup.png",
    REWARD_REGION: [900, 80, 1900, 330],
    REWARD_WIDE_REGION: [500, 70, 2250, 420],
    CLAIMED: "daily_task/mail-claimed-check.png",
    CLAIMED_REGION: [1050, 760, 1820, 1150],
    CLAIMED_THRESHOLD: 0.85,
    // 两块区域的下沿避开底部状态条，防止其文字混入邮件 OCR。
    EMPTY_REGIONS: [[120, 260, 2200, 1150], [120, 700, 1060, 1150]],
    EMPTY_PATTERNS: [/暂无邮件/, /没有可领取的附件/, /暂无可领取的附件/, /没有可领取的邮件/, /暂无可领取的邮件/, /无可领取/, /没有邮件啦~?/],
    EVIDENCE_WAIT_MS: 5000,
    EVIDENCE_POLL_MS: 500,
    DISMISS: [1386, 1180],

    _readEvidence: function (img) {
        var v = sgs.vision, raw = [];
        if (!img) return { reward: false, claimed: false, empty: false, raw: raw };
        var reward = !!v.find(this.REWARD, 0.8, this.REWARD_REGION, img)
            || !!v.find(this.REWARD, 0.8, this.REWARD_WIDE_REGION, img)
            || v.hasText("恭喜获得", this.REWARD_REGION, img)
            || v.hasText("恭喜获得", this.REWARD_WIDE_REGION, img);
        var claimed = !!v.find(this.CLAIMED, this.CLAIMED_THRESHOLD, this.CLAIMED_REGION, img);
        var empty = false;
        for (var i = 0; i < this.EMPTY_REGIONS.length && !empty; i++) {
            var text = v.ocrRect(this.EMPTY_REGIONS[i], img).replace(/\s+/g, "");
            raw.push(text);
            for (var j = 0; j < this.EMPTY_PATTERNS.length; j++) {
                if (this.EMPTY_PATTERNS[j].test(text)) { empty = true; break; }
            }
        }
        return { reward: reward, claimed: claimed, empty: empty, raw: raw };
    },

    _waitClaimEvidence: function () {
        var v = sgs.vision, deadline = new Date().getTime() + this.EVIDENCE_WAIT_MS;
        var result = { reward: false, claimed: false, empty: false, raw: [] };
        while (new Date().getTime() < deadline) {
            var img = v.frame(true);
            var current = this._readEvidence(img);
            result.raw = result.raw.concat(current.raw);
            if (current.reward) result.reward = true;
            if (current.claimed) result.claimed = true;
            if (current.empty) result.empty = true;
            if (result.reward || result.claimed || result.empty) return result;
            sleep(this.EVIDENCE_POLL_MS);
        }
        return result;
    },

    _saveClaimDiagnostic: function (raw) {
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), "mail_claim_unconfirmed");
            sgs.log.w("[mail] 领取证据不足，调试图保存失败 " + p + " OCR=" + JSON.stringify(raw));
        } catch (e) { sgs.log.w("[mail] 领取证据不足，调试图保存失败 " + e); }
    },

    canStartFromCurrent: function () {
        try {
            var v = sgs.vision;
            var img = v.frame(true);
            if (img && img.getWidth && img.getWidth() === 960 && img.getHeight && img.getHeight() === 540
                && sgs.tasks.mailEmu && typeof sgs.tasks.mailEmu.canStartFromCurrent === "function") {
                return !!sgs.tasks.mailEmu.canStartFromCurrent(img);
            }
        } catch (e) {
            sgs.log.w("邮件当前页面接续检查失败，回退主城预检：" + e);
        }
        return false;
    },

    run: function (options) {
        var v = sgs.vision;
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        check();
        // 模拟器帧是 960×540，不能套用真机 2772×1280 的 ROI/坐标。
        var probe = v.frame(true);
        if (probe && probe.getWidth && probe.getWidth() === 960 && probe.getHeight && probe.getHeight() === 540) {
            if (!sgs.tasks.mailEmu) throw new Error("缺少邮件模拟器实现 mail-emu.js");
            return sgs.tasks.mailEmu.run(options);
        }
        progress("打开邮件", "寻找邮件入口并确认弹窗");

        // 1) 打开邮件弹窗
        var opened = false;
        for (var i = 1; i <= 3; i++) {
            if (v.tapImage(this.ENTRY, 0.8, this.ENTRY_REGION)) {
                sgs.log.i("点击邮件入口（第 " + i + " 轮）");
                if (v.waitImage(this.CLOSE, sgs.TIMEOUT.page, this.CLOSE_REGION, 0.8)) {
                    opened = true;
                    break;
                }
            }
            sleep(600);
        }
        if (!opened) throw new Error("未找到邮件入口或弹窗未打开");
        sgs.log.i("邮件弹窗已打开");

        // 2) 全部领取。有附件会弹「恭喜获得」浮层，点屏幕下方空白即关；
        //    无可领邮件时按钮不消失、点了没反应，所以不拿按钮消失当判据。
        //    但第一轮必须真的识别到按钮：识别不到说明模板失配或弹窗没开成，
        //    继续静默走完会给出一个假的「已领取」结论，宁可直接报错。
        progress("领取邮件", "点击全部领取，核对奖励或无可领取状态");
        var rewardSeen = false, claimedSeen = false, emptySeen = false, evidenceRaw = [];
        for (var ci = 1; ci <= 2; ci++) {
            check();
            v.frame(true);
            if (!v.tapImage(this.CLAIM, 0.8, this.CLAIM_REGION)) {
                if (ci === 1) throw new Error("未识别到「全部领取」按钮，领取结果未知");
                sgs.log.w("第 2 轮未检测到全部领取按钮，停止重试");
                break;
            }
            sgs.log.i("点击「全部领取」（第 " + ci + " 轮）");
            var evidence = this._waitClaimEvidence();
            rewardSeen = rewardSeen || evidence.reward;
            claimedSeen = claimedSeen || evidence.claimed;
            emptySeen = emptySeen || evidence.empty;
            evidenceRaw = evidenceRaw.concat(evidence.raw);
            v.clickPointAt(this.DISMISS[0], this.DISMISS[1]);
            sleep(600);
        }
        if (!rewardSeen && !claimedSeen && !emptySeen) this._saveClaimDiagnostic(evidenceRaw);

        progress("返回主城", "关闭邮件窗口并复检主城");
        // 3) 关闭弹窗，确认回主城
        var cp = v.find(this.CLOSE, 0.8, this.CLOSE_REGION, v.frame(true));
        sgs.log.i("关闭按钮命中 " + (cp ? (cp.x + "," + cp.y) : "无"));
        var closed = false;
        for (var j = 1; j <= 3; j++) {
            if (v.tapImage(this.CLOSE, 0.8, this.CLOSE_REGION)) {
                sleep(900);
                // 判定弹窗是否真关掉，看「全部领取」按钮还在不在。
                // 不能用"close 图标找不到"当依据——模板匹不上时 hasImage 恒 false，
                // 会被当成已关闭，一步没点就误报成功（踩过一次）
                if (!v.hasImage(this.CLAIM, this.CLAIM_REGION, 0.8)) {
                    closed = true;
                    break;
                }
            }
            sleep(600);
        }
        if (!closed) throw new Error("邮件弹窗未能关闭");
        sgs.log.i("邮件弹窗已关闭");

        var home = v.waitImage(sgs.ANCHOR.image, sgs.TIMEOUT.ui, sgs.ANCHOR.region, 0.72);
        if (!home) throw new Error("关闭弹窗后未确认回到主城");
        sgs.log.i("邮件任务完成");
        if (claimedSeen) return { status: "success", message: "已识别附件绿勾并返回主城" };
        if (rewardSeen) return { status: "success", message: "已识别领取奖励并返回主城" };
        if (emptySeen) return { status: "skipped", message: "已识别无可领取邮件，返回主城" };
        return { status: "unconfirmed", message: "已点击领取并返回主城，未确认奖励或空状态" };
    }
};
