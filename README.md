# 测试工程师个人工作台

依据 `PLAN.md` 的 P1–P5 实施完成的本地项目：**在线测试工具箱 + 个人知识库 + 任务进度与待办监督**三合一。纯 Node.js 单进程、SQLite 单文件、无 Python / Next.js / Django / 数据库服务，`参考/` 目录保持只读。

---

## 1. 快速开始

实测环境：Node **v22.22.2**、npm **10.9.7**（`node:sqlite` 内置可用，仅有实验性警告，无需 `--experimental-sqlite`）。

```bash
npm install              # 已执行，依赖由 package-lock.json 固定
npm run dev              # 开发：单进程占用 5000 端口，Vite HMR 挂在同一 http server
npm run build            # tsc --noEmit + vite build → dist/
npm start                # 生产：静态托管 dist/ + /api/*，仍是同一个 Node 进程
PORT=6000 npm run dev    # 覆盖默认端口
```

开发/生产均访问 `http://127.0.0.1:5000`。Web Crypto（AES / SHA / UUID）要求安全上下文，`localhost` 与 `127.0.0.1` 满足。

---

## 2. 架构

```
浏览器（React 19 SPA，Vite 构建，路由级懒加载）
   │  /api/*  ←→  fetch JSON（统一 { success, data?, error? }）
   ▼
单进程 Node（node:http，无 Express/Fastify，端口 5000）
   ├── 开发期：Vite middlewareMode 挂在同一 server（HMR 同进程）
   ├── 生产期：静态托管 dist/ + SPA fallback + assets 长缓存
   ├── /api/*：文档 / 文件夹 / 项目 / 任务 / 待办 / 进度 / 提醒 / 统计 / 设置 / 备份
   └── /api/http-proxy：HTTP 请求测试（唯一服务端工具能力，含 SSRF 防护）
   ▼
data/workbench.db（node:sqlite 单文件，WAL，启动自动建表）
```

**低资源要点**：23/24 个工具纯浏览器计算，零网络请求；编辑器（TipTap / react-markdown）、二维码（qrcode / jsQR）分区懒加载；图表为原生 SVG；生产期不加载 Vite；全部写操作使用参数化 SQL。

---

## 3. 已实现功能

| 阶段 | 内容 |
|---|---|
| P1 底座 | 单进程入口、Vite middleware、`node:sqlite` 建表与种子数据、AppShell（可收起为纯图标，状态持久化）、铺满宽度的主内容区、自研 hash 路由、DESIGN.md 设计令牌、最小自研 UI 组件 |
| P2 知识库 | 文件夹树（≤5 层，增删改名/移动/子树处理）、文档 CRUD 与全文搜索、**9 种文档格式**、Markdown 快捷编辑栏、结构化编辑器（行号 / 格式化 / 校验 / CSV 表格预览）、500ms 防抖自动保存（切换文档前 flush）、按扩展名导入导出、**A4 PDF 导出**（本机 Chrome/Edge 无头打印，中文与表格可选中） |
| P3 工具箱 | registry 配置驱动 `ToolRunner`、24 个工具、5 个独立交互组件、工具工作区默认占满一屏、服务端 HTTP 代理 |
| P4 任务监督 | 项目 / 任务 / 检查项 / 每日待办 / 进度日志全套表与 API；看板四列（拖拽 + 按钮流转）、列表、月历（按截止日入历 + 当月任务卡）、甘特（开始时间 → 截止时间，未填开始时间时回退创建日；今日线、逾期标记）、任务详情；新建/编辑任务可设置开始与截止时间；每日待办迁入工作台首页，支持优先级、标签、备注、任务关联、筛选搜索、列表 / 月历切换（默认月历）、指定日期增删改查 |
| P5 整合 | 工作台首页、顶栏全局搜索（文档 / 任务 / 工具 / 项目）、全量 JSON 备份与事务恢复、设置页、README、测试与性能验收 |

