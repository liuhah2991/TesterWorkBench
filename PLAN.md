# 测试工程师个人工作台 — 项目规划（交接文档）

> 用途：本文件是项目的唯一规划基线，供迁移到其他开发工具后继续实施。
> 状态：**规划已完成、选型已确认，尚未开始编码**。
> 生成日期：2026-11-08

---

## 1. 项目目标

将 `参考/` 目录下三个项目融合为一个「测试工程师个人工作台」：

1. 在线测试工具箱（约 40 个工具，第一期做 20 个高频工具）
2. 个人知识库 / 文档编辑器（文件夹树 + 富文本 / Markdown 双模式）
3. 新增：任务进度与待办事项监督模块

硬性约束：

- **纯 Node.js 架构**，运行时不依赖 Python / Django / Next.js
- **更少的系统资源占用**：单进程、少依赖、按需加载、无数据库服务
- 单用户本地使用，数据可备份

---

## 2. 参考项目现状（已核实）

工作区 `参考/` 下三个项目：

| 目录 | 定位 | 技术栈 | 规模 |
|---|---|---|---|
| `pack_project_1794062775451` | TestToolkit（Django 版） | Python 3 + Django 4.2+ / DRF + Django Templates + 原生 HTML/CSS/JS，SQLite | 73 文件；`web/views.py` 注册 38 个工具页，`templates/tools/` 38 个模板 |
| `pack_project_1794062839171` | TestToolkit（Next.js 版） | Next.js 16 App Router + React 19 + TS 5 + Tailwind 4 + shadcn/ui；并行 Django 后端 | 231 文件；`src/app/tools/` 42 个工具页、`src/app/api/` 42 个 Route Handler、`src/components/` 54 个组件 |
| `pack_project_1794062883054` | 本地知识库文档编辑器 | Vite 7 + React 19 + TS + Express 4 + Tailwind 3 + TipTap 3 + Dexie(IndexedDB) | 29 文件；`DESIGN.md` 定义「静谧书房」视觉规范 |

### 关键发现（决定工作量的三条）

1. **项目 2 的 42 个 `src/app/api/*/route.ts` 全部是薄代理**：只做 `fetch('http://localhost:8000/api/xxx/')` 转发到 Django，没有任何业务逻辑。真正的工具算法在两个 Python 文件里：`backend/api/views.py`、`backend/api/supplement_views.py`。
2. 因此「Node 化」不是搬文件，而是**用 TypeScript 重写约 40 个工具的计算逻辑**；其中绝大多数可纯浏览器端完成，不需要服务端。
3. 项目 3 的结构最贴近目标：单进程 Node（5000 端口）+ 本地存储；其 `server/routes/index.ts` 只有 3 个示例接口（`/api/hello`、`/api/data`、`/api/health`），`README.md` 是通用模板、与实际结构有出入，**以代码为准**。

### 其他已核实细节

- 项目 1：`backend/api/views.py` 的 AES 规则为 `AES-256-CBC（IV 前置 + Base64 密文）`；`backend/api/supplement_views.py` 里实现了 HTTP 请求测试并拦截内网地址；依赖 `pycryptodome`、`jsonpath-ng`、`qrcode`、`pyzbar`（需系统 zbar 动态库）、`PyJWT`、`markdown`。
- 项目 2：`scripts/dev.sh` / `start.sh` 同时启动 Django(8000) 与 Next.js(5000)；`backend/requirements.txt` 含 `gmssl`（SM4 国密）；`PRODUCT_FEATURES.md` 是完整的「6 大类 36 工具」功能表与使用帮助；`python-requirements.txt` 是环境包快照，不是项目依赖清单。
- 项目 3：`src/db/index.ts` 用 Dexie 建 `KnowledgeBaseDB`，含 v1→v2 迁移；`src/App.tsx` 内容变化用 500ms 防抖自动保存；`vite.config.ts` 端口 5000、HMR 6000。

---

## 3. 已确认的技术选型（不要再重新决策）

