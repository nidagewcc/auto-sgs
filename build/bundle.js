// ===== bundle 引导：eval 环境自动落地为文件并重启 =====
var __SELF = "/storage/emulated/0/脚本/auto-sgs/_main.js";
var __SRC = String(engines.myEngine().getSource());

if (__SRC.indexOf("_main.js") < 0) {
    // 第一遍（由 bootstrap eval 进来）：把完整代码写进手机文件，然后交给新引擎，自己自然结束
    // AutoJs6 直接打开本文件运行时不会走这里，只有 eval 自举才需要
    try {
        var __pc = "http://192.168.2.250:8099";
        try {
            var __pf = "/sdcard/Download/autosgs-logs/pc.txt";
            if (files.exists(__pf)) {
                var __pt = String(files.read(__pf)).trim();
                if (__pt) {
                    if (__pt.indexOf("http") !== 0) __pt = "http://" + __pt;
                    if (__pt.indexOf(":", 8) < 0) __pt = __pt + ":8099";
                    __pc = __pt;
                }
            }
        } catch (__pe) { }
        var __r = http.get(__pc + "/src/main.js?t=" + new Date().getTime(), { timeout: 20000 });
        var __code = __r.body.string();
        files.createWithDirs(__SELF);
        files.write(__SELF, __code);
        toast("已落地到手机，正在启动");
        sleep(400);
        engines.execScriptFile(__SELF);
    } catch (__e) {
        toast("落地失败 " + __e);
        log("落地失败 " + __e);
    }
} else {

// ===== 日志与回传 =====
sgs = (typeof sgs === "undefined") ? {} : sgs;
var LOGS = [];
var LOG_MEM_MAX = 2000;
var pushedIdx = 0;
var LOG_FILE = "/sdcard/Download/autosgs-logs/run.log";

// 手机本地日志：不依赖电脑端服务，adb pull 就能看
var LOG_MAX = 1024 * 1024;
function appendFile(s) {
    try {
        files.ensureDir("/sdcard/Download/autosgs-logs/");
        // 只留最近 1MB。日志涨到几十 MB 后 append 会明显变慢，adb tail/pull 也从毫秒变秒级，
        // 轮转保留一份 .1 便于回看上一轮，剩下的直接丢
        try {
            if (files.exists(LOG_FILE)) {
                var __sz = 0;
                try { __sz = files.size(LOG_FILE); } catch (e1) { __sz = 0; }
                if (__sz > LOG_MAX) {
                    try { files.copy(LOG_FILE, LOG_FILE + ".1"); } catch (e2) { }
                    files.write(LOG_FILE, "");
                }
            }
        } catch (e3) { }
        files.append(LOG_FILE, s + "\n");
    } catch (e) { }
}

function bufferLog(s) {
    // 在线且头部仍未推送时，先回传再腾位置；pushLog 在 HTTP 前推进索引，失败告警不会递归推送。
    if (LOGS.length >= LOG_MEM_MAX && pushedIdx === 0 && sgs.PC && pushFail < 3) sgs.pushLog();
    LOGS.push(s);
    var dropped = LOGS.length - LOG_MEM_MAX;
    if (dropped > 0) {
        LOGS.splice(0, dropped);
        pushedIdx = Math.max(0, pushedIdx - dropped);
    }
}

sgs.log = {
    i: function (m) { var s = "[I] " + m; bufferLog(s); log(s); appendFile(s); },
    w: function (m) { var s = "[W] " + m; bufferLog(s); log(s); appendFile(s); },
    e: function (m) { var s = "[E] " + m; bufferLog(s); log(s); appendFile(s); }
};

// 电脑端服务不可达时自动停用，避免每次都刷异常
var pushFail = 0;

sgs.pushLog = function () {
    // sgs.PC 为空 = 没配电脑端，整套 HTTP 回传不启用，日志只落本地
    if (!sgs.PC) { pushedIdx = LOGS.length; return; }
    if (pushFail >= 3 || pushedIdx >= LOGS.length) return;
    var chunk = LOGS.slice(pushedIdx).join("\n");
    pushedIdx = LOGS.length;
    try {
        http.post(sgs.PC + "/log", chunk, { timeout: 15000 });
        pushFail = 0;
    } catch (e) {
        pushFail++;
        if (pushFail === 1) sgs.log.w("电脑端日志服务不可达，改为只写本地文件");
    }
};

sgs.pushShot = function () {
    sgs.lastShotError = "";
    if (!sgs.PC) { sgs.lastShotError = "未配置电脑端地址，截图没有回传"; return false; }
    if (pushFail >= 3) { sgs.lastShotError = "电脑端连续连接失败，截图没有回传"; return false; }
    try {
        var im = sgs.vision ? sgs.vision.frame(true) : null;
        if (!im) { sgs.lastShotError = "未取得截图"; return false; }
        var b64 = images.toBase64(im, "jpg", 55);
        var response = http.post(sgs.PC + "/shot", b64, { timeout: 180000 });
        if (response && response.statusCode >= 200 && response.statusCode < 300) return true;
        pushFail++;
        sgs.lastShotError = "截图服务返回 HTTP " + (response ? response.statusCode : "未知");
    } catch (e) {
        pushFail++;
        sgs.lastShotError = "截图回传失败：" + e;
        if (pushFail === 1) sgs.log.w("截图回传不可用（电脑端服务不可达）");
    }
    return false;
};


// ===== src/config.js =====

// config.js —— 常量与 ROI（坐标与 EC 版一致，横屏 2772x1280）
sgs = (typeof sgs === "undefined") ? {} : sgs;

// 电脑端服务地址：只有手机上明确写了 pc.txt 才启用。
// 空字符串 = 整套 HTTP 回传/远程指令关闭，只写本地 run.log。
// （AutoX 时代靠电脑 8099 收日志发指令，现在用 adb + autotask.txt 就够，不必强制开机）
sgs.PC = (function () {
    try {
        var f = "/sdcard/Download/autosgs-logs/pc.txt";
        if (!files.exists(f)) return "";
        var t = String(files.read(f)).trim();
        if (!t) return "";
        if (t.indexOf("http") !== 0) t = "http://" + t;
        if (t.indexOf(":", 8) < 0) t = t + ":8099";
        return t;
    } catch (e) { return ""; }
})();
sgs.SCREEN = { width: 2772, height: 1280 };

// ROI 统一用 [左, 上, 右, 下]
sgs.ROI = {
    playerInfo: {
        nickname: [235, 10, 480, 75],
        level: [1045, 488, 1305, 600],
        combat_power: [320, 120, 500, 192],
        physical: [1430, 0, 1780, 75],
        energy: [1780, 0, 2100, 75],
        sycee: [2210, 0, 2430, 75],
        jade: [2530, 0, 2772, 75]
    }
};

sgs.ANCHOR = { image: "common/anchor-zhengzhan.png", region: [2400, 980, 2772, 1280] };

// 主城兜底判定：暗色遮罩下模板匹配会掉分，改看底部菜单文字
sgs.HOME_TEXT = { text: "征战", region: [2560, 1150, 2772, 1250] };

// 异常页 / 登录流程的 ROI 与点击点（2772x1280）
sgs.PAGES = {
    relogin: { text: "重新登录", region: [1050, 800, 1900, 930], point: [1437, 862] },
    notice: { text: "孤知道了", region: [1000, 990, 1900, 1120], point: [1432, 1051] },
    login: { text: "进入游戏", region: [1000, 890, 1900, 1120], point: [1324, 1043] },
    // 登录页专属判据：页面底部协议行，主城没有。用来把登录页从「主城」里排除出去
    loginAgree: { text: "我已阅读并同意", region: [800, 890, 1500, 1000], point: [952, 947] },
    adDismiss: { point: [1964, 97] },
    offline: { text: "网络", region: [1000, 700, 1900, 830] }
};
sgs.THRESHOLD = { image: 0.8, weak: 0.7 };
sgs.TIMEOUT = { ui: 3000, page: 8000, task: 300000 };
sgs.LOG_DIR = "/sdcard/Download/autosgs-logs/";


// ===== src/lifecycle.js =====

// 引擎清理仅限本项目同一个入口文件，不停止其他 AutoJs6 脚本。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.lifecycle = {
    MAIN: "/storage/emulated/0/脚本/auto-sgs/_main.js",
    _engine: function (value) {
        try { value.getId(); return value; } catch (e) { return value.getEngine(); }
    },
    _isProject: function (engine) {
        try {
            var source = String(engine.getSource());
            if (source.charAt(0) !== "/") return false;
            return String(new java.io.File(source).getCanonicalPath()) === this.MAIN;
        } catch (e) { return false; }
    },
    stopOtherEngines: function () {
        var mine = this._engine(engines.myEngine());
        var all = engines.all(), killed = 0;
        for (var i = 0; i < all.length; i++) {
            try {
                var engine = this._engine(all[i]);
                if (engine.getId() === mine.getId() || !this._isProject(engine)) continue;
                engine.forceStop();
                killed++;
            } catch (e) { sgs.log.w("停止本项目旧引擎失败 " + e); }
        }
        return killed;
    }
};


// ===== src/debugshots.js =====

// 调试截图专用存储：隐藏于相册，只轮转自己生成的截图，不扫描其他目录。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.debugShots = {
    ROOT: "/sdcard/Download/autosgs-logs/",
    DIR: "/sdcard/Download/autosgs-logs/screenshots/",
    KEEP: 20,
    _seq: 0,
    _lock: threads.lock(),
    _ready: false,

    // 只允许已知的物理存储位置，遇到目录或文件符号链接时拒绝写入/删除。
    _checkDir: function () {
        var dir = new java.io.File(this.DIR);
        if (String(dir.getCanonicalPath()) !== "/storage/emulated/0/Download/autosgs-logs/screenshots") {
            throw new Error("调试截图目录不在预期位置");
        }
    },

    init: function () {
        this._checkDir();
        files.ensureDir(this.DIR);
        // 不覆盖已有 .nomedia。根目录隐藏历史图片，子目录隐藏后续截图。
        var markers = [this.ROOT + ".nomedia", this.DIR + ".nomedia"];
        for (var i = 0; i < markers.length; i++) {
            var expected = markers[i].replace("/sdcard/", "/storage/emulated/0/");
            if (String(new java.io.File(markers[i]).getCanonicalPath()) !== expected) throw new Error("相册隐藏标记路径异常");
            if (!files.exists(markers[i])) files.write(markers[i], "");
        }
        this._ready = true;
    },

    _ownedPath: function (name) {
        if (!/^dbg_\d{13}_\d+_[A-Za-z0-9_-]{1,40}\.png$/.test(name)) return null;
        var p = this.DIR + name;
        var f = new java.io.File(p);
        if (!f.isFile()) return null;
        if (String(f.getCanonicalPath()) !== "/storage/emulated/0/Download/autosgs-logs/screenshots/" + name) return null;
        return p;
    },

    _prune: function () {
        this._checkDir();
        var self = this;
        var names = files.listDir(this.DIR, function (name) { return !!self._ownedPath(String(name)); }) || [];
        // 名字中的时间戳固定 13 位；同毫秒时用序号排序。不递归，不处理未知命名。
        names.sort(function (a, b) {
            var aa = String(a).split("_"), bb = String(b).split("_");
            return Number(bb[1]) - Number(aa[1]) || Number(bb[2]) - Number(aa[2]);
        });
        for (var i = this.KEEP; i < names.length; i++) {
            var p = this._ownedPath(String(names[i]));
            if (p && !files.remove(p)) sgs.log.w("清理旧调试截图失败 " + names[i]);
        }
    },

    save: function (img, tag) {
        if (!img) return null;
        this._lock.lock();
        try {
            if (!this._ready) this.init();
            this._checkDir();
            tag = String(tag || "shot").replace(/[^A-Za-z0-9_-]/g, "_").substring(0, 40) || "shot";
            var p;
            do {
                this._seq++;
                p = this.DIR + "dbg_" + new Date().getTime() + "_" + this._seq + "_" + tag + ".png";
            } while (files.exists(p));
            if (String(new java.io.File(p).getCanonicalPath()) !== p.replace("/sdcard/", "/storage/emulated/0/")) throw new Error("截图文件路径异常");
            images.save(img, p);
            this._prune();
            return p;
        } catch (e) {
            sgs.log.w("保存调试截图失败 " + e);
            return null;
        } finally {
            this._lock.unlock();
        }
    }
};


// ===== src/vision.js =====

// vision.js —— AutoX 版识别/操作封装
// EC 的 roi 是 [左,上,右,下]；AutoX 的 region 是 [x,y,宽,高]，这里做统一转换
sgs = (typeof sgs === "undefined") ? {} : sgs;

