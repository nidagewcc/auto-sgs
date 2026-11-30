# PC 本地文件锁加固设计（BRIDGE-LOCK-HARDENING-SPEC）

- 日期：2026-11-30
- 作者：游戏调研（只设计，不写生产代码）
- 范围：修复 PC 侧两个本地文件锁在进程被强杀后的永久残留问题。**只涉及 PC（Node CLI）本地锁，不涉及设备、不碰 adb 协议。**
- 现状依据（已读代码核实）：
  - `tools/bridge-capture-control.js:27-29` 用 `fs.openSync(lock,'wx')` 抢 `_bridge/<id>/capture.lock`，`:77` finally 里 `closeSync+unlinkSync`。
  - `tools/bridge.js:123-131` 的 `_bridge/<id>/deploy.lock` 是完全同款写法、同款隐患。
  - 设备侧 `capture-task.publish-lock`（control.js:52-58，mkdir 锁）是另一套机制，本次不动（见第 7 节）。

---

## 0. 结论先行

1. **根因**：`finally` 只挡得住进程内异常，挡不住强杀（Ctrl+C / 崩溃 / 外部超时终止，真机实测 stop 退出 -1 即此场景）。`wx` 独占锁一旦没被 unlink 就永久占位，之后所有命令在抢锁处 fail(10)，只能人工删文件。
2. **锁文件从"空文件"升级为"持有者元数据 JSON"**：`{token, pid, action, startedAt}`，让陈旧锁可被识别和安全接管。
3. **接管判定（PID 活性优先，TTL 仅兜底）**：能证明持有者活着就绝不抢锁。PID 明确死亡（ESRCH）立即接管（任意锁龄）；`kill 0` 正常返回或 EPERM（=能证明存活）时，**无论锁龄多大一律 fail(10)、绝不接管**；只有活性无法确认（未知错误）或坏锁无有效 pid 时，才允许 TTL/mtime 超时兜底接管，未超时仍 fail(10)。安全优先：宁可让"pid 还在但真僵尸"的锁交人工处置，也绝不抢占一个仍活着的进程（避免两个进程并发操作设备）。
4. **接管竞态用 rename 原子认领（CAS）**：两个进程不可能同时 rename 成功同一把锁，失败方 fail-closed，不依赖 Windows 不可靠的文件锁语义。
5. **释放只删自己的锁**：凭锁内随机 token 校验，close/unlink 各自独立 try/catch；后来者的锁绝不会被前任误删。
6. **抽统一模块** `tools/bridge-local-lock.js`（acquire/release），capture.lock 与 deploy.lock 复用同一份，禁止两份拷贝。
7. 退出码沿用现网：锁竞争/无法接管仍为 **10**，不新造码。

---

## 1. 锁文件格式（元数据 JSON）

锁不再是空文件，创建后写入单行 JSON（原子发布方式见 1.1）：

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
| `token` | 每次 acquire 用 `crypto.randomBytes(16).toString('hex')` 生成的随机令牌，释放时校验"锁是自己的" |
| `pid` | 持有者 Node 进程 id（`process.pid`），用于活性探测 |
| `action` | 命令名（如 `capture:start`、`deploy`、`rollback`），仅作诊断展示，不参与判定 |
| `startedAt` | 抢锁成功的 epoch 毫秒，用于 TTL 锁龄计算 |

- **action 取值（按实际命令面核实）**：
  - 采集锁 `capture.lock`：`control.run(action, …)` 的 action 仅 `start` / `stop` / `retry`（bridge-capture-control.js:24-25），写入如 `capture:start`、`capture:stop`、`capture:retry`，仅诊断用。
  - 部署锁 `deploy.lock`：`deploy` 与 `rollback` 是 bridge.js 的两个**顶层 command**（bridge.js:99），但在 :124-131 走**同一把 `deploy.lock`、同一次 acquire**，action 分别写 `'deploy'` 与 `'rollback'`。二者因此天然互斥——deploy 与 rollback、rollback 与 rollback、deploy 与 deploy 都不能并发，符合"同一实例同一时刻只允许一个设备变更操作"的现网语义。
  - action 不参与任何判定逻辑，只用于 stderr/审计展示。

- 锁文件损坏（非 JSON / 缺字段）视为**不可信陈旧锁**：不当成新鲜锁放行，按第 2 节走"无法读元数据"分支（保守，见 2.4）。

### 1.1 锁创建的原子性与 Windows 句柄

其他进程读锁时，只能看到三种状态之一：完整旧锁、完整新锁、看不到锁；**绝不能读到半写的 JSON**。