| 决策项 | 已选方案 |
|---|---|
| 运行时形态 | **SPA + 单进程 Node**：Vite 构建产物由 1 个轻量 Node 进程托管，仅保留 HTTP 代理等少量 API |
| 工具箱第一期范围 | **20 个高频工具**，先跑通框架，其余按 registry 后续补齐 |
| 数据持久化 | **SQLite 单文件**（替换项目 3 的 Dexie / IndexedDB） |
| 任务监督强度 | **本地看板 + 进度统计 + 应用内提醒**（不做系统通知、外部推送、多人协作） |
| 其余默认假设 | 单用户本地、端口 5000（可用 `PORT` 覆盖）、TypeScript strict、视觉沿用 `DESIGN.md`、`参考/` 保持只读、新项目建在工作区根目录 |

---

## 4. 运行环境实测结果

在项目根目录执行 `node -v; pnpm -v; npm -v` 的结果：

```
Node   v24.14.0
npm    11.9.0
pnpm   未安装（无法识别命令）
```

结论与处理建议：

- Node 24 可用内置 `node:sqlite` 的 `DatabaseSync`，**零原生模块、零编译、最低资源占用**，作为 SQLite 首选方案；若运行时要求实验开关，则在启动命令加 `--experimental-sqlite`，或退到 `better-sqlite3`（有 prebuilt 二进制，Windows 一般可直接装）。
- `pnpm` 未安装：参考项目的 `AGENTS.md` 要求 pnpm 9，但那是参考项目的规范，不约束新项目。接手时二选一：
  - 推荐：`corepack enable` 后使用 `pnpm@9`；
  - 简化：直接用现有 `npm`（需在文档中固定 lock 文件）。
- 网络与依赖安装尚未验证，接手第一步应先跑一次最小依赖安装确认可用。

---

## 5. 目标架构

```
浏览器（React SPA，Vite 构建，路由级懒加载）
   │  /api/*  ←→  fetch JSON
   ▼
单进程 Node（node:http，无 Express/Fastify，端口 5000）
   ├── 开发期：Vite middlewareMode 挂在同一 http server（HMR + API 同进程）
   ├── 生产期：静态托管 dist/ + SPA fallback
   ├── /api/* 业务接口：文档 / 文件夹 / 项目 / 任务 / 待办 / 进度 / 提醒 / 统计 / 备份
   └── /api/http-proxy：唯一需要服务端的工具能力（HTTP 请求测试，带 SSRF 防护）
   ▼
data/workbench.db（SQLite 单文件，WAL 模式，启动时自动建表）
```

工具分层（低资源的核心）：

- **纯浏览器计算（19/20）**：全部格式化、编解码、哈希、加解密、UUID、随机数据、二维码等；用 Web Crypto / 纯 JS 实现，零网络请求。
- **仅 1 个走服务端**：HTTP 请求测试（规避浏览器 CORS，服务端做内网地址拦截）。
- **不需要服务端流式能力**：大文件生成用浏览器 `Blob`；二维码解析用 `jsQR`/`zxing` 纯 JS 替代 `pyzbar`。

资源对比（现状 → 目标）：

| | 项目 2 现状 | 融合后目标 |
|---|---|---|
| 常驻进程 | Next.js + Django 两个 | 1 个 Node 进程 |
| 运行时 | Node + Python 3 | 仅 Node |
| 端口 | 5000 + 8000 | 5000 |
| API 层 | 42 个转发路由 + Django 全量接口 | 约 10 组业务接口 + 1 个代理接口 |
| 数据库 | Django SQLite + 可选 Postgres | 1 个 SQLite 文件 |
| 依赖 | Supabase / Drizzle / pg / AWS SDK / coze SDK / 54 个 UI 组件 | 按需裁剪 |

---

## 6. 目录结构（建议）