sgs.vision = {
    _img: null,
    _capOk: false,
    _band: null,
    _scale: null,

    /** 最多申请3次截图权限；强制横屏，否则游戏横屏时会拿到竖屏画布 */
    init: function () {
        if (this._capOk) return true;
        try {
            var land = false;
            if (this._landForce) {
                land = true; // 强制横屏画布（游戏横屏时用）
            } else {
                try {
                    var ori = context.getResources().getConfiguration().orientation;
                    land = (ori == android.content.res.Configuration.ORIENTATION_LANDSCAPE);
                } catch (eo) { land = (device.width > device.height); }
            }
            for (var attempt = 1; attempt <= 3; attempt++) {
                this._capOk = this._autoGrant(land);
                log("[vision] 申请截图 land=" + land + " 第" + attempt + "次 结果=" + this._capOk);
                if (this._capOk) { sleep(500); return true; }
                if (attempt === 1) {
                    var hint = "截图权限未授予，请把 AutoJs6 切到前台";
                    toast(hint);
                    sgs.log.w("[vision] " + hint);
                }
                if (attempt < 3) sleep(800);
            }
            sgs.log.e("[vision] 截图权限申请3次均失败");
            return false;
        } catch (e) {
            log("[vision] 截图权限异常 " + e);
            return false;
        }
    },
    /**
     * 申请截图权限，同时用无障碍把系统授权弹框点掉。
     * MediaProjection 授权框每次都会弹，坐标会随横竖屏变化，
     * 用 text("共享屏幕") 定位比死坐标可靠。
     */
    _autoGrant: function (land) {
        var th = threads.start(function () {
            try {
                for (var i = 0; i < 60; i++) {
                    sleep(300);
                    var b = null;
                    try { b = text("共享屏幕").packageName("com.android.systemui").findOnce(); } catch (e0) { b = null; }
                    if (!b) { try { b = textContains("共享屏幕").packageName("com.android.systemui").findOnce(); } catch (e1) { b = null; } }
                    if (b) {
                        var done = false;
                        try { done = b.click(); } catch (e2) { done = false; }
                        if (!done) {
                            var bb = b.bounds();
                            done = click(bb.centerX(), bb.centerY());
                        }
                        sgs.log.i("[vision] 自动点掉截图授权框 " + (done ? "成功" : "失败"));
                        return;
                    }
                }
                sgs.log.w("[vision] 18s 内没等到授权框（可能此前已授权）");
            } catch (e3) { sgs.log.w("[vision] 自动授权异常 " + e3); }
        });
        var ok = false;
        try { ok = requestScreenCapture(land); } catch (e4) { sgs.log.e("[vision] requestScreenCapture 异常 " + e4); }
        try { th.interrupt(); } catch (e5) { }
        sleep(600);
        return ok;
    },

    /** 是否在主城：先排除登录页，再判横屏 + 锚点或底部菜单文字 */
    isHome: function (img) {
        img = img || this.frame();
        if (!img) return false;
        if (img.getWidth() <= img.getHeight()) return false;
        // 登录页和主城共用同一张背景图，下面 0.55 的全屏兜底会把它认成主城，
        // 结果「看着在主城」却一个字都 OCR 不到。先按登录页专属文字排掉。
        if (this.hasText("我已阅读并同意", sgs.PAGES.loginAgree.region, img)) return false;
        if (this.hasText(sgs.PAGES.login.text, sgs.PAGES.login.region, img)) return false;
        if (this.find(sgs.ANCHOR.image, sgs.ANCHOR.threshold || 0.7, sgs.ANCHOR.region, img)) return true;
        // 全屏兜底，阈值放低（面板打开时游戏压了一层暗色遮罩）
        if (this.find(sgs.ANCHOR.image, 0.55, null, img)) return true;
        // 再兜一层：读底部菜单文字
        return this.hasText(sgs.HOME_TEXT.text, sgs.HOME_TEXT.region, img);
    },

    /** 取一帧（内部缓存，同帧复用） */
    frame: function (force) {
        if (!force && this._img) return this._img;
        if (!this._capOk && !this.init()) return null;
        try {
            var capture = function () { return captureScreen(); };
            var raw = sgs.statusUI && typeof sgs.statusUI.captureWithoutBadge === "function"
                ? sgs.statusUI.captureWithoutBadge(capture) : capture();
            // AutoJs6 的 Image 背后是复用池，下一次 captureScreen 会让旧对象失效
            // （报 "图像资源已被回收"），所以拿到就立刻 clone 一份脱离池子
            try { if (raw) raw = raw.clone(); } catch (ec) { }
            var next = this._normalize(raw);
            // 换帧不能立刻回收上一帧：playerinfo 一次连取 3 帧做投票，调用方手里还攥着旧帧，
            // 立即 recycle 会让第 738 行 getWidth() 报「图像资源已被回收」（真机实测踩到）。
            // 改成延迟回收：只留最近 KEEP 帧，超出的才真正释放，泄漏有界（KEEP 帧 = 约 42MB）
            var old = this._img;
            this._img = next;
            if (old && old !== next) this._retire(old);
            return this._img;
        } catch (e) {
            log("[vision] 截图失败 " + e);
            return null;
        }
    },

    /**
     * 本机 MediaProjection 固定按物理竖屏 1280x2772 建画布（requestScreenCapture 的方向参数无效），
     * 横屏游戏画面被等比缩小、垂直居中放在中间一条，上下全黑。
     * 这里把内容带裁出来并还原成 2772x1280，后续所有 ROI / 坐标都按游戏坐标走。
     */
    _normalize: function (img) {
        if (!img) return img;
        var w = img.getWidth(), h = img.getHeight();
        if (w > h) return img; // 已经是横屏画布
        try {
            if (!this._band) {
                var cx = Math.floor(w / 2);
                var top = -1, bot = -1, y, c, sum;
                for (y = 0; y < h; y++) {
                    c = images.pixel(img, cx, y);
                    sum = ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
                    if (sum > 45) { top = y; break; }
                }
                for (y = h - 1; y >= 0; y--) {
                    c = images.pixel(img, cx, y);
                    sum = ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
                    if (sum > 45) { bot = y; break; }
                }
                if (top < 0 || bot - top < 200) {
                    sgs.log.e("[vision] 未找到内容带 top=" + top + " bot=" + bot);
                    return img;
                }
                // 上下都没黑边 = 根本没有 letterbox（竖屏 app 铺满整屏），
                // 这种情况下拉伸只会把画面搞变形，直接返回原图
                if (top <= 2 && bot >= h - 3) {
                    sgs.log.i("[vision] 无黑边，不做归一化，原样返回 " + w + "x" + h);
                    return img;
                }
                var bh = bot - top + 1;
                var bw = Math.round(bh * 2772 / 1280);
                if (bw > w) bw = w;
                this._band = { x: Math.round((w - bw) / 2), y: top, w: bw, h: bh };
                sgs.log.i("[vision] letterbox 内容带 " + JSON.stringify(this._band) + " 画布 " + w + "x" + h);
            }
            var b = this._band;
            var clip = images.clip(img, b.x, b.y, b.w, b.h);
            var rs = null;
            try {
                // AutoJs6: images.resize(img, size[, interpolation])，size 必须传数组
                rs = images.resize(clip, [2772, 1280], "LINEAR");
                // 只有 resize 真产出了新对象才能回收中间图；原地缩放时 rs 就是 clip 本身
                if (rs !== clip) { try { clip.recycle(); } catch (r1) { } }
            } catch (er1) {
                try {
                    rs = images.scale(clip, 2772 / b.w, 1280 / b.h, "LINEAR");
                    if (rs !== clip) { try { clip.recycle(); } catch (r2) { } }
                } catch (er2) {
                    sgs.log.e("[vision] resize/scale 都不可用，改走坐标映射：" + er2);
                    this._scale = { x: b.w / 2772, y: b.h / 1280 };
                    rs = clip;
                }
            }
            this._normOnce = (this._normOnce || 0) + 1;
            if (this._normOnce <= 2) {
                sgs.log.i("[vision] 归一化输出 " + rs.getWidth() + "x" + rs.getHeight()
                    + (this._scale ? " (映射模式)" : " (还原模式)"));
            }
            if (!this._dbgSaved) {
                this._dbgSaved = true;
                sgs.debugShots.save(img, "raw");
                sgs.debugShots.save(rs, "norm");
            }
            return rs;
        } catch (e) {
            sgs.log.e("[vision] normalize 异常 " + e);
            return img;
        }
    },

    /**
     * 退役帧暂存。最近 KEEP 帧一律不回收，超出的才真回收。
     * 每帧 2772x1280 约 14MB，不回收跑几十帧就把 native 堆吃穿；回收太早又会踩到调用方的旧帧。
     */
    _retire: function (img) {
        try {
            if (!this._kept) this._kept = [];
            this._kept.push(img);
            while (this._kept.length > 3) {
                var o = this._kept.shift();
                if (o && o !== this._img) { try { o.recycle(); } catch (e) { } }
            }
        } catch (e) { }
    },

    reset: function () {
        var arr = [this._img].concat(this._kept || []);
        for (var i = 0; i < arr.length; i++) {
            if (arr[i]) { try { arr[i].recycle(); } catch (e) { } }
        }
        this._img = null; this._kept = []; this._band = null; this._scale = null;
    },

    /** [左,上,右,下] -> [x,y,w,h] */
    _toRegion: function (rect) {
        return [rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]];
    },

    /** 游戏坐标(2772x1280) -> 当前画布坐标（仅在缩放模式需要） */
    _mapRect: function (rect) {
        if (!rect || !this._scale) return rect;
        var s = this._scale;
        return [
            Math.round(rect[0] * s.x), Math.round(rect[1] * s.y),
            Math.round(rect[2] * s.x), Math.round(rect[3] * s.y)
        ];
    },

    /**
     * OCR 引擎自适应
     * - AutoX: gmlkit.ocr(img, "zh") -> { text }
     * - AutoJs6: ocr(img) -> string[]（文本数组），需要 join
     */
    _ocr: function (img) {
        try {
            if (typeof gmlkit !== "undefined" && gmlkit && gmlkit.ocr) {
                if (this._ocrEng === undefined) sgs.log.i("[vision] OCR 引擎 gmlkit");
                this._ocrEng = "gmlkit";
                var r1 = gmlkit.ocr(img, "zh");
                return r1 && r1.text ? String(r1.text) : "";
            }
        } catch (e1) { sgs.log.e("[vision] gmlkit.ocr 失败 " + e1); }

        try {
            if (typeof ocr !== "undefined") {
                if (this._ocrEng === undefined) sgs.log.i("[vision] OCR 引擎 ocr (AutoJs6)");
                this._ocrEng = "ocr";
                var r2 = ocr(img);
                if (r2 && r2.length !== undefined && typeof r2 !== "string") {
                    // 文本数组：按行拼回去
                    var arr = [];
                    for (var i = 0; i < r2.length; i++) arr.push(String(r2[i]));
                    return arr.join("\n");
                }
                if (typeof r2 === "string") return r2;
                if (r2 && r2.text) return String(r2.text);
                return "";
            }
        } catch (e2) { sgs.log.e("[vision] ocr() 失败 " + e2); }
        return "";
    },

    /** 按 ROI 裁图做 OCR，返回去掉空白的文本 */
    ocrRect: function (rect, img) {
        img = img || this.frame();
        if (!img) return "";
        try {
            rect = this._mapRect(rect);
            var w = rect[2] - rect[0];
            var h = rect[3] - rect[1];
            if (w <= 0 || h <= 0) return "";
            var clip = images.clip(img, rect[0], rect[1], w, h);
            return String(this._ocr(clip)).replace(/\s+/g, " ").trim();
        } catch (e) {
            log("[vision] ocrRect 异常 " + rect + " : " + e);
            return "";
        }
    },

    /** 全屏 OCR，返回整段文本 */
    ocrFull: function (img) {
        img = img || this.frame();
        if (!img) return "";
        try {
            return String(this._ocr(img));
        } catch (e) {
            log("[vision] ocrFull 异常 " + e);
            return "";
        }
    },

    /** 读模板（脚本目录下 res/img/...） */
    loadTpl: function (name) {
        try {
            // 模板缓存：原来每次 find 都 images.read 一遍，同一个小乔头像在轮询里
            // 会被读上百次，既慢又攒下一堆没人回收的 Image
            if (!this._tpls) this._tpls = {};
            var c = this._tpls[name];
            if (c) return c;
            var p = files.cwd() + "/res/img/" + name;
            var t = images.read(p);
            if (!t) { log("[vision] 模板不存在 " + p); return null; }
            this._tpls[name] = t;
            return t;
        } catch (e) {
            log("[vision] 模板读取异常 " + name + " : " + e);
            return null;
        }
    },

    /**
     * 找图：rect 为 [左,上,右,下] 或 null（全屏）
     * 平台自适应：原生 region 参数可用时直接用（AutoJs6），
     * 不可用时降级为 clip 裁 ROI + 坐标补偏移（AutoX 会报 Path bounds must not be negative）
     */
    find: function (name, threshold, rect, img) {
        img = img || this.frame();
        if (!img) return null;
        var tpl = this.loadTpl(name);
        if (!tpl) return null;
        rect = this._mapRect(rect);
        var th = threshold || sgs.THRESHOLD.image;

        // AutoJs6 要求 region 严格落在图像内部（贴边会被判 "not within the image"），收 1px
        if (rect) {
            var iw = img.getWidth(), ih = img.getHeight();
            rect = [
                Math.max(0, Math.min(rect[0], iw - 2)),
                Math.max(0, Math.min(rect[1], ih - 2)),
                Math.max(1, Math.min(rect[2], iw - 1)),
                Math.max(1, Math.min(rect[3], ih - 1))
            ];
            if (rect[2] - rect[0] < 2 || rect[3] - rect[1] < 2) return null;
        }

        // 原生 region 一律不用：AutoJs6 把数组按 [x,y,w,h] 解释且禁止贴边，
        // 校验文案和实际语义对不上，试探成本太高。统一走 clip 裁 ROI，两平台都稳。
        if (rect && this._regionOk !== false) {
            try {
                var hit = images.findImage(img, tpl, {
                    threshold: th,
                    region: [rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]]
                });
                if (this._regionOk === undefined) {
                    this._regionOk = true;
                    sgs.log.i("[vision] 原生 region 可用");
                }
                // 返回模板中心，不是左上角。点左上角会让每个点击都偏半个模板，
                // 落在按钮外面还查不出来（mail 的「全部领取」就是这么一直点空的）
                if (hit) {
                    return {
                        x: hit.x + Math.round(tpl.getWidth() / 2),
                        y: hit.y + Math.round(tpl.getHeight() / 2)
                    };
                }
                return null;
            } catch (er) {
                this._regionOk = false;
                sgs.log.i("[vision] 原生 region 不可用，降级 clip 模式：" + er);
            }
        }

        try {
            var ox = 0, oy = 0, target = img;
            if (rect) {
                var rw = rect[2] - rect[0], rh = rect[3] - rect[1];
                if (rw <= 0 || rh <= 0) return null;
                if (rw < tpl.getWidth() || rh < tpl.getHeight()) return null;
                target = images.clip(img, rect[0], rect[1], rw, rh);
                ox = rect[0]; oy = rect[1];
            }
            var r = images.findImage(target, tpl, { threshold: th });
            if (r) {
                r = {
                    x: r.x + ox + Math.round(tpl.getWidth() / 2),
                    y: r.y + oy + Math.round(tpl.getHeight() / 2)
                };
            }
            return r;
        } catch (e) {
            log("[vision] find 异常 " + name + " : " + e
                + " | img=" + (img && img.getWidth ? img.getWidth() + "x" + img.getHeight() : "?")
                + " | rect=" + JSON.stringify(rect) + " | stack=" + (e && e.stack ? e.stack : "-"));
            return null;
        }
    },

    /**
     * 返回同一 ROI 内的多个模板候选（中心坐标 + similarity），按分数降序。
     * 供需要区分“唯一目标”和“多个相似圆钮”的任务使用；接口不可用时返回 null，
     * 调用方必须按未识别处理，不能退回无歧义假设的点击。
     */
    matchCandidates: function (name, threshold, rect, img, limit) {
        img = img || this.frame();
        if (!img || typeof images.matchTemplate !== "function") return null;
        var tpl = this.loadTpl(name);
        if (!tpl) return null;
        rect = this._mapRect(rect);
        var th = threshold || sgs.THRESHOLD.image;
        var ox = 0, oy = 0, target = img;
        if (rect) {
            var iw = img.getWidth(), ih = img.getHeight();
            rect = [
                Math.max(0, Math.min(rect[0], iw - 2)),
                Math.max(0, Math.min(rect[1], ih - 2)),
                Math.max(1, Math.min(rect[2], iw - 1)),
                Math.max(1, Math.min(rect[3], ih - 1))
            ];
            var rw = rect[2] - rect[0], rh = rect[3] - rect[1];
            if (rw < tpl.getWidth() || rh < tpl.getHeight()) return null;
            try {
                target = images.clip(img, rect[0], rect[1], rw, rh);
                ox = rect[0]; oy = rect[1];
            } catch (eClip) {
                sgs.log.w("[vision] 多候选 ROI 裁剪失败 " + name + "：" + eClip);
                return null;
            }
        }
        try {
            var raw = images.matchTemplate(target, tpl, { threshold: th, max: limit || 50 });
            if (raw && raw.matches) raw = typeof raw.matches === "function" ? raw.matches() : raw.matches;
            var count = raw && typeof raw.length === "number" ? raw.length : -1;
            if (count < 0 && raw && typeof raw.size === "function") count = raw.size();
            if (count < 0) {
                sgs.log.w("[vision] 多候选返回结构无法识别 " + name + "：" + raw);
                return null;
            }
            var out = [];
            for (var i = 0; i < count; i++) {
                var m = raw.get && typeof raw.get === "function" ? raw.get(i) : raw[i];
                var score = m && m.similarity;
                if (typeof score === "function") score = score.call(m);
                var point = m && m.point;
                if (typeof point === "function") point = point.call(m);
                if (!point) point = m;
                var mx = point && point.x, my = point && point.y;
                if (typeof mx === "function") mx = mx.call(point);
                if (typeof my === "function") my = my.call(point);
                if (!m || !isFinite(score) || !isFinite(mx) || !isFinite(my)) {
                    sgs.log.w("[vision] 多候选字段无法识别 " + name + "：" + m);
                    return null;
                }
                score = Number(score);
                mx = Number(mx);
                my = Number(my);
                out.push({
                    x: mx + ox + Math.round(tpl.getWidth() / 2),
                    y: my + oy + Math.round(tpl.getHeight() / 2),
                    score: score
                });
            }
            out.sort(function (a, b) { return b.score - a.score; });
            return out;
        } catch (e) {
            sgs.log.w("[vision] 多候选匹配不可用 " + name + "：" + e);
            return null;
        }
    },

    /** 点击图片中心 */
    tapImage: function (name, threshold, rect) {
        var p = this.find(name, threshold, rect);
        if (!p) return false;
        click(p.x, p.y);
        return true;
    },

    tap: function (x, y, jitter) {
        jitter = jitter === undefined ? 4 : jitter;
        var dx = Math.round((Math.random() * 2 - 1) * jitter);
        var dy = Math.round((Math.random() * 2 - 1) * jitter);
        click(x + dx, y + dy);
    },

    /** OCR 判断区域内是否含关键词（忽略空白差异，每次都取新帧） */
    hasText: function (kw, rect, img) {
        var t = this.ocrRect(rect, img || this.frame(true)).replace(/\s+/g, "");
        return t.indexOf(String(kw).replace(/\s+/g, "")) >= 0;
    },

    /** 等到区域内出现关键词 */
    waitText: function (kw, rect, timeout) {
        timeout = timeout || sgs.TIMEOUT.page;
        var t0 = new Date().getTime();
        while (new Date().getTime() - t0 < timeout) {
            if (this.hasText(kw, rect)) return true;
            sleep(600);
        }
        return false;
    },

    /** 等到图片出现，返回匹配点或 null */
    waitImage: function (name, timeout, rect, threshold) {
        timeout = timeout || sgs.TIMEOUT.page;
        var t0 = new Date().getTime();
        while (new Date().getTime() - t0 < timeout) {
            var p = this.find(name, threshold, rect, this.frame(true));
            if (p) return p;
            sleep(600);
        }
        return null;
    },

    hasImage: function (name, rect, threshold) {
        return !!this.find(name, threshold, rect, this.frame(true));
    },

    /** 点击区域中心 */
    tapRect: function (rect, jitter) {
        if (!rect) return false;
        var cx = Math.round((rect[0] + rect[2]) / 2);
        var cy = Math.round((rect[1] + rect[3]) / 2);
        this.tap(cx, cy, jitter);
        return true;
    },

    clickPointAt: function (x, y, jitter) { this.tap(x, y, jitter); },

    clickRect: function (p) { if (p) this.tap(p.x, p.y); },

    sleep: function (ms) { sleep(ms); }
};


// ===== src/game.js =====

// game.js —— 游戏就绪检测与异常页自愈
sgs = (typeof sgs === "undefined") ? {} : sgs;

sgs.game = {
    PKG: "com.sanguosha.mjz.mi",

    /** 建画布（不切前台） */
    _initCap: function (land) {
        var v = sgs.vision;
        v._capOk = false;
        v.reset();
        v._landForce = !!land;
        return v.init();
    },

    /**
     * 确保在游戏主城。
     * 原则：不主动把游戏拉前台。切前台会触发游戏 loading，久了直接掉线。
     * 先看图（主城/公告/登录/掉线），认不出且前台不是游戏时才拉一次。
     */
    ensure: function (maxMs) {
        maxMs = maxMs || 120000;
        var v = sgs.vision;
        var g = sgs.game;

        v._capOk = false;
        v.reset();
        // 进程内「首次」申请决定画布方向，之后改参数无效。
        // AutoJs6 的 requestScreenCapture(true) 确实能给出 2772x1280，所以首次就强制横屏。
        v._landForce = true;
        if (!v.init()) throw new Error("截图权限失败");

        var t0 = new Date().getTime();
        var notLand = 0;
        var launched = 0;
        var blank = 0;

        while (new Date().getTime() - t0 < maxMs) {
            var im = v.frame(true);
            if (!im) { sleep(1500); continue; }

            if (im.getWidth() <= im.getHeight()) {
                notLand++;
                if (notLand >= 2) {
                    sgs.log.i("画布竖屏，强制横屏重建");
                    g._initCap(true);
                    notLand = 0;
                }
                sleep(1200);
                continue;
            }
            notLand = 0;

            if (v.isHome(im)) {
                // 刚被拉回前台时游戏还在同步 loading：画面看着像主城，
                // 但点击全被吞，这时候干活等于白点（邮件「全部领取」就栽在这）
                sgs.log.i("画面已是主城 " + Math.round((new Date().getTime() - t0) / 1000) + "s，等同步完成");
                sleep(4000);
                var imS = v.frame(true);
                if (imS && v.isHome(imS)) {
                    sgs.log.i("同步完成，可交互 " + Math.round((new Date().getTime() - t0) / 1000) + "s");
                    return true;
                }
                sgs.log.w("复检仍不稳定，继续等");
                sleep(1500);
                continue;
            }

            if (g._recover(im, v)) { sleep(2000); continue; }

            // 认不出任何已知页面：可能是黑屏/加载中，先等；超过 3 次才考虑拉起
            blank++;
            if (blank >= 3) {
                var cur = "";
                try { cur = currentPackage(); } catch (e) { cur = ""; }
                var inGame = (cur === g.PKG);
                sgs.log.i("第" + blank + "次认不出画面，前台=" + (cur || "未知"));
                // 前台为空说明拿不到判定（无障碍异常），按"不在游戏"处理；
                // 只要当前前台确实是游戏就别拉，避免打断加载导致 loading 循环掉线
                if (!inGame && launched < 2) {
                    launched++;
                    sgs.log.i("拉起游戏（第 " + launched + " 次）");
                    try { app.launchPackage(g.PKG); } catch (e1) { sgs.log.e("拉起失败 " + e1); }
                    sleep(12000);
                    blank = 0;
                }
            }
            sleep(1800);
        }
        sgs.log.e("超时未到主城");
        return false;
    },

    /** 处理掉线/公告/登录页；返回 true 表示点掉了一个页面 */
    _recover: function (im, v) {
        var P = sgs.PAGES;
        if (!P) return false;

        if (v.hasText(P.relogin.text, P.relogin.region, im)) {
            sgs.log.i("掉线弹窗，点重新登录");
            v.tap(P.relogin.point[0], P.relogin.point[1]);
            return true;
        }
        if (v.hasText(P.notice.text, P.notice.region, im)) {
            sgs.log.i("公告弹窗，点关闭");
            v.tap(P.notice.point[0], P.notice.point[1]);
            return true;
        }
        if (v.hasText(P.login.text, P.login.region, im)) {
            sgs.log.i("登录页，点进入游戏");
            v.tap(P.login.point[0], P.login.point[1]);
            return true;
        }
        return false;
    },

    /** 等待主城（沿用旧入口，内部走 ensure） */
    waitHome: function (maxMs) {
        return this.ensure(maxMs);
    }
};


// ===== src/tasks/playerinfo.js =====

// tasks/playerinfo.js —— 玩家信息读取（AutoX 移植版）
// 稳定性改造：一个字段连取多帧 OCR 后投票，解决 level 偶发读成 920/20、昵称「血→合」这类抖动
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.playerinfo = {
    id: "playerinfo",
    name: "玩家信息读取",

    // 主城可直接读到的 7 个字段
    FIELDS: [
        { key: "nickname", parser: "text" },
        { key: "level", parser: "level" },
        { key: "combat_power", parser: "power" },
        { key: "physical", parser: "fraction" },
        { key: "energy", parser: "fraction" },
        // 元宝/玉石超过百万时 UI 会缩写成「139万」，必须走带单位的解析
        { key: "sycee", parser: "power" },
        { key: "jade", parser: "power" }
    ],

    // 这些字段历史上抖动过，多帧投票；其余单帧即可
    UNSTABLE: { level: 1, nickname: 1, physical: 1, energy: 1 },

    SAMPLES: 3,

    run: function (options) {
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        check();
        progress("读取信息", "采集 3 帧并核对 7 个字段");
        var v = sgs.vision;
        var roi = sgs.ROI.playerInfo;
        var out = {};

        if (!v.init()) throw new Error("截图权限获取失败");

        // 先连取 SAMPLES 帧：第 1 帧给所有字段，后两帧只补不稳定字段
        var imgs = [];
        for (var k = 0; k < this.SAMPLES; k++) {
            var f = v.frame(true);
            if (f) imgs.push(f);
            if (k < this.SAMPLES - 1) sleep(220);
        }
        if (!imgs.length) throw new Error("截图失败");
        var img = imgs[0];
        sgs.log.i("画面 " + img.getWidth() + "x" + img.getHeight() + " / 取帧 " + imgs.length);

        var labels = { nickname: "昵称", level: "等级", combat_power: "战力", physical: "体力", energy: "精力", sycee: "元宝", jade: "玉石" };
        for (var i = 0; i < this.FIELDS.length; i++) {
            check();
            var fd = this.FIELDS[i];
            progress("读取信息", "正在核对 " + (i + 1) + "/7 · " + labels[fd.key]);
            var rect = roi[fd.key];
            var tries = this.UNSTABLE[fd.key] ? imgs.length : 1;
            var raws = [];
            var vals = [];
            for (var t = 0; t < tries; t++) {
                var raw = v.ocrRect(rect, imgs[t]);
                raws.push(raw);
                vals.push(this._parse(fd.parser, raw));
            }
            var chosen = this._pick(fd.parser, vals, raws);
            out[fd.key] = { raw: chosen.raw, value: chosen.value, samples: raws };
            if (chosen.value === null) {
                sgs.log.e(fd.key + " 解析失败 原文=" + JSON.stringify(raws));
            } else {
                sgs.log.i(fd.key + " = " + JSON.stringify(chosen.value) + " 原文=" + JSON.stringify(raws));
            }
        }
        return out;
    },

    /** 多帧投票选值：票多者胜；level 平票时取位数多的 */
    _pick: function (type, vals, raws) {
        var cnt = {}, first = {};
        for (var i = 0; i < vals.length; i++) {
            if (vals[i] === null) continue;
            var key = JSON.stringify(vals[i]);
            cnt[key] = (cnt[key] || 0) + 1;
            if (!first[key]) first[key] = { value: vals[i], raw: raws[i] };
        }
        var keys = [];
        for (var kk in cnt) { if (cnt.hasOwnProperty(kk)) keys.push(kk); }
        if (!keys.length) return { value: null, raw: raws.length ? raws[0] : "" };

        var bestKey = keys[0];
        for (var j = 1; j < keys.length; j++) {
            var kj = keys[j];
            if (cnt[kj] > cnt[bestKey]) { bestKey = kj; continue; }
            if (cnt[kj] < cnt[bestKey]) continue;
            if (type === "level") {
                var lj = String(first[kj].value).length;
                var lb = String(first[bestKey].value).length;
                if (lj > lb) bestKey = kj;
            }
        }
        var pick = first[bestKey];
        if (type === "level") {
            // 等级只会被 OCR 吃掉前导位（「120级」→「20级」「A20级」），不会凭空多一位。
            // 若众数是某个更长候选的后缀，取更长的那个。
            var bv = pick.value, br = pick.raw;
            for (var k3 in first) {
                if (!first.hasOwnProperty(k3)) continue;
                var v3 = first[k3].value;
                if (v3 === null || v3 === undefined) continue;
                var s3 = String(v3), sb = String(bv);
                if (s3.length > sb.length && s3.substring(s3.length - sb.length) === sb) {
                    bv = v3; br = first[k3].raw;
                }
            }
            return { value: bv, raw: br };
        }
        return pick;
    },

    _parse: function (type, raw) {
        var s = String(raw == null ? "" : raw).replace(/^\s+|\s+$/g, "");
        if (type === "text") return s === "" ? null : s;

        if (type === "level") {
            // 「120级」常被认成 920 / 20 / 12093：去空白、统一「級」、只取首段 1~4 位数字再截 3 位
            var t0 = s.replace(/\s+/g, "").replace(/級/g, "级");
            var m0 = t0.match(/(\d{1,4})/);
            if (!m0) return null;
            var n0 = m0[1];
            if (n0.length > 3) n0 = n0.substring(0, 3);
            var i0 = parseInt(n0, 10);
            if (isNaN(i0) || i0 <= 0) return null;
            return i0;
        }

        if (type === "power") {
            // 「1271037万」容易被 OCR 读成「1271037万万」，先把重复单位压成一个
            var p = s.replace(/[,\s]/g, "").replace(/万{2,}/g, "万");
            var m3 = p.match(/(\d+(?:\.\d+)?)\s*(亿|万|千)?/);
            if (!m3) return null;
            var n3 = parseFloat(m3[1]);
            if (isNaN(n3)) return null;
            var u3 = m3[2] || "";
            if (u3 === "亿") n3 *= 100000000;
            else if (u3 === "万") n3 *= 10000;
            else if (u3 === "千") n3 *= 1000;
            return n3;
        }

        if (type === "int") {
            var m1 = s.replace(/[,\s]/g, "").match(/(\d+)/);
            return m1 ? parseInt(m1[1], 10) : null;
        }

        if (type === "fraction") {
            // 「精力32/30」这类前后带字的原文也能取到数字对
            var m2 = s.replace(/\s+/g, "").match(/(\d+)\s*\/\s*(\d+)/);
            return m2 ? { current: parseInt(m2[1], 10), max: parseInt(m2[2], 10) } : null;
        }

        return s === "" ? null : s;
    }
};