原「统计与提醒」页面（进度仪表盘、提醒中心、近 7 日复盘）已下线，导航、顶栏提醒入口与首页趋势卡同步移除；任务完成率、逾期、停滞、今日待办等核心指标保留在首页概览中。

### 24 个工具

| 分类 | 工具 |
|---|---|
| 数据处理 | JSON 格式化、JSONPath 查询、JSON 数组处理、XML 格式化、CSV 格式化、CSV / JSON 转换、正则表达式测试器、数据对比 |
| 数据编码 | Base64 编解码、图片 Base64 互转、URL 编解码、Unicode 编解码、时间戳转换、时间格式化 |
| 加解密 | MD5 / SHA 哈希、AES 加解密、JWT 解析 |
| 测试辅助 | UUID 生成器、随机密码生成、随机数据生成、HTTP 请求测试（服务端） |
| 开发者工具 | SQL 格式化、颜色转换器 |
| 二维码 | 二维码生成 / 解析 |

原二期规划中仅继续实现「时间格式化、JSONPath 查询、JSON 数组处理、CSV / JSON 转换」四项，其余预留工具不再实现，`PHASE2_TOOLS` 占位区已移除。

### CyberChef 集成

侧边栏提供独立的 **CyberChef** 菜单，点击后右侧主区域以全屏 iframe 显示官方 CyberChef 界面。工具本体按官方 v11.6.0 静态发布原样保存在 `public/cyberchef/`，不修改源码，也不计入上面的 24 个自研工具；许可证为 Apache-2.0，来源与版本记录见 `public/cyberchef/SOURCE.md`。

### API 调试模块

侧边栏提供独立的 **API 调试** 菜单，HTTP 请求测试从工具箱卡片升级为铺满主区域的独立模块，仍复用 `/api/http-proxy` 服务端代理。

- 请求构建：方法、URL、查询参数、请求头、JSON / 文本 / Form 请求体、Bearer / Basic 鉴权、1–60 秒超时。
- 集合与历史：保存请求到集合、未分组、最近 40 条请求历史；支持从历史恢复。
- 变量替换：在 URL、参数、请求头、请求体、鉴权中使用 `{{变量名}}`，变量保存在本地数据库。
- 请求迁移：支持复制为 cURL，也支持从常见 cURL 命令导入。
- 响应查看：状态码、耗时、大小、最终地址、响应头、JSON 格式化、复制与下载。
- 持久化：集合、请求、变量与历史整体保存在 `api_client_state`，前端 700ms 防抖写入；备份与恢复自动包含该表。
- 安全边界：沿用代理的 SSRF 防护，禁止本机、内网、环回与保留地址，单次响应体默认 2 MB。

### 知识库 9 种文档格式

| 格式 | 扩展名 | 编辑器能力 |
|---|---|---|
| 纯文本 | `.txt` | 行号、字数统计、去行尾空格 |
| 富文本 | `.html` | TipTap 所见即所得，导出补齐 HTML 外壳 |
| Markdown | `.md` | **快捷编辑栏**（标题 / 加粗 / 斜体 / 删除线 / 代码 / 引用 / 列表 / 任务列表 / 链接 / 图片 / 表格 / 分割线）、编辑·分屏·预览三视图、GFM 语法、Ctrl+B / I / K 与 Tab 缩进 |
| JSON | `.json` | `JSON.parse` 实时校验、一键 2 空格缩进 |
| CSV | `.csv` | 列数一致性校验、规范化引号与列数、表格预览（前 200 行） |
| XML | `.xml` | 标签栈配对校验、按层级缩进 |
| YAML | `.yaml` | Tab 缩进告警、去行尾空格 |
| HTML 源码 | `.html` | 源码编辑（不渲染执行）、标签缩进 |
| SQL | `.sql` | 括号配对校验、主要关键字换行 |

导入文件时按扩展名自动识别格式；导出按格式使用对应扩展名与 MIME；服务端 `routes.mjs` 使用白名单校验 `mode`，非法值回退为 `markdown`（PUT 回退为原值）。格式切换不会自动转换已有内容，界面二次确认。

