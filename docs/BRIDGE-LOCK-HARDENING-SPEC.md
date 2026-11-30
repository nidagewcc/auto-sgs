# PC 本地文件锁加固设计（BRIDGE-LOCK-HARDENING-SPEC，v4：mkdir 目录锁，无自动接管）

- 日期：2026-11-30（v4 重写）
- 作者：游戏调研（只设计，不写生产代码）
- 范围：修复 PC 侧两个本地锁在进程被强杀后的永久残留问题。**只涉及 PC（Node CLI）本地锁，不涉及设备、不碰 adb 协议。**
- 现状依据（已读代码核实）：
  - `tools/bridge-capture-control.js:27-29` 用 `fs.openSync(lock,'wx')` 抢 `_bridge/<id>/capture.lock`，`:77` finally 里 `closeSync+unlinkSync`。
  - `tools/bridge.js:123-131` 的 `_bridge/<id>/deploy.lock` 是完全同款写法、同款隐患。
  - 设备侧 `capture-task.publish-lock`（control.js:52-58，shell `mkdir` 锁）是另一套机制，本次不动（见第 8 节）；v4 与它采用**同一种 mkdir 原语**。

---

## 0. 版本演进与结论先行

### 0.1 四版演进（v1/v2/v3 均被证伪，v4 做减法）

| 版本 | 仲裁/接管手段 | 被证伪的点 |
|---|---|---|
| 现网 | `openSync('wx')` 空文件 + finally 删 | 强杀/Ctrl+C/崩溃时 finally 不执行，锁文件永久残留，后续命令全 fail(10)，只能人工删 |
| v1（47fdcd8） | 元数据文件 + `renameSync` 腾空做 CAS | rename 是**无条件路径操作、不校验 inode**，判定与 rename 之间是 TOCTOU 窗口：A 接管发布新活锁后，迟到 B 凭旧判定 rename 移走 A 的活锁，双持 |
| v2（9dd6a9a） | 硬链接 `linkSync` + inode 指纹 + claim/dead | 4c 的 stat 检查与随后 rename 之间仍有 check-then-act 窗口；B 检查后暂停、A 接管发新锁、B 恢复后无条件 rename 仍移走 A 的活锁，事后 ino 检查不能撤销破坏，POSIX 回滚 rename 还可能覆盖 C；前缀扫描辅助文件还可能误删活进程文件 |
| v3（未提交，已废弃） | mkdir 目录锁 + ESRCH 自动接管（unlink meta/rmdir 旧目录再 mkdir） | mkdir 创建本身原子，但**自动删除旧死锁目录**的 unlink/rmdir 仍是无条件 check-then-act：A 接管写新活锁后，暂停的 B 醒来会删掉 A 新锁的 meta 再 rmdir，C 即可 mkdir，仍双持 |
| **v4（本版）** | **mkdir 目录锁，彻底取消自动接管** | —— |

**根因定论**：通用文件系统 API 不存在「仅当路径仍指向某 inode 时才允许删除」的原子条件删除原语。因此**任何由程序自动判断"主人死了我来抢"并删除既有锁的方案，都存在 check-then-act 窗口，无法闭合**。v4 的答案是做减法：自动路径上只允许 mkdir 这一个状态变更，锁的移除只留给①持锁者自己的 release ②人工显式恢复命令。

### 0.2 结论（七条）