// ===== src/tasks/mail.js =====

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


// ===== src/tasks/mail-emu.js =====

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


// ===== src/tasks/xiaoqiao.js =====

// tasks/xiaoqiao.js —— 主城小乔·一键日常（AutoX 版）
// 注意：点「开启」会花元宝买体力/精力丹，属预期行为（EC 版实测消耗约 80）
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.xiaoqiao = {
    id: "xiaoqiao",
    name: "主城小乔·一键日常",

    ENTRY: "xiaoqiao/entry-left.png",
    // 入口是悬浮头像，只会在屏幕左右两侧出现，纵向位置不固定 —— 所以两条搜索带拉满全高。
    // 不做全屏兜底：全屏会让模板误匹配到画面里其他圆头像，点过去就是乱点
    ENTRY_LEFT: [0, 0, 400, 1280],
    ENTRY_RIGHT: [2372, 0, 2772, 1280],
    ENTRY_RIGHT_TPL: "xiaoqiao/home-avatar.png",
    ENTRY_TH: 0.75,
    // 新账号主城皮肤/缩放会让主模板分数降到 0.67；旧窄条模板在左侧带实测 0.92。
    // 仅作为高分后备，不放宽主模板阈值，也不允许全屏匹配。
    ENTRY_FALLBACK: "xiaoqiao/xiaoqiao_entry.png",
    ENTRY_FALLBACK_TH: 0.9,

    TAB_TEXT: "日常功能",
    TAB_CHECK: "日常", // OCR 常把「功」认成「劝」，判断时用短词
    TAB_REGION: [1820, 390, 2090, 535],

    KAIQI: "xiaoqiao/kaiqi.png",
    KAIQI_REGION: [1800, 700, 2150, 1050],
    KAIQI_POINT: [1900, 940], // 仅作文档参考；点击一律用图识别到的按钮中心，不做盲点兜底
    KAIQI_TH: 0.8,

    COMPLETION_REGION: [860, 1060, 1980, 1165],
    RESULT_TITLE_REGION: [850, 120, 1920, 285],
    RESULT_TITLES: ["军团一键援助", "挑战竞技场", "执行结果", "日常结果"],
    REWARD_REGION: [950, 70, 1850, 260],
    BLANK_TAP: [400, 640],
    RESULT_CLOSE: [1940, 88],
    PANEL_CLOSE: [2127, 235],
    AGAIN_REGION: [875, 530, 1870, 675],
    CONFIRM_REGION: [1430, 800, 1800, 925],

    POLL_MS: 8000,
    IDLE_WAIT_MS: 60000,
    RUN_TIMEOUT: 420000,

    _findAvatar: function () {
        var v = sgs.vision;
        var img = v.frame(true);
        if (!img) return null;
        // 只认左右两条侧带，不做全屏兜底
        var cands = [
            { tpl: this.ENTRY, rect: this.ENTRY_LEFT, th: this.ENTRY_TH },
            { tpl: this.ENTRY_RIGHT_TPL, rect: this.ENTRY_RIGHT, th: this.ENTRY_TH },
            { tpl: this.ENTRY_FALLBACK, rect: this.ENTRY_LEFT, th: this.ENTRY_FALLBACK_TH },
            { tpl: this.ENTRY_FALLBACK, rect: this.ENTRY_RIGHT, th: this.ENTRY_FALLBACK_TH }
        ];
        for (var i = 0; i < cands.length; i++) {
            var p = v.find(cands[i].tpl, cands[i].th, cands[i].rect, img);
            if (p) {
                sgs.log.i("头像命中 " + cands[i].tpl + " 阈值 " + cands[i].th
                    + (cands[i].rect ? " 区域" + JSON.stringify(cands[i].rect) : " 全屏")
                    + " 中心 " + p.x + "," + p.y);
                return p;
            }
        }
        return null;
    },

    _done: function () {
        var v = sgs.vision;
        var im = v.frame(true);
        // 结果窗底部绿条（实测 RGB #80CF4C）：OCR 读不出描边字，改判颜色
        try {
            var b = this.COMPLETION_REGION;
            var c = images.clip(im, b[0], b[1], b[2] - b[0], b[3] - b[1]);
            try {
                if (images.findColor(c, "#80CF4C", { threshold: 60 })) return true;
            } finally { try { c.recycle(); } catch (r) { } }
        } catch (e) { }
        return false;
    },

    _findReward: function () {
        var v = sgs.vision;
        return v.hasText("恭喜获得", this.REWARD_REGION) || v.hasText("贡献获得", this.REWARD_REGION);
    },

    _resultDialogOpen: function () {
        var v = sgs.vision;
        for (var i = 0; i < this.RESULT_TITLES.length; i++) {
            if (v.hasText(this.RESULT_TITLES[i], this.RESULT_TITLE_REGION)) return this.RESULT_TITLES[i];
        }
        return "";
    },

    _panelOpen: function () {
        return sgs.vision.hasImage(this.KAIQI, this.KAIQI_REGION, this.KAIQI_TH);
    },

    // 面板判定：Tab 文字在 = 面板已开。不靠「找不到头像就当面板开着」这种反推，
    // 头像识别失败的原因可能是加载中、被弹窗盖住、模板失配，反推会直接跳到盲点。
    _panelOpenExplicit: function () {
        var v = sgs.vision;
        return v.hasText(this.TAB_TEXT, this.TAB_REGION) || v.hasText(this.TAB_CHECK, this.TAB_REGION);
    },

    _openPanel: function () {
        var v = sgs.vision;
        if (this._panelOpenExplicit()) {
            sgs.log.i("小乔助手面板已打开");
            return;
        }
        var t0 = new Date().getTime();
        var avatar = this._findAvatar();
        while (!avatar && new Date().getTime() - t0 < sgs.TIMEOUT.page) {
            sleep(800);
            avatar = this._findAvatar();
        }
        if (!avatar) throw new Error("未识别到小乔头像，无法打开助手面板");
        // 点识别到的中心点。find() 返回的已经是模板中心，不是左上角
        v.clickPointAt(avatar.x, avatar.y);
        sgs.log.i("已点击小乔头像 (" + avatar.x + "," + avatar.y + ")");
        if (!this._waitPanel(1)) throw new Error("点击头像后未确认助手面板");
        sgs.log.i("小乔助手面板已打开");
    },

    /** 等面板出现，最多 timeout 秒，命中即返回 true */
    _waitPanel: function (timeoutSec) {
        var t0 = new Date().getTime();
        while (new Date().getTime() - t0 < timeoutSec * 1000) {
            if (this._panelOpenExplicit()) return true;
            sleep(700);
        }
        return false;
    },

    _openDailyTab: function () {
        var v = sgs.vision;
        for (var t = 1; t <= 3; t++) {
            // 每轮先确认 Tab 还在。不在说明面板已经没了或点歪了，
            // 这时继续按固定坐标点下去，点在什么功能上完全不可控（可能是花元宝的入口）
            if (!this._panelOpenExplicit()) throw new Error("找不到「日常功能」Tab");
            v.tapRect(this.TAB_REGION);
            sgs.log.i("点击「日常功能」Tab（第 " + t + " 轮）");
            var btn = v.waitImage(this.KAIQI, sgs.TIMEOUT.page, this.KAIQI_REGION, this.KAIQI_TH);
            if (btn) { sgs.log.i("已识别到「开启」按钮"); return btn; }
            sgs.log.w("第 " + t + " 轮图识别未命中");
        }
        throw new Error("连续 3 次未出现「开启」按钮");
    },

    _closeResult: function () {
        var v = sgs.vision, completionSeen = false;
        sleep(800);

        // 1) 奖励弹窗：点空白优先，右上 X 兜底
        for (var r = 1; r <= 3 && this._findReward(); r++) {
            v.clickPointAt(this.BLANK_TAP[0], this.BLANK_TAP[1]);
            var d1 = new Date().getTime();
            while (new Date().getTime() - d1 < sgs.TIMEOUT.ui && this._findReward()) sleep(700);
            sgs.log.i("奖励弹窗空白关闭第 " + r + " 轮，仍在=" + this._findReward());
        }
        if (this._findReward()) {
            sgs.log.e("空白点击无效，兜底点右上 X");
            for (var x = 1; x <= 3 && this._findReward(); x++) {
                v.clickPointAt(this.RESULT_CLOSE[0], this.RESULT_CLOSE[1]);
                var d2 = new Date().getTime();
                while (new Date().getTime() - d2 < sgs.TIMEOUT.ui && this._findReward()) sleep(700);
            }
            if (this._findReward()) throw new Error("奖励弹窗未能关闭");
        }

        // 2) 「执行完成」结果窗：绿条可能和军团援助结果弹窗同时存在，
        // 必须先确认标题弹窗也关闭，不能只看绿色条。
        for (var c = 1; c <= 3 && (this._done() || this._resultDialogOpen()); c++) {
            if (this._done()) completionSeen = true;
            var dialog = this._resultDialogOpen();
            sgs.log.i(dialog ? "关闭小乔结果弹窗：" + dialog : "关闭小乔执行完成条");
            v.clickPointAt(this.RESULT_CLOSE[0], this.RESULT_CLOSE[1]);
            var d3 = new Date().getTime();
            while (new Date().getTime() - d3 < sgs.TIMEOUT.ui && (this._done() || this._resultDialogOpen())) sleep(700);
        }
        if (this._resultDialogOpen()) throw new Error("小乔结果弹窗未能关闭：" + this._resultDialogOpen());

        // 3) 助手面板金色 X
        for (var p = 1; p <= 3; p++) {
            if (!this._panelOpen() && sgs.vision.isHome()) {
                sgs.log.i("已确认回到主城");
                return completionSeen;
            }
            if (this._panelOpen()) {
                v.clickPointAt(this.PANEL_CLOSE[0], this.PANEL_CLOSE[1]);
                sgs.log.i("点击面板关闭（第 " + p + " 轮）");
                var d4 = new Date().getTime();
                while (new Date().getTime() - d4 < sgs.TIMEOUT.ui && this._panelOpen()) sleep(700);
            } else {
                sleep(700);
            }
        }
        // 未知页面不再盲点左上角；由日常恢复器识别已知页面，无法确认就停止。
        if (!sgs.vision.isHome(v.frame(true))) throw new Error("面板未能关闭并回到主城");
        sgs.log.i("已确认回到主城");
        return completionSeen;
    },

    canStartFromCurrent: function () {
        try {
            var v = sgs.vision;
            var img = v.frame(true);
            if (img && img.getWidth && img.getWidth() === 960 && img.getHeight && img.getHeight() === 540
                && sgs.tasks.xiaoqiaoEmu && typeof sgs.tasks.xiaoqiaoEmu.canStartFromCurrent === "function") {
                return !!sgs.tasks.xiaoqiaoEmu.canStartFromCurrent(img);
            }
        } catch (e) {
            sgs.log.w("小乔当前页面接续检查失败，回退主城预检：" + e);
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
            if (!sgs.tasks.xiaoqiaoEmu) throw new Error("缺少小乔模拟器实现 xiaoqiao-emu.js");
            return sgs.tasks.xiaoqiaoEmu.run(options);
        }
        progress("打开助手", "识别小乔头像与日常功能");
        this._openPanel();
        var btn = this._openDailyTab();
        sgs.log.i("「日常功能」页就绪");

        // 使用实际识别坐标；点击前再次检查停止请求。
        check();
        v.clickRect(btn);
        sgs.log.i("已点击「开启」(" + btn.x + "," + btn.y + ")，每 " + (this.POLL_MS / 1000) + " 秒轮询，超时 " +
            Math.round(this.RUN_TIMEOUT / 1000) + " 秒");

        progress("等待完成", "已点击开启，等待整套日常结束");
        var startedAt = new Date().getTime();
        var deadline = startedAt + this.RUN_TIMEOUT;
        var idleDeadline = startedAt + this.IDLE_WAIT_MS;
        var againConfirmed = false;
        while (new Date().getTime() < deadline) {
            check();
            progress("等待完成", "等待完成标志，剩余等待上限 " + Math.max(0, Math.ceil((deadline - new Date().getTime()) / 1000)) + " 秒");
            if (this._findReward()) {
                sgs.log.i("识别到奖励弹窗，整套日常状态待确认");
                progress("核对结果", "已见奖励弹窗，继续核对整套完成并回城");
                var completionSeen = this._closeResult();
                return { status: completionSeen ? "success" : "unconfirmed",
                    message: completionSeen ? "已确认执行完成并返回主城" : "已关闭奖励弹窗，但整套日常完成状态未确认" };
            }
            if (this._done()) {
                sgs.log.i("识别到「执行完成」绿条");
                progress("关闭结果", "已见执行完成标志，先关闭结果弹窗再返回主城");
                var closed = this._closeResult();
                if (!closed) return { status: "unconfirmed", message: "已见执行完成标志，但结果弹窗关闭状态未确认" };
                return { status: "success", message: "已识别执行完成标志并返回主城" };
            }
            if (!againConfirmed && v.hasText("再次执行", this.AGAIN_REGION)) {
                if (!v.waitText("确认", this.CONFIRM_REGION, sgs.TIMEOUT.page)) {
                    throw new Error("「再次执行」弹窗未识别到确认");
                }
                check();
                v.tapRect(this.CONFIRM_REGION);
                againConfirmed = true;
                deadline = new Date().getTime() + this.RUN_TIMEOUT;
                sgs.log.i("已确认「再次执行」，重新计时");
            }
            if (!againConfirmed && new Date().getTime() >= idleDeadline) {
                sgs.log.i("小乔 60 秒无执行信号，按无任务跳过");
                check();
                this._closeResult();
                return { status: "skipped", message: "开启后 60 秒无执行信号，按官方新规则判定今日已完成并跳过" };
            }
            var remain = deadline - new Date().getTime();
            if (!againConfirmed) remain = Math.min(remain, idleDeadline - new Date().getTime());
            sleep(Math.min(this.POLL_MS, remain > 0 ? remain : 1));
        }
        throw new Error("未识别到完成信号");
    }
};

// 诊断任务：查看结果区 OCR 原文与颜色
sgs.tasks.diag = {
    id: "diag", name: "诊断",
    run: function () {
        var v = sgs.vision;
        var im = v.frame(true);
        sgs.log.i("[diag] 帧 " + im.getWidth() + "x" + im.getHeight() + " scale=" + JSON.stringify(v._scale));
        var zones = {
            big: [860, 1060, 1980, 1165],
            tight: [1280, 1075, 1460, 1145],
            small: [1190, 1070, 1580, 1155]
        };
        for (var k in zones) {
            try { sgs.log.i("[diag] " + k + " 原文=「" + v.ocrRect(zones[k], im) + "」"); }
            catch (e) { sgs.log.e("[diag] " + k + " 异常 " + e); }
        }
        try {
            var b = [860, 1060, 1980, 1165];
            var c = images.clip(im, b[0], b[1], b[2] - b[0], b[3] - b[1]);
            var p = images.findColor(c, "#3CC83C", { threshold: 80 });
            sgs.log.i("[diag] 绿色命中 " + (p ? p.x + "," + p.y : "null"));
        } catch (e2) { sgs.log.e("[diag] findColor 异常 " + e2); }
    }
};


// ===== src/tasks/xiaoqiao-emu.js =====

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


// ===== src/tasks/junqing-emu.js =====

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


// ===== src/tasks/junqing.js =====

// tasks/junqing.js —— 紧急军情·一键挑战
// 实测流程：主城中下方第三个发光图标 -> 「敌军入侵，十万火急」面板 -> 右下「一键挑战」
//          -> 「恭喜获得」浮层（点任意位置关） -> 三关变「已击杀」 -> 蓝 X 关面板回主城
// 注意：一键挑战会消耗体力（实测一关 10 点，三关 30 点），属预期行为
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.junqing = {
    id: "junqing",
    name: "紧急军情·一键挑战",

    ENTRY: "special_event/jinjijunqing.png",
    // 旧 ROI 过窄，多账号底部图标居中排列时模板左边界会落在 1000 外。
    // 只扩展下方中部安全区域，仍要求 0.8 高阈值，避免全屏误匹配。
    ENTRY_REGION: [650, 800, 1800, 1180],

    ONECLICK: "special_event/yijiantiaozhan.png",
    // 面板打开后这个按钮在 (2550,1234) 附近，和主城「冒险/征战」在同一块像素上，
    // 所以绝不能拿它当「面板是否已开」的判据（会把主城误判成面板，直接点进冒险）
    ONECLICK_REGION: [2360, 1100, 2740, 1280],

    TITLE_REGION: [700, 240, 2100, 350],
    REWARD_REGION: [700, 40, 2100, 230],
    BLANK: [1386, 700],

    // 面板关闭按钮是固定 UI（不在可拖动区域），实测 (2410,174) 稳定命中
    CLOSE_X: [2410, 174],

    // 三关「已击杀」标签的位置，用来判断本次是否真的打完了
    DONE_REGIONS: [
        [790, 910, 930, 1020],
        [1180, 910, 1320, 1020],
        [1570, 910, 1710, 1020]
    ],

    /** 面板判据：标题文字。一次 OCR 判完，别按关键词拆成多次 hasText */
    _panelOpen: function (img) {
        var v = sgs.vision;
        // 点击入口、领奖或关闭后必须读取新画面；ocrRect 默认会复用缓存。
        img = img || v.frame(true);
        if (!img) return false;
        var t = v.ocrRect(this.TITLE_REGION, img).replace(/\s+/g, "");
        return t.indexOf("敌军") >= 0 || t.indexOf("十万火急") >= 0 || t.indexOf("讨战") >= 0;
    },

    _doneCount: function () {
        var v = sgs.vision;
        var n = 0;
        for (var i = 0; i < this.DONE_REGIONS.length; i++) {
            if (v.hasText("击杀", this.DONE_REGIONS[i])) n++;
        }
        return n;
    },

    _openPanel: function () {
        var v = sgs.vision;
        if (this._panelOpen()) {
            sgs.log.i("紧急军情面板已打开");
            return true;
        }
        var seen = false;
        var opened = false;
        for (var i = 1; i <= 3; i++) {
            if (!v.tapImage(this.ENTRY, 0.8, this.ENTRY_REGION)) {
                sgs.log.w("第 " + i + " 轮未识别到紧急军情入口");
                sleep(700);
                continue;
            }
            seen = true;
            sgs.log.i("点击紧急军情入口（第 " + i + " 轮）");
            var t0 = new Date().getTime();
            while (new Date().getTime() - t0 < sgs.TIMEOUT.page) {
                sleep(700);
                if (this._panelOpen()) { opened = true; break; }
            }
            if (opened) break;
        }
        if (opened) {
            sgs.log.i("紧急军情面板已打开");
            return true;
        }
        // 这一排日常图标是按数量居中的：紧急军情打完后图标本身会消失，
        // 位置会整体右移。所以入口缺失不能一律当异常，也不能盲点固定坐标兜底
        if (!seen) {
            try {
                var p = sgs.debugShots.save(v.frame(true), "junqing_entry_missing");
                sgs.log.w("未识别到紧急军情入口，已保存调试图 " + p);
            } catch (e) { sgs.log.w("紧急军情入口调试图保存失败 " + e); }
            sgs.log.i("主城未出现紧急军情入口，按今日已完成处理");
            return false;
        }
        throw new Error("识别到紧急军情入口但面板未打开");
    },

    /**
     * 等「恭喜获得」浮层并点掉。返回是否真的出现并关掉了。
     * 只在识别到浮层时才点：没浮层时面板中部正好是关卡立绘，盲点会进「过关斩将」（踩过一次）
     */
    _dismissReward: function () {
        var v = sgs.vision;
        // 浮层基本点完就弹，等 8 轮（约 7s）足够，不拿 TIMEOUT.page 空等
        for (var i = 0; i < 8; i++) {
            sleep(900);
            if (v.hasText("恭喜获得", this.REWARD_REGION)) {
                sgs.log.i("出现「恭喜获得」浮层，点空白关闭");
                v.clickPointAt(this.BLANK[0], this.BLANK[1]);
                sleep(1000);
                return true;
            }
        }
        sgs.log.w("未出现「恭喜获得」浮层，本次可能没有可领取的奖励");
        return false;
    },

    run: function (options) {
        var v = sgs.vision;
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        check();
        var probe = v.frame(true);
        if (probe && probe.getWidth && probe.getWidth() === 960 && probe.getHeight && probe.getHeight() === 540) {
            if (!sgs.tasks.junqingEmu) throw new Error("缺少军情模拟器实现 junqing-emu.js");
            return sgs.tasks.junqingEmu.run(options);
        }
        progress("打开军情", "查找可用入口，尚未发起挑战");
        if (!this._openPanel()) {
            sgs.log.i("未出现可用军情入口，未发起挑战");
            return { status: "skipped", message: "未出现可用军情入口，未发起挑战" };
        }

        check();
        var challenge = v.find(this.ONECLICK, 0.8, this.ONECLICK_REGION, v.frame(true));
        if (!challenge) throw new Error("未识别到「一键挑战」按钮，未发起挑战");
        // 找图可能耗时，停止请求到来后不能继续消耗体力。
        check();
        v.clickPointAt(challenge.x, challenge.y);
        sgs.log.i("点击「一键挑战」");

        progress("核对挑战", "已发起一键挑战，等待奖励并确认击杀数");
        var gotReward = this._dismissReward();
        if (gotReward) sgs.log.i("奖励浮层已关闭");

        if (!this._panelOpen()) throw new Error("点击一键挑战后界面异常，面板未保持");
        var done = this._doneCount();
        if (done === 0) throw new Error("未识别到「已击杀」标签，挑战结果未知");
        sgs.log.i("已击杀关卡 " + done + "/" + this.DONE_REGIONS.length);
        if (done < this.DONE_REGIONS.length) {
            sgs.log.w("只识别到 " + done + " 个「已击杀」，其余可能是识别误差或未解锁");
        }

        progress("返回主城", "已识别击杀 " + done + "/" + this.DONE_REGIONS.length + "，关闭面板");
        // 关面板回主城
        var closed = false;
        for (var c = 1; c <= 3; c++) {
            v.clickPointAt(this.CLOSE_X[0], this.CLOSE_X[1]);
            sleep(1200);
            if (!this._panelOpen()) { closed = true; break; }
            sgs.log.w("面板未关闭，重试（第 " + c + " 轮）");
        }
        if (!closed) throw new Error("紧急军情面板未能关闭");

        var home = v.waitImage(sgs.ANCHOR.image, sgs.TIMEOUT.ui, sgs.ANCHOR.region, 0.72);
        if (!home) throw new Error("关闭面板后未确认回到主城");
        sgs.log.i("紧急军情任务完成");
        return { status: done === this.DONE_REGIONS.length ? "success" : "unconfirmed",
            message: "已识别击杀关卡 " + done + "/" + this.DONE_REGIONS.length + "，已返回主城" };
    }
};


