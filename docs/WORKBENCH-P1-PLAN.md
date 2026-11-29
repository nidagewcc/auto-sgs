# 工作台双端化（P1）落地方案

- 日期：2026-11-29
- 作者：游戏调研（只设计，不写生产代码）
- 范围：把离线工作台 `workbench/` 从"v3 单端（写死 2772×1280、强拉伸）"改造成"按 profile 隔离、不拉伸、能导入采集帧、能导出符合 RECIPE-PACKAGE-CONTRACT 的包"的最小可用版本。
- 上游依据（冻结契约/已定稿，本方案不推翻）：
  - 引擎 spec `WORKBENCH-ENGINE-SPEC.md` 0.3 数据模型、0.4 切换防误用、2.3 画布去拉伸、7.3 工作台最小改动。
  - 包契约 `RECIPE-PACKAGE-CONTRACT.md`（manifest/files[]/sha256/bytes/profile/bound-draft-missing 闸门）。
  - 采集格式 `WORKBENCH-RECORD-SPEC.md` 的 record-session 与会话目录（`capture/`、`session-manifest.json`、`NNN.png`）。
  - 现状代码 `workbench/app.js`（v3：W/H 写死、`drawImage` 铺满、`upgradeScene` 迁移、单场景导出）、`workbench/check-v3.js`（模拟 DOM 测试）。
- 标注约定：【推荐】= 结论；【待验证】= 需实测的不确定项；【待拍板】= 需用户/小乔定夺。

---

## 0. 结论先行（一页看清）

1. **P1 只做一件事闭环**：用户能把采集帧按场景导入工作台、在**正确比例（不拉伸）**的画布上标注识别物、按 profile 隔离，最后导出一个契约合法的目录包（manifest + recipe.json + assets + sha256）。AI 编译、DSL 高级编辑、真机 profile 录入全部后置。
2. **数据迁移**：v3 老数据（sections/scenes/frames/elements/steps）整体迁入一个 **`device-real-2772x1280` profile 的 bindings**，坐标语义不变（真机画布仍 2772×1280）；新增 `emu-ld-960x540` 模拟器 profile 为空起点。迁移带版本号与失败回退（localStorage 双写 + 旧 key 保留不删）。
3. **画布去拉伸**：W/H 常量改为"当前激活 profile.frame"；`draw` 改 contain 等比留边；`xy()` 坐标换算跟随 profile frame；导入帧读真实宽高比与 profile 比对，不符弹确认。**不做任何跨端坐标换算**（引擎 spec 2.2 已定：原生尺寸标注、零运行时变换）。
4. **采集帧接入**：P1 推荐**先手动选 PNG 文件夹导入**（零新依赖、最快闭环）；"一键导入桥接会话目录"放在 P1.x，依赖读本地文件目录的浏览器能力，作为增强不阻塞主链路。
5. **导出对齐契约**：浏览器侧**不算 sha256**（W1 已拍板）——导出包哈希留空，由现有 `tools/bridge.js` 新增 `finalize`（Node crypto 已验证）在部署时回填 sha256/bytes，彻底绕开 file:// 下 crypto.subtle 不可用的限制。
6. **bound/draft/missing 闸门**：UI 上每个 profile 的完整度用徽标呈现；只有该 profile 全部识别物 bound 才允许"导出 bound 包"，否则导出的包对应 profile 标 draft，引擎拒绝执行。

---

## 1. 改造范围切分（P1 做什么、不做什么）

### 1.1 P1 最小可用闭环（本期交付）