1. **锁从文件改为目录**：锁路径是一个目录（`*.lockd`），持有者 `mkdirSync(lockDir)` 成功即持锁；元数据写在目录内 `meta.json`。不用硬链接、不 rename 既有锁、没有锁外散落辅助文件。
2. **acquire 路径禁止任何 unlink/rmdir/rename 既有锁**：EEXIST 后只做只读判活与报错，**绝不删锁**。自动路径上唯一改变 lockDir 存在性的操作只有 mkdir。
3. **单持有者不变量可直接证明（无 TOCTOU）**：mkdir 对已存在路径原子返回 EEXIST（文件系统保证、与时序无关），任意时刻至多一个 mkdir 成功者 = 至多一个持有者。因为自动路径根本不存在"检查后动手删别人锁"的动作，所以没有缝可钻。
4. **死锁不自动抢，只给一键人工清除指引**：ESRCH 确证持有者已死时，acquire 仍返回 code=10，报错明确给出 `bridge lock release` 命令；由人确认后串行执行，天然不存在两个程序抢锁。代价仅是崩溃这种罕见场景多敲一条命令。
5. **人工恢复双模式**：`lock release` 默认安全模式仅对 ESRCH 死锁清理；活锁/EPERM/活性未知/坏 meta 默认拒绝，确需强清须显式 `--force` 并留 stderr 审计行；非空目录（含未知文件）ENOTEMPTY 一律不动交人工。
6. **持锁者 release 靠 ino+token 双认证**，不符只告警不删，通过才 unlink meta + rmdir 自己的空目录。
7. **退出码沿用 10 不新造**；锁仍在 `_bridge/<id>/`；纯 Node 内置 fs/crypto 零第三方依赖；mkdir/rmdir 不挑文件系统（NTFS/FAT/exFAT/ext4 语义一致），无硬链接前置。

### 0.3 设计前提：单人单机（防止后续评审把自动接管加回来）

- 本项目 bridge、采集引擎、工作台等工具**实际只有用户本人在单机上使用，不存在多用户、无高并发场景**（用户 2026-11-30 明确）。锁要防的只有两件实在事：
  1. **用户自己撞车**：一个终端还在跑 deploy/capture，又在另一终端或定时脚本敲了同类命令，两个进程同时操作一台模拟器、把设备上的包搞乱（概率低但排查烦）。
  2. **进程崩溃/被强杀后的锁残留**（真机实测的原始 bug）：finally 没执行，锁留在盘上，后续命令全被 fail(10) 挡死。
- 由此定下的取舍：**程序只负责"同一时刻至多一个持有者"（mkdir 可证明），不负责自动抢占死锁**；崩溃残留靠"检测到 pid 已死 → 提示人敲一条 `lock release`"收口。单人单机下这一下人工确认几乎零成本，却彻底躲开通用文件 API 无解的 check-then-act 时间缝。
- **明确禁止**：后续评审/实现不得再引入任何形式的自动接管（按 TTL 抢、按 pid 死亡自动删锁、硬链接认领、rename 腾空等均已被 v1/v2/v3 证伪）；也不得为人工恢复命令叠加"锁中锁"或额外互斥原语——人工命令的并发约束由操作流程（见 4.1 前置条件）保证，不是程序要解决的问题。

---

## 1. 锁的形态与元数据

### 1.1 目录锁布局

每个实例目录 `_bridge/<id>/` 下两把锁，各自是一个**目录**：

```
_bridge/<id>/
  capture.lockd/            # 采集控制锁（start/stop/retry 互斥）
    meta.json               # 持有者元数据
  deploy.lockd/             # 部署变更锁（deploy/rollback 互斥、共用）
    meta.json
```

- 命名取 **`.lockd` 后缀**（lock + directory），论证：① 与历史 `.lock` **文件**锁同路径下类型不同，后缀让"目录 vs 文件"无歧义；② 遇到同名旧 `.lock` 文件可明确识别为上一代遗留，走迁移提示（第 6 节）而不会与 mkdir 目录混淆；③ `.lockd` 是常见的目录锁表意后缀，可读性好。
- 目录内正常只有一个 `meta.json`（写 meta 过程中短暂出现 `meta.json.tmp`，见 1.3）。**协议只认知这两个文件名**，出现其他任何文件都视为未知内容，删除路径上遇 ENOTEMPTY 即停止交人工。
- 不存在任何位于锁目录之外、以锁名为前缀的散落辅助文件，因此**不需要、也不允许入口前缀扫描清理**（v2 已证明那有误删活进程文件的风险）。

### 1.2 meta.json 格式

```json
{
  "token": "1f8c2a9e7b3d4056a2e1c9f0d8b7a654",
  "pid": 23104,
  "action": "capture:start",
  "startedAt": 1732973400000
}
```

