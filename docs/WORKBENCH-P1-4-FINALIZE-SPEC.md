# P1-4 落地方案：单 JSON 工程交换文件 + bridge finalize 物化 + 模拟器只读校验

- 日期：2026-11-29（v2，小乔裁定修订）
- 作者：游戏调研（只设计，不写生产代码）
- 范围：工作台 P1 闭环最后一块（P1-4）。把 P1-1~P1-3 已完成的"双端画布 + 采集帧导入 + 不拉伸标注"产出，导出成契约合法的目录包，经 Node 物化+回填哈希，复用 Gate1 在模拟器只读校验。
- 上游依据（冻结，不推翻）：
  - `WORKBENCH-P1-PLAN.md` 第 5 节 / W1~W5（导出形态已由小乔 2026-11-29 裁定细化，见本文档第 1 节与 P1-PLAN 同步修订）。
  - `RECIPE-PACKAGE-CONTRACT.md`（manifest/files[]/sha256/bytes、路径白名单、packageId 正则、recipe.json 计入清单而 manifest 自校验、退出码）。
  - `tools/bridge.js` / `bridge-package.js`（`validate()` 已实现全套契约校验、deploy 用 `--package` 参数、Gate1 已实测链路）。
- **v2 修订要点**：v1 推荐的"浏览器多文件下载成带 assets/ 子目录的目录"经裁定为不可行（浏览器 `a[download]` 建不了子目录、保证不了多文件同目录）；改为**浏览器导出单个 JSON 工程交换文件（PNG 以 dataURL 内嵌）+ Node finalize 物化目录包**。全程零 zip、零浏览器加密、零多文件下载。

---

## 0. 结论先行

1. **浏览器导出**：工作台新增「导出工程包」，用现有单文件 `download()`（app.js:101 已验证）导出**一个 JSON 工程交换文件**（`.sgs-pkg.json`），内联 manifest 骨架 + 完整 recipe + assets 裁剪图（base64 dataURL）。浏览器零加密、零 zip、零多文件。
2. **Node finalize**：`bridge finalize --package <交换文件> --out <空目录>`（参数名对齐现有 `--package`，不新造 `--pkg`）。纯本地离线、不需 `--serial`、不碰设备。
3. **finalize 动作**：校验交换文件结构 → 在 `--out` 物化契约目录（写 recipe.json、dataURL 解码 PNG 到 `assets/<profileId>/`、生成 manifest 骨架）→ Node crypto 逐条回填 sha256/bytes → **直接 `require('./bridge-package').validate(--out)` 跑已验收的全套契约校验**（不重写第二套）→ validate 通过后 tmp+rename 原子写最终 manifest.json。
4. **退出码**：用法/参数错 = 2；包内容校验失败（validate 抛错）= 3（与现有 deploy 把 validate 错误统一 code=3 对齐）；finalize 纯本地写盘运行时错误 = 1。**不新造码**；设备语义码 4/5/6/7/8/10 仅 deploy 阶段使用。
5. **命令序列**：浏览器导出交换文件 → `finalize --package xxx.sgs-pkg.json --out <dir>` → `deploy --package <dir>`（复用 Gate1）→ Gate2 只读校验。
6. **边界**：assets 只收 `kind=template` 且 bound 的裁剪图；bound/draft/missing 计数写进契约已有的 `profileStatus`；交换文件是工作台↔CLI 内部格式，不进 RECIPE-PACKAGE-CONTRACT。

---

## 1. 导出形态（小乔拍板：单 JSON 交换文件，不打 zip/不多文件）

### 1.1 为何不打 zip / 不多文件（安全模型限制）

- **浏览器原生无 zip API**：引第三方库违反"纯 HTML/JS 双击离线、零依赖"工作台约束；手抄 STORE zip 编码易错难测。
- **`a[download]` 建不了目录**：网页只能把每个文件落进浏览器默认下载目录，**不能选目录、不能建 `assets/<profileId>/` 子目录、不能保证多文件落进同一文件夹**，Chrome 还会逐文件弹保留确认。v1 的"浏览器导出带子目录的目录包"因此不可行（R-P4-1 是方案不可行，非体验问题）。
- **结论**：浏览器端只产出**一个自包含的 JSON 交换文件**（复用已验证的单文件 download()），Node 侧负责物化成带子目录的契约目录包。