```
e:/project/TesterWorkBench/
├── PLAN.md                      # 本规划文档
├── 参考/                        # 只读素材，不修改
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── index.html
├── server/
│   ├── index.mjs                # node:http 单进程入口 + 路由分发 + 静态托管
│   ├── db.mjs                   # node:sqlite 初始化、建表、通用查询封装
│   ├── routes.mjs               # REST 路由表
│   └── http-proxy.mjs           # HTTP 请求测试 + SSRF 防护
├── src/
│   ├── main.tsx
│   ├── App.tsx                  # 布局 + 路由
│   ├── index.css                # DESIGN.md 设计令牌
│   ├── types.ts
│   ├── lib/
│   │   ├── api.ts               # fetch 封装
│   │   └── useApi.ts            # 轻量数据请求 hook（不引入 TanStack Query）
│   ├── components/
│   │   ├── AppShell.tsx         # 侧边栏 + 主区 + 顶栏
│   │   ├── ToolLayout.tsx       # 工具页统一布局（输入 / 操作 / 输出 / 复制）
│   │   └── ui.tsx               # 最小自研组件（Button/Input/Card/Tabs/Modal）
│   ├── features/
│   │   ├── dashboard/           # 首页 + 每日待办（列表 / 月历）
│   │   ├── tools/               # registry.ts + logic.ts + 20 个工具（配置驱动）
│   │   ├── knowledge/           # 文件夹树 + 两种编辑器（迁移自项目 3）
│   │   └── tasks/               # 看板 / 列表 / 月历 / 甘特
│   └── router.tsx
└── data/workbench.db            # 运行时生成，需加入 .gitignore
```

**减文件数的关键做法**：20 个工具中大部分是「输入 → 转换 → 输出」同构模式，用一个配置驱动的 `ToolRunner` + `tools/logic.ts` 纯函数集合实现；只有正则测试、数据对比、HTTP 请求测试、二维码、图片 Base64 等少数需要独立组件。避免为 20 个工具各写一套重复 UI。

---

## 7. 数据模型（SQLite 表）

```sql
-- 知识库
folders(id INTEGER PK, name TEXT, parent_id INTEGER, created_at INT, updated_at INT)
documents(id INTEGER PK, title TEXT, content TEXT, mode TEXT,   -- mode: richtext | markdown
          folder_id INTEGER, created_at INT, updated_at INT)

-- 任务与待办监督
projects(id INTEGER PK, name TEXT, color TEXT, status TEXT, created_at INT, updated_at INT)
tasks(id INTEGER PK, project_id INTEGER, title TEXT, description TEXT,
      status TEXT,        -- todo | doing | blocked | done
      priority TEXT,     -- low | medium | high | urgent
      progress INT,      -- 0..100
      due_at INT, tag TEXT, document_id INTEGER,   -- 可关联知识库文档
      created_at INT, updated_at INT, last_progress_at INT)
checklists(id INTEGER PK, task_id INTEGER, title TEXT, done INT, sort_order INT)
daily_todos(id INTEGER PK, task_id INTEGER, title TEXT, date TEXT, done INT, sort_order INT)
progress_logs(id INTEGER PK, task_id INTEGER, from_progress INT, to_progress INT,
              note TEXT, created_at INT)
reminders(id INTEGER PK, task_id INTEGER, type TEXT,  -- due | overdue | stalled | daily
          message TEXT, read INT, created_at INT)
app_settings(key TEXT PK, value TEXT)   -- 收藏工具、停滞阈值、主题等
```

说明：

- 文件夹最多 5 层（沿用项目 3 的 `MAX_FOLDER_DEPTH`）。
- `last_progress_at` 用于停滞检测；`reminders` 由服务端在读写时按规则生成（逾期、N 天无进展），前端只展示，避免常驻定时器。
- 开启 `PRAGMA journal_mode = WAL`；所有写操作用参数化 SQL。

---