| 字段 | 含义 |
|---|---|
| `token` | 每次 acquire 用 `crypto.randomBytes(16).toString('hex')` 生成的随机令牌，release 时校验"锁是自己的" |
| `pid` | 持有者 Node 进程 id（`process.pid`），用于活性探测与人工恢复指引 |
| `action` | 命令名，仅诊断/审计，不参与判定（取值见 1.4） |
| `startedAt` | 抢锁成功的 epoch 毫秒，用于展示锁龄 |

### 1.3 meta 写入与失败回滚（目录已被自己独占）

mkdir 成功意味着该目录由本进程独占，目录内无竞争者，因此：

1. 在目录内写 `meta.json.tmp`（完整 JSON，flush，关 fd），再 `renameSync(tmp, meta.json)`——rename 目标在自己独占目录内、且目标名固定，读者要么看到完整旧 meta、要么完整新 meta、要么看不到，读不到半写 JSON。
2. **写 meta 任一步失败必须回滚，绝不留空锁**：best-effort `unlink(meta.json.tmp)`，再 `rmdirSync(lockDir)`（此刻目录应为空）；回滚成功也整体抛 code=10。若 rmdir 回滚本身失败（目录非空等意外），抛错并 stderr 高声告警，交由人工 `lock release` 处理——空锁/坏锁会让所有后来者 code=10，属于 fail-closed，不会产生双持。

### 1.4 action 取值（按实际命令面核实）

- 采集锁 `capture.lockd`：`control.run(action,…)` 的 action 仅 `start/stop/retry`（bridge-capture-control.js:24-25），写入 `capture:start` / `capture:stop` / `capture:retry`。
- 部署锁 `deploy.lockd`：`deploy` 与 `rollback` 是 bridge.js 的两个顶层 command（bridge.js:99），但在 :123-131 走**同一把锁、同一次 acquire**，action 分别写 `'deploy'`、`'rollback'`，二者天然互斥。
- action 不参与任何判定逻辑，只用于 stderr/审计展示。

---

## 2. acquire：mkdir 单点仲裁 + 只读判活（绝不删锁）

### 2.1 活性探测（只读）

`process.kill(pid, 0)`（不实际发信号）三种结果：

- 抛 **ESRCH** → 系统确证该 pid 不存在 → 持有者已死（死锁）。
- 正常返回，或抛 **EPERM**（进程存在但无权探测，Windows 常见）→ **证明存活**。
- 抛其他错误 → 活性**不可确认**。

【pid 复用】Windows pid 可能被复用，规则刻意保守：v4 无论哪种结果都不自动接管，探测结果只用于决定报错措辞与人工恢复建议。

### 2.2 acquire 流程

```
acquire(lockDir, {action, ttlMs=120000, now, isAlive, randomToken, fsImpl}):
  步骤1  try mkdirSync(lockDir)
         - 成功 → 步骤2（无竞争快路径，我是持有者）
         - EEXIST → 步骤3（只读判活，绝不修改/删除该目录）
         - 其他错误 → 抛 code=10
  步骤2  按 1.3 在独占目录内写 meta.json（tmp+rename）；失败回滚 rmdir 并抛 code=10
         成功 → 返回 handle = {lockDir, token, ino: statSync(lockDir).ino}
  步骤3  【EEXIST：只读，禁止任何 unlink/rmdir/rename 既有锁】
         a. st = statSync(lockDir)
            - 不是目录（是同名旧 .lock 文件）→ 第 6 节迁移分支：code=10 + 人工移除指引
            - ENOENT（目录刚好消失）→ 回步骤1 重试一次；仍 EEXIST/失败则 code=10
         b. 读 lockDir/meta.json，结合 isAlive(meta.pid)，按 2.3 矩阵给报错，全部 code=10
            （无论 ESRCH、存活、未知、坏 meta，acquire 都不删锁，只附恢复命令）
```

### 2.3 报错矩阵（所有拒绝路径统一 code=10，附锁目录绝对路径）