// ===== src/tasks/shanhe.js =====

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


// ===== src/tasks/summon-tiangong.js =====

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


// ===== src/tasks/summon-shenwai.js =====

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


// ===== src/tasks/zhuxian.js =====

// tasks/zhuxian.js —— 主线副本·最新回一键扫荡
// 流程（2772x1280 真机实测 2026-11-25）：
//   主城征战 → 副本地图（默认定位最新回）→ 点最新回建筑 → 点 BOSS 角色本体
//   → 战斗面板读「挑战次数 N/5」→ 0 次时按 allowReset 决定是否花 20 元宝重置
//   → 点「扫荡N次」→ 等「扫荡战报」→ 关弹窗关面板 → 逐次返回，isHome 确认回主城
// 注意：
//   1. BOSS 名字标签不可点，必须点角色本体 (2290,800)，点标签无反应
//   2. 扫荡按钮文字随剩余次数变化（扫荡1次~扫荡5次），用 OCR 判「扫荡」关键词，不做固定文字模板
//   3. 「重置」与「扫荡N次」互斥同位：次数 0/5 时显示重置，>0 时显示扫荡
//   4. 未三星通关的关卡没有扫荡入口，识别不到一律 fail-closed，绝不自动点「挑战」进手动战斗
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.tasks = sgs.tasks || {};

sgs.tasks.zhuxian = {
    id: "zhuxian",
    name: "主线副本扫荡",

    // 次数耗尽时是否允许花 20 元宝重置（一天最多 4 次）。
    // 用户已明确授权元宝消费，默认开；要保守挂机改成 false 即可，0/5 时直接报错退出。
    allowReset: true,

    // ---- 坐标（真机实测）----
    ENTER_ZHENGZHAN: [2625, 1150],   // 主城右下「征战」
    STAGE_BUILDING: [1450, 820],     // 地图页最新回建筑
    BOSS_BODY: [2290, 800],          // BOSS 角色本体（名字标签点了没反应）
    SWEEP_BTN: [1955, 885],          // 扫荡N次 / 重置（互斥同位）
    RESET_CONFIRM: [1586, 865],      // 重置确认弹窗「确认」
    BLUE_X: [2205, 215],             // 战报与 BOSS 面板共用的蓝色菱形 X
    BACK_ARROW: [110, 70],           // 左上红色返回

    // ---- OCR ROI [左,上,右,下] ----
    // 左上大标题是书法体金字，ML Kit 认不出；判据一律用印刷体 UI 文字
    MAP_TAB_REGION: [1820, 10, 2090, 95],       // 地图页右上选中 Tab「主线副本」
    MAP_SKIP_REGION: [2380, 1190, 2620, 1260],  // 地图页右下「跳过剧情」
    STAGE_RANK_REGION: [150, 1150, 430, 1275],  // 回详情页左下「排行榜」（地图页没有）
    STAGE_STAR_REGION: [1620, 1170, 1830, 1270],// 回详情页底部星数「30/30」
    ATTEMPT_REGION: [950, 415, 1260, 500],      // 「次数： N/5」（「挑战」二字被枪图形遮挡，勿用全词）
    CONDITION_REGION: [900, 520, 1450, 590],    // 「三星条件：主公未阵亡」，面板兜底判据
    SWEEP_REGION: [1780, 800, 2145, 960],       // 扫荡/重置按钮
    RESET_DIALOG_REGION: [1050, 520, 1750, 680],// 「是否花费20元宝重置副本」
    REPORT_TITLE_REGION: [1150, 85, 1650, 180], // 「扫荡战报」
    REPORT_SUM_REGION: [950, 760, 1850, 900],   // 历史实测「总计获得」金色条
    REPORT_SUM_WIDE_REGION: [650, 650, 2150, 1050], // 兼容机型缩放后的金色条
    REPORT_BODY_REGION: [500, 550, 2300, 1150], // 战报正文，仅在已确认战报标题后使用
    CENTER_DIALOG_REGION: [900, 500, 1900, 800],// 体力不足等居中弹窗
    REPORT_KEYWORDS: ["总计获得", "累计获得", "共获得"],

    /** 读战斗面板上的剩余挑战次数，返回 N（0~5），读不到返回 -1 */
    _readAttempts: function () {
        var v = sgs.vision;
        var t = v.ocrRect(this.ATTEMPT_REGION, v.frame(true)).replace(/\s+/g, "");
        var m = t.match(/(\d+)\s*\/\s*5/);
        if (!m) {
            sgs.log.w("[zhuxian] 挑战次数 OCR 原文=「" + t + "」");
            return -1;
        }
        return parseInt(m[1], 10);
    },

    /** 战斗面板是否在前台：「挑战」二字被枪图形遮挡，判「次数 N/5」分数或「三星条件」 */
    _panelOpen: function () {
        var v = sgs.vision;
        var im = v.frame(true);
        var t = v.ocrRect(this.ATTEMPT_REGION, im).replace(/\s+/g, "");
        if (t.indexOf("次数") >= 0 || /\d+\s*\/\s*5/.test(t)) return true;
        return v.hasText("三星条件", this.CONDITION_REGION, im);
    },

    /** 等战斗面板出现 */
    _waitPanel: function (timeoutSec) {
        var t0 = new Date().getTime();
        while (new Date().getTime() - t0 < timeoutSec * 1000) {
            if (this._panelOpen()) return true;
            sleep(700);
        }
        return false;
    },

    _confirmReward: function (img) {
        var v = sgs.vision, raw = [];
        function read(rect) {
            var text = v.ocrRect(rect, img || v.frame(true)).replace(/\s+/g, "");
            raw.push(text);
            return text;
        }
        // 先保留原窄区域；若金色艺术字位置因版本变化，再查较宽区域和战报正文。
        var regions = [this.REPORT_SUM_REGION, this.REPORT_SUM_WIDE_REGION, this.REPORT_BODY_REGION];
        for (var i = 0; i < regions.length; i++) {
            var text = read(regions[i]);
            for (var j = 0; j < this.REPORT_KEYWORDS.length; j++) {
                if (text.indexOf(this.REPORT_KEYWORDS[j]) >= 0) {
                    return { ok: true, raw: raw };
                }
            }
        }
        return { ok: false, raw: raw };
    },

    _saveRewardDiagnostic: function (raw) {
        try {
            var p = sgs.debugShots.save(sgs.vision.frame(true), "zhuxian_total_unconfirmed");
            sgs.log.w("[zhuxian] 收益证据不足，已保存战报调试图 " + p + " OCR=" + JSON.stringify(raw));
        } catch (e) { sgs.log.w("[zhuxian] 收益证据不足，调试图保存失败 " + e); }
    },

    /** 等扫荡战报，期间识别体力不足等拒绝弹窗 */
    _waitReport: function (timeoutSec) {
        var v = sgs.vision;
        var t0 = new Date().getTime();
        while (new Date().getTime() - t0 < timeoutSec * 1000) {
            if (v.hasText("扫荡战报", this.REPORT_TITLE_REGION)) return "report";
            if (v.hasText("体力不足", this.CENTER_DIALOG_REGION)) return "no_stamina";
            sleep(700);
        }
        return "timeout";
    },

    run: function (options) {
        var v = sgs.vision;
        var check = options && options.checkCancelled ? options.checkCancelled : function () { };
        var progress = options && options.onProgress ? options.onProgress : function () { };
        var allowReset = options && typeof options.allowReset === "boolean" ? options.allowReset : this.allowReset;
        var summary = { reset: false, attemptsBefore: -1, swept: 0 };
        check();

        progress("打开副本", "进入征战、最新回与 BOSS 面板");
        // 1) 主城 → 征战 → 副本地图
        check();
        v.clickPointAt(this.ENTER_ZHENGZHAN[0], this.ENTER_ZHENGZHAN[1]);
        sgs.log.i("[zhuxian] 点击征战入口");
        var t0 = new Date().getTime();
        var onMap = false;
        while (new Date().getTime() - t0 < sgs.TIMEOUT.page) {
            var im = v.frame(true);
            // 两个印刷体判据任一命中即可：右上选中 Tab 或右下「跳过剧情」
            if (v.hasText("主线副本", this.MAP_TAB_REGION, im)
                || v.hasText("跳过剧情", this.MAP_SKIP_REGION, im)) { onMap = true; break; }
            sleep(700);
        }
        if (!onMap) throw new Error("点击征战后未进入主线副本地图");
        sgs.log.i("[zhuxian] 已进入主线副本地图");

        // 2) 点最新回建筑 → 回详情页（左下出现「排行榜」，地图页没有此入口）
        check();
        v.clickPointAt(this.STAGE_BUILDING[0], this.STAGE_BUILDING[1]);
        sgs.log.i("[zhuxian] 点击最新回建筑");
        t0 = new Date().getTime();
        var onStage = false;
        var diagLogged = false;
        while (new Date().getTime() - t0 < sgs.TIMEOUT.page) {
            var im2 = v.frame(true);
            if (v.hasText("排行榜", this.STAGE_RANK_REGION, im2)
                || v.ocrRect(this.STAGE_STAR_REGION, im2).indexOf("/30") >= 0) { onStage = true; break; }
            if (!diagLogged && new Date().getTime() - t0 > 3000) {
                diagLogged = true;
                sgs.log.w("[zhuxian] 详情页判据未命中，排行榜区=「"
                    + v.ocrRect(this.STAGE_RANK_REGION, im2) + "」星数区=「"
                    + v.ocrRect(this.STAGE_STAR_REGION, im2) + "」");
            }
            sleep(700);
        }
        if (!onStage) throw new Error("未进入回详情页");
        sgs.log.i("[zhuxian] 已进入回详情页");

        // 3) 点 BOSS 角色本体 → 战斗面板
        check();
        v.clickPointAt(this.BOSS_BODY[0], this.BOSS_BODY[1]);
        sgs.log.i("[zhuxian] 点击 BOSS 角色本体");
        if (!this._waitPanel(8)) throw new Error("点击 BOSS 后未出现战斗面板");

        // 4) 读次数
        var attempts = this._readAttempts();
        if (attempts < 0) throw new Error("挑战次数识别失败");
        summary.attemptsBefore = attempts;
        sgs.log.i("[zhuxian] 挑战次数 " + attempts + "/5");

        // 5) 次数为 0：按开关决定是否重置
        if (attempts === 0) {
            if (!allowReset) return { status: "skipped", message: "挑战次数为 0，日常未允许元宝重置", reset: false, attemptsBefore: 0, swept: 0 };
            sgs.log.i("[zhuxian] 次数为 0，点击重置（20 元宝）");
            check();
            v.clickPointAt(this.SWEEP_BTN[0], this.SWEEP_BTN[1]);
            t0 = new Date().getTime();
            var dialog = false;
            while (new Date().getTime() - t0 < sgs.TIMEOUT.ui * 2) {
                if (v.hasText("重置副本", this.RESET_DIALOG_REGION)) { dialog = true; break; }
                sleep(600);
            }
            if (!dialog) throw new Error("未出现重置确认弹窗，放弃消费");
            check();
            v.clickPointAt(this.RESET_CONFIRM[0], this.RESET_CONFIRM[1]);
            sgs.log.i("[zhuxian] 已确认重置");
            if (!this._waitPanel(8)) throw new Error("重置后面板未恢复");
            attempts = this._readAttempts();
            if (attempts <= 0) throw new Error("重置后次数仍为 0，结果异常");
            summary.reset = true;
            sgs.log.i("[zhuxian] 重置后次数 " + attempts + "/5");
        }

        progress("准备扫荡", "挑战次数 " + attempts + "/5" + (summary.reset ? "，已重置 20 元宝" : "，未重置"));
        // 6) 确认按钮当前是「扫荡N次」（不是重置/挑战），识别到才点
        if (!v.hasText("扫荡", this.SWEEP_REGION)) {
            throw new Error("未识别到扫荡按钮（可能关卡未三星或界面异常），不做盲点");
        }
        check();
        v.clickPointAt(this.SWEEP_BTN[0], this.SWEEP_BTN[1]);
        sgs.log.i("[zhuxian] 已点击扫荡（" + attempts + " 次，预计耗体力 " + (attempts * 5) + "）");

        // 7) 等战报
        progress("等待战报", "已点击扫荡 " + attempts + " 次，等待结果证据");
        var r = this._waitReport(15);
        if (r === "no_stamina") throw new Error("体力不足，扫荡被拒绝");
        if (r === "timeout") throw new Error("未出现扫荡战报，扫荡结果未知");
        summary.swept = attempts;
        var reward = this._confirmReward();
        var totalSeen = reward.ok;
        summary.status = totalSeen ? "success" : "unconfirmed";
        summary.message = "已扫荡 " + attempts + " 次" + (summary.reset ? "，已重置 20 元宝" : "，未重置")
            + (totalSeen ? "，战报与收益汇总已确认" : "，已见战报但收益汇总未确认");
        if (totalSeen) {
            sgs.log.i("[zhuxian] 战报确认：扫荡战报 + 收益汇总，共扫荡 " + attempts + " 次");
        } else {
            sgs.log.w("[zhuxian] 已见扫荡战报，但未读到收益汇总，OCR=" + JSON.stringify(reward.raw));
            this._saveRewardDiagnostic(reward.raw);
        }

        progress("返回主城", summary.message + "，正在关闭战报与面板");
        // 8) 关战报（蓝 X），确认战报消失
        check();
        v.clickPointAt(this.BLUE_X[0], this.BLUE_X[1]);
        t0 = new Date().getTime();
        while (new Date().getTime() - t0 < sgs.TIMEOUT.ui) {
            if (!v.hasText("扫荡战报", this.REPORT_TITLE_REGION)) break;
            sleep(600);
        }

        // 9) 关 BOSS 面板（同一个蓝 X 位），确认面板判据消失
        check();
        v.clickPointAt(this.BLUE_X[0], this.BLUE_X[1]);
        t0 = new Date().getTime();
        while (new Date().getTime() - t0 < sgs.TIMEOUT.ui) {
            if (!this._panelOpen()) break;
            sleep(600);
        }
        sgs.log.i("[zhuxian] 战斗面板已关闭");

        // 10) 返回主城：最多点 3 次返回，每次后用 isHome 正向确认，到了立刻停。
        // 不能盲点固定两次：返回箭头 (110,70) 与主城头像 (110,95) 很近，多一下会点开玩家信息面板
        var home = false;
        for (var bi = 0; bi < 3 && !home; bi++) {
            check();
            v.clickPointAt(this.BACK_ARROW[0], this.BACK_ARROW[1]);
            t0 = new Date().getTime();
            while (new Date().getTime() - t0 < 4000) {
                if (v.isHome(v.frame(true))) { home = true; break; }
                sleep(700);
            }
        }
        if (!home) throw new Error("扫荡完成但未能确认回到主城");
        sgs.log.i("[zhuxian] 已回到主城，任务结束 " + JSON.stringify(summary));
        return summary;
    }
};


// ===== src/daily-recovery-emu.js =====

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


// ===== src/daily-recovery.js =====

// daily-recovery.js -- conservative daily boundary recovery (Rhino ES5).
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.dailyRecovery = (function () {
    var lastMode = "unknown";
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
    function has(v, word, rect, im) { return regionText(v, rect, im).indexOf(word) >= 0; }
    function hit(v, t, name, region, im) {
        return t && t[name] && t[region] ? v.find(t[name], 0.85, t[region], im) : null;
    }
    // Every query below uses the caller's frame; never call task private helpers.
    function inspect(im) {
        var v = sgs.vision, ts = sgs.tasks || {}, m = ts.mail, x = ts.xiaoqiao;
        var j = ts.junqing, z = ts.zhuxian, pages = sgs.PAGES || {}, out = {};
        var k, p;
        for (k in pages) {
            if (!pages.hasOwnProperty(k)) continue;
            p = pages[k];
            if (p.text && p.region && has(v, p.text, p.region, im)) {
                out.blocked = true;
                out.exception = true;
            }
        }
        if (m) {
            out.mailClaim = hit(v, m, "CLAIM", "CLAIM_REGION", im);
            out.mailClose = hit(v, m, "CLOSE", "CLOSE_REGION", im);
            out.mailReward = hit(v, m, "REWARD", "REWARD_REGION", im);
        }
        if (x) {
            out.again = has(v, "再次执行", x.AGAIN_REGION, im);
            // Left button opposite CONFIRM_REGION. No inferred tap unless its label is explicit.
            out.cancelRect = [950, 800, 1320, 925];
            out.cancel = out.again && regionText(v, out.cancelRect, im) === "取消";
            out.xPanel = has(v, x.TAB_TEXT || "日常功能", x.TAB_REGION, im)
                || regionText(v, x.TAB_REGION, im) === "日常" || hit(v, x, "KAIQI", "KAIQI_REGION", im);
            out.xReward = /恭喜获得|贡献获得/.test(regionText(v, x.REWARD_REGION, im));
            out.xResult = has(v, "执行完成", x.COMPLETION_REGION, im);
            if (x.RESULT_TITLE_REGION && x.RESULT_TITLES) {
                var resultText = regionText(v, x.RESULT_TITLE_REGION, im);
                for (var xi = 0; xi < x.RESULT_TITLES.length; xi++) {
                    if (resultText.indexOf(x.RESULT_TITLES[xi]) >= 0) { out.xResultDialog = true; break; }
                }
            }
        }
        if (j) {
            out.jPanel = /敌军入侵|十万火急/.test(regionText(v, j.TITLE_REGION, im));
            out.jReward = has(v, "恭喜获得", j.REWARD_REGION, im);
        }
        if (z) {
            out.zDialog = /重置副本|元宝|体力不足|确认|取消/.test(regionText(v, z.CENTER_DIALOG_REGION, im))
                || /重置副本|元宝/.test(regionText(v, z.RESET_DIALOG_REGION, im));
            out.zReport = has(v, "扫荡战报", z.REPORT_TITLE_REGION, im);
            out.zPanel = /次数.*[0-5]\/5/.test(regionText(v, z.ATTEMPT_REGION, im));
            out.zMap = has(v, "主线副本", z.MAP_TAB_REGION, im)
                || has(v, "跳过剧情", z.MAP_SKIP_REGION, im);
            out.zStage = has(v, "排行榜", z.STAGE_RANK_REGION, im);
        }
        out.blocked = out.blocked || out.mailClaim || out.mailClose || out.mailReward
            || out.again || out.xPanel || out.xReward || out.xResult || out.xResultDialog || out.jPanel || out.jReward
            || out.zDialog || out.zReport || out.zPanel || out.zMap || out.zStage;
        return out;
    }
    function landscape(im) {
        if (!im || im.getWidth() <= im.getHeight()) return false;
        var ratio = im.getWidth() / im.getHeight();
        return Math.abs(ratio - 2772 / 1280) < 0.22;
    }
    function emulatorFrame(im) {
        return !!im && im.getWidth && im.getHeight
            && im.getWidth() === 960 && im.getHeight() === 540;
    }
    function strictHome(im, state) {
        if (!landscape(im)) return false;
        var v = sgs.vision, a = sgs.ANCHOR, roi = sgs.ROI && sgs.ROI.playerInfo;
        if (!a || !a.region || !roi || !roi.physical || !roi.energy || state.blocked) return false;
        if (!v.find(a.image, Math.max(0.85, a.threshold || 0), a.region, im)) return false;
        function fraction(rect) {
            var m = regionText(v, rect, im).match(/(\d+)\/(\d+)/);
            return !!m && Number(m[2]) > 0;
        }
        return fraction(roi.physical) && fraction(roi.energy);
    }
    function homeReady(img) {
        var im = img || sgs.vision.frame(true);
        if (emulatorFrame(im)) {
            lastMode = "emu";
            return !!(sgs.dailyRecoveryEmu && sgs.dailyRecoveryEmu.homeReady(im));
        }
        lastMode = "real";
        if (!landscape(im)) return false;
        return strictHome(im, inspect(im));
    }
    function externalApp() {
        if (typeof currentPackage !== "function") return true;
        var pkg;
        try { pkg = currentPackage(); } catch (e) { return true; }
        // 前台未知同样不能授权点击，不能把相册中的游戏截图当作可操作游戏。
        return pkg !== sgs.game.PKG;
    }
    function ensureHome(lastTaskId, checkCancelled, initial) {
        var v = sgs.vision, start = new Date().getTime(), consecutive = 0;
        lastMode = "unknown";
        // initial is retained for callers; login is always performed manually.
        var ts = sgs.tasks || {}, x = ts.xiaoqiao;
        var j = ts.junqing, z = ts.zhuxian;
        function check() { throwCancelled(checkCancelled); }
        function pause() { sleep(700); check(); }
        function tap(point) {
            check();
            if (externalApp()) return false;
            v.tap(point[0], point[1], 0);
            return true;
        }
        for (var attempt = 0; attempt < 12 && new Date().getTime() - start < 30000; attempt++) {
            check();
            if (externalApp()) return false;
            var im = v.frame(true);
            check();
            if (!im) return false;
            if (emulatorFrame(im)) {
                lastMode = "emu";
                if (!sgs.dailyRecoveryEmu) return false;
                return sgs.dailyRecoveryEmu.ensureHome(lastTaskId, checkCancelled, im);
            }
            lastMode = "real";
            if (!landscape(im) || externalApp()) return false;
            var state = inspect(im);
            check();
            var ready = strictHome(im, state);
            check();
            if (externalApp()) return false;
            if (ready) {
                consecutive++;
                if (consecutive >= 2) return true;
                pause();
                continue;
            }
            consecutive = 0;
            if (externalApp()) return false;
            var point = null;
            // Login, relogin and notices require manual intervention, even over known panels.
            if (state.exception) return false;
            // Dialogs take priority over every background panel.
            if (state.again) {
                if (lastTaskId !== "xiaoqiao" || !state.cancel) return false;
                var r = state.cancelRect;
                point = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
            } else if (state.zDialog) return false;
            else if (lastTaskId === "mail" && state.mailClaim && state.mailClose) {
                point = [state.mailClose.x, state.mailClose.y];
            } else if (lastTaskId === "xiaoqiao" && state.xReward) point = x.BLANK_TAP;
            else if (lastTaskId === "xiaoqiao" && state.xResultDialog) point = x.RESULT_CLOSE;
            else if (lastTaskId === "xiaoqiao" && state.xPanel && !state.xResult) point = x.PANEL_CLOSE;
            else if (lastTaskId === "junqing" && state.jReward) point = j.BLANK;
            else if (lastTaskId === "junqing" && state.jPanel) point = j.CLOSE_X;
            else if (lastTaskId === "zhuxian" && (state.zReport || state.zPanel)) point = z.BLUE_X;
            else if (lastTaskId === "zhuxian" && (state.zMap || state.zStage)) point = z.BACK_ARROW;
            if (!point || !tap(point)) return false;
            pause();
        }
        check();
        return false;
    }
    function supportsTask(id) {
        if (lastMode !== "emu") return true;
        return !!(sgs.dailyRecoveryEmu && sgs.dailyRecoveryEmu.supportsTask(id));
    }
    function stopAfterTask(id, status) {
        if (status !== "failed" && status !== "unconfirmed") return false;
        // 模拟器第一阶段只串联邮件→小乔；邮件结果不明也不能继续点小乔。
        if (lastMode === "emu") return true;
        // 消费型长流程失败时可能仍在游戏内运行；即使回城也不继续或重试。
        return id === "xiaoqiao" || id === "zhuxian";
    }
    return {
        homeReady: homeReady,
        ensureHome: ensureHome,
        supportsTask: supportsTask,
        stopAfterTask: stopAfterTask
    };
})();