1. **同目录写完整临时文件再原子发布**：先在锁所在目录生成唯一临时文件（如 `lockPath + '.tmp-' + myToken`），把完整 JSON 写完并 `flush`；再用原子操作把它发布到 `lockPath`。
2. **发布原语跨平台选型**：
   - 推荐 `fs.linkSync(tmp, lockPath)` 建硬链接、再 `unlinkSync(tmp)`——目标 `lockPath` 已存在时 link 直接 EEXIST 失败，POSIX/Windows（NTFS）语义一致，不会静默覆盖，且天然等价"独占创建"。
   - **不用 `renameSync(tmp, lockPath)` 做首次创建**：POSIX 下 rename 会静默覆盖已存在的目标，会破坏独占创建语义。rename 仅保留给第 3 节的接管 CAS（接管时旧路径正是要被移走的对象）。
   - 个别文件系统不支持 link 时，退回 `fs.openSync(lockPath,'wx')` 独占创建后写 fd——`wx` 本身保证目标不存在才创建，内容只在 fd 内写入、发布由"文件存在性"把关，其他进程要么看到完整文件要么 EEXIST，同样不会出现半写内容被当作有效锁。
3. **初始化窗口必然 fail-closed**：临时文件不叫 `lockPath`，不参与抢锁判定；即便新锁刚发布、JSON 尚未被对端读到，其 mtime/锁龄必然很新，对端一律走 fail(10)，不会被误判成可接管的陈旧锁。
4. **Windows 句柄顺序（EBUSY 规避）**：Windows 下 fd 未关闭就 `unlink` 会报 EBUSY。release 必须沿用现网正确顺序——**先 `closeSync(fd)`、再 `unlinkSync(lockPath)`**（见第 4 节）。
5. **不强制长持 fd**：互斥由"文件存在性 + 接管时的 rename CAS（第 3 节）"保证，元数据写完、flush 后即可关闭 fd，无需像现网 `wx` 那样把 fd 长持到命令结束。

---

## 2. 陈旧锁判定与自动接管

### 2.1 acquire 总体流程

```
acquire(lockPath, {action, ttlMs=120000}):
  0. 入口 best-effort 清理本 lockPath 关联的 .dead- 墓碑（3.1.1，失败只告警不阻断）
  1. 按 1.1 原子发布新建锁（link/unlink 或 wx 独占创建）
     - 成功 → 写元数据、返回 handle（快路径，无竞争）
     - EEXIST → 锁已存在，进入陈旧性判定（2.2）
  2. 陈旧性判定通过 → rename CAS 原子认领（第 3 节）→ 原子发布自己的新锁 → 返回 handle
  3. 判定不通过 / 认领失败 → fail(10)，报错附锁文件绝对路径与人工处置提示
```

### 2.2 陈旧性判定（PID 活性优先；TTL 仅在无法证明存活时兜底）

**通道 A：PID 明确死亡（快速通道，不等 TTL）**

- 用 `process.kill(pid, 0)` 探测（不实际发信号）：
  - 抛 `ESRCH` → 该 pid 不存在 → **持有者已死，可接管**（强杀场景立刻恢复，无需等满 TTL）。
  - 抛 `EPERM` → 进程存在但当前用户无权探测 → **视为存活，不接管**（Windows 常见，保守）。
  - 正常返回 → 存活，不接管。
  - 其他错误 → 活性"不可确认"，转通道 B。
- 【风险与边界】Windows pid 可能被复用。规则因此刻意保守：**只在 ESRCH（明确不存在）时走快速通道；能证明 pid 活着（正常返回 / EPERM）就一律不接管、也没有 TTL 兜底**，即便可能是复用后的新进程也宁可保守。TTL 兜底仅在活性"不可确认"（未知错误）或坏锁无有效 pid 时才启用（见通道 B、2.3 矩阵）。

**通道 B：TTL 超时（仅在 PID 活性无法证明时才生效的兜底通道）**

- 本通道**只在通道 A 无法证明存活时启用**（活性探测抛未知错误、坏锁无有效 pid）；只要通道 A 能确认存活（`kill 0` 正常返回或 EPERM），无论锁龄多大都不进入本通道。
- 锁龄 = `now() - startedAt`；锁龄 > `ttlMs` → 可接管。
- 推荐 **TTL = 120000ms（120 秒）**，依据：
  - 现网最长正常命令 = capture 的 15s 回执等待 + 约 10 次 adb 往返（实测 <25s）；deploy 含小包 push + sha256 回读（实测 <30s）。
  - 120s 是正常最长命令的约 4 倍裕度，**正常运行的命令绝不会被误判超时**；强杀后若 PID 通道没抓到（如锁损坏、活性未知），最多等 120s 也能自愈。