| 能力 | 说明 |
|---|---|
| profile 切换器 | 顶部切 `device-real-2772x1280` / `emu-ld-960x540`，强视觉徽标，画布/坐标/导入跟随 |
| 不拉伸画布 | 两个 profile 各自 frame 尺寸、contain 显示、坐标 = 原生像素 |
| 采集帧导入 | 手动多选 PNG 导入到当前 profile 的当前场景；几何比例校验 |
| 识别物标注 | 在帧上取 point / 框 roi / 框 template / 框 text（沿用 v3 四类识别物），写进当前 profile 的 bindings |
| bound 闸门 | 每识别物在当前 profile 可标 draft→bound；缺 binding 的 profile 显示 missing |
| 契约导出 | 浏览器导出单个 JSON 工程交换文件（`.sgs-pkg.json`，PNG dataURL 内嵌）；Node `bridge finalize --package` 物化目录包 + 回填 sha256，再 deploy |
| 老数据迁移 | v3 自动迁入真机 profile，坐标语义不变 |

### 1.2 明确不做（后置）

- **AI/编译**：大白话→DSL 的生成（引擎 spec 3.2 已定，运行时只跑确定性 DSL，AI 编译是工作台离线增强，P1 不做）。
- **DSL 高级编辑**：v3 的 steps 六类型不升级成 DSL v1（assert/branch/loop/readOcr 等），P1 只保留现有 steps 显示或干脆只读，步骤编辑仍走"高级"折叠区的最小维护。
- **真机 profile 录入**：真机帧采集与真机端绑定是后续阶段（采集球目前只服务模拟器；真机扩录见 RECORD-SPEC 第 10 节）。
- **模板真实裁剪落盘**：v3 的 template 只是占位 filename；P1 先支持"从帧框选 ROI 并**导出该裁剪为 assets png**"（这本来就是契约 assets 需要的），但不做模板匹配的 UI 预览/调参。
- **桥接会话一键导入**（1.3 增强）、**多开实例/状态回传的工作台可视化**（非本期）。

**理由**：P1 的价值是打通"帧→标注→契约包"这条从未走过的链路，越早端到端走通越早暴露问题；AI 编译、DSL、真机录入都依赖这条链路先成立，且各自都是独立可测的大块，塞进 P1 会让"能不能导出合法包"这个核心目标被稀释。

### 1.3 P1.x（紧随其后，不阻塞 P1）

- "导入桥接会话目录"按钮：选 `_bridge/<id>/capture/<sceneId>/<sessionId>/`，读 session-manifest，按 seq 把 PNG 导入成该场景该 profile 的帧，自动绑定 profile=emu-ld-960x540。

---

## 2. 数据模型迁移（v3 → profile/bindings）

### 2.1 目标结构（对齐引擎 spec 0.3，P1 简化）

P1 不必一次上全 0.3 的复杂嵌套；**最小可用映射**如下（localStorage 内存结构）：

```
project = {
  version: 4,                              // v3 -> v4
  profiles: [ {id, label, frame:{w,h}, ratio} ],   // 固定两个
  activeProfile: "emu-ld-960x540",
  sections: [ { id, name, scenes: [ scene ] } ]
}
scene = {
  id, name, section, order, schedule, description,
  entry, onFail, consumes,                 // 端无关，沿用 v3
  frames:   [ frame ],                     // 每帧带 profile
  elements: [ element ],                   // 逻辑定义 + bindings
  steps: [ /* v3 原样保留，高级区可编辑 */ ]
}
frame = { id, profile, width, height, dataUrl, order, name }
element = {
  id, label, kind,                         // 端无关
  text?,                                   // kind=text
  bindings: {
    "<profileId>": { frameId, x?, y?, rect?, threshold?, assetRef?, status }
  }
}
```

`status` ∈ `draft|bound|missing`（binding 不存在 = missing；存在但未人工确认 = draft；已确认 = bound）。

### 2.2 v3 迁移规则

- 现状 v3：`frames[].dataUrl` + `elements[]`（point 带 x/y、roi/template 带 rect、text 带 rect+text）都**没有 profile 字段**，坐标基于"逻辑 2772×1280"。
- 迁移：**所有 v3 现存 frames/elements 整体归入 `device-real-2772x1280` profile**：
  - 每个 frame 补 `profile:"device-real-2772x1280"`、`width:2772,height:1280`。
  - 每个 element 把 v3 的 x/y 或 rect 原样放进 `bindings["device-real-2772x1280"]`，`status:"draft"`（老资产不自动当 bound，需人工核对），`frameId` 沿用 v3 element.frameId。
  - 新增 `emu-ld-960x540` profile 进 profiles 数组，但**不预填任何 binding**（模拟器标注从零开始）。