| 情形 | 探测/meta 状态 | acquire 行为 | 报错指引 |
|---|---|---|---|
| 持有者存活 | kill0 正常返回 | code=10，不删锁 | 提示等待现有命令结束；若确认僵死走人工 `lock release --force` |
| 无权探测（按存活） | EPERM | code=10，不删锁 | 同上 |
| **持有者确死（死锁）** | **ESRCH** | **code=10，不删锁** | **明确："检测到死锁，pid=<n> 已不存在，运行 `node tools/bridge.js lock release --serial <serial> --lock <capture\|deploy>` 清除后重试"** |
| 活性不可确认 | kill0 抛其他未知错误 | code=10，不删锁 | 同上恢复命令；确需强清加 `--force` |
| meta 损坏/缺失/非 JSON/缺字段 | 无可信 pid | code=10，不删锁 | 恢复命令；空目录可被安全模式直接 rmdir，非空需 `--force`/人工 |
| 旧格式 `.lock` 文件 | 见第 6 节 | code=10，不删别人文件 | 一次性迁移指引 |

- 每条 code=10 报错都附：锁目录**绝对路径**、meta 摘要（pid/action/startedAt，可读时）、当前锁龄（`now() - stat.mtimeMs`）。
- **TTL=120000ms（120s）仅作提示阈值，不触发任何自动动作**：锁龄超 120s 时在报错与 `lock status` 中标注"锁龄偏长，建议核查"。依据保留：现网最长正常命令 <30s（capture 15s 回执 + adb 往返、deploy push + 哈希回读），120s 是 4 倍裕度，只帮人快速发现异常锁。
- 安全取舍（明确写出）：进程崩溃留下死锁时，v4 不自动恢复，必须人工敲一次 `lock release`。换来的是可证明的单持有者正确性，远比"偶发两个进程同时操作模拟器"划算。

### 2.4 单持有者不变量证明（v4 的核心）

1. 自动代码路径（acquire）中，**唯一会改变 lockDir 存在性的操作是 `mkdirSync`**；对任何已存在的锁，acquire 只读不写、不删、不改名。
2. mkdir 对已存在路径**原子 EEXIST 失败**，这是文件系统保证、不依赖时序。因此任意时刻至多一个进程 mkdir 成功，即**至多一个持有者**，数学上不可能双持。
3. v1/v2/v3 的全部反例都依赖"程序自动删/移走一个既有锁路径"这个动作；v4 把该动作从自动路径中彻底删除，check-then-act 窗口随之消失——没有 act，就没有 TOCTOU。
4. 持锁者自己的 release（第 3 节）不是接管路径：它只在持锁进程内运行，且有 ino+token 认证；人工 `lock release`（第 4 节）由人串行触发，不在任何自动命令路径上。

---

## 3. 持锁者 release（正常路径）

handle 持有 `{lockDir, token, ino}`，ino 为 acquire 成功时 `statSync(lockDir).ino`。

1. **前提**：release 只由持锁进程在 try/finally 中调用。第 2.3 矩阵保证活进程的锁不会被任何自动路径动过；ino+token 认证是为了兜住"人工 `--force` 已换人"这类异常恢复路径。
2. **双重认证（不符只告警、绝不删）**：
   - `st = statSync(lockDir)`：目录不存在，或 `st.ino !== handle.ino` → 锁已被换人 → 只 `console.error` 告警返回。
   - ino 匹配再读 `meta.json` 比 `token === handle.token`：不符同样只告警、不删。
3. **删除顺序（空目录约束）**，各步独立 try/catch：
   - `try { unlinkSync(lockDir/meta.json) } catch(e){ 告警 }`（若有 `meta.json.tmp` 残留也 best-effort unlink）。
   - `try { rmdirSync(lockDir) } catch(e){ 告警 }`——目录非空 ENOTEMPTY 时不会误删含未知文件的目录，保留交人工。
   - v4 不长持 fd（meta 写完即关），无"未关句柄就删"的 EBUSY 主路径。
4. 强杀路径（finally 不执行）不靠程序自愈：死锁留给下一个 acquire 的 ESRCH 报错 + 人工 `lock release`（第 4 节），这是 v4 刻意的设计。

