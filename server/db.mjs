/**
 * SQLite 单文件持久化（Node 22.5+ 内置 node:sqlite，零原生模块、零编译）。
 * 所有写操作使用参数化 SQL；对外统一输出 camelCase 字段。
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const dataDir = join(ROOT, 'data');
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(join(dataDir, 'workbench.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 3000');

db.exec(`
CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'markdown',
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#0D9488',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  priority TEXT NOT NULL DEFAULT 'medium',
  progress INTEGER NOT NULL DEFAULT 0,
  starts_at INTEGER,
  due_at INTEGER,
  tag TEXT NOT NULL DEFAULT '',
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_progress_at INTEGER
);
CREATE TABLE IF NOT EXISTS checklists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS daily_todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'medium',
  tag TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  done_at INTEGER,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS progress_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  from_progress INTEGER NOT NULL,
  to_progress INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_client_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mindmaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_doc_folder ON documents(folder_id);
CREATE INDEX IF NOT EXISTS idx_task_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_task_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_todo_date ON daily_todos(date);
CREATE INDEX IF NOT EXISTS idx_log_task ON progress_logs(task_id);
CREATE INDEX IF NOT EXISTS idx_reminder_read ON reminders(read);
`);

// 轻量迁移：已有数据库补上每日待办的新字段，避免历史数据无法读取。
function ensureColumn(table, name, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
}
for (const [name, ddl] of [
  ['priority', "TEXT NOT NULL DEFAULT 'medium'"],
  ['tag', "TEXT NOT NULL DEFAULT ''"],
  ['note', "TEXT NOT NULL DEFAULT ''"],
  ['done_at', 'INTEGER'],
  ['created_at', 'INTEGER'],
  ['updated_at', 'INTEGER'],
]) ensureColumn('daily_todos', name, ddl);
// 任务支持显式开始时间，甘特图不再只能以创建时间作为起点。
ensureColumn('tasks', 'starts_at', 'INTEGER');
// 待办节点驱动进度：节点可带日期（同步成每日待办），并记录对应的待办 id 做双向勾选。
ensureColumn('checklists', 'due_date', 'TEXT');
ensureColumn('checklists', 'todo_id', 'INTEGER');

export const now = () => Date.now();
const clean = (v) => (v === undefined ? null : v);
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const mapRow = (r) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [camel(k), typeof v === 'bigint' ? Number(v) : v]));

export function all(sql, ...params) {
  return db.prepare(sql).all(...params.map(clean)).map(mapRow);
}
export function one(sql, ...params) {
  const r = db.prepare(sql).get(...params.map(clean));
  return r ? mapRow(r) : null;
}
export function run(sql, ...params) {
  const r = db.prepare(sql).run(...params.map(clean));
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
}
export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function getSetting(key, fallback = '') {
  const r = one('SELECT value FROM app_settings WHERE key = ?', key);
  return r ? r.value : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO app_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
}

/** 文件夹层级计算：根为第 1 层，上限 5 层。 */
export const MAX_FOLDER_DEPTH = 5;
export function folderDepth(parentId) {
  let depth = 1;
  let cursor = parentId;
  const seen = new Set();
  while (cursor != null) {
    if (seen.has(cursor)) throw new Error('文件夹层级存在循环引用');
    seen.add(cursor);
    const f = one('SELECT id, parent_id FROM folders WHERE id = ?', cursor);
    if (!f) throw new Error('上级文件夹不存在');
    depth += 1;
    cursor = f.parentId;
  }
  return depth;
}

/** 备份 / 恢复的表清单（顺序即外键依赖顺序）。 */
export const BACKUP_TABLES = [
  'folders', 'documents', 'projects', 'tasks',
  'checklists', 'daily_todos', 'progress_logs', 'reminders', 'app_settings',
  'api_client_state', 'mindmaps',
];