- 复用并扩展现有 `upgradeScene`（app.js:12）模式：版本号 v3→v4，遍历 sections/scenes/frames/elements 做上述注入。
- **真机 profile 画布仍是 2772×1280**，所以老坐标在迁移后的真机 profile 上**坐标语义不变、所见即所得不拉伸**——这是迁移零丢失的关键（引擎 spec 2.3 第 250 行已定）。

### 2.3 迁移安全（失败回退）

- **双写 + 不删旧 key**：迁移先把整个 v3 数据序列化备份到 `auto-sgs-workbench-v3-backup-<ts>`，再写 v4 key `auto-sgs-workbench-v4`；旧 v3 key **保留只读、不删除**。
- 迁移过程任一步抛错：捕获并 alert，保留 v3 与备份，v4 不写入（或写完整后才覆盖内存态），用户可继续用旧版页面（旧 key 还在）。
- 提供"回退到 v3"入口（读回 v3-backup key），避免迁移错了无退路。
- localStorage 容量风险见第 7 节。

---

## 3. 画布去拉伸（具体改法）

基于 app.js 现状，逐处替换：

| 现状（app.js） | P1 改法 |
|---|---|
| `var W=2772,H=1280` 全局常量（app.js:4） | 删除全局 W/H；改为读 `activeProfile.frame.width/height` 的函数 `curW()/curH()` |
| `draw()` 里 `ctx.drawImage(image,0,0,W,H)` 铺满（app.js:34） | **contain 等比**：按画布与图片实际宽高比计算缩放，整图嵌入、居中、四周留底色边，绝不铺满 |
| `xy()` 坐标换算（app.js:36） | 换算基准由 W/H 改为 `curW()/curH()`，并叠加 contain 的居中偏移（图片未占满的留白不进坐标系） |
| 导入图片不读真实尺寸 | 导入时 `new Image()` 读出 `width/height`，存进 frame.width/height；与 activeProfile.frame 比对 |
| 画布 DOM 尺寸 | `canvas.width/height` 跟随 curW()/curH()；容器 CSS 按 fit 缩放显示（标注仍映射回原生像素） |

**导入帧几何校验**：
- 读 PNG 实际宽高 w/h。
- 与 activeProfile.frame 比对：完全相等 → 直接用；**宽高比相等但尺寸不等**（如将来 1280×720）→ 告警并询问"是否仍导入"，或按引擎 spec 2.4 新建 profile；**宽高比不符**（竖屏/别的游戏）→ 弹确认拒绝导入，防止把竖屏图误当横屏标注。
- 校验失败**不写半帧**（fail-closed），与桥接的 frameRejected 哲学一致。

**profile 切换器 UI**（引擎 spec 0.4）：
- 顶部固定位置，两个 tab：`真机 2772×1280` / `模拟器 960×540`；激活端用主题色 + 常驻徽标文字（如"正在标注：模拟器 960×540"）。
- 切换时：重设画布尺寸、清空当前画布显示、元素列表只显示当前 profile 有 binding 的项、坐标读数面板切到新 frame。
- **防误用**：切换时若当前 profile 有未保存标注，弹确认；端无关字段（名称、description、consumes）始终显示并标"两端共用"，端特定 binding 按端显示。

---

## 4. 采集帧接入

### 4.1 两种方式与推荐