// ===== src/daily.js =====

// 一键日常：保存选择和顺序，逐步确认页面，记录业务结果；不自动重试消费任务。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.daily = {
    FILE: "/sdcard/Download/autosgs-logs/daily-plan.json",
    RESULT_FILE: "/sdcard/Download/autosgs-logs/daily-last-result.json",
    CATALOG: [
        { id: "mail", name: "邮件", description: "全部领取；不消耗元宝" },
        { id: "xiaoqiao", name: "小乔日常", description: "游戏助手一键日常；会消耗元宝" },
        { id: "playerinfo", name: "玩家信息", description: "只读取昵称、等级和资源" },
        { id: "junqing", name: "紧急军情", description: "一键挑战；消耗体力" },
        { id: "zhuxian", name: "主线副本", description: "消耗体力；日常中不花元宝重置，0 次则跳过" }
    ],

    info: function (id) {
        for (var i = 0; i < this.CATALOG.length; i++) if (this.CATALOG[i].id === id) return this.CATALOG[i];
        return null;
    },
    defaultPlan: function () {
        var plan = [];
        for (var i = 0; i < this.CATALOG.length; i++) {
            var id = this.CATALOG[i].id;
            plan.push({ id: id, enabled: id === "mail" || id === "xiaoqiao" });
        }
        return plan;
    },
    validatePlan: function (plan) {
        if (Object.prototype.toString.call(plan) !== "[object Array]") throw new Error("日常方案必须是任务列表");
        var out = [], seen = {};
        for (var i = 0; i < plan.length; i++) {
            var item = plan[i];
            if (!item || typeof item.id !== "string" || !this.info(item.id) || typeof item.enabled !== "boolean") throw new Error("日常方案含无效任务或开关");
            if (seen[item.id]) throw new Error("日常方案含重复任务 " + item.id);
            seen[item.id] = true;
            out.push({ id: item.id, enabled: item.enabled });
        }
        // 新增或省略的任务默认不选，不能让配置升级自动增加资源消费。
        for (var j = 0; j < this.CATALOG.length; j++) {
            var id = this.CATALOG[j].id;
            if (!seen[id]) out.push({ id: id, enabled: false });
        }
        return out;
    },
    _guard: function (file) {
        if (file !== this.FILE && file !== this.RESULT_FILE) throw new Error("非日常配置路径");
        var expected = file.replace("/sdcard/", "/storage/emulated/0/");
        if (String(new java.io.File(file).getCanonicalPath()) !== expected
            || String(new java.io.File(file + ".tmp").getCanonicalPath()) !== expected + ".tmp") throw new Error("日常文件路径异常");
    },
    _write: function (file, value) {
        this._guard(file);
        files.ensureDir("/sdcard/Download/autosgs-logs/");
        var tmp = file + ".tmp";
        files.write(tmp, JSON.stringify(value, null, 2));
        if (!new java.io.File(tmp).renameTo(new java.io.File(file))) throw new Error("日常文件保存失败，保留原文件");
    },
    loadPlan: function () {
        if (!files.exists(this.FILE)) return this.defaultPlan();
        this._guard(this.FILE);
        var saved = JSON.parse(String(files.read(this.FILE)));
        if (!saved || saved.version !== 1) throw new Error("日常配置版本无效，请打开设置检查并保存");
        return this.validatePlan(saved.items);
    },
    savePlan: function (plan) {
        if (sgs.ui && sgs.ui.isBusy()) throw new Error("任务运行中，请停止后再修改日常方案");
        var items = this.validatePlan(plan);
        this._write(this.FILE, { version: 1, items: items });
        return items;
    },
    planLabel: function (plan) {
        plan = this.validatePlan(plan || this.loadPlan());
        var names = [];
        for (var i = 0; i < plan.length; i++) if (plan[i].enabled) names.push(this.info(plan[i].id).name);
        return names.length ? names.join(" → ") : "未选择任务";
    },
    _cancelled: function (options) {
        if (options.isCancelled && options.isCancelled()) return true;
        try { return java.lang.Thread.currentThread().isInterrupted(); } catch (e) { return false; }
    },
    _check: function (options) {
        if (this._cancelled(options)) {
            var e = new Error("日常已停止");
            e.cancelled = true;
            throw e;
        }
    },
    _result: function (id, value) {
        if (id === "playerinfo") {
            var fields = ["nickname", "level", "combat_power", "physical", "energy", "sycee", "jade"], missing = [];
            for (var i = 0; i < fields.length; i++) {
                var cell = value && value[fields[i]], v = cell && cell.value, valid = false;
                if (fields[i] === "nickname") valid = typeof v === "string" && !!v.replace(/\s+/g, "");
                else if (fields[i] === "physical" || fields[i] === "energy") {
                    valid = !!v && typeof v.current === "number" && isFinite(v.current) && v.current >= 0 && Math.floor(v.current) === v.current
                        && typeof v.max === "number" && isFinite(v.max) && v.max > 0 && Math.floor(v.max) === v.max;
                } else {
                    valid = typeof v === "number" && isFinite(v) && v >= 0;
                    if (fields[i] === "level") valid = valid && v > 0 && Math.floor(v) === v;
                }
                if (!valid) missing.push(fields[i]);
            }
            return { status: missing.length ? "failed" : "success", message: missing.length ? "字段未读到：" + missing.join("、") : "7 个字段读取完成" };
        }
        if (value && (value.status === "success" || value.status === "skipped" || value.status === "unconfirmed" || value.status === "failed")) {
            return { status: value.status, message: String(value.message || "") };
        }
        return { status: "unconfirmed", message: "任务未返回可确认的业务结果，不计入成功" };
    },
    _finish: function (report) {
        report.endedAt = new Date().getTime();
        report.durationMs = report.endedAt - report.startedAt;
        var counts = { success: 0, skipped: 0, unconfirmed: 0, failed: 0, not_run: 0, cancelled: 0 };
        for (var i = 0; i < report.items.length; i++) counts[report.items[i].status]++;
        report.counts = counts;
        if (!report.status) {
            if (!report.items.length) report.status = "empty";
            else if (report.aborted || counts.failed || counts.unconfirmed || counts.not_run) report.status = counts.success || counts.skipped ? "partial" : "failed";
            else report.status = "success";
        }
        try { this._write(this.RESULT_FILE, report); } catch (e) { sgs.log.w("保存日常结果失败 " + e); }
        return report;
    },
    lastSummary: function () {
        try {
            if (!files.exists(this.RESULT_FILE)) return "暂无日常执行记录";
            this._guard(this.RESULT_FILE);
            var report = JSON.parse(String(files.read(this.RESULT_FILE)));
            if (!report || report.version !== 1 || !report.counts) return "最近结果不可读";
            return this.formatReport(report);
        } catch (e) { return "最近结果不可读"; }
    },
    formatReport: function (report) {
        if (!report) return "暂无日常结果";
        if (report.status === "empty") return "未选择日常任务";
        var c = report.counts;
        var text = "成功 " + c.success + " / 跳过 " + c.skipped;
        if (c.unconfirmed) text += " / 待确认 " + c.unconfirmed;
        if (c.failed) text += " / 失败 " + c.failed;
        if (c.not_run) text += " / 未执行 " + c.not_run;
        if (report.status === "cancelled") text = "已停止 · " + text;
        return text;
    },
    run: function (options) {
        options = options || {};
        // 配置损坏直接失败；不能悄悄退回会消耗元宝的默认方案。
        var plan = options.plan ? this.validatePlan(options.plan) : this.loadPlan();
        var report = { version: 1, startedAt: new Date().getTime(), plan: plan, items: [], aborted: false };
        for (var p = 0; p < plan.length; p++) if (plan[p].enabled) {
            report.items.push({ id: plan[p].id, name: this.info(plan[p].id).name, status: "not_run", message: "尚未执行" });
        }
        var self = this, previous = null;
        function cancelled() { return self._cancelled(options); }
        function stopRemaining(from, reason) {
            for (var n = from; n < report.items.length; n++) report.items[n].message = reason;
        }
        for (var i = 0; i < report.items.length; i++) {
            var item = report.items[i], taskStarted = false;
            try {
                this._check(options);
                if (options.onTaskProgress) options.onTaskProgress(i + 1, report.items.length, item, "确认主城", "检查页面，尚未开始本项操作");
                if (!sgs.dailyRecovery.ensureHome(previous, cancelled, i === 0)) {
                    report.aborted = true;
                    report.error = "未确认可操作主城，停止后续任务";
                    stopRemaining(i, report.error);
                    break;
                }
                this._check(options);
                if (typeof sgs.dailyRecovery.supportsTask === "function"
                    && !sgs.dailyRecovery.supportsTask(item.id)) {
                    report.aborted = true;
                    report.error = "当前设备尚未实现该任务的安全边界：" + item.name;
                    stopRemaining(i, report.error);
                    break;
                }
                item.startedAt = new Date().getTime();
                if (options.onProgress) options.onProgress(i + 1, report.items.length, item);
                sgs.log.i("--- 日常 " + (i + 1) + "/" + report.items.length + "：" + item.name + " ---");
                var task = sgs.tasks[item.id];
                if (!task || typeof task.run !== "function") throw new Error("任务模块不存在 " + item.id);
                taskStarted = true;
                var taskOptions = {
                    checkCancelled: function () { self._check(options); },
                    onProgress: function (phase, detail) {
                        self._check(options);
                        if (options.onTaskProgress) options.onTaskProgress(i + 1, report.items.length, item, phase, detail);
                    }
                };
                if (item.id === "zhuxian") taskOptions.allowReset = false;
                var raw = task.run(taskOptions);
                this._check(options);
                var result = this._result(item.id, raw);
                item.status = result.status;
                item.message = result.message;
            } catch (e) {
                if ((e && e.cancelled) || cancelled()) {
                    if (taskStarted) item.status = "cancelled";
                    item.message = "用户停止";
                    stopRemaining(i + 1, "前序任务已停止");
                    report.status = "cancelled";
                    break;
                }
                item.message = String(e);
                if (!taskStarted) {
                    report.aborted = true;
                    report.error = "任务开始前检查失败：" + e;
                    stopRemaining(i + 1, report.error);
                    break;
                }
                item.status = "failed";
                sgs.log.e(item.name + " 失败: " + e);
            } finally {
                item.endedAt = new Date().getTime();
                item.durationMs = item.endedAt - (item.startedAt || item.endedAt);
            }
            previous = item.id;
            try {
                this._check(options);
                if (options.onTaskProgress) options.onTaskProgress(i + 1, report.items.length, item, "恢复主城", "核对任务结束页面，无法确认则停止后续步骤");
                var home = sgs.dailyRecovery.ensureHome(item.id, cancelled, false);
                this._check(options);
                item.homeRecovered = home;
                if (!home) {
                    report.aborted = true;
                    report.error = "未能从" + item.name + "恢复主城，后续任务不执行";
                    item.resultBeforeRecovery = item.status;
                    item.status = "failed";
                    item.message += "；恢复主城失败";
                    stopRemaining(i + 1, report.error);
                    break;
                }
                // 失败/未确认时是否继续由恢复策略决定；模拟器链对任何此类结果都中止。
                var uncertain = item.status === "failed" || item.status === "unconfirmed";
                var stopUncertain = typeof sgs.dailyRecovery.stopAfterTask === "function"
                    ? sgs.dailyRecovery.stopAfterTask(item.id, item.status)
                    : uncertain && (item.id === "xiaoqiao" || item.id === "zhuxian");
                if (stopUncertain) {
                    report.aborted = true;
                    report.error = item.name + "结果未确认，停止后续任务以避免交叉执行";
                    stopRemaining(i + 1, report.error);
                    break;
                }
            } catch (recoveryError) {
                if ((recoveryError && recoveryError.cancelled) || cancelled()) {
                    report.status = "cancelled";
                    stopRemaining(i + 1, "恢复期间用户停止");
                } else {
                    report.aborted = true;
                    report.error = "恢复主城异常：" + recoveryError;
                    item.resultBeforeRecovery = item.status;
                    item.status = "failed";
                    item.message += "；" + report.error;
                    stopRemaining(i + 1, report.error);
                }
                break;
            }
            sgs.log.i("日常结果 " + item.name + "：" + item.status + " " + item.message);
        }
        return this._finish(report);
    }
};


// ===== src/task-status.js =====

// Rhino ES5 task state only: no game calls and no storage access until first use.
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.taskStatus = (function () {
    var FILE = "/sdcard/Download/autosgs-logs/task-status.json";
    var loaded = false, active = null, records = [], owner = null, serial = 0;
    // One reentrant lock protects state checks, mutation, and the shared .tmp write.
    // Host VM tests may have no java.util; Android workers share this Java lock.
    var lock = null;
    try {
        if (typeof java !== "undefined" && java.util && java.util.concurrent && java.util.concurrent.locks && java.util.concurrent.locks.ReentrantLock) lock = new java.util.concurrent.locks.ReentrantLock();
    } catch (noJavaLock) {}
    function synchronized(operation) {
        return function () {
            if (lock) lock.lock();
            try { return operation.apply(this, arguments); }
            finally { if (lock) lock.unlock(); }
        };
    }
    var names = { running: "运行中", finishing: "收尾中", stopping: "正在停止", success: "成功", skipped: "已跳过", unconfirmed: "待确认", failed: "失败", stopped: "已停止" };
    var phases = { starting: "开始任务", running: "执行中", preparing: "准备中", recovery: "恢复主城", finishing: "收尾中", stopping: "正在停止" };
    function now() { return new Date().getTime(); }
    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function terminal(status) { return status === "success" || status === "skipped" || status === "unconfirmed" || status === "failed" || status === "stopped"; }
    function warn(error) { try { if (sgs.log && sgs.log.w) sgs.log.w("任务状态存储失败 " + error); } catch (ignored) {} }
    function storage() {
        try { return typeof files !== "undefined" && files && typeof java !== "undefined" && java && java.io && java.io.File && typeof files.exists === "function" && typeof files.read === "function" && typeof files.write === "function" && typeof files.ensureDir === "function"; }
        catch (e) { return false; }
    }
    function guard() {
        var expected = FILE.replace("/sdcard/", "/storage/emulated/0/");
        if (String(new java.io.File(FILE).getCanonicalPath()) !== expected || String(new java.io.File(FILE + ".tmp").getCanonicalPath()) !== expected + ".tmp") throw new Error("任务状态文件路径异常");
    }
    function snapshot(record) {
        if (!record) return null;
        var copy = clone(record);
        if (!terminal(copy.status)) copy.durationMs = Math.max(0, now() - copy.startedAt);
        return copy;
    }
    function save() {
        if (!storage()) return;
        try {
            guard();
            files.ensureDir("/sdcard/Download/autosgs-logs/");
            guard();
            files.write(FILE + ".tmp", JSON.stringify({ version: 1, active: snapshot(active), history: records }, null, 2));
            guard();
            if (!new java.io.File(FILE + ".tmp").renameTo(new java.io.File(FILE))) throw new Error("任务状态保存失败，保留原文件");
        } catch (e) { warn(e); }
    }
    function number(value) { return typeof value === "number" && isFinite(value) && value >= 0; }
    function parseRecord(value, isActive) {
        if (!value || typeof value.runId !== "string" || !value.runId || typeof value.id !== "string" || typeof value.label !== "string" || typeof value.phase !== "string" || typeof value.message !== "string" || !number(value.startedAt) || !number(value.updatedAt) || !number(value.durationMs) || Object.prototype.toString.call(value.items) !== "[object Array]" || (isActive ? (value.status !== "running" && value.status !== "finishing" && value.status !== "stopping") || value.endedAt !== null : !terminal(value.status) || !number(value.endedAt))) throw new Error("任务状态记录损坏");
        return { runId: value.runId, id: value.id, label: value.label, status: value.status, phase: value.phase, message: value.message, startedAt: value.startedAt, updatedAt: value.updatedAt, endedAt: value.endedAt, durationMs: value.durationMs, items: clone(value.items) };
    }
    function load() {
        if (loaded) return;
        loaded = true;
        if (!storage()) return;
        try {
            guard();
            if (!files.exists(FILE)) return;
            var data = JSON.parse(String(files.read(FILE))), next = [], seen = {}, i;
            if (!data || data.version !== 1 || Object.prototype.toString.call(data.history) !== "[object Array]" || !(data.active === null || (data.active && typeof data.active === "object"))) throw new Error("任务状态配置损坏");
            for (i = 0; i < data.history.length; i++) {
                var record = parseRecord(data.history[i], false);
                if (!seen["$" + record.runId]) { next.push(record); seen["$" + record.runId] = true; }
            }
            var interrupted = data.active === null ? null : parseRecord(data.active, true);
            records = next.slice(0, 20);
            if (interrupted) {
                interrupted.status = "unconfirmed";
                interrupted.message = "上次运行没有结束记录，结果未确认";
                interrupted.endedAt = Math.max(now(), interrupted.updatedAt, interrupted.startedAt);
                interrupted.updatedAt = interrupted.endedAt;
                interrupted.durationMs = Math.max(0, interrupted.endedAt - interrupted.startedAt);
                records = [interrupted].concat(records.filter(function (r) { return r.runId !== interrupted.runId; })).slice(0, 20);
                save();
            }
        } catch (e) { records = []; active = null; warn(e); }
    }
    function owns(token) { return active && token !== null && typeof token !== "undefined" && token === owner; }
    function update(token, status, phase, detail) {
        load();
        if (!owns(token) || active.status === "stopping") return false;
        active.status = status; active.phase = phase;
        if (typeof detail !== "undefined") active.message = String(detail === null ? "" : detail);
        active.updatedAt = now(); save(); return true;
    }
    var api = {
        begin: function (token, task) {
            load();
            if (token === null || typeof token === "undefined" || !task || typeof task.id !== "string" || typeof task.label !== "string") return false;
            var time = now();
            owner = token;
            active = { runId: String(time) + "-" + (++serial), id: task.id, label: task.label, status: "running", phase: "starting", message: "", startedAt: time, updatedAt: time, endedAt: null, durationMs: 0, items: [] };
            // Avoid collisions with loaded history when a host clock has not advanced.
            while (records.some(function (r) { return r.runId === active.runId; })) active.runId = String(time) + "-" + (++serial);
            save(); return snapshot(active);
        },
        step: function (token, phase, detail) { return update(token, "running", String(phase || "running"), detail); },
        finishing: function (token, detail) { return update(token, "finishing", "finishing", detail); },
        stopping: function (token) { return update(token, "stopping", "stopping", "用户请求停止"); },
        finish: function (token, status, message, items) {
            load();
            if (!owns(token) || !terminal(status)) return false;
            if (active.status === "stopping" && status !== "stopped") return false;
            var copied;
            try { copied = typeof items === "undefined" ? active.items : clone(items); } catch (e) { return false; }
            if (Object.prototype.toString.call(copied) !== "[object Array]") return false;
            active.status = status; active.message = String(message || ""); active.items = copied;
            active.endedAt = Math.max(now(), active.startedAt); active.updatedAt = active.endedAt;
            active.durationMs = active.endedAt - active.startedAt;
            records.unshift(active); records = records.slice(0, 20); active = null; owner = null;
            save(); return snapshot(records[0]);
        },
        current: function () { load(); return snapshot(active || records[0]); },
        history: function () { load(); return clone(records); },
        title: function (record) { record = record || this.current(); return record ? (names[record.status] || "未确认") + "·" + record.label : "暂无任务"; },
        detail: function (record) {
            record = record || this.current();
            if (!record) return "暂无执行记录";
            var duration = terminal(record.status) ? record.durationMs : Math.max(0, now() - record.startedAt);
            return (record.message || phases[record.phase] || record.phase || names[record.status] || "未确认") + " · 总耗时 " + (duration / 1000).toFixed(1) + " 秒";
        }
    };
    for (var method in api) if (Object.prototype.hasOwnProperty.call(api, method)) api[method] = synchronized(api[method]);
    return api;
}());


// ===== src/ui.js =====