### 1.2 交换文件 schema（工作台↔CLI 内部格式，不进契约）

文件后缀 `.sgs-pkg.json`，结构：

```jsonc
{
  "format": "sgs-workbench/engineer-package",   // 内部格式标识
  "formatVersion": 1,
  "manifest": {                                  // 契约 manifest 骨架（finalize 会补 sha256/bytes）
    "schema": "sgs-workbench/recipe-package",
    "schemaVersion": 1,
    "packageId": "pkg-20261129-223000",         // 浏览器生成，对齐契约正则
    "exportedAt": "2026-11-29T22:30:00+08:00",
    "profiles": [ /* 与契约一致 */ ],
    "scenes": [ /* 与契约一致，含 profileStatus 的 bound/draft/missing */ ],
    "files": [ /* 可选、仅作参考；finalize 不信任它，会按实际物化结果重建（见 2.2-B 第 6 步） */ ]
  },
  "recipe": { /* 完整 recipe.json 对象（端无关外壳+elements+steps） */ },
  "assets": {
    "emu-ld-960x540/el_mail_entry.png": "data:image/png;base64,iVBOR..."
    // 键 = 目标 assets/<profileId>/<elementId>.png 路径；值 = 裁剪 PNG 的 dataURL
  }
}
```

- 浏览器**不做哈希、不打包**；PNG 以 dataURL 内嵌（与工作台现有 dataURL 帧同机制，零新依赖）。
- 该格式是**工作台↔bridge 的内部约定**，契约文件不管它；契约只管 finalize 产出的目录包。

### 1.3 浏览器侧导出职责

- 新增「导出工程包」按钮：组装上述交换文件对象，`JSON.stringify` 后用现有 `download()` 落盘为 `<packageId>.sgs-pkg.json`。
- `packageId` 由浏览器生成：`pkg-YYYYMMDD-HHMMSS`（对齐契约正则 `^pkg-[0-9]{8}-[0-9]{6}$`）。
- `assets` 段只含 `kind=template` 且当前 profile `status=bound` 的元素；裁剪图 dataURL 内嵌，键为目标相对路径。

---

## 2. bridge finalize --package 的输入与处理

### 2.1 命令与输入形态

```
node tools/bridge.js finalize --package <交换文件.sgs-pkg.json> --out <空目录>
```

- **参数对齐**：用 `--package`（对齐现有 deploy/rollback 的参数约定，不是 v1 错写的 `--pkg`）；纯本地离线，不需 `--serial`、不碰设备。
- `--out` 必须是**已存在的空目录**（或不存在、可创建的目录）；非空/非目录则拒绝（防误覆盖）。

### 2.2 处理步骤（严格按序）

**A. 输入校验（用法/结构错 = 退出 2）**
1. 缺 `--package`/`--out`、交换文件不存在、不可解析 JSON → 退出 2。
2. 校验交换文件顶层结构：`format === "sgs-workbench/engineer-package"`、`formatVersion` 受支持、含 manifest/recipe/assets 三段。
3. manifest.schema/schemaVersion/packageId 正则（`^pkg-[0-9]{8}-[0-9]{6}$`）不符 → 退出 2（用法/结构前置错误）。

**B. 物化契约目录（运行时写盘失败 = 退出 1）**
4. 在 `--out` 写 `recipe.json`（= 交换文件的 recipe 对象）。
5. 按 assets 段逐键：把 dataURL 解码成 PNG 字节，写到 `--out/<键>`（键为 `assets/<profileId>/<elementId>.png`）；**每个键先过 `bridge-package.filePath` 白名单**（含 `..`/绝对路径/反斜杠/symlink → fail() 抛错，经 validate 统一归 **3**，不单独用 10）；dataURL 解码本身失败属运行时写盘错误 → **1**。
6. **files[] 由 Node 权威重建**：物化完成后，files 路径集合 = `{recipe.json} ∪ {实际解码写入的 assets 键集合}`。**不信任浏览器预填的 manifest.files**（漏列/多列会被本步纠正）；每条路径先过 filePath 白名单，再对真实文件算哈希，最后按 path 字典序排列。此步不依赖交换文件给的任何 files 清单。