## 8. REST API 设计

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET/POST | `/api/folders` | 文件夹列表 / 新建 |
| PUT/DELETE | `/api/folders/:id` | 重命名、移动 / 删除（含子树处理） |
| GET/POST | `/api/documents` | 文档列表（支持 `folderId`、搜索）/ 新建 |
| GET/PUT/DELETE | `/api/documents/:id` | 详情 / 自动保存 / 删除 |
| GET/POST | `/api/projects` | 项目列表 / 新建 |
| GET/POST | `/api/tasks` | 任务列表（按状态、项目、逾期过滤）/ 新建 |
| PUT/DELETE | `/api/tasks/:id` | 更新（状态、进度、截止日等）/ 删除；进度变更写 `progress_logs` |
| GET/POST | `/api/tasks/:id/checklists` | 子任务 |
| PUT/DELETE | `/api/checklists/:id` | 勾选 / 删除 |
| GET/POST | `/api/todos` | 每日待办（`date` 单日 / `from`、`to` 月区间）/ 新建（优先级、标签、备注、关联任务） |
| PUT/DELETE | `/api/todos/:id` | 更新 / 删除 |
| GET | `/api/reminders` | 提醒中心列表 |
| PUT | `/api/reminders/:id` | 标记已读 |
| GET | `/api/stats/overview` | 完成率、逾期数、状态分布、近 7 日进度趋势、停滞任务 |
| POST | `/api/http-proxy` | HTTP 请求测试（唯一服务端工具能力，含 SSRF 防护） |
| GET | `/api/backup` | 导出全量 JSON |
| POST | `/api/restore` | 导入 JSON（事务内写入） |

统一响应格式：`{ success: boolean, data?: unknown, error?: string }`。

---

## 9. 模块设计

### 9.1 工作台首页

每日待办（列表 / 月历，优先级、标签、备注、任务关联）/ 逾期任务 / 进度概览 / 最近编辑文档 / 常用工具快捷入口 / 全局搜索（文档 + 工具 + 任务）。

### 9.2 工具箱（第一期 20 个，覆盖 6 大类）

> 2026-11-29 实施更新：当前实际为 **24 个工具**，在原 20 个基础上继续实现「时间格式化、JSONPath 查询、JSON 数组处理、CSV / JSON 转换」；其余二期预留工具不再实现，`PHASE2_TOOLS` 占位区已移除。

| 分类 | 工具 | 实现位置 | 依赖 / 备注 |
|---|---|---|---|
| 数据处理 | JSON 格式化 | 浏览器 | 美化 / 压缩 / 校验 |
| 数据处理 | XML 格式化 | 浏览器 | 可用 `fast-xml-parser` 或轻量自研 |
| 数据处理 | CSV 格式化 | 浏览器 | 分隔符可选、表格展示 |
| 数据处理 | 正则表达式测试器 | 浏览器 | 标志位 g/i/m/s、匹配高亮、常用模板 |
| 数据处理 | 数据对比 | 浏览器 | 文本 / JSON 差异，新增绿、删除红 |
| 数据编码 | Base64 编解码 | 浏览器 | 支持 UTF-8 中文 |
| 数据编码 | 图片 Base64 互转 | 浏览器 | FileReader + 预览下载 |
| 数据编码 | URL 编解码 | 浏览器 | `encodeURIComponent` |
| 数据编码 | Unicode 编解码 | 浏览器 | `\uXXXX` 互转 |
| 数据编码 | 时间戳转换 | 浏览器 | 秒 / 毫秒、双向、当前时间 |
| 加解密 | MD5 / SHA 哈希 | 浏览器 | Web Crypto 仅支持 SHA 系列；MD5 需轻量纯 JS 实现，需在文档中标注 |
| 加解密 | AES 加解密 | 浏览器 | Web Crypto AES-CBC；对齐项目 1 的「IV 前置 + Base64」规则 |
| 加解密 | JWT 解析 | 浏览器 | 仅解析 Header/Payload，不校验签名（沿用原行为） |
| 测试辅助 | UUID 生成器 | 浏览器 | `crypto.randomUUID()` |
| 测试辅助 | 随机密码生成 | 浏览器 | 长度 / 字符规则 / 强度提示 |
| 测试辅助 | 随机数据生成 | 浏览器 | 姓名、手机、邮箱、时间等测试数据 |
| 测试辅助 | HTTP 请求测试 | **服务端代理** | 方法 / Header / Body；服务端拦截内网地址 |
| 开发者工具 | SQL 格式化 | 浏览器 | 关键字大小写、缩进 |
| 开发者工具 | 颜色转换器 | 浏览器 | HEX / RGB / HSL / HSV |
| 二维码 | 二维码生成 / 解析 | 浏览器 | 双 Tab；`qrcode` + `jsQR`（替代 pyzbar） |