---

## 4. 人工恢复：bridge lock 子命令

自动接管取消后，死锁/坏锁/旧锁统一由人显式处理。新增一个顶层 `lock` 命令，两个子命令，实例定位沿用现有 `idFor(serial)` 约定（与 capture/deploy 一致，支持 emulator 与 127.0.0.1 双 serial 形态派生同一 `ld-<N>`）。

### 4.1 参数形态与人工前置条件（推荐）

- **人工前置条件（操作约束，非程序并发控制）**：单人单机前提下，用户执行 `lock release` 前需自行确认**当前没有其他 bridge 命令正在运行，且清锁期间不启动新命令**。这是写进文档/帮助文本的操作纪律；程序不为此再叠加"锁中锁"或额外互斥原语（见 0.3）。
- 只读核查：
  `node tools/bridge.js lock status --serial <serial> [--lock <capture|deploy>]`
  不带 `--lock` 时同时报告两把锁；纯读，零修改，退出码 0。
- 人工清除：
  `node tools/bridge.js lock release --serial <serial> --lock <capture|deploy> [--force]`
  - `--lock capture` 定位 `capture.lockd`；`--lock deploy` 定位 `deploy.lockd`，参数白名单校验，非法值按用法错误 code=2。
  - 不加 `--force` = 安全模式（默认）；加 `--force` = 人工明确授权强清。

### 4.2 `lock status`（只读）

输出每把锁：类型（v4 目录锁 `.lockd` / 旧 wx 文件锁 `.lock` / 无锁）、是否存在、meta 的 pid/action/startedAt、锁龄、对 pid 的活性探测结果（存活/ESRCH/EPERM/未知）、是否超 120s。不创建、不删除任何东西。

### 4.3 `lock release` 安全模式（默认，仅 ESRCH 才清）

清理动作统一遵循**幂等安全**口径：`unlink(meta)` 遇 ENOENT、`rmdir(lockDir)` 遇 ENOENT，都视为"目标已不存在 = 清理成功"，返回 **0** 而非报错；只有 `rmdir` 遇 **ENOTEMPTY**（目录里有未知文件）才保留并告警交人工，绝不递归删。

1. 读 `meta.json` 并 `isAlive(pid)`：
   - **ESRCH（确证死亡）→ 执行清理**：`unlink(meta.json)`（ENOENT 幂等）→ `rmdir(lockDir)`（ENOENT 幂等成功；ENOTEMPTY 停止告警）。
   - 存活 / EPERM → **拒绝清理**，提示"持有者似乎仍在运行；若确认进程已僵死/不存在，请加 `--force`"。
   - 活性未知（探测抛其他错）→ **拒绝**，要求 `--force`。
2. **meta 损坏/缺失**：无法建立可信 pid，默认不做 unlink 判定，直接尝试 `rmdir(lockDir)`：
   - 目录为空（含 ENOENT）→ 清理完成，返回 0（空锁无任何持有者信息，清除安全）。
   - ENOTEMPTY（含坏 meta 或未知文件）→ 不动，告警要求人工核查或 `--force`。
3. 旧版 `.lock` **文件**锁：安全模式无法按目录流程处理，拒绝并提示用 `--force`（第 6 节）。

### 4.4 `--force`（人工授权 + 审计）

- 语义：人已亲自确认没有任何进程在用该锁（满足 4.1 前置条件），授权工具移除它。
- 执行前先向 stderr 打印**审计行**：时间戳、serial/实例 id、锁名、被清锁的 meta 摘要（或"旧文件锁/空目录/坏 meta"）、活性探测结果、`--force` 标记。
- 执行：目录锁只 unlink 协议认知的 `meta.json`（及 `meta.json.tmp`），再 rmdir；同样按 4.3 幂等口径，ENOENT 视为成功返回 0；**未知文件不删**，ENOTEMPTY 仍停止告警。旧文件锁则直接 unlink 该文件。
- 退出码：参数/用法错误沿用 2；遇非空目录等无法安全处理的情形用 10；成功（含幂等的"本就不存在"）0，不新造退出码。