**C. 回填哈希（Node crypto）**
7. 遍历第 6 步**重建**的 files[]：限定在 `--out` 内读真实文件，`crypto.createHash('sha256')` 算哈希、`fs.stat` 取字节数，回填 sha256（64 位小写 hex）与 bytes。
8. recipe.json 自身计入 files[]、一并回填（契约 2.3-3）；manifest.json 本身不算、不入清单（契约 2.3-4，它是信任根）。

**D. 契约校验（内容校验失败 = 退出 3）**
9. **直接 `require('./bridge-package').validate(--out)`** 跑已验收的全套校验（路径白名单/防穿越/packageId 正则/scene 集合/asset 引用闭环/bound 闸门/坐标越界/jadeOrPay 红线），**不重写第二套**。
10. validate 抛错 → 退出 3（与现有 deploy 把 validate 错误统一 code=3 保持一致，bridge.js:102-103）。
11. 校验通过后 tmp+rename 原子写回最终 manifest.json（含回填的 sha256/bytes）。

**E. 输出**
12. 打印 finalize ok + packageId + files 数 + 每条 sha256 摘要。

### 2.3 占位哈希与 files[] 权威重建

- 交换文件里浏览器给的 manifest.files **仅作参考、可省略**；finalize 不信任它，而是按实际物化结果**重建 files[]**（路径集合 = `{recipe.json} ∪ 实际解码写入的 assets 键`），见 2.2-B 第 6 步。
- sha256/bytes 全部由 finalize 对真实文件回填（非浏览器填）。
- finalize 后 manifest.json 里每条必须是合法 64 位 hex 与正 bytes、按 path 字典序排列；未达标视为 finalize 未正确完成（validate 会拦下）。

---

## 3. 退出码（复用契约，不新造）

**finalize 只用四个码：0 / 1 / 2 / 3。**

| finalize 失败路径 | 退出码 | 说明 |
|---|---|---|
| 缺参、--package/--out 非法、交换文件不存在/不可解析、format/version/packageId 正则不符 | **2** | 用法/结构前置错误 |
| 一切包内容校验失败（`validate()` 抛错、路径白名单/穿越/含 `..`/绝对路径/反斜杠/symlink、jadeOrPay、坐标越界、引用不闭环、缺素材、assets 键非法） | **3** | 全部经 `bridge-package.filePath`/`validate` 统一归 3，与 deploy 现有 code=3 对齐（bridge.js:102-103） |
| finalize 纯本地写盘运行时错误（--out 创建/写文件/原子写失败、dataURL 解码坏图） | **1** | 运行时错误 |

- **不新造码**。设备语义码 4（设备/几何）/5（回读哈希不符）/6（原子切换）/7（清理）/8（回退）/10（部署锁冲突 bridge.js:116、设备 canonical 越界 bridge-device）**仅 deploy 设备阶段使用**；finalize 是纯本地命令、复用 validate，**绝不使用 10**——路径非法由 filePath 抛错归 3。

---

## 4. 与 deploy/Gate1 对接：完整命令序列

```
[浏览器] 导出交换文件  →  /导出/pkg-20261129-223000.sgs-pkg.json
        （manifest 骨架 + recipe 对象 + assets dataURL 内嵌；零哈希）

[PC]  node tools/bridge.js finalize --package /导出/pkg-20261129-223000.sgs-pkg.json --out /导出/pkg-20261129-223000/
        （物化目录 + 回填 sha256 + bridge-package.validate 全套校验 + 原子写 manifest）

[PC]  node tools/bridge.js deploy --serial 127.0.0.1:5555 --package /导出/pkg-20261129-223000/
        （复用 Gate1：本地预校验→设备探测→staging 回读 sha256→mv→current.txt 指针→prune）

[模拟器] 只读校验（Gate2）
        （按契约 4.4 复现全套校验，输出 ok:true/false）
```