其余工具（进制转换、JSON/XML 互转、JSONPath、JSON 数组处理、Cron、Markdown 编辑器、代码压缩、数据脱敏、SM4/DES/3DES/RC4/Rabbit/RSA、凯撒、摩斯、文件生成器、测试数据生成、时间格式、URL 参数解析、Base32、URL-Safe Base64 等）在 `registry.ts` 中**预留 slug 与「第二期」标记**，首页不展示或置灰，便于后续补齐。

### 9.3 知识库

- 沿用项目 3 的 `Folder` / `Document` / `FolderTreeNode` 模型与「静谧书房」视觉。
- 文件夹树侧栏（≤5 层）、搜索、新建 / 重命名 / 移动 / 删除。
- 富文本编辑器（TipTap，按需懒加载）与 Markdown 编辑器（`react-markdown` + `remark-gfm`）双模式。
- 输入后 500ms 防抖自动保存到 SQLite（原 Dexie 调用改为 `PUT /api/documents/:id`）。
- 任务可关联文档（`tasks.document_id`），用于测试计划、缺陷记录。

### 9.4 任务进度与待办监督（新模块）

- **实体**：项目 / 迭代、任务（优先级、状态、进度%、截止日、标签、关联文档）、检查项、每日待办、进度日志。
- **视图**：看板（待办 / 进行中 / 阻塞 / 完成 四列拖拽或按钮流转）、列表、月历、甘特。
- **监督机制**：截止前提醒数据由服务端生成（前端不再提供提醒中心）、逾期高亮、停滞检测（默认 3 天 `last_progress_at` 未更新）、每日待办勾选与连续完成统计。
- **每日待办**：工作台首页主模块，按天列表 / 月历双视图；支持优先级、标签、备注、关联任务、筛选搜索、指定日期增删改查。
- 图表用原生 SVG / CSS 绘制，不引入 `recharts` 等图表库。

---

## 10. 视觉与依赖规范

- 视觉以 `参考/pack_project_1794062883054/DESIGN.md` 为准：背景 `#FAFAF9`、侧栏 `#F5F5F4`、主文字 `#1C1917`、强调色 `#0D9488`、280px 侧栏、圆角 ≤8px、无蓝紫渐变、无重阴影、`transition-all duration-200 ease-in-out`。
- Tailwind CSS 3（与项目 3 一致）+ 自研最小 UI 组件，**不引入 shadcn/ui 的 54 个组件**，避免两套样式体系并存。
- 图标用 `lucide-react`；编辑器相关依赖懒加载。
- 明确不引入：Next.js、Django、Express/Fastify、Supabase、Drizzle、pg、AWS SDK、coze SDK、recharts、pyzbar、任何 Python 运行时。

---

## 11. 迁移清单（取什么 / 改什么 / 丢什么）

| 来源 | 取用 | 改造 |
|---|---|---|
| 项目 3 | `src/components/Sidebar.tsx`、`RichTextEditor.tsx`、`MarkdownEditor.tsx`、`src/hooks/useDocuments.ts`、`src/types/index.ts`、`src/index.css`、`DESIGN.md`、`vite.config.ts` | Dexie 调用全部替换为 `/api/*` fetch；组件样式统一到新 UI 基础组件 |
| 项目 2 | 20 个 `src/app/tools/*/page.tsx` 的交互与 UI、`src/app/page.tsx` 的分类卡片布局、`PRODUCT_FEATURES.md` 作为功能说明 | 去掉 shadcn/ui 依赖，改配置驱动 `ToolRunner`；**删除全部 42 个代理 Route Handler** |
| 项目 1 | `backend/api/views.py`、`supplement_views.py` 的算法规则（AES IV 前置 + Base64、内网地址拦截、数据脱敏规则等） | 用 TypeScript 重写到 `src/features/tools/logic.ts` 与 `server/http-proxy.mjs` |
| 全部丢弃 | `backend/`（Django）、`scripts/coze-*`、`next.config.ts`、`components.json`、`python-requirements.txt`、参考项目各自的 `AGENTS.md` 规范 | 新项目重新定义规范 |