// ui.js —— 悬浮球 / 快捷圆盘 / 完整面板
// 纯 Java View + WindowManager 直挂（floaty 在本机不可用，会 NPE）
// 颜色统一走 hex()：Rhino 把 0xFFxxxxxx 当大数传 int 会溢出，必须转有符号 int
sgs = (typeof sgs === "undefined") ? {} : sgs;

sgs.ui = {
    _wm: null, _main: null, _ctx: null, dp: 1,

    ballView: null, ballLp: null,
    _views: [], _disposed: false,
    dockView: null,
    panelView: null, dailySettingsView: null, statusBadgeView: null, resultsView: null,
    _statusTv: null, _logTv: null, _taskStatusTv: null, _statusTick: null,

    _thread: null, _t0: 0, _tick: null, _lastResult: "", _token: null,

    C: {
        ballOff: "FF121821", ballOn: "FF3A2410",
        gold: "FFE8B349", goldDim: "FF7C6027",
        bg: "FF0B0F14", card: "FF161C24", line: "FF232B35",
        text: "FFEDF1F5", sub: "FF8A94A2",
        ok: "FF3DDC84", busy: "FFFF9A3C", danger: "FFE05555"
    },

    TASKS: [
        { id: "playerinfo", icon: "人", title: "读取玩家信息", desc: "昵称 · 等级 · 战力 · 资源", color: "FF2B6CB0" },
        { id: "mail", icon: "邮", title: "邮件全部领取", desc: "领完并关闭弹窗回主城", color: "FF2F7A57" },
        { id: "xiaoqiao", icon: "乔", title: "小乔 · 一键日常", desc: "开启日常并等完成（耗元宝）", color: "FF6C4FA8" },
        { id: "junqing", icon: "军", title: "紧急军情 · 一键挑战", desc: "三关一键挑战（耗体力约 30）", color: "FFA34A2A" },
        { id: "zhuxian", icon: "副", title: "主线副本扫荡", desc: "最新回扫荡 5 次（0 次时花 20 元宝重置）", color: "FF8A5A2B" },
        { id: "daily", icon: "全", title: "一键日常", desc: "邮件 → 小乔，依次跑完", color: "FFB8862B" },
        { id: "shot", icon: "图", title: "截屏回传", desc: "把当前画面发到电脑", color: "FF46566B" },
        { id: "shanhe", icon: "河", title: "山河绘卷 · 安全巡检", desc: "识别置灰奖励并返回；可领分支待补帧", color: "FF7A4FA8" },
        { id: "summon-tiangong", icon: "工", title: "天工降世 · 免费敲击", desc: "仅用免费次数敲一次；冷却跳过", color: "FF8A5A2B" },
        { id: "summon-shenwai", icon: "化", title: "身外化身 · 免费转盘", desc: "仅用免费次数转一次；冷却跳过", color: "FF8A5A2B" }
    ],

    // ---------------- 基础设施 ----------------
    _init: function () {
        this._ctx = context;
        this.dp = context.getResources().getDisplayMetrics().density;
        this._wm = context.getSystemService(android.content.Context.WINDOW_SERVICE);
        this._main = new android.os.Handler(android.os.Looper.getMainLooper());
    },

    _post: function (fn) {
        if (!this._main) this._init();
        try {
            this._main.post(new java.lang.Runnable({
                run: function () {
                    try { fn(); } catch (e) {
                        try { sgs.log.e("UI异常 " + e); } catch (e2) { }
                    }
                }
            }));
        } catch (e) {
            try { sgs.log.e("post 失败 " + e); } catch (e2) { }
        }
    },

    // 退出回调必须等主线程移除窗口后才结束，不能只排一个随后失效的 JS 回调。
    _onMainSync: function (fn) {
        if (!this._main) this._init();
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) { fn(); return; }
        var latch = new java.util.concurrent.CountDownLatch(1);
        var interrupted = java.lang.Thread.interrupted();
        try {
            var accepted = this._main.post(new java.lang.Runnable({ run: function () {
                try { fn(); } catch (e) { sgs.log.e("清理窗口异常 " + e); }
                finally { latch.countDown(); }
            } }));
            if (!accepted || !latch.await(3000, java.util.concurrent.TimeUnit.MILLISECONDS)) sgs.log.w("等待窗口清理超时");
        } finally { if (interrupted) java.lang.Thread.currentThread().interrupt(); }
    },

    _attachWindow: function (view, lp, kind, field) {
        var self = this;
        view.setTag("auto-sgs:" + kind);
        lp.setTitle("auto-sgs:" + kind);
        this._post(function () {
            // hide/dispose 可能发生在 addView 回调执行之前。
            if (self._disposed || self[field] !== view) return;
            try { self._wm.addView(view, lp); self._views.push(view); }
            catch (e) {
                if (self[field] === view) self[field] = null;
                sgs.log.e("添加悬浮窗失败 " + kind + " " + e);
            }
        });
    },

    _viewIndex: function (view) {
        for (var i = 0; i < this._views.length; i++) {
            if (this._views[i] === view) return i;
            try { if (this._views[i].equals(view)) return i; } catch (e) { }
        }
        return -1;
    },

    _removeWindowNow: function (view) {
        if (!view) return;
        try {
            if (view.isAttachedToWindow()) this._wm.removeViewImmediate(view);
            var i = this._viewIndex(view);
            if (i >= 0) this._views.splice(i, 1);
        } catch (e) { sgs.log.w("移除悬浮窗失败 " + e); }
    },

    _removeWindow: function (view) {
        var self = this;
        this._post(function () { self._removeWindowNow(view); });
    },

    // API 29+ 的公开接口，只列举本应用进程的窗口，不操作其他应用窗口。
    recoverOrphans: function () {
        var self = this, removed = 0;
        this._onMainSync(function () {
            try {
                // WindowInspector 是 API 29+；旧系统没有这个只读枚举接口。
                if (!android.view.inspector || !android.view.inspector.WindowInspector) return;
                var roots = android.view.inspector.WindowInspector.getGlobalWindowViews();
                var candidates = [];
                for (var i = 0; i < roots.size(); i++) {
                    var view = roots.get(i);
                    if (self._viewIndex(view) >= 0) continue;
                    var lp = view.getLayoutParams();
                    if (!lp || lp.type != self._overlayType()) continue;
                    var tag = String(view.getTag());
                    var owned = tag === "auto-sgs:ball" || tag === "auto-sgs:dock" || tag === "auto-sgs:panel" || tag === "auto-sgs:daily-settings" || tag === "auto-sgs:status" || tag === "auto-sgs:results";
                    // 兼容旧版无标签的球：同时匹配类型、文字、尺寸、背景形状及颜色。
                    if (!owned && view instanceof android.widget.TextView && String(view.getText()) === "三"
                        && lp.width === self.px(54) && lp.height === self.px(54)) {
                        var bg = view.getBackground();
                        if (bg instanceof android.graphics.drawable.GradientDrawable
                            && bg.getShape() === android.graphics.drawable.GradientDrawable.OVAL && bg.getColor()) {
                            var color = bg.getColor().getDefaultColor();
                            owned = (color === self.hex(self.C.bg) || color === self.hex(self.C.ballOn))
                                && view.getCurrentTextColor() === self.hex("FFF2E2C0");
                        }
                    }
                    if (owned) candidates.push(view);
                }
                if (candidates.length > 64) throw new Error("匹配数量异常，保留所有窗口等待检查");
                for (var c = 0; c < candidates.length; c++) {
                    self._removeWindowNow(candidates[c]);
                    if (!candidates[c].isAttachedToWindow()) removed++;
                }
            } catch (e) { sgs.log.w("检查本项目残留窗口失败 " + e); }
        });
        sgs.log.i("清理本项目残留悬浮窗 " + removed + " 个");
        return removed;
    },

    dispose: function () {
        this._disposed = true;
        this._stopTick();
        if (this._statusTick) { try { clearInterval(this._statusTick); } catch (e) { } this._statusTick = null; }
        if (sgs.statusUI) sgs.statusUI.stop();
        this.ballView = null; this.ballLp = null;
        this.dockView = null; this.panelView = null; this.dailySettingsView = null;
        this._statusTv = null; this._logTv = null; this._taskStatusTv = null;
        this.statusBadgeView = null; this.resultsView = null;
        var self = this;
        this._onMainSync(function () {
            var views = self._views.slice();
            for (var i = 0; i < views.length; i++) self._removeWindowNow(views[i]);
        });
    },

    px: function (v) { return Math.round(v * this.dp); },

    hex: function (h) {
        var v = parseInt(String(h).replace("#", ""), 16);
        if (v > 2147483647) v = v - 4294967296;
        return v;
    },

    _overlayType: function () {
        var types = android.view.WindowManager.LayoutParams;
        // API 26 以下没有 TYPE_APPLICATION_OVERLAY；访问缺失字段在 Rhino 中会抛错。
        try {
            if (types.TYPE_APPLICATION_OVERLAY) return types.TYPE_APPLICATION_OVERLAY;
        } catch (e) { }
        return types.TYPE_PHONE;
    },

    _lp: function (w, h, x, y, gravity) {
        var lp = new android.view.WindowManager.LayoutParams();
        lp.type = this._overlayType();
        lp.format = android.graphics.PixelFormat.RGBA_8888;
        lp.flags = android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            | android.view.WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
            | android.view.WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        lp.gravity = gravity || (android.view.Gravity.BOTTOM | android.view.Gravity.END);
        lp.x = x; lp.y = y;
        lp.width = w; lp.height = h;
        return lp;
    },

    _shape: function (fillHex, strokeHex, strokeDp, radiusDp) {
        var gd = new android.graphics.drawable.GradientDrawable();
        if (radiusDp === -1) {
            gd.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        } else {
            gd.setShape(android.graphics.drawable.GradientDrawable.RECTANGLE);
            gd.setCornerRadius(this.px(radiusDp));
        }
        gd.setColor(this.hex(fillHex));
        if (strokeHex) gd.setStroke(this.px(strokeDp), this.hex(strokeHex));
        return gd;
    },

    _tv: function (txt, sizeSp, colorHex, bold) {
        var tv = new android.widget.TextView(this._ctx);
        tv.setText(txt);
        tv.setTextSize(sizeSp);
        tv.setTextColor(this.hex(colorHex));
        tv.setIncludeFontPadding(false);
        tv.setGravity(android.view.Gravity.CENTER_VERTICAL);
        if (bold) tv.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return tv;
    },

    _v: function (w, h) {
        var v = new android.view.View(this._ctx);
        v.setLayoutParams(new android.widget.LinearLayout.LayoutParams(w, h));
        return v;
    },

    _margins: function (v, l, t, r, b) {
        var lp = v.getLayoutParams();
        if (!lp) lp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(this.px(l), this.px(t), this.px(r), this.px(b));
        v.setLayoutParams(lp);
        return v;
    },

    // ---------------- 悬浮球 ----------------
    showBall: function () {
        var self = this;
        this._post(function () { self._showBall(); });
    },

    _showBall: function () {
        if (this._disposed || this.ballView) return;
        if (!this._ctx) this._init();
        var self = this;

        var tv = new android.widget.TextView(this._ctx);
        tv.setText("三");
        tv.setTextSize(19);
        tv.setTextColor(this.hex("FFF2E2C0"));
        tv.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        tv.setGravity(android.view.Gravity.CENTER);
        tv.setIncludeFontPadding(false);
        tv.setBackground(this._shape(this.C.bg, this.C.gold, 1.5, -1));
        tv.setElevation(this.px(6));

        var size = this.px(54);
        var lp = this._lp(size, size, this.px(6), this.px(150));
        this.ballLp = lp;

        var sx = 0, sy = 0, bx = lp.x, by = lp.y, moved = false, tDown = 0;
        tv.setOnTouchListener(new android.view.View.OnTouchListener({
            onTouch: function (v, ev) {
                if (self._disposed || self.ballView !== v) return true;
                var act = ev.getAction();
                if (act == 0) {
                    sx = ev.getRawX(); sy = ev.getRawY();
                    bx = self.ballLp.x; by = self.ballLp.y;
                    moved = false; tDown = new Date().getTime();
                    v.setAlpha(0.75);
                    return true;
                } else if (act == 2) {
                    var dx = ev.getRawX() - sx, dy = ev.getRawY() - sy;
                    if (Math.abs(dx) > 14 || Math.abs(dy) > 14) moved = true;
                    self.ballLp.x = Math.round(bx - dx);
                    self.ballLp.y = Math.round(by - dy);
                    try { self._wm.updateViewLayout(v, self.ballLp); } catch (e) { }
                    return true;
                } else if (act == 1 || act == 3) {
                    v.setAlpha(1.0);
                    if (!moved) {
                        if (self.isBusy()) { self.stopAll(); return true; }
                        var held = new Date().getTime() - tDown;
                        if (held > 480) { self.hideDock(); self.showPanel(); }
                        else { self.toggleDock(); }
                    }
                    return true;
                }
                return false;
            }
        }));

        this.ballView = tv;
        this._attachWindow(tv, lp, "ball", "ballView");
        this._startStatusTick();
        sgs.log.i("悬浮球已显示");
    },

    hideBall: function () {
        var v = this.ballView;
        if (!v) return;
        this.ballView = null;
        this.ballLp = null;
        this._removeWindow(v);
    },

    _paintBall: function (busy) {
        var v = this.ballView;
        if (!v) return;
        var self = this;
        this._post(function () {
            try {
                v.setText(busy ? "停" : "三");
                v.setBackground(self._shape(busy ? self.C.ballOn : self.C.bg, busy ? self.C.busy : self.C.gold, 1.5, -1));
            } catch (e) { }
        });
    },

    // ---------------- 快捷圆盘（轻点球）----------------
    toggleDock: function () {
        if (this.dockView) this.hideDock(); else this.showDock();
    },

    hideDock: function () {
        var v = this.dockView;
        if (!v) return;
        this.dockView = null;
        this._removeWindow(v);
    },

    showDock: function () {
        if (this.isBusy()) { toast("任务执行中，点悬浮球「停」可停止"); return; }
        if (this._disposed) return;
        if (!this._ctx) this._init();
        var self = this;
        if (this.dockView) return;
        if (this.panelView) { this.hidePanel(); return; }

        var W = this.px(210);
        var root = new android.widget.LinearLayout(this._ctx);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        root.setBackground(this._shape(this.C.bg, this.C.goldDim, 1, 14));
        root.setPadding(this.px(8), this.px(8), this.px(8), this.px(8));
        root.setElevation(this.px(10));

        // 第一行：信息 / 邮件 / 小乔
        root.addView(this._dockRow([this.TASKS[0], this.TASKS[1], this.TASKS[2]]));
        // 第二行：军情 / 一键日常 / 更多（截图改到面板里点，圆盘只留 6 格）
        var row2 = this._dockRow([this.TASKS[3], this.TASKS[4], null]);
        root.addView(row2);

        var lp = this._lp(W, -2, this.px(8), 0, android.view.Gravity.RIGHT | android.view.Gravity.CENTER_VERTICAL);
        this.dockView = root;
        this._attachWindow(root, lp, "dock", "dockView");
        sgs.log.i("快捷圆盘已展开");
    },

    _dockRow: function (items) {
        var row = new android.widget.LinearLayout(this._ctx);
        row.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        var lp = new android.widget.LinearLayout.LayoutParams(-1, -2);
        lp.setMargins(0, 0, 0, this.px(6));
        row.setLayoutParams(lp);

        for (var i = 0; i < items.length; i++) {
            row.addView(this._dockCell(items[i], i === 0));
        }
        return row;
    },

    // 每个格子单独成函数：回调闭包捕获的是本函数的参数 t，每次调用独立。
    // 原来在 for 循环里用 var t 建监听器，Rhino 无块作用域，循环结束后所有回调共用
    // 同一个 t（停在最后一项），导致「信息/邮件」都去启动小乔、「更多」那行读 null.id 报错。
    _dockCell: function (t, isFirst) {
        var self = this;
        var cell = new android.widget.LinearLayout(this._ctx);
        cell.setOrientation(android.widget.LinearLayout.VERTICAL);
        cell.setGravity(android.view.Gravity.CENTER);
        cell.setBackground(this._shape(this.C.card, this.C.line, 1, 10));
        cell.setPadding(this.px(4), this.px(6), this.px(4), this.px(6));
        cell.setClickable(true);
        var clp = new android.widget.LinearLayout.LayoutParams(this.px(60), this.px(52));
        if (!isFirst) clp.setMargins(this.px(6), 0, 0, 0);
        cell.setLayoutParams(clp);

        if (t) {
            var icon = this._tv(t.icon, 13, "FFFFFFFF", true);
            icon.setGravity(android.view.Gravity.CENTER);
            icon.setBackground(this._shape(t.color, null, 1, -1));
            var ilp = new android.widget.LinearLayout.LayoutParams(this.px(26), this.px(26));
            icon.setLayoutParams(ilp);
            cell.addView(icon);

            var lbl = this._tv(t.id === "playerinfo" ? "信息" : t.id === "mail" ? "邮件" : t.id === "xiaoqiao" ? "小乔" : t.id === "junqing" ? "军情" : t.id === "zhuxian" ? "副本" : t.id === "daily" ? "日常" : "截图", 9, this.C.sub, false);
            lbl.setGravity(android.view.Gravity.CENTER);
            var llp = new android.widget.LinearLayout.LayoutParams(-1, -2);
            llp.setMargins(0, this.px(5), 0, 0);
            lbl.setLayoutParams(llp);
            cell.addView(lbl);

            cell.setOnClickListener(new android.view.View.OnClickListener({
                onClick: function (v) {
                    if (self.isBusy()) { toast("任务执行中"); return; }
                    self.hideDock();
                    self.runTask(t.id, t.title);
                }
            }));
        } else {
            var more = this._tv("⋯", 16, this.C.gold, true);
            more.setGravity(android.view.Gravity.CENTER);
            more.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
            cell.addView(more);
            var mlbl = this._tv("更多", 9, this.C.sub, false);
            mlbl.setGravity(android.view.Gravity.CENTER);
            var mlp = new android.widget.LinearLayout.LayoutParams(-1, -2);
            mlp.setMargins(0, this.px(5), 0, 0);
            mlbl.setLayoutParams(mlp);
            cell.addView(mlbl);

            cell.setOnClickListener(new android.view.View.OnClickListener({
                onClick: function (v) { self.hideDock(); self.showPanel(); }
            }));
        }
        return cell;
    },

    // ---------------- 完整面板（长按球）----------------
    showPanel: function () {
        if (this.isBusy()) { toast("任务执行中，请看底部状态；点「停」可停止"); return; }
        if (this._disposed) return;
        if (!this._ctx) this._init();
        var self = this;
        if (this.panelView) { this.hidePanel(); return; }

        var W = this.px(250);
        var root = new android.widget.LinearLayout(this._ctx);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        root.setBackground(this._shape(this.C.bg, this.C.goldDim, 1, 14));
        root.setPadding(this.px(11), this.px(10), this.px(11), this.px(10));
        root.setElevation(this.px(12));

        // 标题行
        var head = new android.widget.LinearLayout(this._ctx);
        head.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);

        var dot = this._v(this.px(7), this.px(7));
        dot.setBackground(this._shape(this.isBusy() ? this.C.busy : this.C.ok, null, 1, -1));
        this._margins(dot, 0, 0, 7, 0);
        head.addView(dot);

        head.addView(this._tv("名将传 · 助手", 14, this.C.text, true));

        var st = this._tv(this.isBusy() ? "运行中" : "空闲", 10, this.C.sub, false);
        var slp = new android.widget.LinearLayout.LayoutParams(0, -2, 1);
        slp.setMargins(this.px(8), 0, 0, 0);
        st.setLayoutParams(slp);
        head.addView(st);
        this._statusTv = st;

        var close = this._tv("✕", 15, this.C.sub, false);
        close.setGravity(android.view.Gravity.CENTER);
        close.setLayoutParams(new android.widget.LinearLayout.LayoutParams(this.px(28), this.px(28)));
        close.setClickable(true);
        close.setOnClickListener(new android.view.View.OnClickListener({
            onClick: function (v) { self.hidePanel(); }
        }));
        head.addView(close);
        root.addView(head);

        var line = this._v(-1, this.px(1));
        line.setBackgroundColor(this.hex(this.C.line));
        this._margins(line, 0, 8, 0, 2);
        root.addView(line);

        if (sgs.taskStatus) {
            this._taskStatusTv = this._tv(sgs.taskStatus.title() + "\n" + sgs.taskStatus.detail(), 11, this.C.text, false);
            this._taskStatusTv.setPadding(0, this.px(8), 0, this.px(8));
            root.addView(this._taskStatusTv);
            var records = this._tv("执行状态与最近记录 ›", 12, this.C.gold, true);
            records.setPadding(0, this.px(8), 0, this.px(8));
            records.setClickable(true);
            records.setOnClickListener(new android.view.View.OnClickListener({ onClick: function () { self.showTaskResults(); } }));
            root.addView(records);
        }
        if (sgs.dailyUI) {
            var settings = this._tv("日常设置 · 勾选与排序 ›", 12, this.C.gold, true);
            settings.setPadding(0, this.px(10), 0, this.px(10));
            settings.setClickable(true);
            settings.setOnClickListener(new android.view.View.OnClickListener({
                onClick: function () { sgs.dailyUI.show(); }
            }));
            root.addView(settings);
        }
        // 任务行
        for (var i = 0; i < this.TASKS.length; i++) root.addView(this._row(this.TASKS[i]));

        // 日志区
        var logBox = new android.widget.LinearLayout(this._ctx);
        logBox.setOrientation(android.widget.LinearLayout.VERTICAL);
        logBox.setBackground(this._shape(this.C.card, this.C.line, 1, 10));
        logBox.setPadding(this.px(8), this.px(6), this.px(8), this.px(6));
        logBox.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        this._margins(logBox, 0, 8, 0, 0);

        var logTv = this._tv(this._tailLog(), 9, this.C.sub, false);
        logTv.setGravity(android.view.Gravity.LEFT);
        logTv.setTypeface(android.graphics.Typeface.MONOSPACE);
        logTv.setMaxLines(3);
        logTv.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        logBox.addView(logTv);
        this._logTv = logTv;
        root.addView(logBox);

        // 停止
        var stop = this._tv("停止当前任务", 13, "FFFFDCDC", true);
        stop.setGravity(android.view.Gravity.CENTER);
        stop.setBackground(this._shape("FF3A1C1F", "FF7A343A", 1, 9));
        stop.setPadding(0, this.px(10), 0, this.px(10));
        stop.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        this._margins(stop, 0, 8, 0, 0);
        stop.setClickable(true);
        stop.setOnClickListener(new android.view.View.OnClickListener({
            onClick: function (v) { self.stopAll(); }
        }));
        root.addView(stop);

        // 横屏空间有限，完整面板可滚动，避免新增设置把底部按钮挤出屏幕。
        var scroll = new android.widget.ScrollView(this._ctx);
        scroll.setFillViewport(true);
        scroll.addView(root);
        var height = Math.max(1, Math.min(this._ctx.getResources().getDisplayMetrics().heightPixels - this.px(32), this.px(600)));
        var lp = this._lp(W, height, this.px(8), 0, android.view.Gravity.RIGHT | android.view.Gravity.CENTER_VERTICAL);
        this.panelView = scroll;
        this._attachWindow(scroll, lp, "panel", "panelView");
        this._startTick();
        sgs.log.i("完整面板已展开");
    },

    hidePanel: function () {
        this._stopTick();
        var v = this.panelView;
        if (!v) return;
        this.panelView = null;
        this._statusTv = null;
        this._logTv = null; this._taskStatusTv = null;
        this._removeWindow(v);
    },

    _row: function (t) {
        var self = this;
        var row = new android.widget.LinearLayout(this._ctx);
        row.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        row.setBackground(this._shape(this.C.card, this.C.line, 1, 9));
        row.setPadding(this.px(9), this.px(8), this.px(9), this.px(8));
        row.setClickable(true);
        row.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        this._margins(row, 0, 6, 0, 0);

        var icon = this._tv(t.icon, 12, "FFFFFFFF", true);
        icon.setGravity(android.view.Gravity.CENTER);
        icon.setBackground(this._shape(t.color, null, 1, 7));
        icon.setLayoutParams(new android.widget.LinearLayout.LayoutParams(this.px(26), this.px(26)));
        row.addView(icon);

        var box = new android.widget.LinearLayout(this._ctx);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        var blp = new android.widget.LinearLayout.LayoutParams(0, -2, 1);
        blp.setMargins(this.px(9), 0, this.px(5), 0);
        box.setLayoutParams(blp);
        box.addView(this._tv(t.title, 13, this.C.text, true));
        var description = t.desc;
        if (t.id === "daily" && sgs.daily) {
            try { description = sgs.daily.planLabel(); }
            catch (e) { description = "配置需检查，请打开日常设置"; }
        }
        box.addView(this._tv(description, 9, this.C.sub, false));
        if (t.id === "daily" && sgs.daily) box.addView(this._tv(sgs.daily.lastSummary(), 9, this.C.sub, false));
        row.addView(box);

        var arrow = this._tv("›", 15, this.C.sub, false);
        arrow.setGravity(android.view.Gravity.CENTER);
        row.addView(arrow);

        row.setOnClickListener(new android.view.View.OnClickListener({
            onClick: function (v) {
                if (self.isBusy()) { toast("任务执行中"); return; }
                self.hidePanel();
                self.runTask(t.id, t.title);
            }
        }));
        return row;
    },

    _tailLog: function () {
        try {
            var all = (typeof LOGS !== "undefined") ? LOGS : [];
            var n = all.length;
            var lines = [];
            for (var i = Math.max(0, n - 3); i < n; i++) lines.push(String(all[i]).replace(/^\[[IE]\] /, ""));
            return lines.length ? lines.join("\n") : "（暂无日志）";
        } catch (e) { return "（日志不可用）"; }
    },

    // ---------------- 周期刷新 ----------------
    _startTick: function () {
        var self = this;
        this._stopTick();
        this._tick = setInterval(function () {
            self._post(function () { self._refresh(); });
        }, 900);
    },

    _stopTick: function () {
        if (this._tick) { try { clearInterval(this._tick); } catch (e) { } this._tick = null; }
    },

    _refresh: function () {
        if (this._taskStatusTv && sgs.taskStatus) {
            try { this._taskStatusTv.setText(sgs.taskStatus.title() + "\n" + sgs.taskStatus.detail()); } catch (e) { }
        }
        var busy = this.isBusy();
        if (this._statusTv) {
            try {
                this._statusTv.setText(busy ? "运行中" : (this._lastResult || "空闲"));
                this._statusTv.setTextColor(this.hex(busy ? this.C.busy : this.C.sub));
            } catch (e) { }
        }
        if (this._logTv) {
            try { this._logTv.setText(this._tailLog()); } catch (e) { }
        }
    },

    // 状态条的刷新不依赖完整面板是否展开。
    _startStatusTick: function () {
        if (!sgs.statusUI || !sgs.taskStatus || this._statusTick) return;
        var self = this;
        this._statusTick = setInterval(function () {
            if (!self._disposed) { sgs.statusUI.refresh(); self._post(function () { self._refresh(); }); }
        }, 900);
        sgs.statusUI.refresh();
    },
    _beginStatus: function (token, id, label) {
        if (!sgs.taskStatus) return;
        sgs.taskStatus.begin(token, { id: id, label: label || id });
        this._startStatusTick();
        if (sgs.statusUI) sgs.statusUI.refresh();
    },
    _stepStatus: function (token, phase, detail) {
        if (sgs.taskStatus) sgs.taskStatus.step(token, phase, detail);
        if (sgs.statusUI) sgs.statusUI.refresh();
    },
    _finishStatus: function (token, status, message, items) {
        if (sgs.taskStatus) sgs.taskStatus.finish(token, status, message, items);
        if (sgs.statusUI) sgs.statusUI.refresh();
    },
    showTaskResults: function () {
        if (this.isBusy()) { toast("任务执行中，请看底部状态；点悬浮球「停」可停止"); return; }
        if (sgs.statusUI) sgs.statusUI.showResults();
    },

    // ---------------- 执行 ----------------
    // 忙碌以线程是否存活为准，不能只看时间戳：
    // 小乔允许跑 420s，原来硬编码 300s 会把还在执行的任务判成空闲，后面进来的任务并行抢点击
    isBusy: function () {
        if (this._thread) {
            try { if (this._thread.isAlive()) return true; } catch (e) { }
        }
        if (!this._t0) return false;
        return (new Date().getTime() - this._t0) < 600000;
    },

    runTask: function (id, label) {
        var self = this;
        if (this.isBusy()) { toast("任务执行中"); return; }
        this.hideDock(); this.hidePanel();
        if (sgs.dailyUI) sgs.dailyUI.hide();
        if (id === "daily") { this.runDaily(label); return; }
        this._t0 = new Date().getTime();
        this._paintBall(true);
        var token = {};
        this._token = token;
        this._beginStatus(token, id, label || id);
        if (sgs.statusUI) sgs.statusUI.hideResults();
        this._thread = threads.start(function () {
            var t0 = new Date().getTime();
            var outcome = { status: "failed", message: "任务没有完成" };
            try {
                sgs.log.i("=== 开始 " + label + " ===");
                if (id === "shot") {
                    self._stepStatus(token, "截图回传", "正在截图并检查回传结果");
                    var sent = sgs.pushShot();
                    outcome = sent === true ? { status: "success", message: "截图已回传" }
                        : { status: "failed", message: sgs.lastShotError || "截图未回传，请检查电脑端地址和连接" };
                    toast(outcome.message);
                    self._lastResult = outcome.message;
                    return;
                }
                var task = sgs.tasks[id];
                if (!task) throw new Error("任务不存在 " + id);
                var canResumeFromSubpage = false;
                if (typeof task.canStartFromCurrent === "function") {
                    try {
                        canResumeFromSubpage = !!task.canStartFromCurrent();
                    } catch (resumeError) {
                        sgs.log.w("任务当前子页面接续检查失败，回退到主城预检：" + resumeError);
                        canResumeFromSubpage = false;
                    }
                }
                self._stepStatus(token, "确认主城", canResumeFromSubpage
                    ? "识别到任务已建模的子页面，由任务状态机接续"
                    : "检查当前主城，不自动登录或切号");
                if (!canResumeFromSubpage
                    && !sgs.dailyRecovery.ensureHome(null, function () { return self._token !== token; }, false)) {
                    throw new Error("未确认主城，请先手动登录；不会自动登录或切号");
                }
                var result = task.run({ checkCancelled: function () {
                    if (self._token !== token) { var e = new Error("任务已停止"); e.cancelled = true; throw e; }
                }, onProgress: function (phase, detail) {
                    if (self._token === token) self._stepStatus(token, phase, phase + " · " + detail);
                } });
                self._stepStatus(token, "核对主城", "操作结束，复检主城后确定最终结果");
                var state = sgs.daily._result(id, result);
                if (!sgs.dailyRecovery.ensureHome(id, function () { return self._token !== token; }, false)) {
                    state = { status: "failed", message: state.message + "；操作后未确认回到主城" };
                }
                outcome = state;
                var names = { success: "成功", skipped: "跳过", unconfirmed: "待确认", failed: "失败" };
                var cost = Math.round((new Date().getTime() - t0) / 1000);
                sgs.log.i("=== " + label + " " + names[state.status] + " " + cost + "s：" + state.message + " ===");
                if (self._token === token) {
                    toast(label + " " + names[state.status] + " " + cost + "s");
                    self._lastResult = label + " " + names[state.status] + " " + cost + "s";
                }
            } catch (e) {
                outcome = { status: "failed", message: String(e) };
                sgs.log.e("任务异常: " + e + " || stack=" + (e && e.stack ? e.stack : "-"));
                if (self._token === token) { toast("异常: " + e); self._lastResult = label + "失败 · " + e; }
            } finally {
                if (sgs.taskStatus) sgs.taskStatus.finishing(token, "结果已记录，正在收尾");
                try { if (id !== "shot" && sgs.pushShot) sgs.pushShot(); } catch (e2) { }
                try { sgs.pushLog(); } catch (e3) { }
                self._finishStatus(token, self._token === token ? outcome.status : "stopped",
                    self._token === token ? outcome.message : "用户停止；最后状态：" + outcome.message);
                // 回传也属于本线程；完成后才释放互斥。
                if (self._token === token) {
                    self._t0 = 0;
                    self._thread = null;
                    self._paintBall(false);
                }
                self._post(function () { self._refresh(); });
            }
        });
    },

    /** 日常顺序、选择、结果和恢复统一交给执行器。 */
    runDaily: function (label, planOverride) {
        var self = this;
        if (this.isBusy()) { toast("任务执行中"); return; }
        this.hideDock(); this.hidePanel();
        if (sgs.dailyUI) sgs.dailyUI.hide();
        this._t0 = new Date().getTime();
        this._paintBall(true);
        var token = {};
        this._token = token;
        this._beginStatus(token, "daily", label || "一键日常");
        if (sgs.statusUI) sgs.statusUI.hideResults();
        this._thread = threads.start(function () {
            var terminal = "failed", message = "日常没有完成", items = [];
            try {
                self._stepStatus(token, "确认主城", "检查日常方案与手动主城");
                sgs.log.i("=== 开始 " + (label || "一键日常") + "：" + sgs.daily.planLabel(planOverride) + " ===");
                var report = sgs.daily.run({
                    plan: planOverride,
                    isCancelled: function () { return self._token !== token; },
                    onProgress: function (index, total, item) {
                        if (self._token !== token) return;
                        self._lastResult = "日常 " + index + "/" + total + " · " + item.name;
                        self._stepStatus(token, "日常执行", index + "/" + total + " · " + item.name + "开始");
                        self._post(function () { self._refresh(); });
                    },
                    onTaskProgress: function (index, total, item, phase, detail) {
                        if (self._token === token) self._stepStatus(token, phase, index + "/" + total + " " + item.name + " · " + phase + " · " + detail);
                    }
                });
                self._dailyReport = report;
                var msg = sgs.daily.formatReport(report);
                items = report.items;
                message = msg + (report.error ? "；" + report.error : "");
                terminal = report.status === "success" ? "success" : report.status === "empty" ? "skipped"
                    : report.status === "cancelled" ? "stopped" : report.counts.unconfirmed ? "unconfirmed" : "failed";
                sgs.log.i("=== 一键日常 " + msg + (report.error ? "；" + report.error : "") + " ===");
                if (self._token === token) { toast(msg); self._lastResult = "日常 " + msg; }
            } catch (e) {
                message = String(e);
                sgs.log.e("一键日常异常: " + e);
                if (self._token === token) { toast("日常未完成：" + e); self._lastResult = "日常失败 · " + e; }
            } finally {
                if (sgs.taskStatus) sgs.taskStatus.finishing(token, "日常结果已记录，正在收尾");
                try { if (sgs.pushShot) sgs.pushShot(); } catch (e4) { }
                try { sgs.pushLog(); } catch (e5) { }
                self._finishStatus(token, self._token === token ? terminal : "stopped",
                    self._token === token ? message : "用户停止；" + message, items);
                if (self._token === token) {
                    self._t0 = 0;
                    self._thread = null;
                    self._paintBall(false);
                }
                self._post(function () { self._refresh(); });
            }
        });
    },

    stopAll: function () {
        var self = this;
        var th = this._thread;
        var stoppedToken = this._token;
        if (th && sgs.taskStatus) sgs.taskStatus.stopping(stoppedToken);
        if (sgs.statusUI) sgs.statusUI.refresh();
        // 旧任务不能再清理状态；保留线程引用，直到它实际退出才解除互斥。
        this._token = null;
        this._t0 = 0;
        if (!th) {
            this._lastResult = "已手动停止";
            this._paintBall(false);
            toast("已停止");
            return;
        }
        this._lastResult = "正在停止";
        try { th.interrupt(); } catch (e) { sgs.log.e("请求停止失败 " + e); }
        toast("已请求停止，等待任务退出");
        // 停止按钮在 Android 主线程执行，不能在这里 sleep 等待，更不能超时后放行。
        threads.start(function () {
            try {
                while (th.isAlive()) sleep(100);
            } catch (e2) {
                sgs.log.e("等待任务退出失败 " + e2);
                return; // 无法确认退出时保留线程引用，不宣告已经停止
            }
            // 新任务可能在旧线程退出后已经启动，不能清除新任务的状态。
            if (self._thread !== th) return;
            self._finishStatus(stoppedToken, "stopped", "用户已停止，任务线程已经退出");
            self._thread = null;
            self._lastResult = "已手动停止";
            self._paintBall(false);
            self._post(function () { self._refresh(); });
        });
    },

    refreshLog: function () {
        if (sgs.pushLog) sgs.pushLog();
        var self = this;
        this._post(function () { self._refresh(); });
    }
};