### 4.5 单人单机下的定位（不做锁中锁）

- 本工具单人单机使用（0.3），`lock release` 是人在控制台串行敲下的运维动作，**不在 acquire 等任何自动命令路径上**，因此不为它再设计互斥/串行机制，不引入"锁中锁"或额外原语。
- 它只做**幂等安全清理**：unlink/rmdir 的 ENOENT 一律当成功，ENOTEMPTY 一律保留告警；人手滑连跑两次也收敛到同一个确定终态（锁不存在，返回 0），不会产生两个持有者。
- 真正的纪律写在 4.1 前置条件：清锁前确认没有别的 bridge 命令在跑、清锁期间不启动新命令。这是单人场景合理的操作约束，由人保证，而不是程序要解决的并发问题。
- 清除后第一个正常 acquire 靠 mkdir EEXIST 重新建立唯一持有者，语义不变。

---

## 5. 统一抽象：tools/bridge-local-lock.js

capture 与 deploy 两把锁改调同一模块，禁止两份逻辑拷贝：

```js
// 接口草图（仅设计，非实现）
const lock = require('./bridge-local-lock');
const handle = lock.acquire(lockDir, { action: 'capture:start', ttlMs: 120000 });
try { /* 原命令逻辑 */ } finally { lock.release(handle); }
```

- `acquire(lockDir, opts)`：封装第 2 节（mkdir 仲裁、EEXIST 只读判活、目录内原子写 meta、失败回滚 rmdir、所有拒绝 code=10 且不删既有锁），成功返回 `handle={lockDir, token, ino}`。
- `release(handle)`：封装第 3 节（ino/token 双认证、unlink meta + rmdir、独立 try/catch）。
- 人工恢复由 bridge CLI 的 `lock` 子命令实现（第 4 节），复用同一模块的只读探测与清理函数，但**不从 acquire 内部自动调用**。
- 可注入性（为测试，见第 7 节）：opts 注入 `now`、`isAlive`（默认包装 `process.kill(pid,0)`：ESRCH=死；正常/EPERM=活；其他=未知）、`randomToken`（默认 crypto 16 字节 hex）、`fsImpl`（默认真实 `fs`，测试注入控制 mkdir/rmdir/stat/unlink/rename 的 EEXIST/ENOENT/ENOTEMPTY 与 ino）。
- 改造点（锁路径随 v4 由文件改目录，退出码 10 与调用方 try/finally 语义不变）：
  - `bridge-capture-control.js:27-29、77` 替换为：
    `acquire(path.join(base,'_bridge',instanceId,'capture.lockd'),{action:'capture:'+action})` + finally `release`。
  - `bridge.js:123-131` 替换为：
    `acquire(path.join(BASE,'_bridge',id,'deploy.lockd'),{action:command})`（command 即 `deploy`/`rollback`）+ finally `release`。
  - bridge.js 命令分发新增 `lock` 顶层分支（status/release），参数解析对齐现有风格。

---

## 6. 旧 wx 文件锁的一次性迁移（不自动删别人的文件）

- acquire 在 mkdir `*.lockd` 遇到 EEXIST 且 stat 发现该路径是一个**文件**（旧 `capture.lock` / `deploy.lock`，wx 时代产物）时：**不自动删除、不尝试接管**，code=10 报错："检测到旧版文件锁 `<绝对路径>`，请确认无进程占用后执行 `node tools/bridge.js lock release --serial <serial> --lock <capture|deploy> --force` 移除一次"。
- 该文件锁只能由人工 `lock release --force` 移除（4.4），移除前打印路径/大小/mtime 供核对。
- 一次性：旧文件被人工移除后，后续只存在 `.lockd` 目录锁，迁移结束。
- 锁仍位于 `_bridge/<id>/`；`instance.txt`、serial 双形态派生同一 `ld-<N>` 等上层约定不变。
- 升级/部署时的完整操作步骤见 **6.1 升级注意事项（旧 .lock → 新 .lockd）**；本节只定义运行期遇到旧文件锁时的程序行为。

### 6.1 升级注意事项（旧 .lock → 新 .lockd）