- finalize 的 `--out` 目录即 deploy 的 `--package` 输入，**零中间格式**。
- finalize 已用 `bridge-package.validate` 校验通过，deploy 的本地预校验（契约 4.2-A）与之同源，仅需再确认设备回读哈希一致。
- 若 finalize 后用户手动改了 assets 一张图，deploy 在 4.2-A4 本地验 hash 时会因 sha256 不符退出 3——fail-closed，符合预期。

---

## 5. 测试策略

### 5.1 Node 侧 finalize 单测（新增 `tests/bridge-finalize-test.js`，对齐 bridge-*-test.js 惯例）

| 用例 | 期望 |
|---|---|
| 合法交换文件物化+回填后通过 `bridge-package.validate` | 退出 0、manifest sha256 全为 64hex、recipe.json 计入 |
| 交换文件 format/version 错 | 退出 2 |
| packageId 正则错 | 退出 2 |
| assets 键含 `..`/绝对路径/反斜杠/symlink | 退出 3（经 filePath 抛错） |
| validate 失败（jadeOrPay=true / 坐标越界 / asset 引用不闭环 / 缺素材） | 退出 3 |
| dataURL 解码坏图 | 退出 1（运行时写盘错） |
| `--out` 非空目录 / 非目录 | 退出 2 |

可复用 `tests/bridge-fixture.js` 的造包思路。

### 5.2 浏览器导出结构（DOM 模拟，新增 `workbench/check-export.js`）

| 用例 | 期望 |
|---|---|
| 导出交换文件结构 | format/formatVersion/manifest/recipe/assets 三段齐全 |
| manifest.files | 交换文件不含 files 或 files 可省略；最终 files[] 由 finalize 按物化结果重建（浏览器无需给） |
| 只收 bound template | draft/point/roi/text 不进 assets、bound template 进 assets |
| profileStatus 计数 | bound/draft/missing 计数正确 |
| 竖屏/错端帧不进导出 | 与 P1-3 几何校验联动 |
| 状态切换与几何闸门 | 几何不完备时确认 bound 被拒、状态不变；完备才可 draft→bound；bound→draft 自由；missing 无切换按钮 |
| 识别物列表徽标 | 草稿/已绑定/缺失徽标与实际 status 一致、对应 profileCounts |
| consumes 默认与补全 | 新建场景自带全 false consumes；老场景只对缺失键补 false、不覆盖已有值；已存在 jadeOrPay=true 保留原值、导出被守卫拒（不静默改安全） |
| jadeOrPay 不可变 true | 任何路径无法把 jadeOrPay 设 true；尝试构造 true 时导出仍被守卫拒 |
| 设置 tab checkbox | 体力/精力/元宝/粮草切换正确写回 scene.consumes；jadeOrPay 无编辑控件 |

### 5.3 必须真人点测（DOM 覆盖不了）

- 浏览器单文件下载 `.sgs-pkg.json`（file:// 下 download() 行为）。
- finalize → deploy → Gate2 端到端在模拟器跑通（复用 Gate1 验收链）。

---

## 6. 边界与对齐

### 6.1 assets 收集规则与命名安全

- **只收** `kind === "template"` 且当前 profile 下 `status === "bound"` 的元素；draft template、point/roi/text 不进 assets。
- 裁剪图从绑定帧按 binding.rect 裁剪为 PNG，键为 `assets/<profileId>/<elementId>.png`。
- **文件名安全**：asset 文件名必须过契约路径段正则 `^[a-z0-9._-]+$`。工作台现有 id()（app.js:43）产出形如 `frame_<base36>_<rand>`，小写字母数字下划线，天然合规；**明确要求 asset 文件名用元素内部 id，禁止用中文 label 命名**，否则过 filePath 白名单归退出 3。

### 6.2 bound/draft/missing 计数

- 写进契约已有的 `manifest.scenes[].profileStatus`，不引入新字段。

### 6.2bis 识别物绑定状态入口（draft→bound，小乔 2026-11-29 拍板）

导出只收 `status===bound` 的识别物（见 6.1），因此工作台必须提供把标注从 draft 推进到 bound 的 UI 入口：