if (typeof events !== "undefined") {
    events.on("exit", function () {
        try { sgs.ui.dispose(); } catch (e) { try { sgs.log.e("退出清理失败 " + e); } catch (ignored) { } }
    });
}


// ===== src/daily-ui.js =====

// daily-ui.js —— 日常计划编辑器；只保存配置，不执行任务。
sgs = (typeof sgs === "undefined") ? {} : sgs;

sgs.dailyUI = {
    _request: 0,

    _copy: function (plan) {
        var result = [];
        for (var i = 0; i < plan.length; i++) result.push({ id: plan[i].id, enabled: plan[i].enabled });
        return result;
    },

    show: function () {
        var self = this, ui = sgs.ui;
        if (ui._disposed || ui.dailySettingsView) return;
        if (ui.isBusy()) { toast("任务执行中，不能编辑日常设置"); return; }
        var request = ++this._request;
        ui._post(function () {
            if (request !== self._request || ui._disposed || ui.dailySettingsView) return;
            if (ui.isBusy()) { toast("任务执行中，不能编辑日常设置"); return; }
            ui.hideDock();
            ui.hidePanel();
            self._show(ui);
        });
    },

    hide: function () {
        ++this._request;
        var ui = sgs.ui, view = ui.dailySettingsView;
        ui.dailySettingsView = null;
        if (view) ui._removeWindow(view);
    },

    _show: function (ui) {
        var self = this, daily = sgs.daily, draft, damaged = false;
        try { draft = this._copy(daily.loadPlan()); }
        catch (e) {
            draft = this._copy(daily.defaultPlan());
            damaged = true;
            try { sgs.log.w("日常配置读取失败，等待用户明确保存：" + e); } catch (ignored) { }
        }
        var root = new android.widget.LinearLayout(ui._ctx);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        root.setPadding(ui.px(10), ui.px(10), ui.px(10), ui.px(10));
        root.setBackground(ui._shape(ui.C.bg, ui.C.goldDim, 1, 14));
        root.setElevation(ui.px(12));

        function live() { return !ui._disposed && ui.dailySettingsView === root; }
        function editable() {
            if (!live()) return false;
            if (ui.isBusy()) { toast("任务执行中，不能编辑或保存日常设置"); return false; }
            return true;
        }
        function vertical() {
            var view = new android.widget.LinearLayout(ui._ctx);
            view.setOrientation(android.widget.LinearLayout.VERTICAL);
            view.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
            return view;
        }
        function button(text, callback, color) {
            var view = ui._tv(text, 12, color || ui.C.text, true);
            view.setGravity(android.view.Gravity.CENTER);
            view.setPadding(ui.px(8), ui.px(10), ui.px(8), ui.px(10));
            view.setBackground(ui._shape(ui.C.card, ui.C.line, 1, 7));
            view.setClickable(true);
            view.setOnClickListener(new android.view.View.OnClickListener({ onClick: callback }));
            return view;
        }
        root.addView(ui._tv("一键日常 · 设置", 16, ui.C.gold, true));
        var actions = new android.widget.LinearLayout(ui._ctx);
        actions.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        actions.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        ui._margins(actions, 0, 8, 0, 6);
        var save = button("保存", function () {
            if (!editable()) return;
            try { daily.savePlan(self._copy(draft)); }
            catch (e) {
                status.setText("保存失败：" + e + "\n草稿已保留，请检查后重试。");
                status.setTextColor(ui.hex(ui.C.danger));
                return;
            }
            self.hide();
            ui.showPanel();
        }, ui.C.ok);
        save.setLayoutParams(new android.widget.LinearLayout.LayoutParams(0, -2, 1));
        actions.addView(save);
        var cancel = button("取消", function () {
            if (!live()) return;
            self.hide();
            ui.showPanel();
        });
        cancel.setLayoutParams(new android.widget.LinearLayout.LayoutParams(0, -2, 1));
        ui._margins(cancel, 6, 0, 0, 0);
        actions.addView(cancel);
        root.addView(actions);

        // 固定标题和保存/取消，所有提示和条目均放入滚动区域，横屏也能操作。
        var scroll = new android.widget.ScrollView(ui._ctx);
        scroll.setFillViewport(true);
        scroll.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
        var body = vertical();
        var status = ui._tv(damaged
            ? "警告：已保存的日常配置损坏！\n当前展示默认草稿，尚未修复。请检查后明确点击保存；取消会保留原配置。"
            : "勾选要执行的任务，用上移/下移调整顺序。所有更改仅为草稿，保存后才生效。", 12, damaged ? ui.C.danger : ui.C.sub, damaged);
        status.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        body.addView(status);
        var cost = ui._tv("成本提示：小乔日常消耗元宝；紧急军情消耗体力约30；日常主线扫荡不花元宝重置，剩余0次会跳过。请按需勾选。", 11, ui.C.busy, false);
        cost.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        ui._margins(cost, 0, 8, 0, 6);
        body.addView(cost);
        var summary = ui._tv("", 11, ui.C.gold, false);
        summary.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        body.addView(summary);
        var list = vertical();
        body.addView(list);

        function catalogEntry(id) {
            for (var i = 0; i < daily.CATALOG.length; i++) if (daily.CATALOG[i].id === id) return daily.CATALOG[i];
            throw new Error("未知日常任务：" + id);
        }
        // 每次调用单独捕获 index，避免 Rhino 的 var 循环闭包共享位置。
        function makeRow(index) {
            var item = draft[index], entry = catalogEntry(item.id), card = vertical();
            card.setBackground(ui._shape(ui.C.card, ui.C.line, 1, 8));
            card.setPadding(ui.px(8), ui.px(7), ui.px(8), ui.px(7));
            ui._margins(card, 0, 7, 0, 0);
            var check = button((item.enabled ? "☑ " : "☐ ") + (index + 1) + ". " + entry.name, function () {
                if (!editable()) return;
                draft[index].enabled = !draft[index].enabled;
                render();
            }, item.enabled ? ui.C.ok : ui.C.text);
            check.setGravity(android.view.Gravity.LEFT | android.view.Gravity.CENTER_VERTICAL);
            check.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
            card.addView(check);
            var description = ui._tv(String(entry.description || ""), 11, ui.C.sub, false);
            description.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
            card.addView(description);
            var order = new android.widget.LinearLayout(ui._ctx);
            order.setOrientation(android.widget.LinearLayout.HORIZONTAL);
            order.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
            function move(delta) {
                if (!editable()) return;
                var target = index + delta;
                if (target < 0 || target >= draft.length) return;
                var temp = draft[index];
                draft[index] = draft[target];
                draft[target] = temp;
                render();
            }
            var up = button("↑ 上移", function () { move(-1); });
            var down = button("↓ 下移", function () { move(1); });
            up.setLayoutParams(new android.widget.LinearLayout.LayoutParams(0, -2, 1));
            down.setLayoutParams(new android.widget.LinearLayout.LayoutParams(0, -2, 1));
            up.setEnabled(index > 0);
            down.setEnabled(index < draft.length - 1);
            up.setAlpha(index > 0 ? 1 : 0.35);
            down.setAlpha(index < draft.length - 1 ? 1 : 0.35);
            order.addView(up);
            order.addView(down);
            card.addView(order);
            return card;
        }
        function render() {
            list.removeAllViews();
            for (var i = 0; i < draft.length; i++) list.addView(makeRow(i));
            summary.setText("草稿顺序：" + daily.planLabel(draft));
        }
        var reset = button("恢复默认（仅修改草稿）", function () {
            if (!editable()) return;
            draft = self._copy(daily.defaultPlan());
            render();
            toast("已恢复默认草稿，点击保存后生效");
        }, ui.C.gold);
        reset.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        ui._margins(reset, 0, 10, 0, 0);
        body.addView(reset);
        scroll.addView(body);
        root.addView(scroll);
        render();
        var metrics = ui._ctx.getResources().getDisplayMetrics();
        var height = Math.max(1, Math.min(metrics.heightPixels - ui.px(32), ui.px(600)));
        var lp = ui._lp(ui.px(290), height, ui.px(8), 0,
            android.view.Gravity.RIGHT | android.view.Gravity.CENTER_VERTICAL);
        if (ui._disposed || ui.dailySettingsView) return;
        ui.dailySettingsView = root;
        ui._attachWindow(root, lp, "daily-settings", "dailySettingsView");
    }
};