PDF 导出对 9 种格式统一可用：Markdown 与富文本按渲染后的文档排版，纯文本与结构化文本按等宽源码排版；A4 纵向、自动分页、表头跨页重复。生成过程调用本机 Chrome/Edge 的无头打印引擎，输出矢量文字而不是截图；找不到浏览器时接口返回明确提示，可用 `CHROME_PATH` 指定路径后重启服务。导出入口有三处：编辑器工具栏、侧栏「导出当前」旁、文件夹树文档悬浮操作。

### 界面布局

- 侧边栏可一键收起为 64px 纯图标模式（图标带原生 tooltip），状态存于 `localStorage`，顶栏与侧栏均有切换按钮；移动端仍为完整抽屉。
- 主内容区去掉 1400px 居中上限，按剩余宽度铺满；知识库侧栏同步收窄至 240px。
- 工具详情页「输入与配置 / 输出结果」及独立交互工具卡片默认占满一屏（`calc(100vh - 172px)`，最小 560px），工具箱分类区最小高度一屏。

---

## 4. 目录结构

```
PLAN.md                       # 规划基线（未修改）
README.md
package.json / package-lock.json
vite.config.ts / tsconfig.json / tailwind.config.js / postcss.config.js / index.html
server/
  index.mjs                   # node:http 单进程入口 + 静态托管
  db.mjs                      # node:sqlite 建表、参数化查询封装、首次种子数据
  routes.mjs                  # REST 路由表 + 提醒生成规则 + 统计 + 备份恢复
  pdf.mjs                     # 文档导出 PDF：调用本机 Chrome/Edge 无头打印
  http-proxy.mjs              # HTTP 请求测试 + 逐跳 SSRF 防护
src/
  main.tsx / App.tsx / router.tsx / types.ts / index.css
  lib/        api.ts、useApi.ts、utils.ts
  components/ AppShell.tsx、ui.tsx、ToolLayout.tsx、Charts.tsx
  features/
    dashboard/  Dashboard.tsx、DailyTodos.tsx
    cyberchef/  CyberChefPage.tsx（iframe 嵌入页）
    tools/      registry.ts、logic.ts、ToolRunner.tsx、SpecialTools.tsx、ToolsHome.tsx、ToolPage.tsx、icons.tsx
    knowledge/  Knowledge.tsx、Editors.tsx、PdfExport.tsx
    tasks/      Tasks.tsx、TaskTimeline.tsx
    settings/   SettingsPage.tsx
tests/  vectors.mjs、api-smoke.mjs、perf.mjs
public/cyberchef/             # 官方 CyberChef 静态版（v11.6.0，Apache-2.0）
data/workbench.db             # 运行时生成，已在 .gitignore 中排除
```

---

## 5. REST API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（含 RSS、运行时长） |
| GET/POST | `/api/folders` | 文件夹列表 / 新建 |
| PUT/DELETE | `/api/folders/:id` | 重命名、移动 / 删除（子树上移） |
| GET/POST | `/api/documents` | 列表（`folderId` / `q`）/ 新建 |
| GET/PUT/DELETE | `/api/documents/:id` | 详情 / 自动保存 / 删除 |
| POST | `/api/export/pdf` | 传入打印版 HTML，返回 A4 PDF 附件 |
| GET/POST/PUT/DELETE | `/api/projects` | 项目（含任务数、完成数） |
| GET/POST | `/api/tasks` | 列表（状态 / 项目 / 优先级 / 逾期 / 关键词）/ 新建 |
| GET/PUT/DELETE | `/api/tasks/:id` | 详情 / 更新（进度变更写日志）/ 删除 |
| GET/POST | `/api/tasks/:id/checklists` | 检查项 |
| PUT/DELETE | `/api/checklists/:id` | 勾选 / 删除 |
| GET/POST | `/api/todos` | 每日待办：`date` 单日查询，或 `from` / `to` 月区间查询；新建支持 `priority` / `tag` / `note` / `taskId` |
| PUT/DELETE | `/api/todos/:id` | 更新内容、日期、优先级、标签、备注、关联任务与完成状态 / 删除 |
| GET/PUT | `/api/reminders`、`/api/reminders/:id` | 提醒中心 / 标记已读 |
| POST | `/api/reminders/read-all` | 全部已读 |
| GET | `/api/progress-logs?taskId=` | 进度日志（任务详情用） |
| GET | `/api/stats/overview` | 完成率、逾期数、状态分布、7 日趋势、停滞任务、待办历史、连续完成天数 |
| GET | `/api/search?q=` | 全局搜索（文档 / 任务 / 项目） |
| GET/PUT | `/api/settings` | 停滞阈值、收藏工具 |
| GET/PUT | `/api/api-client` | API 调试的集合、请求、变量与历史状态 |
| POST | `/api/http-proxy` | HTTP 请求测试（SSRF 防护） |
| GET / POST | `/api/backup` / `/api/restore` | 全量 JSON 导出 / 事务恢复 |