新旧版本锁格式不同、互不感知，跨版本不能保证互斥，因此升级按以下顺序操作（单人单机，一次做完）：

1. **先停进程再升级**：部署新版前，停止所有正在运行的新旧 bridge 进程（含可能的定时脚本/另开终端里的命令）。旧版只认 `.lock` 文件、新版只认 `.lockd` 目录，两者并行时彼此看不见对方的锁，无法保证同一时刻只有一个命令操作设备。
2. **清查旧锁残留**：升级前若盘上已有旧 `.lock` 残留（尤其历史上手动删过 `capture.lock`、或发生过强杀的环境），先只读查看：
   `node tools/bridge.js lock status --serial <serial>`
   对**确认是残留**的旧锁，再执行（`--lock` 二选一）：
   `node tools/bridge.js lock release --serial <serial> --lock <capture|deploy> --force`
   清锁期间不要启动任何 bridge 命令；`--force` 会在 stderr 留审计行（见 4.4）。
3. **升级后只跑新版**：新版正常路径只产生 `.lockd`，不再产生 `.lock`；运行期若 `.lockd` 因进程崩溃残留，按第 4 节用 `lock release`（默认安全模式仅 ESRCH 才清，活锁需 `--force`）人工处理，acquire 本身永不自动删锁。
4. 该流程是一次性迁移动作；旧 `.lock` 清干净后，后续环境里只有 `.lockd`，无需重复执行。

---

## 7. 测试设计（tests/bridge-local-lock-test.js，不依赖真机）

对齐 `tests/bridge-*-test.js` 惯例，真实临时目录 + 注入 `now/isAlive/randomToken/fsImpl`。**删除 v1/v2/v3 全部自动接管与双持竞态用例**（v4 自动路径根本不删锁，这类场景结构性不存在），改为以下用例：

| # | 用例 | 构造 | 期望 |
|---|---|---|---|
| 1 | 正常获取/释放 | 无锁 mkdir→写 meta→release | 成功；release 后 `.lockd` 消失，可再次 acquire |
| 2 | mkdir EEXIST 不产生第二持有者 | lockDir 已存在、pid 活 | mkdir EEXIST→code=10；断言目录数仍为 1、无新锁 |
| 3 | 活锁 / EPERM 拒绝 | isAlive 存活或抛 EPERM，任意锁龄（含 >120s） | code=10，不删任何东西，报错含锁绝对路径 |
| 4 | **ESRCH 死锁也只拒绝并给恢复指引（关键）** | isAlive 抛 ESRCH | code=10；报错含 `lock release` 命令；**断言 lockDir 与 meta 原样存在、acquire 全程无 unlink/rmdir/rename 调用**（可用 fsImpl  spy 锁定） |
| 5 | 活性未知 / 坏 meta 拒绝 | isAlive 抛未知错；或 meta.json 非 JSON/缺字段 | code=10 + 恢复指引，不删锁 |
| 6 | 持锁者正常 release 后可再 acquire | 完整 acquire→release→acquire | 第二次 mkdir 成功，meta/token 更新 |
| 7 | release ino/token 不符不删别人锁 | 持锁后 lockDir 被换成另一 ino（模拟人工 force 换人），或 token 被改 | 只告警、不 unlink/rmdir，现持有者目录保留 |
| 8 | lock release 安全模式：ESRCH 才清 | 死锁（ESRCH）跑 release 无 --force | unlink meta + rmdir 成功，锁消失，退出 0 |
| 9 | 安全模式拒绝活锁 | 存活/EPERM/未知 跑 release 无 --force | 拒绝、锁保留，提示加 --force |
| 10 | --force 强清并留审计 | 活锁/旧文件锁加 --force | 清理成功；stderr 含时间戳、实例 id、锁名、meta 摘要、force 标记 |
| 11 | 空目录可清 / 非空 ENOTEMPTY 保留 | 空 `.lockd` 直接 rmdir；另一个放未知文件制造 ENOTEMPTY | 空锁清除成功；非空锁原样保留、告警，未知文件不被删 |
| 12 | 旧文件锁检测与迁移 | 预置同名 `.lock` 文件 | acquire code=10 给迁移指引、不自动删；`lock release --force` 后文件移除，之后可正常 mkdir `.lockd` |
| 13 | 写 meta 失败回滚不留空锁 | 注入写 tmp/rename 失败 | 兜底 unlink tmp + rmdir，整体 code=10；磁盘上无空 `.lockd` 残留 |
| 14 | lock status 只读 | 各种锁状态下跑 status | 输出类型/pid/活性/锁龄/是否超 TTL，断言零文件改动 |
| 15 | rollback 共用 deploy 锁 | 持 deploy.lockd 时再以 action='rollback' acquire 同目录 | mkdir EEXIST→code=10，证明 deploy/rollback 互斥共用一把锁 |
| 16 | 人工 release 幂等 | 对同一锁连跑两次 release（ESRCH） | 第一次清除返回 0；第二次 unlink/rmdir 遇 ENOENT 视为"已不存在=成功"，仍返回 0，终态确定 |