// ===== src/status-ui.js =====

// status-ui.js —— 只展示任务模型；常驻刷新由 ui ticker 驱动。
sgs = (typeof sgs === "undefined") ? {} : sgs;
sgs.statusUI = {
    _stopped: false, _badgeRequest: 0, _resultsRequest: 0,
    _badgePending: false, _resultsPending: false, _refreshPending: false,
    _badgeTitle: null, _badgeDetail: null, _currentTitle: null, _currentDetail: null, _stopButton: null,
    _state: function (status) {
        var ui = sgs.ui, s = String(status || "").toLowerCase();
        if (s === "running" || s === "pending" || s === "started" || s === "stopping" || s === "finishing") return { text: "运行中", color: ui.C.busy };
        if (s === "success" || s === "succeeded" || s === "completed" || s === "done") return { text: "成功", color: ui.C.ok };
        if (s === "uncertain" || s === "unconfirmed" || s === "needs_confirmation" || s === "needs_confirm") return { text: "待确认", color: ui.C.gold };
        if (s === "failed" || s === "failure" || s === "error") return { text: "失败", color: ui.C.danger };
        if (s === "not_run") return { text: "未执行", color: ui.C.sub };
        if (s === "skipped" || s === "skip") return { text: "已跳过", color: ui.C.sub };
        if (s === "stopped" || s === "cancelled" || s === "canceled") return { text: "已停止", color: ui.C.sub };
        return { text: "待确认", color: ui.C.gold };
    },
    _latest: function () {
        var model = sgs.taskStatus, current = model.current(), history;
        if (current) return current;
        history = model.history() || [];
        return history.length ? history[0] : null;
    },
    _title: function (record) { return String(sgs.taskStatus.title(record) || (record && (record.label || record.id)) || "暂无任务"); },
    _detail: function (record) { return String(sgs.taskStatus.detail(record) || (record && record.message) || ""); },
    _vertical: function (ui) {
        var v = new android.widget.LinearLayout(ui._ctx);
        v.setOrientation(android.widget.LinearLayout.VERTICAL);
        v.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2));
        return v;
    },
    showBadge: function () {
        var self = this, ui = sgs.ui;
        if (this._stopped || ui._disposed || ui.statusBadgeView || this._badgePending) return;
        this._badgePending = true;
        var request = ++this._badgeRequest;
        ui._post(function () {
            if (request !== self._badgeRequest) return;
            self._badgePending = false;
            if (self._stopped || ui._disposed || ui.statusBadgeView) return;
            var record = self._latest();
            if (!record) return;
            var root = self._vertical(ui);
            root.setPadding(ui.px(8), ui.px(3), ui.px(8), ui.px(3));
            root.setBackground(ui._shape(ui.C.bg, ui.C.line, 1, 0));
            self._badgeTitle = ui._tv("", 10, ui.C.text, false);
            self._badgeDetail = ui._tv("", 10, ui.C.sub, false);
            var lines = [self._badgeTitle, self._badgeDetail];
            for (var i = 0; i < lines.length; i++) {
                lines[i].setMaxLines(1);
                lines[i].setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
                root.addView(lines[i]);
            }
            var lp = ui._lp(ui.px(220), ui.px(44), 0, ui.px(8), android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL);
            lp.flags |= android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            // Android 12+ also checks overlay opacity before passing touches through.
            lp.alpha = 0.7;
            ui.statusBadgeView = root;
            self._updateBadge(record);
            ui._attachWindow(root, lp, "status", "statusBadgeView");
        });
    },
    _updateBadge: function (record) {
        if (!sgs.ui.statusBadgeView || !this._badgeTitle) return;
        this._badgeTitle.setText(this._title(record) + " · " + this._duration(record));
        this._badgeTitle.setTextColor(sgs.ui.hex(this._state(record.status).color));
        this._badgeDetail.setText(this._detail(record));
    },
    // 状态条覆盖在游戏画面上，会挡住底部“执行完成”等模板。只在真正截屏前
    // 短暂隐藏，并在截屏后恢复；不能改变任务模型，也不能影响悬浮球和停止按钮。
    captureWithoutBadge: function (capture) {
        var ui = sgs.ui, view = ui && ui.statusBadgeView;
        if (!view || typeof ui._onMainSync !== "function") return capture();
        var onMain = false;
        try { onMain = android.os.Looper.myLooper() == android.os.Looper.getMainLooper(); } catch (e) { }
        if (onMain) return capture();
        ui._onMainSync(function () {
            if (ui.statusBadgeView === view) view.setVisibility(8);
        });
        try {
            // 等主线程完成一次窗口遍历，避免 MediaProjection 仍拿到隐藏前的合成帧。
            if (typeof sleep === "function") sleep(120);
            return capture();
        } finally {
            ui._onMainSync(function () {
                if (ui.statusBadgeView === view) view.setVisibility(0);
            });
        }
    },
    refresh: function () {
        var self = this, ui = sgs.ui;
        if (this._stopped || ui._disposed || this._refreshPending) return;
        this._refreshPending = true;
        var badgeRequest = this._badgeRequest;
        ui._post(function () {
            self._refreshPending = false;
            if (self._stopped || ui._disposed) return;
            var record = self._latest();
            if (record) {
                if (ui.statusBadgeView) self._updateBadge(record);
                else if (badgeRequest === self._badgeRequest) self.showBadge();
            } else self.hideBadge();
            if (ui.resultsView) self._updateCurrent();
        });
    },
    _updateCurrent: function () {
        var record = sgs.taskStatus.current(), latest = record || this._latest(), ui = sgs.ui;
        if (!this._currentTitle || !ui.resultsView) return;
        this._currentTitle.setText(latest ? this._title(latest) + " · " + this._state(latest.status).text : "当前空闲");
        this._currentTitle.setTextColor(ui.hex(latest ? this._state(latest.status).color : ui.C.sub));
        this._currentDetail.setText(latest ? this._detail(latest) : "尚无执行状态");
        this._stopButton.setVisibility(record && this._state(record.status).text === "运行中" ? 0 : 8);
    },
    _time: function (value) {
        if (value === null || typeof value === "undefined" || value === "") return "未知";
        var date = new Date(value);
        if (isNaN(date.getTime())) return String(value);
        function pad(n) { return n < 10 ? "0" + n : String(n); }
        return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
    },
    _duration: function (record) {
        var ms = record.durationMs;
        if (ms === null || typeof ms === "undefined") ms = record.endedAt && record.startedAt ? new Date(record.endedAt).getTime() - new Date(record.startedAt).getTime() : null;
        return ms === null || !isFinite(ms) ? "未知" : Math.max(0, Math.round(ms / 1000)) + "秒";
    },
    _resultsBusy: function (ui) {
        if (typeof ui.isBusy !== "function" || !ui.isBusy()) return false;
        toast("任务执行中，请看底部状态；点击悬浮球「停」可停止");
        return true;
    },
    showResults: function () {
        var self = this, ui = sgs.ui;
        if (this._stopped || ui._disposed || ui.resultsView || this._resultsPending) return;
        if (this._resultsBusy(ui)) return;
        this._resultsPending = true;
        var request = ++this._resultsRequest;
        ui._post(function () {
            if (request !== self._resultsRequest) return;
            self._resultsPending = false;
            if (self._stopped || ui._disposed || ui.resultsView) return;
            if (self._resultsBusy(ui)) return;
            ui.hideDock(); ui.hidePanel();
            if (request !== self._resultsRequest || self._stopped || ui._disposed) return;
            var root = self._vertical(ui);
            root.setPadding(ui.px(10), ui.px(10), ui.px(10), ui.px(10));
            root.setBackground(ui._shape(ui.C.bg, ui.C.goldDim, 1, 10));
            function text(value, color) { var tv = ui._tv(value, 12, color || ui.C.text, false); tv.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, -2)); return tv; }
            function button(value, callback) {
                var v = text(value, ui.C.gold);
                v.setPadding(ui.px(4), ui.px(10), ui.px(4), ui.px(10));
                v.setClickable(true);
                v.setOnClickListener(new android.view.View.OnClickListener({ onClick: function () {
                    if (!self._stopped && !ui._disposed && ui.resultsView === root) callback();
                } }));
                return v;
            }
            root.addView(ui._tv("执行状态与记录", 16, ui.C.gold, true));
            root.addView(button("关闭", function () { self.hideResults(); }));
            self._currentTitle = text(""); self._currentDetail = text("", ui.C.sub);
            root.addView(self._currentTitle); root.addView(self._currentDetail);
            self._stopButton = button("停止当前任务", function () {
                var current = sgs.taskStatus.current();
                if (current && self._state(current.status).text === "运行中") ui.stopAll();
            });
            root.addView(self._stopButton);
            var scroll = new android.widget.ScrollView(ui._ctx), body = self._vertical(ui);
            scroll.setLayoutParams(new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
            var history = sgs.taskStatus.history() || [];
            if (!history.length) body.addView(text("尚无完成记录", ui.C.sub));
            for (var i = 0; i < history.length; i++) {
                var record = history[i], state = self._state(record.status);
                body.addView(text((record.label || record.id || "任务") + " · " + state.text, state.color));
                body.addView(text("开始：" + self._time(record.startedAt) + "\n耗时：" + self._duration(record) + "\n原因：" + (record.message || self._detail(record) || "无"), ui.C.sub));
                var items = record.items || [];
                for (var j = 0; j < items.length; j++) {
                    var item = items[j], itemState = self._state(item.status);
                    body.addView(text("  " + (item.name || item.label || item.id || "日常项目") + "：" + itemState.text + (item.message ? "\n  " + item.message : ""), itemState.color));
                }
            }
            scroll.addView(body); root.addView(scroll);
            var metrics = ui._ctx.getResources().getDisplayMetrics();
            var height = Math.min(metrics.heightPixels - ui.px(32), ui.px(600));
            var lp = ui._lp(ui.px(290), height, 0, 0, android.view.Gravity.CENTER);
            ui.resultsView = root;
            self._updateCurrent();
            ui._attachWindow(root, lp, "results", "resultsView");
        });
    },
    hideResults: function () {
        ++this._resultsRequest; this._resultsPending = false;
        var ui = sgs.ui, root = ui.resultsView;
        ui.resultsView = null; this._currentTitle = null; this._currentDetail = null; this._stopButton = null;
        if (root) ui._removeWindow(root);
    },
    hideBadge: function () {
        ++this._badgeRequest; this._badgePending = false;
        var ui = sgs.ui, root = ui.statusBadgeView;
        ui.statusBadgeView = null; this._badgeTitle = null; this._badgeDetail = null;
        if (root) ui._removeWindow(root);
    },
    stop: function () {
        this._stopped = true;
        this.hideResults(); this.hideBadge();
    }
};

// ===== 启动（分步执行，每步单独 catch，便于定位）=====
sgs.log.i("=== 悬浮面板启动 " + new Date().toTimeString().substring(0, 8) + " ===");
try { sgs.log.i(device.brand + " " + device.model + " / Android " + device.release); } catch (e0) { }

// 仅停止同一入口文件的旧引擎。旧版直挂 WindowManager 的窗口由下面单独回收。
try {
    sgs.log.i("step1 清理本项目旧引擎 " + sgs.lifecycle.stopOtherEngines() + " 个");
    sgs.ui.recoverOrphans();
} catch (__ec) { sgs.log.w("启动清理失败 " + __ec); }

try { sgs.debugShots.init(); } catch (e1) { sgs.log.w("调试截图目录初始化失败 " + e1); }

sgs.log.i("step2 截图权限（强制横屏：进程内首次申请就决定画布方向）");
try {
    sgs.vision._landForce = true;
    var okCap = sgs.vision.init();
    sgs.log.i("截图权限 " + okCap);
    if (!okCap) {
        sgs.log.e("截图权限未授予，任务无法运行");
    }
} catch (e2) {
    sgs.log.e("vision.init 失败 " + e2);
}

sgs.log.i("step3 悬浮球");
try {
    sgs.ui.showBall();
} catch (e3) {
    sgs.log.e("showBall 失败 " + e3);
}

sgs.pushLog();
toast("启动完成");

sgs.log.i("step4 截图自检");
try { sleep(4000); sgs.pushShot(); } catch (e4) { sgs.log.e("pushShot 失败 " + e4); }

// 冒烟开关：存在 autotask.txt 就自动跑一次该任务，跑完删除，方便无人值守验证
try {
    var __tf = "/sdcard/Download/autosgs-logs/autotask.txt";
    if (files.exists(__tf)) {
        var __tid = String(files.read(__tf)).replace(/[ \r\n\t]+/g, "");
        files.remove(__tf);
        if (__tid) {
            // 只跑真实任务。reload / tap: / shot: / ball: 属于控制指令，交给心跳循环处理；
            // 启动阶段把 "reload" 当任务名会直接报「任务不存在 reload」
            if (!sgs.tasks[__tid]) {
                sgs.log.w("冒烟忽略非任务指令 " + __tid);
            } else {
                sgs.log.i("冒烟任务 " + __tid);
                sgs.ui.runTask(__tid, "冒烟-" + __tid);
                sgs.log.i("冒烟任务结束 " + __tid);
            }
        }
    }
} catch (e5) { sgs.log.e("冒烟任务异常 " + e5); }

// 常驻心跳：推日志 + 拉电脑端指令（3 秒一次），这样电脑可以直接指挥手机，不用人点
var __hb = 0;
var __cmdFail = 0;
var __busy = false;
var __SELF = "/storage/emulated/0/脚本/auto-sgs/_main.js";
var __TASKFILE = "/sdcard/Download/autosgs-logs/autotask.txt";
threads.start(function () {
  while (true) {
    sleep(3000);
    __hb++;
    if (__hb % 20 == 0) {
        try { sgs.log.i("♥ 心跳 " + __hb + " 次"); sgs.pushLog(); } catch (e) { }
    }
    try { sgs.pushLog(); } catch (e) { }

    // 任务投递：adb 往 autotask.txt 写任务名即可，脚本自己取自己跑。
    // 这样不用把 AutoJs6 拉到前台，游戏一直留前台，不会被挤出触发同步 loading。
    // 互斥直接看真实任务线程（sgs.ui.isBusy），不能用 __busy：
    // __busy 只包住「启动任务」的包装线程，runTask 起完线程立刻返回，真实任务还在跑时 __busy 已经放开，
    // 下一条指令会被取走并删掉，任务运行中又拒绝执行，指令就静默消失。任务在跑时文件留在盘上，天然排队。
    if (!sgs.ui.isBusy()) {
        try {
            if (files.exists(__TASKFILE)) {
                var __tid2 = String(files.read(__TASKFILE)).replace(/[ \r\n\t]+/g, "");
                files.remove(__TASKFILE);
                if (__tid2 === "reload") {
                    sgs.log.i("[投递] reload：重新加载脚本");
                    sgs.pushLog();
                    try { sgs.ui.dispose(); engines.execScriptFile(__SELF); } catch (er0) { sgs.log.e("reload 失败 " + er0); }
                    sleep(1500);
                    try { engines.myEngine().forceStop(); } catch (er1) { }
                    return;
                }
                if (__tid2 === "status:show") {
                    sgs.ui.showTaskResults();
                    continue;
                }
                if (__tid2 === "status:hide") {
                    sgs.statusUI.hideResults();
                    continue;
                }
                if (__tid2 === "daily:readonly") {
                    sgs.ui.runDaily("只读日常", [{ id: "playerinfo", enabled: true }]);
                    continue;
                }
                if (__tid2 === "daily:settings") {
                    sgs.dailyUI.show();
                    continue;
                }
                // 单步点击：tap:x,y —— 点完自动存档一帧，方便逐步确认界面（换号这类一次性流程用）
                if (__tid2.indexOf("tap:") === 0) {
                    var __xy = __tid2.substring(4).split(",");
                    var __tx = parseInt(__xy[0], 10), __ty = parseInt(__xy[1], 10);
                    sgs.log.i("[tap] " + __tx + "," + __ty);
                    try {
                        sgs.vision.frame(true);
                        click(__tx, __ty);
                        sleep(2000);
                        var __im = sgs.vision.frame(true);
                        if (__im) {
                            var __p = sgs.debugShots.save(__im, "tap_" + __tx + "x" + __ty);
                            if (__p) sgs.log.i("[tap] 截图 " + __p);
                        }
                    } catch (__es) { sgs.log.w("[tap] 异常 " + __es); }
                    continue;
                }
                // 收/放悬浮球：ball:hide / ball:show —— 浮球压在游戏右侧按钮上会抢触摸
                if (__tid2.indexOf("ball:") === 0) {
                    try {
                        if (__tid2 === "ball:hide") { sgs.ui.hideBall(); sgs.log.i("[ball] 已收起悬浮球"); }
                        else { sgs.ui.showBall(); sgs.log.i("[ball] 已显示悬浮球"); }
                    } catch (__eb) { sgs.log.w("[ball] " + __eb); }
                    continue;
                }
                // 单存一帧：shot:名字
                if (__tid2.indexOf("shot:") === 0) {
                    try {
                        var __nm = __tid2.substring(5) || "now";
                        var __im2 = sgs.vision.frame(true);
                        if (__im2) {
                            var __p2 = sgs.debugShots.save(__im2, __nm);
                            if (__p2) sgs.log.i("[shot] " + __p2);
                        }
                    } catch (__es2) { sgs.log.w("[shot] 失败 " + __es2); }
                    continue;
                }
                if (__tid2) {
                    sgs.log.i("[投递] " + __tid2);
                    // 直接调 runTask：它自己起任务线程并立即返回，外面再包一层线程只会让互斥提前释放
                    (function (tidc) {
                        try { sgs.ui.runTask(tidc, "投递-" + tidc); }
                        catch (et) { sgs.log.e("投递任务异常 " + et); }
                    })(__tid2);
                }
            }
        } catch (e7) { sgs.log.e("投递检查异常 " + e7); }
    }

    if (!sgs.PC || __cmdFail >= 10) continue;
    try {
        var cr = http.get(sgs.PC + "/cmd", { timeout: 8000 });
        __cmdFail = 0;
        var cmd = String(cr.body.string()).replace(/[ \r\n\t]+/g, "");
        if (cmd && cmd != "none") {
            sgs.log.i("[cmd] " + cmd);
            if (cmd === "status:show") {
                sgs.ui.showTaskResults();
            } else if (cmd === "status:hide") {
                sgs.statusUI.hideResults();
            } else if (cmd === "daily:readonly") {
                sgs.ui.runDaily("只读日常", [{ id: "playerinfo", enabled: true }]);
            } else if (cmd === "daily:settings") {
                sgs.dailyUI.show();
            } else if (cmd.indexOf("run:") == 0) {
                var tid = cmd.substring(4);
                // 原来这里先清 _t0 再启动，等于主动绕过互斥，会让两个任务并行抢点击
                if (sgs.ui.isBusy()) sgs.log.w("[cmd] 任务运行中，拒绝 " + tid);
                else sgs.ui.runTask(tid, "远程-" + tid);
            } else if (cmd.indexOf("stop") == 0) {
                sgs.ui.stopAll();
            } else if (cmd.indexOf("shot") == 0) {
                sgs.pushShot();
            } else if (cmd.indexOf("diag") == 0) {
                try { sgs.tasks.diag.run(); } catch (ed) { sgs.log.e("diag 失败 " + ed); }
                sgs.pushLog();
            } else if (cmd.indexOf("ball") == 0) {
                if (cmd === "ball:hide") sgs.ui.hideBall();
                else sgs.ui.showBall();
            } else if (cmd.indexOf("clean") == 0) {
                try {
                    var killed = sgs.lifecycle.stopOtherEngines();
                    sgs.ui.recoverOrphans();
                    sgs.log.i("clean 完成，停掉本项目旧引擎 " + killed + " 个");
                } catch (qc) { sgs.log.e("clean 失败 " + qc); }
                sgs.pushLog();
            } else if (cmd.indexOf("panel") == 0) {
                sgs.ui.showPanel();
            } else if (cmd.indexOf("closepanel") == 0) {
                sgs.ui.hidePanel();
            } else if (cmd.indexOf("reload") == 0) {
                try {
                    // 不再向 PC 拉 /src/main.js：那个路径映射早已不存在，且手机上的 _main.js
                    // 就是最新 bundle，自己重启最省事，也避免和投递版 reload 走两种行为
                    sgs.log.i("reload 本地重启");
                    sgs.pushLog();
                    sgs.lifecycle.stopOtherEngines();
                    sgs.ui.dispose();
                    toast("重启中");
                    engines.execScriptFile("/storage/emulated/0/脚本/auto-sgs/_main.js");
                    sgs.log.i("reload 新引擎已拉起");
                    sgs.pushLog();
                    sleep(1500);
                    try { engines.myEngine().forceStop(); } catch (er) {
                        sgs.log.e("reload 停旧引擎失败 " + er);
                    }
                } catch (er2) {
                    sgs.log.e("reload 失败 " + er2);
                    sgs.pushLog();
                }
            }
            sgs.pushLog();
        }
    } catch (e) {
        // 原来这里是空 catch，__cmdFail 永远涨不上去：电脑端一挂，每轮仍要空等 8s 超时，
        // 心跳被拖成 11s 一次，投递和停止指令全跟着变慢
        __cmdFail++;
        if (__cmdFail === 1) sgs.log.w("[cmd] 电脑端服务不可达，暂停远程指令：" + e);
        if (__cmdFail >= 10) sgs.log.w("[cmd] 连续 10 次不可达，停用远程指令，只走本地投递");
    }
  }
});
}