数据模型见 `PLAN.md` 第 7 节与 `server/db.mjs`：`folders / documents / projects / tasks / checklists / daily_todos / progress_logs / reminders / app_settings / api_client_state` 共 10 张表。`daily_todos` 已扩展 `priority / tag / note / done_at / created_at / updated_at`；`tasks` 已扩展 `starts_at`（旧库启动时自动补列）。提醒接口仍保留用于数据兼容，但前端不再提供提醒中心入口。

---

## 6. 关键决策与兼容性说明

1. **npm 而非 pnpm**：实测环境未安装 pnpm，按 PLAN 第 4 节采用简化方案并固定 `package-lock.json`。
2. **`node:sqlite`**：Node 22.22.2 内置 `DatabaseSync` 可直接用，零原生模块、零编译；仅输出 ExperimentalWarning，不隐藏、无需启动开关。
3. **保留 TipTap 富文本并扩展多格式**：PLAN 允许的次要决策；富文本之外新增 7 种纯文本 / 结构化格式，共用自研 `CodeEditor`（行号 + 格式化 + 校验），不引入 Monaco / CodeMirror 等重依赖；整块编辑器按路由懒加载，不进入首屏包。
4. **自研 hash 路由**：不引入 react-router，减少依赖与体积；路由级 `React.lazy` 分包。
5. **MD5**：Web Crypto 不支持，采用内置轻量纯 JS 实现（标准向量已验证），仅用于测试数据校验，不适用于安全场景；SHA 系列走 Web Crypto。
6. **AES 兼容**：对齐参考项目 `views.py` 的 `AES-256-CBC`——`key.encode('utf-8')[:32].ljust(32, b'\0')`（空 key 用 `'0'*32`）、PKCS#7 填充、密文 `Base64(IV(16) || ciphertext)`。Web Crypto 的 AES-CBC 默认 PKCS#7，双向兼容已用 Node `crypto` 交叉验证（`tests/vectors.mjs`）。差异：本实现对空明文仍生成合法密文，参考 Django 版直接返回空串。
7. **JWT**：沿用参考行为，仅 Base64URL 解析 Header / Payload 并提示过期，**不校验签名**。
8. **SSRF 防护**：`/api/http-proxy` 校验协议、逐跳 DNS 解析结果（IPv4 私有 / 环回 / 链路本地 / CGNAT / 保留 / 组播，IPv6 ULA / 链路本地 / 组播 / IPv4-mapped）、重定向 ≤3 跳、超时 1–60s、响应体 ≤8MB、请求头黑名单。
9. **二维码解析**：用 `jsQR` 纯 JS 替代依赖系统 zbar 动态库的 `pyzbar`，识别率受图片质量影响。
10. **次要参数**：端口默认 5000（`PORT` 可覆盖）、停滞阈值默认 3 天（设置页可改 1–30）、视觉沿用 `参考/pack_project_1794062883054/DESIGN.md`（静谧书房，≤8px 圆角、无蓝紫渐变）。
11. **首次种子数据**：首次启动写入 1 个项目、5 个任务、2 篇文档、3 条今日待办和进度日志，由 `app_settings.seeded` 控制，只执行一次；可在界面删除或用备份恢复。