/** 首次启动写入少量演示数据，仅执行一次（由 app_settings.seeded 控制）。 */
function seed() {
  if (getSetting('seeded')) return;
  const t = now();
  transaction(() => {
    const f = run('INSERT INTO folders(name, parent_id, created_at, updated_at) VALUES(?, ?, ?, ?)', '测试文档', null, t, t);
    run('INSERT INTO documents(title, content, mode, folder_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
      '接口测试计划模板',
      '# 接口测试计划模板\n\n## 1. 测试范围\n\n- 设备管理模块\n- 消息推送 / 文件推送\n\n## 2. 用例设计\n\n| 编号 | 场景 | 预期 |\n| --- | --- | --- |\n| TC-001 | 正向推送 | 返回成功 |\n| TC-002 | 设备离线 | 明确报错 |\n\n> 关联任务后可在任务详情中快速打开。\n',
      'markdown', f.lastInsertRowid, t, t);
    run('INSERT INTO documents(title, content, mode, folder_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
      '缺陷记录规范',
      '<h2>缺陷记录规范</h2><p>提交缺陷时须包含：</p><ul><li>完整错误日志</li><li>复现步骤</li><li>代码上下文</li></ul><p>不确定项标注 <strong>【待确认】</strong> 并统一汇总。</p>',
      'richtext', f.lastInsertRowid, t, t);
    const p = run('INSERT INTO projects(name, color, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?)',
      'DH3.RDA000935 海外集控云', '#0D9488', 'active', t, t);
    const day = 86400000;
    const tasks = [
      ['设备管理模块用例评审', '按需求预清洗 → 评审找遗漏 → 汇总标准文档三阶段执行', 'doing', 'high', 65, t + 2 * day, '需求评审', p.lastInsertRowid, t - day],
      ['消息推送 / 文件推送测试分析', '两者页面逻辑一致：准备 → 选择设备 → 推送 → 监控 / 记录', 'doing', 'medium', 40, t - day, '测试分析', p.lastInsertRowid, t - 5 * day],
      ['设备监控 PRD 预清洗', 'Web 管理后台端全新模块', 'todo', 'urgent', 0, t + 5 * day, 'PRD', p.lastInsertRowid, t - 2 * day],
      ['YunruiCharge 用例框架搭建', 'Robot Framework + Python 自动化', 'blocked', 'low', 20, null, '自动化', p.lastInsertRowid, t - 8 * day],
      ['WesTestCaseAssistant_v2 UI 优化', 'wetest 按钮位置 + 列表头全选', 'done', 'medium', 100, null, '工具开发', p.lastInsertRowid, t - 3 * day],
    ];
    for (const [title, desc, status, priority, progress, due, tag, projectId, lp] of tasks) {
      const r = run(`INSERT INTO tasks(project_id, title, description, status, priority, progress, due_at, tag, document_id,
        created_at, updated_at, last_progress_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      projectId, title, desc, status, priority, progress, due, tag, null, t - 10 * day, t - day, lp);
      run('INSERT INTO progress_logs(task_id, from_progress, to_progress, note, created_at) VALUES(?, ?, ?, ?, ?)',
        r.lastInsertRowid, 0, progress, '初始化演示数据', t - 6 * day);
      if (progress > 0 && progress < 100) {
        run('INSERT INTO progress_logs(task_id, from_progress, to_progress, note, created_at) VALUES(?, ?, ?, ?, ?)',
          r.lastInsertRowid, Math.max(0, progress - 20), progress, '阶段进展', t - day);
      }
    }
    const d0 = new Date();
    const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    run(`INSERT INTO daily_todos(task_id, title, date, done, sort_order, priority, tag, note, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, null, '整理评审遗漏清单', today, 0, 0, 'high', '需求评审', '对照评审记录逐项确认遗漏点', t, t);
    run(`INSERT INTO daily_todos(task_id, title, date, done, sort_order, priority, tag, note, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, null, '复核设备监控 PRD', today, 1, 1, 'medium', 'PRD', '重点看告警与设备状态流转', t, t);
    run(`INSERT INTO daily_todos(task_id, title, date, done, sort_order, priority, tag, note, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, null, '推送测试日报', today, 0, 2, 'low', '日报', '', t, t);
    setSetting('stall_days', '3');
    setSetting('favorite_tools', 'json-format,base64,http-tester,jwt-parser');
    setSetting('seeded', '1');
  });
}
seed();
