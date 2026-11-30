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
4. **互斥由「硬链接 link 的 EEXIST」单点仲裁，inode 指纹识破调包（v2，取代 v1 的 rename-CAS）**：v1 的 rename 接管存在 TOCTOU 窗口——A 完整走完接管并发布新活锁后，迟到的 B 凭旧判定再 rename 会移走 A 的活锁，造成双持有。v2 规定**唯一能产生新持有者的操作是 `linkSync(myTmp, lockPath)`**：`lockPath` 存在时 link 必原子返回 EEXIST，故任一时刻只有一方 link 成功 = 单一持有者，任何交错都不可能双持。rename 仅用于把陈旧 inode 礼貌腾空留证，且每步用 `stat().ino` 指纹校验，失误可检测、可回滚。
5. **释放只删自己的锁（协议层面闭合 TOCTOU）**：handle 持有自己的 `ino` 与 token；release 先 `stat` 比 ino、再读内容比 token（纵深防御），不匹配说明锁已被换人，**绝不 unlink**。由于陈旧判定矩阵保证"能证明持有者活着就永不接管"，一个正在 release 的活进程其锁不可能被并发接管，故 stat→unlink 窗口在协议语义上不存在；close/unlink 各自独立 try/catch。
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

1. **同目录写完整临时文件再原子发布**：先在锁所在目录生成唯一临时文件 `myTmp = lockPath + '.tmp-' + myToken`，把完整 JSON 写完并 `flush`、关闭 fd；再用硬链接把它发布到 `lockPath`。第 3 节接管流程还会用到两类辅助名：`.claim-<token>`（认领钉）、`.dead-<token>`（腾空墓碑），均以 `lockPath` 为前缀、同目录同卷。
2. **发布原语：硬链接 link 是 v2 的硬性前置（不再提供静默兜底）**：
   - `fs.linkSync(myTmp, lockPath)` 建硬链接：目标 `lockPath` 已存在时**原子返回 EEXIST、绝不静默覆盖**，成功则新名与 `myTmp` 共享同一 inode。这是整个协议唯一的互斥裁判（见第 3 节）。
   - 成功后 `unlinkSync(myTmp)`，只是删掉同一 inode 的临时别名，锁内容仍由 `lockPath` 引用。
   - **首次创建与接管发布都禁止用 `renameSync(myTmp, lockPath)`**：POSIX 下 rename 会静默覆盖已存在目标，会绕过 EEXIST 仲裁、破坏单一持有者不变量。rename 仅用于接管时把**陈旧锁**从 `lockPath` 腾空到 `.dead-` 墓碑（此时目标名带 token 唯一、且腾空后还要过 ino 校验与 link 仲裁，见 3.2）。
   - **文件系统前置条件**：硬链接要求锁目录所在卷支持（NTFS/ext4 等均支持；小乔已在本机 NTFS 用 Node 探针验证 link/ino/rename 全部原语）。模块初始化时做一次 link 能力探测，不支持（如 FAT/exFAT）则**显式报错退出、不静默降级到 wx/rename**——降级路径无法保证 v2 的无竞态不变量，宁可拒绝运行。锁目录固定在项目 `_bridge/<id>/` 下、随仓库位于本地磁盘，正常环境满足该前提。
3. **初始化窗口必然 fail-closed**：临时文件不叫 `lockPath`，不参与抢锁判定；即便新锁刚 link 发布、JSON 尚未被对端读到，其 mtime/锁龄必然很新，对端一律走 fail(10)，不会被误判成可接管的陈旧锁。
4. **Windows 句柄顺序（EBUSY 规避）**：写 myTmp 的 fd 在 link 前就关闭；release 阶段 Windows 下若仍有未关 fd，未 close 就 `unlink` 会报 EBUSY，因此必须 **先 `closeSync(fd)`、再 `unlinkSync(lockPath)`**（见第 4 节）。
5. **不长持 fd**：互斥完全由"`lockPath` 的存在性 + link 的 EEXIST 仲裁 + ino 指纹"保证，元数据写进 myTmp、flush 关 fd 后再 link，无需像现网 `wx` 那样把 fd 长持到命令结束。