---

## 7. 验证与实测结果

```bash
npm run typecheck     # TypeScript strict 通过
npm run build         # 2460 modules，构建成功
npm run test:vectors  # 20 组算法向量（含 AES 双向兼容、MD5 标准向量、时间格式化、JSONPath、JSON 数组、CSV / JSON 转换）
npm run test:api      # 70 项端到端 API 冒烟（含 9 种文档格式白名单、待办新字段与区间查询，自动备份 → 测试 → 事务恢复现场）
npm run test:perf     # 生产模式性能验收
```

实测（Node v22.22.2 / Windows）：

| 指标 | 目标 | 实测 |
|---|---|---|
| 冷启动到监听 | ≤ 1s | **199 ms** |
| 常驻内存 RSS | ≤ 120 MB | **55.5 MB** |
| 首屏 JS gzip | ≤ 300 KB | **82.3 KB**（CSS 5.6 KB） |
| 常驻进程 / 端口 | 1 / 5000 | 1 / 5000 |
| 运行时 | 仅 Node | 生产期仅 Node 内置模块（PDF 导出额外调用本机 Chrome/Edge） |

`tests/api-smoke.mjs` 会先导出当前备份、执行全部写操作、再事务恢复，**不会污染现有数据**。开发模式因同进程加载 Vite，RSS 实测约 108 MB，同样低于 120 MB 目标。另以无头浏览器渲染了首页、工具箱、工具详情、知识库（Markdown / JSON / CSV 三种编辑器）、任务看板（看板 / 列表 / 日历 / 甘特四视图）、统计、设置等路由，均无加载失败或错误边界提示；临时验证文档渲染后即删除。

PDF 导出已实测 Markdown 示例文档、富文本文档与 22 节长文档：中文、表格、代码块与引用样式正常，分页处表头自动重复，文件为矢量文字；编辑器工具栏入口已实际点击并确认下载，侧栏与树节点复用同一导出函数。

---

## 8. 使用提示与限制

- 数据全部在 `data/workbench.db`（WAL 模式），建议定期在「设置与备份」导出 JSON；恢复会覆盖当前全部数据（单事务，失败回滚）。
- HTTP 请求测试工具禁止访问本机 / 内网地址，这是刻意的 SSRF 防护；测试本地服务请直接使用其他方式。
- 9 种文档格式互相切换不会自动转换已有内容，界面会二次确认；导入 HTML 文件按富文本处理（内容为完整 HTML 时建议改用「HTML 源码」格式）。
- 文件夹最多 5 层；移动到自身或后代目录会被服务端拒绝。
- JSONPath 查询支持属性、数组下标、通配符 `*`、递归下沉 `..`、切片与联合下标；不支持过滤表达式 `[?(...)]` 和脚本求值。
- JSON 数组处理支持排序、按字段去重、条件过滤、字段提取、扁平化与分组统计；字段路径使用 `a.b` 形式，数组元素为对象时可对整项或指定字段操作。
- CSV / JSON 转换支持双向转换，可配置分隔符、表头与输出列；嵌套对象或数组会序列化为 JSON 字符串写入单元格。

---

## 9. 开源许可与第三方组件

本项目由作者编写的代码与文档采用 **MIT License** 授权，全文见 [LICENSE](LICENSE)。

`public/cyberchef/` 目录下的 **CyberChef v11.6.0** 是第三方开源项目，版权归 Crown Copyright 所有，
采用 **Apache License 2.0** 授权，按官方发布原样保存、未修改源码，**不适用本项目的 MIT 许可**。
其许可证全文见 [public/cyberchef/LICENSE](public/cyberchef/LICENSE)，本仓库的根 LICENSE 不覆盖该目录。

第三方组件的完整声明（版本、来源、许可、修改说明与商标说明）见
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

> 本项目与 GCHQ、CyberChef 官方无隶属或背书关系；「CyberChef」为其权利人商标。