### 2.3 判定矩阵

最高原则：**能证明持有者活着，就绝不抢锁；TTL 只在无法证明存活时兜底。**

| PID 活性 / 锁类型 | 锁龄 | 结论 |
|---|---|---|
| ESRCH（明确死） | 任意 | 接管（快速，不等 TTL） |
| `kill 0` 正常返回（存活） | 任意（含已超 TTL） | **拒绝，fail(10)，绝不接管** |
| EPERM（证明存在、无权探测，按存活处理） | 任意（含已超 TTL） | **拒绝，fail(10)，绝不接管** |
| 活性不可确认（探测抛未知错误） | 已超 TTL | 接管（TTL 兜底） |
| 活性不可确认（探测抛未知错误） | 未超 TTL | **拒绝，fail(10)**（保守，附路径） |
| 坏锁 / 缺有效 pid（用文件 mtime 判龄，见 2.4） | mtime 已超 TTL | 接管 |
| 坏锁 / 缺有效 pid | mtime 未超 TTL | **拒绝，fail(10)** |

- 凡 fail(10) 的报错都附锁文件**绝对路径**，并在"存活/EPERM"分支额外提示：**"若确认该进程已僵死，可人工删除此锁文件后重试"**。
- 安全代价（明确写出）：若 pid 仍存活但进程已真僵尸（卡死、不工作），本方案**不会自动恢复**，必须人工确认后删锁——这是刻意的安全取舍，避免在无法证明死亡时让两个进程并发操作同一设备（其危害远大于等待人工）。
- 与旧稿差异：删除原"存活/EPERM + 已超 TTL → 接管"一行。慢设备上 deploy 即便超过 120s，只要进程还活着，第二个命令一律 fail(10)，杜绝并发操作设备。

### 2.4 元数据损坏 / 无法读取

- 锁文件存在但 JSON 解析失败或字段缺失：无法证明持有者存活，也无法算锁龄。
- 保守策略：**不立即接管**，按 `startedAt` 缺失处理——使用锁文件自身的 mtime 作为锁龄替代值；mtime 超 TTL 才接管，否则 fail(10) 并提示人工检查。
- 这样最坏情况与"不可确认+未超时"一致，不会因为一个坏文件就贸然接管可能仍在运行的锁。

### 2.5 误接管风险论证

- **能证明存活的锁，零误接管**：`kill 0` 正常返回或 EPERM 都意味着系统确认该 pid 存在，此时无论锁龄多大都 fail(10)，TTL 通道根本不启用。慢设备 deploy 超 120s 也不会被第二个进程抢占，从规则上杜绝了两进程并发操作设备。
- **唯一可能自动接管活锁的路径**：活性探测抛未知错误（既非 ESRCH 也非 EPERM/正常）且锁龄超 120s，或坏锁 mtime 超 120s。前者要求探测本身异常、且叠加 4 倍裕度的超时；后者针对的是无有效 pid 的损坏文件，已无法对应任何确定进程，120s 兜底是其唯一自愈手段。
- ESRCH 是系统明确确认"无此 pid"，不存在"报 ESRCH 但进程其实活着"的情形；强杀后通常立即走这条快速通道，无需等 TTL。
- **刻意保留的安全代价**：pid 存活但进程真僵尸（卡死不工作）时不自动恢复，交人工删锁。这是"安全优先于自愈"的明确取舍——无法证明死亡就不抢，宁可等人，也不制造并发设备操作。

---

## 3. 接管的竞态安全（rename 原子认领 / CAS）

两个并发进程可能同时把同一把锁判为陈旧，必须保证只有一方接管成功。

### 3.1 认领算法（Windows 可落地，不依赖符号链接/特殊锁）

1. 判定通过后，每个候选者生成自己的随机 token，把旧锁 **rename 到唯一墓碑名**：
   `fs.renameSync(lockPath, lockPath + '.dead-' + myToken)`
   - rename 在同一卷内是原子操作；目标名含各自随机 token，互不撞名。
   - **只有一个进程的 rename 成功**；另一方对已不存在的原路径 rename 抛 ENOENT → 认领失败 → fail(10)，不重试、不强行 wx。