- **方式 A（P1 默认，推荐）：手动多选 PNG 导入**。沿用并扩展现有 `framesInput`（app.js:72）多文件导入，`FileReader` 读 dataURL，按当前 activeProfile、当前场景归档。零新浏览器 API、零依赖，最快闭环。
- **方式 B（P1.x 增强）：导入桥接会话目录**。读 `_bridge/<id>/capture/<sceneId>/<sessionId>/` 的 `session-manifest.json` + `NNN.png`，按 seq 导入成帧、自动设 profile。
  - 阻塞点：浏览器双击 file:// 打开时，JS 无法枚举用户本地任意目录文件（需 `<input webkitdirectory>` 或 File System Access API）。
  - 做法：用 `<input type="file" webkitdirectory>` 让用户选中会话文件夹，一次拿到里面所有文件，JS 端筛 `*.png` 与 manifest。【待验证 T2：webkitdirectory 在雷电/常用浏览器 file:// 下的可用性】

### 4.2 帧几何与 profile 对齐

- 采集帧是 960×540 横屏，天然只匹配 `emu-ld-960x540`。
- 导入时强制：若 activeProfile 不是 `emu-ld-960x540`，提示"这些帧是 960×540，将切到模拟器 profile 导入"，确认后自动切端，避免标错端。
- 一帧一个 `frameId`（沿用 v3 的 id 生成或按 seq 语义化 `f_emu_001`），与 element.binding.frameId 挂钩。

---

## 5. 导出对齐契约（manifest + recipe.json + sha256）

### 5.1 导出产物形态（2026-11-29 小乔裁定细化）

**浏览器导出单个 JSON 工程交换文件**（`.sgs-pkg.json`），而非目录或 zip：浏览器原生无 zip API、`a[download]` 建不了子目录/保证不了多文件同目录（详见 `WORKBENCH-P1-4-FINALIZE-SPEC.md` 第 1 节）。交换文件是工作台↔CLI 内部格式，含 manifest 骨架 + 完整 recipe + assets 裁剪图（base64 dataURL 内嵌），PNG 不进 localStorage。

浏览器侧职责：组装交换对象并 `JSON.stringify` 后用现有单文件 `download()` 落盘；**不做哈希、不打包、不多文件下载**。

```
<导出文件>/
  <packageId>.sgs-pkg.json     # 内部交换格式，非契约目录包
    manifest:  schema/schemaVersion/packageId/profiles/scenes（files 由 Node finalize 按物化结果重建，浏览器无需给）
    recipe:    完整 recipe.json 对象
    assets:    { "emu-ld-960x540/<id>.png": "data:image/png;base64,..." }
```