mock 方式：`now/isAlive/randomToken` 由 opts 注入；`fsImpl` 注入控制 mkdir/rmdir/stat/unlink/rename 的成功与 EEXIST/ENOENT/ENOTEMPTY、stat 的 ino；用假时钟推进锁龄、函数表模拟 pid 活性；用 spy 断言 acquire 路径上除 mkdir 外不存在任何删除/改名调用。全程不碰真实进程表、不碰设备、不依赖真机时序。

---

## 8. 边界与不做项

- **本次只治 PC 本地锁**（`_bridge/<id>/*.lockd`，mkdir 目录锁；取代现网 `wx` 文件锁及废弃的 v1 rename/v2 硬链接/v3 自动接管方案）。
- **自动路径零删除**：acquire 永不 unlink/rmdir/rename 既有锁；锁的移除只有持锁者 release 与人工 `lock release` 两个来源。
- **单人单机前提，禁止过度设计**：本工具无多用户高并发（见 0.3）。不得为人工 `lock release` 叠加"锁中锁"或额外互斥原语；人工清锁的并发约束由 4.1 操作前置条件（确认无其他 bridge 在跑、清锁期间不启动新命令）保证，命令内部只做幂等安全清理。
- **自动接管永不回归**：v1（rename CAS）、v2（硬链接 claim）、v3（mkdir + ESRCH 自动删锁）均因通用文件 API 缺"按 inode 条件删除"原子原语而被证伪；v4 已把所有自动抢占路径删除，后续评审不得以任何形式加回。
- **不挑文件系统、无硬链接前置**：mkdir/rmdir 在 NTFS、FAT/exFAT、ext4 语义一致；纯 Node 内置 fs/crypto，零第三方依赖。
- **设备侧 `capture-task.publish-lock`（control.js:52-58，shell `mkdir` 锁）不动**：它在设备文件系统上，生命周期是单次 shell 命令（命令结束即 rmdir），不存在"PC 进程强杀永久残留"问题。v4 与之**同原语（mkdir EEXIST 仲裁 + rmdir 空目录）、同思路**，层级不同（一个防 PC 并发、一个防设备侧令牌发布竞争），点明一致性，避免误改。
- **TTL 仅提示、不触发任何自动动作**；死锁/坏锁/旧锁一律人工 `lock release`，`--force` 留 stderr 审计行。
- **升级/发布注意**：旧 `.lock` 文件锁与新 `.lockd` 目录锁互不感知、无跨版本互斥，部署新版前的停进程与旧锁清查步骤见 **6.1 升级注意事项（旧 .lock → 新 .lockd）**，不要在新旧版本进程并存时直接升级。
- 不新造退出码：锁竞争/无法安全处理统一沿用 **10**，参数用法错误沿用 2，成功 0。
- 不改 adb 协议、令牌格式、回执机制；锁对上层命令语义透明，调用方仍是 try/finally。
- TTL、锁目录名、token 字段不进 RECIPE-PACKAGE-CONTRACT（与设备包格式无关），仅本工具内部约定。