2. 认领成功者：按 1.1 原子发布自己的新锁到 `lockPath` 并写元数据；随后把墓碑文件 unlink（best effort，失败只告警）。
3. 失败方：fail-closed 退出，错误信息说明"锁正被另一进程接管"。

### 3.1.1 墓碑命名与残留清理（防永久累积）

- 墓碑名规则写死：`lockPath + '.dead-' + myToken`，固定前缀 `.dead-`，便于识别与定向清理，绝不使用通配递归删除。
- **残留场景**：认领成功者在 unlink 墓碑前自身也崩溃/被强杀，`.dead-<token>` 会留在同目录；若不处理，多次崩溃会永久累积。
- **入口 best-effort 清理**：每次 `acquire(lockPath, …)` 进入时（在抢锁判定之前），在锁所在目录内、只针对 `path.basename(lockPath) + '.dead-'` 这一固定前缀的墓碑文件逐个 `unlink`：
  - 用 `fs.readdirSync(锁目录)` 列出条目，再用 `startsWith(basename(lockPath) + '.dead-')` 精确匹配，只删匹配项；不碰其他锁（如 capture.lock 的墓碑不会被 deploy.lock 的清理误删，因为前缀含各自 basename）、不递归、不跟随符号链接（是符号链接直接跳过）。
  - 清理对每个文件独立 try/catch，**任何删除失败只 `console.error` 告警、不阻断 acquire、不影响正确性**——新锁始终建在原 `lockPath` 上，墓碑不挡后续抢锁。
  - 该清理仅是卫生措施，不参与互斥判定；即便全部清理失败，锁的正确性仍由文件存在性 + rename CAS 保证。

### 3.2 为什么不用直接 wx/覆盖

- 直接 unlink 旧锁再 wx：两个进程可能都 unlink 成功再各自建锁，失去互斥。
- rename 把"判断归属"和"移走旧锁"合成一个原子动作，天然实现 CAS（compare-and-swap：旧路径还在才移得动），符合 fail-closed。
- Windows 同目录 rename 目标已存在会报错——本算法墓碑名带随机 token 保证唯一，规避该差异。

---

## 4. 释放健壮性

1. **只释放自己持有的锁**：release(handle) 时先读锁文件、比对 `token === handle.token`；不匹配说明锁已被接管/换人，**绝不 unlink 别人的锁**，只告警返回。
2. **close 与 unlink 独立 try/catch，且顺序固定为先 close 后 unlink**：
   - Windows 下 fd 未关闭就 unlink 会报 EBUSY，因此必须 **先 `fs.closeSync(fd)`、再 `fs.unlinkSync(lockPath)`**（沿用现网 bridge.js:131 / control.js:77 的正确顺序）；若按 1.1 采用"写完即关 fd、不长持"，release 时 fd 可能已关闭，close 对已关闭 fd 的报错吞掉即可，unlink 仍照常执行。
   - `try { fs.closeSync(fd); } catch(e){ 告警 }`
   - `try { 校验 token 后 fs.unlinkSync(lockPath); } catch(e){ 告警 }`
   - 一个失败不阻断另一个；fd 泄漏与文件残留分别暴露，不互相掩盖。
3. 进程正常路径仍用 try/finally 调 release；强杀路径由下一次 acquire 的陈旧判定兜底（这正是本方案要解决的，finally 不再是唯一防线）。

---

## 5. 统一抽象：tools/bridge-local-lock.js

抽一个共用模块，capture.lock 与 deploy.lock 都改调它，禁止两份逻辑拷贝：

```js
// 接口草图（仅设计，非实现）
const lock = require('./bridge-local-lock');
const handle = lock.acquire(lockPath, { action: 'capture:start', ttlMs: 120000 });
try { /* 原命令逻辑 */ } finally { lock.release(handle); }
```

- `acquire(lockPath, opts)`：封装第 1~3 节（入口墓碑清理 3.1.1、原子初始化 1.1、元数据、陈旧判定、rename 认领、失败 code=10）。
- `release(handle)`：封装第 4 节（token 校验、先 close 后 unlink、独立 try/catch）。
- 可注入性（为测试，见第 6 节）：opts 允许注入 `now`（时钟）、`isAlive`（pid 活性函数）、`randomToken`，默认接 `Date.now` / `process.kill` / crypto。
- 改造点：
  - `bridge-capture-control.js:27-29、77` 替换为 acquire/release，锁名仍 `capture.lock`，action 传 `'capture:' + action`（start/stop/retry）。
  - `bridge.js:123-131` 同样替换，锁名仍 `deploy.lock`；该分支同时服务 `deploy` 与 `rollback` 两个 command（bridge.js:99），action 按当前 command 传 `'deploy'` 或 `'rollback'`，两者共用同一把锁、保持互斥。
  - 锁文件位置、文件名、退出码 10 全部保持不变，调用方行为兼容。