---

## 2. 陈旧锁判定与自动接管

### 2.1 acquire 总体流程

```
acquire(lockPath, {action, ttlMs=120000}):            # 完整六步见 3.2，此处为概览
  0. 入口 best-effort 清理本 lockPath 关联的 .tmp-/.claim-/.dead- 辅助文件（3.4，失败只告警不阻断）
  1. 写唯一 myTmp（完整元数据、flush、关 fd）
  2. linkSync(myTmp, lockPath) 尝试独占发布：
     - 成功 → 清 myTmp，持锁返回 handle{token,ino}（无竞争快路径）
     - EEXIST → 锁已存在，进入只读陈旧性判定（2.2/2.3）
  3. 判定可接管 → 步骤4 inode 指纹认领（link claim 钉 ino + 双重 ino 校验 + rename 腾空留证，3.2）
  4. 步骤5 再 linkSync(myTmp, lockPath) 仲裁发布：成功持锁；EEXIST 说明被第三者合法抢到 → code=10
  5. 判定不通过 / 认领任一环 ino 不符 / 仲裁 EEXIST → fail(10)，报错附锁文件绝对路径与人工处置提示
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

## 3. 接管的竞态安全（v2：硬链接认领 + inode 指纹 + link EEXIST 单点仲裁）

### 3.0 可用原语与文件身份指纹（已在本机 NTFS 用 Node 探针验证）

| 原语 | 语义 | 在本协议里的角色 |
|---|---|---|
| `fs.linkSync(src, newPath)` | 建硬链接；`newPath` 已存在→**原子 EEXIST 失败**；成功则与 `src` 共享同一 inode | **唯一的互斥裁判**：产生新持有者只能靠它 |
| `fs.statSync(p).ino` | 文件的 inode 号，文件身份指纹 | 硬链接同 ino；rename 移走 + 新建会换 ino，据此识破"锁被调包" |
| `fs.renameSync(a,b)` | 同卷原子改名；源 `a` 缺失→ENOENT | 仅把陈旧 inode 从 `lockPath` 腾空到墓碑，不当仲裁 |
| `fs.openSync(p,'wx')` | 目标已存在→EEXIST | 仅能力探测参考，v2 主路径不用它建锁 |

探针实测结论（小乔复核）：硬链接共享 inode；link 目标已存在稳定 EEXIST；接管后新文件 inode 变化可识别调包；rename 源缺失 ENOENT；open wx 已存在 EEXIST。

### 3.1 v1 漏洞复盘（为什么 rename-CAS 不够）

v1 的 3.1 只在"A、B 紧挨着 rename 同一把旧锁"时安全（一方 ENOENT 失败）。但陈旧判定与实际 rename 之间是 **TOCTOU 窗口**：

- A、B 都把旧锁判为可接管。A 完整走完 `rename 旧锁 → link 发布新活锁`；**迟到的 B 仍按旧 inode 的判定结果执行 rename，移走的已是 A 的新活锁**，随后 B 也发布自己的锁 → A、B 双持有，两个进程并发操作设备。
- release 的"读 token → unlink"同理：读与 unlink 之间锁路径可能被换人，存在误删他人锁的窗口。

根因：rename 不校验"我判定的那个 inode 还是不是当前 lockPath"，且没有一个任何交错下都唯一的仲裁点。v2 用 **inode 指纹校验 + link EEXIST 单点仲裁** 闭合这两个窗口。

### 3.2 新 acquire 协议（无竞态）

记 `myToken = randomToken()`，三个同卷辅助路径：
- `myTmp    = lockPath + '.tmp-'   + myToken`
- `claimPath= lockPath + '.claim-' + myToken`
- `deadPath = lockPath + '.dead-'  + myToken`

```
acquire(lockPath, {action, ttlMs, now, isAlive, randomToken}):
  步骤0  入口 best-effort 清理本 lockPath 关联的 .dead-/.claim- 墓碑（3.4，失败只告警不阻断）
  步骤1  写 myTmp：完整写入 {token:myToken, pid:process.pid, action, startedAt:now()}，flush 并关闭 fd
  步骤2  linkSync(myTmp, lockPath) 尝试独占发布：
         - 成功 → unlinkSync(myTmp)（同 inode 的临时别名）→ 持锁
                  handle = {lockPath, token:myToken, ino: statSync(lockPath).ino}，返回
         - EEXIST → lockPath 已存在，进步骤3
         - 其他错误 → 失败 code=10（并清理 myTmp）
  步骤3  只读陈旧判定（不改锁）：
         a. cur = statSync(lockPath)，记 currentIno = cur.ino；ENOENT → 回步骤2 重试一次，仍失败 code=10
         b. 读 lockPath 元数据，按 2.3 矩阵判定：
            ESRCH(明确死) → 可接管；kill0 正常/EPERM(证明存活) → 一律 code=10；
            活性未知/坏锁 → 用 cur.mtime 判龄，超 TTL 可接管，否则 code=10
            （本步只决定"要不要接管"，绝不修改 lockPath）
  步骤4  原子认领（用 inode 指纹消除 TOCTOU）：
         a. linkSync(lockPath, claimPath) 钉住"当前"锁 inode：
            ENOENT（lockPath 已不在）→ 回步骤2 重试一次或 code=10；EEXIST 不应发生(claimPath 带唯一 token)，发生则 code=10
         b. 校验 statSync(claimPath).ino === currentIno：
            不等 → 判定后锁已被换人 → unlink claimPath，code=10，绝不碰新锁
         c. 再校验 statSync(lockPath).ino === currentIno：
            不等 → unlink claimPath，code=10
            相等 → renameSync(lockPath, deadPath) 腾空旧名；
                    rename 后校验 statSync(deadPath).ino === currentIno：
                     不符 → 尝试 renameSync(deadPath, lockPath) 回滚，code=10
                     相符 → 腾空成功。旧 inode 仍被 claimPath/deadPath 两个硬链接引用，不丢证
  步骤5  linkSync(myTmp, lockPath) 发布新锁（最终仲裁点）：
         - EEXIST → 腾空窗口被第三者合法抢到 → 清理 myTmp/claimPath/deadPath(best-effort) 后 code=10
                    （对方赢，这是正确互斥，不是错误双持）
         - 成功 → 持锁；best-effort unlink claimPath、deadPath；
                  handle = {lockPath, token:myToken, ino: statSync(lockPath).ino}，返回
  步骤6  任何 code=10 路径都先 best-effort 清理本进程自己创建的 myTmp/claimPath/deadPath，绝不留残