- 契约合法的**目录包**（manifest.json + recipe.json + assets/<profileId>/*.png）由 Node finalize 在 `--out` 物化，不由浏览器产出。

### 5.2 sha256 计算（已定稿，W1）

**浏览器侧不计算 sha256**。`crypto.subtle` 要求安全上下文（https/localhost），file:// 双击打开时多数浏览器 `window.crypto.subtle` 不可靠，W1（小乔 2026-11-29 拍板）已定不依赖它。

- 交换文件里浏览器**无需可靠给 files**：路径集合、sha256、bytes 均由 Node finalize 按实际物化结果（recipe.json + 解码出的 assets 文件）重建并回填，浏览器漏列/多列不影响。
- 浏览器侧零加密依赖、零 zip、零多文件下载。
- 浏览器自算哈希的历史探针（crypto.subtle/T1）仅作调研记录，**不再作为方案分支、不阻塞 P1**。

### 5.3 定稿主路径：bridge finalize 物化 + 回填（W1）

产物物化与哈希统一由 `tools/bridge.js` 的 `finalize` 负责（Node，crypto 内置、零依赖）：

1. 浏览器导出交换文件 `.sgs-pkg.json`（见 5.1）。
2. `node tools/bridge.js finalize --package <交换文件> --out <空目录>`：物化契约目录（写 recipe.json、dataURL 解码 PNG 到 `assets/<profileId>/`）→ Node crypto 逐条回填 sha256/bytes → **直接复用现有 `bridge-package.validate` 跑全套契约校验**（不重写第二套）→ 原子写最终 manifest.json。
3. finalize 的 `--out` 目录即 `deploy --package` 的输入，复用 Gate1 部署链。
4. 浏览器侧零加密/零打包依赖；物化、校验、部署由同一套 CLI 负责。完整步骤、退出码、测试见 `WORKBENCH-P1-4-FINALIZE-SPEC.md`。
4. 单 JSON 交换文件同时规避 localStorage 存大素材问题：PNG dataURL 只在导出瞬间生成、不存 localStorage，最终物化与落盘由 Node finalize 完成。

### 5.4 bound/draft/missing 的 UI 体现

- 每个 scene 在导出前显示**完整度徽标**：每 profile 一行，如 `模拟器 960×540：3 bound / 2 draft / 1 missing`。
- 导出闸门：
  - 目标 profile 存在 `missing`（识别物在该端无 binding）→ 该 scene 该 profile 标 `draft`，**不允许导出 bound 包**（manifest 里写 draft）。
  - 目标 profile 全部 `bound` → 才允许"导出 bound 包"。
  - 未确认的 draft 元素不阻止导出，但 manifest 如实标 draft，引擎加载时对 draft 端拒绝执行（契约 1.4/0.3.5）。

---

## 6. 测试策略（check-v3.js 扩展）

沿用 `workbench/check-v3.js` 的 Node 模拟 DOM 思路（vm + 假 document/element/localStorage），新增用例：

| 必测（模拟 DOM 可覆盖） | 说明 |
|---|---|
| v3→v4 迁移 | 老 elements 的 x/y/rect 完整进真机 bindings、frame 补 profile、旧 key 保留不删 |
| 迁移失败回退 | 模拟中途抛错 → v4 未写入、v3 与备份完好 |
| 双 profile 切换 | activeProfile 切换后 curW/curH、画布尺寸、元素过滤随之变 |
| contain 不拉伸 | 960×540 图导入 2772 画布，断言 drawImage 的目标尺寸不等于铺满（留边） |
| 几何校验 | 竖屏图导入横屏 profile 被拒；1280×720 告警分支 |
| 导出 manifest 结构 | files[] 路径白名单、recipe.json 计入、assets 前缀按 profile、bound/draft/missing 计数正确 |
| 导出 files 重建 | 浏览器无需给 files；Node finalize 按物化结果重建 files[] 并回填 sha256/bytes，漏列/多列被纠正 |

| 必须真人点测（DOM 模拟覆盖不了） | 说明 |
|---|---|
| webkitdirectory 导入会话目录 | T2（T1 crypto.subtle 已不作分支，不阻塞） |
| 画布 contain 视觉效果、标注手感 | 真人在真实浏览器拖拽取点 |
| 导出交换文件 → finalize 物化 → deploy 在模拟器的端到端观感 | 走现有 deploy 只读校验 |

---

## 7. 分期、风险与待拍板

### 7.1 分期（P1 内部分步，每步可独立验收）

| 阶段 | 交付 | 验收 |
|---|---|---|
| P1-1 数据模型与迁移 | v4 schema、v3→v4 迁移、真机 bindings 落位、旧 key 回退 | 模拟 DOM 迁移用例全过；老场景打开坐标不变 |
| P1-2 画布去拉伸 + profile 切换 | curW/curH、contain、几何校验、切换器 UI | 960 图在两 profile 均不拉伸；竖屏图被拒 |
| P1-3 采集帧导入（手动多选） | framesInput 接 profile、几何对齐 | 模拟器帧导入后只出现在 emu profile |
| P1-4 导出契约包（含 bridge finalize） | manifest/recipe/assets 导出 + Node 填哈希 | 导出包经 bridge deploy 在设备只读校验通过（复用 Gate1 验收链路） |
| P1.x | webkitdirectory 一键导会话目录 | 选中会话文件夹→帧按 seq 进 emu profile |

### 7.2 风险与应对

| 风险 | 应对 |
|---|---|
| **R-P1 localStorage 容量** | data URL 双端素材（尤其 2772×1280 帧）很快撑爆 5~10MB 配额。应对：帧 dataURL 只在编辑期内存缓存，导出时才落盘；提供"清理未用帧 dataURL"；长期靠采集帧（960×540 小图）为主，真机大帧按需 |
| **R-P2 浏览器哈希限制（已定规避）** | W1 已定：浏览器不算 sha256，file:// crypto.subtle 不可靠不依赖；哈希统一由 bridge finalize（Node）回填。浏览器侧零加密依赖 |
| **R-P3 老用户数据兼容** | 旧 v3 key 不删 + 备份 + 一键回退；真机 profile 坐标语义不变（不拉伸）保证老资产不失效 |
| **R-P4 webkitdirectory 兼容性** | T2 探针确认；不支持则退化为手动多选（方式 A），不阻塞 |
| **R-P5 contain 与标注手感** | 留白偏移叠加到 xy()，真实像素坐标还原靠真人点测；必要时画布 CSS 缩放、标注映射回原生像素 |

### 7.3 决策表（W1~W5 已拍板，小乔 2026-11-29）

| 编号 | 决策点 | 最终结论（已拍板） |
|---|---|---|
| W1 | P1 导出是否要求浏览器自算 sha256 | **浏览器不算哈希**：导出交换文件 sha256 留空，新增 `bridge finalize --package` 由 Node（已验证 crypto 可用）物化目录包并回填 sha256/bytes，彻底绕开 file:// 下 crypto.subtle 不可用的限制 |
| W2 | 模板裁剪在 P1 是否做 | **做**：框选 template ROI → 从绑定帧裁剪导出为 `assets/<profile>/` png，否则契约包无素材、链路不完整 |
| W3 | 真机 profile 在 P1 是否可标注 | **可查看迁移来的老数据，但本期只读、不录新帧**；模拟器 `emu-ld-960x540` 是标注重点，避免分散 |
| W4 | steps 编辑 P1 是否保留 | **保留高级区最小编辑，不升级 DSL**（assert/branch/loop 等是后续阶段） |
| W5 | 导出形态（2026-11-29 小乔裁定细化） | **浏览器导出单个 JSON 工程交换文件**（`.sgs-pkg.json`，manifest 骨架 + recipe + assets PNG 以 dataURL 内嵌）；Node `bridge finalize --package` 物化成契约目录包 + 回填 sha256，再走 deploy。不再打 zip/不多文件下载（浏览器 a[download] 建不了子目录）。详见 WORKBENCH-P1-4-FINALIZE-SPEC.md |

补充约定（小乔同轮拍板）：
- 实施顺序 P1-1 → P1-4 分步交付、每步独立可验收独立提交、先不 push 待审；一次只做一步，不一口气全改完。
- 硬约束：不改 `src/`、不动现引擎 build、不碰设备 `recipes/` 现有包；workbench 保持纯 HTML/JS 双击离线、不加网络能力；每步跑 check-v3 扩展用例，红线（路径白名单、bound/draft 闸门、jadeOrPay 拒绝）写进校验。
- T1（file:// crypto.subtle 可用性）探针已生成（`%TEMP%\subtle-probe.html`），但因 W1 已定走 Node finalize，**T1 不再阻塞**，仅作记录；探针结果不改变 W1 结论。

---

## 8. 与既有文档的关系

- 本方案是 `WORKBENCH-ENGINE-SPEC.md` 7.3「工作台最小改动清单」的**落地展开**，不新增与契约冲突的字段；manifest/files/profile/bound-draft-missing 一律按 `RECIPE-PACKAGE-CONTRACT`。
- 采集帧导入格式按 `WORKBENCH-RECORD-SPEC` 的 session-manifest/frames（NNN.png）。
- 不改 `src/`、不改现引擎 build、不碰设备 recipes/ 已有包。
- W1~W5 已拍板（见 7.3）；T1（crypto.subtle）不作分支仅作记录、不阻塞。仅 T2（webkitdirectory）为后续 P1.x 前需验证项。