---

## 6. 测试设计（tests/bridge-local-lock-test.js，不依赖真机）

对齐 `tests/bridge-*-test.js` 惯例，用临时目录做锁路径，时钟与 pid 活性全部 mock 注入：

| 用例 | 构造 | 期望 |
|---|---|---|
| 正常获取/释放 | 无锁 acquire→release | 成功；释放后锁文件消失，可再次 acquire |
| 新鲜锁拒绝 | 锁存在、pid 活、锁龄短 | fail(10)，不接管 |
| 存活但超 TTL 仍拒绝（防回退） | isAlive 正常返回存活、锁龄 >TTL | **fail(10)，绝不接管**（锁住"能证明活着就不抢"语义，EPERM 同测一遍） |
| 不可确认+超 TTL 才接管 | isAlive 抛未知错、锁龄 >TTL | 接管成功，元数据换成自己的 token/pid |
| pid 已死接管 | 注入 isAlive 抛 ESRCH、锁龄很短 | 立即接管，不等 TTL |
| pid 存活不接管 | isAlive 返回存活、未超时 | fail(10) |
| EPERM 视为存活 | 注入 isAlive 抛 EPERM、未超时 | fail(10) |
| 活性不可用且未超时 | 注入 isAlive 抛未知错、锁龄短 | fail(10)（保守） |
| 初始化半写/空锁不被误接管 | 锁文件为空串或截断的半截 JSON、mtime 很新 | fail(10)（按坏锁 mtime 判龄，未超 TTL 不接管）；再把 mtime 调到超 TTL，验证可接管自愈 |
| 并发接管只一方成功 | 两个 handle 同时对同一陈旧锁 acquire（mock rename 第一次成功第二次 ENOENT） | 一个成功一个 fail(10)，最终只有一把新锁 |
| 入口清理墓碑且失败不阻断 | 预置 `deploy.lock.dead-<token>` 与其他锁的墓碑；mock 一次 unlink 抛错 | acquire 入口只清本 basename 前缀墓碑、不碰他人墓碑；清理抛错仍正常完成抢锁，仅告警 |
| 释放只删自己的锁 | A 接管后，旧持有者 B 调 release（token 不符） | B 不删锁、只告警，A 的锁保留 |
| 强杀模拟（不调 release） | acquire 后直接丢弃 handle 模拟进程死亡，新进程再 acquire | 凭 ESRCH 或 TTL 可接管，无需人工删文件 |
| 坏锁文件 | 锁内容非 JSON | 用 mtime 判锁龄，未超 TTL 拒绝、超了才接管 |
| close/unlink 独立容错 | mock unlink 抛错 | close 仍执行、错误告警不崩溃 |
| rollback 共用 deploy.lock | 持 deploy.lock 时再以 action='rollback' acquire 同一 lockPath | fail(10)，证明 deploy/rollback 互斥、共用一把锁 |

mock 方式：`acquire` 的 `now`/`isAlive`/`randomToken` 由 opts 注入，测试里用假时钟推进锁龄、用函数表模拟 pid 活性，全程不碰真实进程表、不碰设备。

---

## 7. 边界与不做项

- **本次只治 PC 本地锁**（`_bridge/<id>/*.lock`，Node `wx` 锁）。
- **设备侧 `capture-task.publish-lock`（control.js:52-58，shell `mkdir` 锁）不动**：它在设备文件系统上，生命周期是单次 shell 命令（命令结束即 rmdir），不存在"PC 进程强杀导致永久残留"的问题；两者层级不同（一个防 PC 并发、一个防设备侧令牌发布竞争），文档明确区分，避免误改。
- 不新造退出码：锁竞争/无法接管统一沿用 **10**；成功接管是正常路径（退出 0）但要在 stderr 打印"已接管陈旧锁（原因=pid死亡/TTL超时）"供审计。
- 不引入任何第三方锁库，纯 Node 内置 fs/crypto 实现，保持工作台/工具零外部依赖约束。
- 不改 adb 协议、令牌格式、回执机制；锁对上层命令语义透明。
- TTL、锁路径、锁名、token 字段不进 RECIPE-PACKAGE-CONTRACT（与设备包格式无关），仅本工具内部约定。