```

### 3.3 单一持有者不变量（为什么任何交错都不可能双持）

1. **唯一能产生新持有者的操作是 `linkSync(x, lockPath)`**（步骤2 首次、步骤5 接管后发布，都是它）。
2. `lockPath` 已存在时，link **必然原子 EEXIST 失败**——这是文件系统保证、不依赖时序。因此任一时刻至多一个进程的 link 成功，即**至多一个持有者**。
3. 步骤4 的 rename/claim **不产生持有者**，只负责把判定过的陈旧 inode 礼貌移走并留证：
   - 4b/4c 双重 ino 校验保证"我移走的仍是我判定的那个 inode"，一旦中途被换人立即 code=10 退出；
   - 即使 rename 环节出现意外，4 末的 ino 校验能检测并回滚，且最终还要过步骤5 的 link 仲裁——第三者若已在腾空窗口抢到，本进程 link 拿 EEXIST 老实退出。
4. v1 的迟到 B 反例在 v2 下：A 已发布新活锁（新 inode），B 在 4b 或 4c 发现 `claim/lockPath` 的 ino ≠ 自己记录的 currentIno，立即 code=10，A 的锁完好，无双持。

### 3.4 墓碑 / 认领钉命名与入口清理（防永久累积）

- 三类辅助名固定前缀，均以 `path.basename(lockPath)` 开头、同目录同卷：`.tmp-`、`.claim-`、`.dead-`，后接各自随机 token，绝不使用通配递归删除。
- 残留场景：进程在 unlink 辅助文件前崩溃/被强杀，辅助文件会留在同目录，多次崩溃会累积。
- 入口 best-effort 清理：每次 `acquire` 步骤0，用 `fs.readdirSync(锁目录)` 列条目，对 `startsWith(basename(lockPath) + '.dead-')`、`'.claim-'`、`'.tmp-'` 的条目逐个 unlink：
  - 只清本 lockPath basename 前缀的辅助文件，不碰其他锁（capture.lock 的辅助文件不会被 deploy.lock 的清理误删）、不递归、是符号链接直接跳过。
  - 每个文件独立 try/catch，**删除失败只 `console.error` 告警、不阻断 acquire、不影响正确性**——新锁始终由 link 在 `lockPath` 上仲裁，辅助文件不挡抢锁。
  - 纯卫生措施，不参与互斥判定；即便全清失败，正确性仍由 link EEXIST + ino 校验保证。

### 3.5 为什么 rename 不能当仲裁、wx 不是主力

- `renameSync(myTmp, lockPath)` 在 POSIX 下会**静默覆盖**已存在目标，没有 EEXIST 失败点，无法充当"唯一仲裁"，故 v2 禁止用它发布/创建锁；它只在步骤4 把一个已被 ino 认证的陈旧锁腾空到带唯一 token 的墓碑名（目标名不存在、不覆盖任何东西）。
- `openSync('wx')` 虽也有 EEXIST，但它把"独占创建"和"持有的 fd"绑死，且接管时无法像硬链接那样"先钉住旧 inode 再认证"；v2 用 link 统一首次创建与接管发布两条路径，语义一致、可注入测试。

---

## 4. 释放健壮性（v2：ino 指纹 + token 纵深防御）

handle 持有 `{lockPath, token, ino}`，其中 `ino` 是 acquire 成功时 `statSync(lockPath).ino`、`token` 是自己的随机令牌。

1. **先 close 后 unlink，且 unlink 前做 ino + token 双重认证**：
   - `try { fs.closeSync(fd); } catch(e){ 告警吞掉 }`（若按 1.1 写完即关 fd，fd 已关闭，报错忽略）。
   - `let st; try { st = fs.statSync(lockPath); } catch(e){ st = null; }`
   - 若 `st === null`（锁已不存在）或 `st.ino !== handle.ino`（**锁路径已被换人/调包**）→ **绝不 unlink**，只 `console.error` 告警并返回，避免删掉别人的锁。
   - ino 匹配后再读锁内容比 `token === handle.token`（纵深防御，防同 inode 内容被异常改写的极端情形）；token 不符同样只告警、不 unlink。
   - 两关都过才 `try { fs.unlinkSync(lockPath); } catch(e){ 告警 }`。
2. **close 与 unlink 独立 try/catch**：一个失败不阻断另一个；fd 泄漏与文件残留分别暴露，不互相掩盖。
3. **为什么 stat→unlink 窗口在协议语义上不存在（关键论证）**：
   - 第 2.3 节矩阵保证"**能证明持有者进程活着，就永不接管**"。一个正在执行 release 的进程本身是活的，任何并发接管方对它的 pid 做 `kill(pid,0)` 只会得到"存活/EPERM"，从而一律 code=10、不可能接管它的锁。
   - 因此活进程 release 期间，`lockPath` 指向的 inode 不可能被合法替换，它 unlink 的必然是自己持有的那把锁；ino/token 校验只是把这条语义不变量再在代码层面兜底，并不依赖"stat 与 unlink 之间绝对无中断"这种假设。
   - 真正可能出现 ino 不符的，是**本进程已死过、锁被合法接管给别人**之后又有残留句柄来 release（异常恢复路径）——此时双重认证正好拦住误删。
4. 正常路径仍用 try/finally 调 release；强杀路径（finally 不执行）由下一次 acquire 的陈旧判定 + 步骤4 认领兜底，finally 不再是唯一防线。

---

## 5. 统一抽象：tools/bridge-local-lock.js

抽一个共用模块，capture.lock 与 deploy.lock 都改调它，禁止两份逻辑拷贝：

```js
// 接口草图（仅设计，非实现）
const lock = require('./bridge-local-lock');
const handle = lock.acquire(lockPath, { action: 'capture:start', ttlMs: 120000 });
try { /* 原命令逻辑 */ } finally { lock.release(handle); }
```

- `acquire(lockPath, opts)`：封装第 1~3 节（link 能力前置探测、入口辅助文件清理 3.4、写 myTmp、link EEXIST 仲裁、陈旧判定、步骤4 ino 指纹认领、步骤5 link 发布、失败 code=10），成功返回 `handle={lockPath, token, ino}`。
- `release(handle)`：封装第 4 节（先 close、stat 比 ino、读内容比 token、通过才 unlink，独立 try/catch）。
- 可注入性（为测试，见第 6 节）：opts 允许注入 `now`（时钟）、`isAlive`（pid 活性函数）、`randomToken`，文件系统原语（link/stat/rename/unlink）也建议经可注入的 fs 适配层传入，便于构造 EEXIST/ENOENT/ino 变化等交错；默认接 `Date.now` / `process.kill` / crypto / 真实 `fs`。
- 改造点：
  - `bridge-capture-control.js:27-29、77` 替换为 acquire/release，锁名仍 `capture.lock`，action 传 `'capture:' + action`（start/stop/retry）。
  - `bridge.js:123-131` 同样替换，锁名仍 `deploy.lock`；该分支同时服务 `deploy` 与 `rollback` 两个 command（bridge.js:99），action 按当前 command 传 `'deploy'` 或 `'rollback'`，两者共用同一把锁、保持互斥。
  - 锁文件位置、文件名、退出码 10 全部保持不变，调用方行为兼容。

---

## 6. 测试设计（tests/bridge-local-lock-test.js，不依赖真机）

对齐 `tests/bridge-*-test.js` 惯例，用临时目录做锁路径，时钟与 pid 活性全部 mock 注入：

| 用例 | 构造 | 期望 |
|---|---|---|
| 正常获取/释放 | 无锁 acquire→release | 成功；myTmp 被清、释放后 lockPath 消失，可再次 acquire |
| 首次 link EEXIST 仲裁 | lockPath 已存在且新鲜 | 步骤2 link 拿 EEXIST→进判定→活锁 code=10，不产生第二把锁 |
| 新鲜锁拒绝 | 锁存在、pid 活、锁龄短 | fail(10)，不接管 |
| 存活但超 TTL 仍拒绝（防回退） | isAlive 正常返回存活、锁龄 >TTL | **fail(10)，绝不接管**（锁住"能证明活着就不抢"，EPERM 同测一遍） |
| 不可确认+超 TTL 才接管 | isAlive 抛未知错、锁龄 >TTL | 走完步骤4 认领 + 步骤5 link，接管成功，元数据/ino 换成自己的 |
| pid 已死接管 | 注入 isAlive 抛 ESRCH、锁龄很短 | 立即接管，不等 TTL |
| pid 存活不接管 | isAlive 返回存活、未超时 | fail(10) |
| EPERM 视为存活 | 注入 isAlive 抛 EPERM、未超时 | fail(10) |
| 活性不可用且未超时 | 注入 isAlive 抛未知错、锁龄短 | fail(10)（保守） |
| 初始化半写/空锁不被误接管 | lockPath 为空串或截断半截 JSON、mtime 很新 | fail(10)（坏锁 mtime 判龄，未超 TTL 不接管）；再把 mtime 调到超 TTL，验证可接管自愈 |
| **竞态①迟到 B 凭旧 ino 认领被拦** | A 已完整接管并 link 发布新活锁（新 ino）；B 持旧 currentIno 走步骤4 | B 在 4b/4c ino 校验处 code=10，unlink 自己的 claim，**A 的锁完好、最终单一持有者** |
| **竞态②腾空窗口第三者先 link** | B 步骤4 rename 腾空后，第三者 C 先 link(lockPath) 成功；B 再走步骤5 | B 的 link 拿 EEXIST→清理自己的 tmp/claim/dead 后 code=10；C 持锁，最终仅一个持有者 |
| **竞态③release 时锁已换人** | A 持锁后 lockPath 被换成另一 ino（模拟接管），A 再 release | stat ino ≠ handle.ino → **不 unlink、只告警**，现持有者的锁保留 |
| **竞态④claim 硬链接钉住旧 inode 不丢证** | 步骤4a link 出 claimPath 后 rename 腾空 lockPath→deadPath | stat(claimPath).ino 与 stat(deadPath).ino 均 === currentIno，旧 inode 经 claim/dead 仍可读 |
| **不变量⑤link EEXIST 唯一裁判** | 多进程交错注入（任意 link/rename/stat 序列） | 断言：能产生新持有者的只有成功的 link(lockPath)，且 lockPath 存在时 link 必 EEXIST；任意终态 lockPath 数=1、持有者=1，无双持 |
| 步骤4 回滚 | 注入 rename 后 deadPath.ino ≠ currentIno 的异常 | 尝试 rename 回滚到 lockPath 并 code=10，不留下腾空状态 |
| 入口清理辅助文件且失败不阻断 | 预置 `deploy.lock.dead-/ .claim-/ .tmp-<token>` 与其他锁的辅助文件；mock 一次 unlink 抛错 | acquire 步骤0 只清本 basename 前缀三类辅助文件、不碰他人锁；清理抛错仍正常完成抢锁，仅告警 |
| 释放只删自己的锁（token 纵深） | A 接管后，旧持有者 B 用旧 handle 调 release（ino 不符或 token 不符） | B 不删锁、只告警，A 的锁保留 |
| 强杀模拟（不调 release） | acquire 后丢弃 handle 模拟进程死亡，新进程再 acquire | 凭 ESRCH 或 TTL 走认领接管，无需人工删文件 |
| 坏锁文件 | 锁内容非 JSON | 用 mtime 判锁龄，未超 TTL 拒绝、超了才接管 |
| 不支持硬链接的卷 | 注入 link 能力探测失败 | 模块显式报错退出，**不静默降级** wx/rename |
| close/unlink 独立容错 | mock unlink 抛错 | close 仍执行、错误告警不崩溃 |
| rollback 共用 deploy.lock | 持 deploy.lock 时再以 action='rollback' acquire 同一 lockPath | fail(10)，证明 deploy/rollback 互斥、共用一把锁 |

mock 方式：`acquire` 的 `now`/`isAlive`/`randomToken` 由 opts 注入，文件原语经可注入 fs 适配层模拟（控制 link 成功/EEXIST/ENOENT、stat 返回的 ino 随接管变化、rename 行为），测试里用假时钟推进锁龄、用函数表模拟 pid 活性，全程不碰真实进程表、不碰设备、不依赖真机时序即可复现各种交错。

---

## 7. 边界与不做项

- **本次只治 PC 本地锁**（`_bridge/<id>/*.lock`，基于硬链接 link + inode 指纹的本地文件锁；取代现网 `wx` 独占写法）。
- **硬链接为 v2 硬性前置**：锁目录所在卷必须支持 `linkSync`/inode（NTFS、ext4 等支持；FAT/exFAT 不支持）。模块初始化做能力探测，不支持即显式报错退出、**不静默降级**到 wx/rename（降级无法保证无竞态不变量）。锁目录固定在本地磁盘项目 `_bridge/<id>/`，正常环境满足。
- **设备侧 `capture-task.publish-lock`（control.js:52-58，shell `mkdir` 锁）不动**：它在设备文件系统上，生命周期是单次 shell 命令（命令结束即 rmdir），不存在"PC 进程强杀导致永久残留"的问题；两者层级不同（一个防 PC 并发、一个防设备侧令牌发布竞争），文档明确区分，避免误改。
- 不新造退出码：锁竞争/无法接管统一沿用 **10**；成功接管是正常路径（退出 0）但要在 stderr 打印"已接管陈旧锁（原因=pid死亡/TTL超时）"供审计。
- 不引入任何第三方锁库，纯 Node 内置 fs/crypto 实现，保持工作台/工具零外部依赖约束。
- 不改 adb 协议、令牌格式、回执机制；锁对上层命令语义透明。
- TTL、锁路径、锁名、token 字段不进 RECIPE-PACKAGE-CONTRACT（与设备包格式无关），仅本工具内部约定。