- **状态切换按钮**：识别物 popover 编辑卡片顶部显示当前 binding 在 activeProfile 下的状态——`● 草稿（点击确认绑定）` / `✓ 已绑定（点击退回草稿）`。**仅 `emu-ld-960x540` profile 可操作**；真机只读 profile 不显示或禁用。
- **数据落点**：`element.bindings[activeProfile].status` ∈ `draft | bound`；新标注默认 `draft`（沿用现有 convertScene 现状）。
- **draft→bound 的几何完备闸门**（否则 alert 阻止并说明缺什么）：
  - `point`：需合法 x/y 且在 curW/curH 内；
  - `roi/template`：需合法 rect（4 值、x2>x1、y2>y1、不越界）；
  - `text`：还需非空 text；
  - `template`：额外要求绑定帧存在且有 dataUrl（导出裁剪要用）。
- **bound→draft**：随时可退，无几何限制（仅撤销确认）。
- **missing**：无 binding 的元素没有切换按钮，须先在画布标注生成 draft binding 后才能确认。
- **列表徽标**：识别物列表每行标题加草稿/已绑定/缺失徽标，对应导出时的 profileCounts，让用户一眼看清还差几个未确认。

> 本节与 6.1「assets 只收 bound template」一致：bound 是导出闸门的前置状态，draft/missing 的识别物只参与 UI、不进导出包。

### 6.2ter 场景 consumes 安全声明（小乔 2026-11-29 拍板）

- **jadeOrPay 恒 false**：安全红线，工作台**不提供任何把它设 true 的入口**；`package-export` 的 fail-closed 守卫（jadeOrPay!==false 即拒）保留为最后防线，不许删。
- **新建场景默认值**：新建场景初始化时默认写入完整 consumes `{stamina:false, energy:false, sycee:false, fodder:false, jadeOrPay:false}`。
- **老数据惰性补全**：仅对 consumes 缺失、或其内缺失的字段补 false；其中 **jadeOrPay 只在字段缺失时补 false**，若该字段已存在（无论 true/false）一律不覆盖、不改写——**若已存在 `jadeOrPay===true`，保留原值并由 `package-export` 的 fail-closed 守卫在导出时拒绝（退出 3），绝不静默改成安全状态**。stamina/energy/sycee/fodder 同理只补缺失键、不覆盖用户已选值。
- **设置 tab UI**：加「资源消耗声明」区，四个 checkbox（体力 stamina / 精力 energy / 元宝 sycee / 粮草 fodder）绑定 `scene.consumes`；另放一行只读文字「玉璧/充值：永不允许（安全红线，已锁定）」，jadeOrPay 不出现可编辑控件。

### 6.3 不做的事

- 不引入 zip 依赖、不引入浏览器加密、不引入多文件下载、不引入与契约冲突的字段。
- 不重写契约校验（复用 `bridge-package.validate`）。
- 不改 `src/`、不动现引擎 build、不碰设备已有包；finalize 不做设备操作。

---

## 7. 风险与待验证

- **R-P4-1（已关闭）**：v1"浏览器多文件下载成目录"经裁定不可行（a[download] 建不了子目录/同目录）；改为单 JSON 交换文件 + Node 物化，浏览器单文件 download() 已验证可用。
- **R-P4-2（交换文件体积）**：assets 以 dataURL 内嵌，bound template 多时交换文件可能较大；缓解——P1 每场景 bound template 数量有限，且 dataURL 仅在导出时生成、不存 localStorage。
- **R-P4-3（Node crypto / validate 复用）**：Node crypto 是内置模块无依赖；`bridge-package.validate` 已在 Gate1 实测可用，finalize 直接复用不重写。
- **R-P4-4（--out 原子性）**：finalize 写 manifest 用 tmp+rename，写盘中断时半成品目录由用户重跑 finalize 覆盖（不保留半成品），符合 fail-closed。
- **R-P4-5（dataURL 解码健壮性）**：坏 dataURL/截断 base64 应在物化阶段退出 1 并报具体文件键，不静默跳过。