---

## 12. 分阶段实施计划

| 阶段 | 内容 | 验收标准 |
|---|---|---|
| **P0（已完成）** | 参考项目调研、技术选型确认、本规划文档 | 本文件 |
| **P1 底座** | 依赖安装、`node:http` 单进程 + Vite middleware、`node:sqlite` 建表、统一响应格式、AppShell / 路由 / 设计令牌 | `npm run dev` 一个进程启动 5000 端口，`/api/health` 返回 200，页面框架可访问 |
| **P2 知识库** | folders / documents API + 侧栏树 + 两种编辑器 + 防抖保存 + 导入导出 | 增删改查、树形移动、富文本/Markdown 切换、刷新后数据不丢 |
| **P3 工具箱** | registry + ToolRunner + 20 个工具纯函数 + HTTP 代理 | 20 个工具逐一可用；除 HTTP 测试外无 `/api` 请求；AES 与项目 1 规则兼容或有明确说明 |
| **P4 任务监督** | 全部任务表 + API + 看板 / 列表 / 月历 / 甘特 + 首页每日待办 | 状态流转、进度%、逾期高亮、每日待办、日历 / 甘特视图 |
| **P5 整合验收** | 首页、全局搜索、备份恢复、依赖裁剪、懒加载、性能验收、README / 运行脚本 | 单进程、无 Python、内存 ≤120MB、冷启动 ≤1s、首屏 JS gzip ≤300KB、备份可导入还原 |

---

## 13. 风险与对策

| 风险 | 对策 |
|---|---|
| 约 40 个工具算法要重写，是最大工作量 | 第一期只做 20 个；配置驱动减少重复 UI；registry 预留其余 slug |
| AES 密文兼容：项目 1 是 pycryptodome `AES-256-CBC（IV 前置 + Base64）` | TS 侧按同规则实现并写 2~3 个向量测试；若放弃兼容需在 UI 明确标注 |
| SM4 / Rabbit / RC4 非 Node `crypto` 原生支持 | 放第二期，用纯 JS 库（如 `sm-crypto`） |
| `pyzbar` 需系统 zbar 动态库 | 用 `jsQR` / `zxing` 纯 JS 替代，接受识别率略降 |
| MD5 不在 Web Crypto 支持范围 | 引入轻量纯 JS MD5 实现，不引入大型 crypto 全家桶 |
| HTTP 请求测试的 CORS 与 SSRF | 走 `/api/http-proxy`，服务端拦截内网 / 环回地址、限制超时与响应体大小 |
| SQLite 单文件数据丢失风险 | WAL + `/api/backup` 全量 JSON 导出 + `/api/restore` 恢复；`data/*.db` 加入 `.gitignore` |
| 两套 UI 体系冲突（shadcn vs 手写） | 统一 Tailwind 3 + 自研最小组件，采用 `DESIGN.md` |
| `pnpm` 未安装 | `corepack enable` 启用 pnpm 9，或直接用现有 npm 并固定 lock 文件 |
| Node 内置 `node:sqlite` 可能需实验开关 | 启动时加 `--experimental-sqlite`，或退到 `better-sqlite3`（有 prebuilt） |

---

## 14. 给接手工具的说明

1. **不要再重新确认第 3 节的四项选型**，用户已明确选择。
2. 从 **P1** 开始：先验证依赖可安装 → 建 `server/index.mjs` + `server/db.mjs` + `package.json` + `vite.config.ts` → 跑通 `/api/health` 与空壳页面，再进入 P2。
3. 保持 `参考/` 目录只读，所有新文件写在工作区根目录。
4. 次要决策可由接手方自行决定并在代码注释中记录：`pnpm` 还是 `npm`、是否保留 TipTap 富文本（若只要 Markdown 可进一步减依赖）、`PORT` 默认值、停滞天数阈值（默认 3 天）。
5. 每个阶段结束时保证项目可运行，不要一次性产出无法验证的大批量文件。
