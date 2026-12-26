/**
 * REST 路由表：统一响应 { success, data?, error? }。
 * 提醒由服务端在任务/统计读取时按规则生成，前端只展示，无常驻定时器。
 */
import {
  all, one, run, transaction, now, getSetting, setSetting,
  folderDepth, MAX_FOLDER_DEPTH, BACKUP_TABLES,
} from './db.mjs';
import { proxyRequest } from './http-proxy.mjs';

const DAY = 86400000;
const STATUSES = ['todo', 'doing', 'blocked', 'done'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
// 与前端 src/types.ts 的 DOC_FORMATS 保持一致；未知值一律回退，避免写入脏格式
const DOC_MODES = new Set(['plaintext', 'richtext', 'markdown', 'json', 'csv', 'xml', 'yaml', 'html', 'sql', 'mindmap']);
const normalizeDocMode = (v, fallback = 'markdown') => (DOC_MODES.has(v) ? v : fallback);

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  throw err;
}
const toInt = (v, fallback = null) => (v === undefined || v === null || v === '' ? fallback : Number(v));
const clamp = (v, min, max) => Math.min(Math.max(Number(v) || 0, min), max);
const todayKey = (ts = Date.now()) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayStart = (ts = Date.now()) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * 进度由待办节点派生：完成比例 → 进度，首个节点完成自动「进行中」，
 * 全部完成转「已完成」，取消勾选则回退。每次变动写一条进度日志。
 */
function recalcTaskProgress(taskId, note = '') {
  const task = one('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!task) return null;
  const rows = all('SELECT done FROM checklists WHERE task_id = ?', taskId);
  if (!rows.length) return task;
  const done = rows.filter((r) => r.done).length;
  const progress = Math.round((done / rows.length) * 100);
  let status = task.status;
  if (progress >= 100) status = 'done';
  else if (progress > 0 && status !== 'blocked') status = 'doing';
  else if (progress === 0 && status === 'done') status = 'doing';
  const changed = progress !== task.progress || status !== task.status;
  run('UPDATE tasks SET progress = ?, status = ?, updated_at = ?, last_progress_at = ? WHERE id = ?',
    progress, status, changed ? now() : task.updatedAt, progress !== task.progress ? now() : task.lastProgressAt, taskId);
  if (progress !== task.progress) {
    run('INSERT INTO progress_logs(task_id, from_progress, to_progress, note, created_at) VALUES(?, ?, ?, ?, ?)',
      taskId, task.progress, progress, note || `待办节点 ${done}/${rows.length}`, now());
  }
  if (status === 'done') run('DELETE FROM reminders WHERE task_id = ?', taskId);
  return one('SELECT * FROM tasks WHERE id = ?', taskId);
}

/** 节点的日期同步成每日待办，双向勾选靠 checklists.todo_id 关联。 */
function syncTodoForChecklist(check) {
  const date = check.dueDate || '';
  const title = check.title || '待办节点';
  if (!date) {
    if (check.todoId) {
      run('DELETE FROM daily_todos WHERE id = ?', check.todoId);
      run('UPDATE checklists SET todo_id = NULL WHERE id = ?', check.id);
    }
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const existing = check.todoId ? one('SELECT * FROM daily_todos WHERE id = ?', check.todoId) : null;
  if (existing) {
    run(`UPDATE daily_todos SET title = ?, date = ?, done = ?, task_id = ?, done_at = ?, updated_at = ? WHERE id = ?`,
      title, date, check.done ? 1 : 0, check.taskId, check.done ? now() : null, now(), existing.id);
    return existing.id;
  }
  const max = one('SELECT COALESCE(MAX(sort_order), 0) AS m FROM daily_todos WHERE date = ?', date).m;
  const r = run(`INSERT INTO daily_todos(task_id, title, date, done, sort_order, priority, tag, note, done_at, created_at, updated_at)
    VALUES(?, ?, ?, ?, ?, 'medium', '', '', ?, ?, ?)`,
  check.taskId, title, date, check.done ? 1 : 0, max + 1, check.done ? now() : null, now(), now());
  run('UPDATE checklists SET todo_id = ? WHERE id = ?', r.lastInsertRowid, check.id);
  return r.lastInsertRowid;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 12 * 1024 * 1024) {
        reject(new Error('请求体超过 12MB 限制'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** 计算以 id 为根的子树最大深度（含根）。 */
function subtreeDepth(id) {
  const children = all('SELECT id FROM folders WHERE parent_id = ?', id);
  return 1 + Math.max(0, ...children.map((c) => subtreeDepth(c.id)));
}
function isDescendant(candidateId, ancestorId) {
  let cursor = candidateId;
  const seen = new Set();
  while (cursor != null) {
    if (cursor === ancestorId) return true;
    if (seen.has(cursor)) return false;
    seen.add(cursor);
    const f = one('SELECT parent_id FROM folders WHERE id = ?', cursor);
    cursor = f ? f.parentId : null;
  }
  return false;
}

/** 逾期 / 临期 / 停滞提醒，同一任务同一类型每天最多一条。 */
function generateReminders() {
  const start = dayStart();
  const stallDays = Math.max(1, Number(getSetting('stall_days', '3')) || 3);
  const existing = new Set(
    all('SELECT task_id, type FROM reminders WHERE created_at >= ?', start).map((r) => `${r.taskId}:${r.type}`)
  );
  const push = (taskId, type, message) => {
    const key = `${taskId}:${type}`;
    if (existing.has(key)) return;
    run('INSERT INTO reminders(task_id, type, message, read, created_at) VALUES(?, ?, ?, 0, ?)', taskId, type, message, now());
    existing.add(key);
  };
  for (const t of all('SELECT id, title, due_at, last_progress_at, updated_at FROM tasks WHERE status != ?', 'done')) {
    if (t.dueAt && t.dueAt < Date.now()) {
      push(t.id, 'overdue', `任务「${t.title}」已逾期，请尽快处理`);
    } else if (t.dueAt && t.dueAt - Date.now() <= DAY) {
      push(t.id, 'due', `任务「${t.title}」将在 24 小时内到期`);
    }
    const last = t.lastProgressAt || t.updatedAt || start;
    if (Date.now() - last >= stallDays * DAY) {
      push(t.id, 'stalled', `任务「${t.title}」已 ${stallDays} 天无进展`);
    }
  }
  run('DELETE FROM reminders WHERE task_id IN (SELECT id FROM tasks WHERE status = ?)', 'done');
  const pending = one('SELECT COUNT(*) AS c FROM daily_todos WHERE date = ? AND done = 0', todayKey());
  if (pending && pending.c > 0) push(null, 'daily', `今日还有 ${pending.c} 项待办未完成`);
}

function overview() {
  generateReminders();
  const t = Date.now();
  const stallDays = Math.max(1, Number(getSetting('stall_days', '3')) || 3);
  const total = one('SELECT COUNT(*) AS c FROM tasks').c;
  const done = one("SELECT COUNT(*) AS c FROM tasks WHERE status = 'done'").c;
  const overdue = one('SELECT COUNT(*) AS c FROM tasks WHERE status != ? AND due_at IS NOT NULL AND due_at < ?', 'done', t).c;
  const statusDistribution = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of all('SELECT status, COUNT(*) AS c FROM tasks GROUP BY status')) statusDistribution[r.status] = r.c;
  const stalledTasks = all(
    'SELECT id, title, status, progress, last_progress_at, updated_at FROM tasks WHERE status != ? AND COALESCE(last_progress_at, updated_at) <= ?',
    'done', t - stallDays * DAY
  );
  const trend = [];
  let carry = 0;
  for (let i = 6; i >= 0; i -= 1) {
    const from = dayStart(t - i * DAY);
    const to = from + DAY;
    const r = one('SELECT AVG(to_progress) AS avg, COUNT(*) AS c FROM progress_logs WHERE created_at >= ? AND created_at < ?', from, to);
    if (r && r.c > 0 && r.avg != null) carry = Math.round(r.avg);
    trend.push({ date: todayKey(from), progress: carry, logs: r ? r.c : 0 });
  }
  const today = todayKey();
  const todoRow = one('SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END), 0) AS done FROM daily_todos WHERE date = ?', today);
  let streakDays = 0;
  for (let i = 0; i < 60; i += 1) {
    const key = todayKey(t - i * DAY);
    const r = one('SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END), 0) AS done FROM daily_todos WHERE date = ?', key);
    if (!r || r.total === 0) break;
    if (r.done < r.total) {
      if (i === 0) continue; // 今天尚未完成不打断连续记录
      break;
    }
    streakDays += 1;
  }
  const todoHistory = [];
  for (let i = 6; i >= 0; i -= 1) {
    const key = todayKey(t - i * DAY);
    const r = one('SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END), 0) AS done FROM daily_todos WHERE date = ?', key);
    todoHistory.push({ date: key, total: r.total, done: r.done });
  }
  return {
    totalTasks: total,
    doneTasks: done,
    completionRate: total ? Math.round((done / total) * 100) : 0,
    overdueCount: overdue,
    statusDistribution,
    stalledCount: stalledTasks.length,
    stalledTasks,
    stalledDaysThreshold: stallDays,
    todayTodos: { total: todoRow.total, done: todoRow.done },
    todoHistory,
    streakDays,
    trend,
    recentLogs: all('SELECT l.*, t.title AS task_title FROM progress_logs l LEFT JOIN tasks t ON t.id = l.task_id ORDER BY l.created_at DESC LIMIT 8'),
    projectCount: one('SELECT COUNT(*) AS c FROM projects').c,
    documentCount: one('SELECT COUNT(*) AS c FROM documents').c,
    unreadReminders: one('SELECT COUNT(*) AS c FROM reminders WHERE read = 0').c,
  };
}

const BACKUP_COLUMNS = {
  folders: ['id', 'name', 'parent_id', 'created_at', 'updated_at'],
  documents: ['id', 'title', 'content', 'mode', 'folder_id', 'created_at', 'updated_at'],
  projects: ['id', 'name', 'color', 'status', 'created_at', 'updated_at'],
  tasks: ['id', 'project_id', 'title', 'description', 'status', 'priority', 'progress', 'starts_at', 'due_at', 'tag', 'document_id', 'created_at', 'updated_at', 'last_progress_at'],
  checklists: ['id', 'task_id', 'title', 'done', 'sort_order', 'due_date', 'todo_id'],
  daily_todos: ['id', 'task_id', 'title', 'date', 'done', 'sort_order', 'priority', 'tag', 'note', 'done_at', 'created_at', 'updated_at'],
  progress_logs: ['id', 'task_id', 'from_progress', 'to_progress', 'note', 'created_at'],
  reminders: ['id', 'task_id', 'type', 'message', 'read', 'created_at'],
  app_settings: ['key', 'value'],
  api_client_state: ['id', 'payload', 'updated_at'],
  mindmaps: ['id', 'title', 'content', 'created_at', 'updated_at'],
};
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

async function dispatch(req, url, body) {
  const method = req.method;
  const p = url.pathname.slice(5).split('/').filter(Boolean); // 去掉 '/api/'
  const q = url.searchParams;

  if (p[0] === 'health' && method === 'GET') {
    return {
      status: 'ok',
      time: new Date().toISOString(),
      runtime: 'node:http + node:sqlite',
      protocol: req.socket.encrypted ? `https/${req.socket.getProtocol?.() || 'TLS'}` : 'http',
      memoryRssMB: Number((process.memoryUsage().rss / 1048576).toFixed(1)),
      uptimeSec: Number(process.uptime().toFixed(1)),
    };
  }

  // ── 文件夹 ──────────────────────────────────────────────
  if (p[0] === 'folders') {
    if (p.length === 1 && method === 'GET') return all('SELECT * FROM folders ORDER BY id');
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const name = String(b.name || '').trim();
      if (!name) fail('文件夹名称不能为空');
      const parentId = toInt(b.parentId);
      if (folderDepth(parentId) + 1 > MAX_FOLDER_DEPTH) fail(`文件夹最多 ${MAX_FOLDER_DEPTH} 层`);
      return { id: run('INSERT INTO folders(name, parent_id, created_at, updated_at) VALUES(?, ?, ?, ?)', name, parentId, now(), now()).lastInsertRowid };
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      const f = one('SELECT * FROM folders WHERE id = ?', id);
      if (!f) fail('文件夹不存在', 404);
      if (method === 'PUT') {
        const b = await body();
        const name = b.name === undefined ? f.name : String(b.name).trim();
        if (!name) fail('文件夹名称不能为空');
        let parentId = f.parentId;
        if (b.parentId !== undefined) {
          parentId = toInt(b.parentId);
          if (parentId === id || isDescendant(parentId, id)) fail('不能将文件夹移动到自身或其子目录下');
          if (folderDepth(parentId) + subtreeDepth(id) > MAX_FOLDER_DEPTH) fail(`移动后将超过 ${MAX_FOLDER_DEPTH} 层限制`);
        }
        run('UPDATE folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?', name, parentId, now(), id);
        return one('SELECT * FROM folders WHERE id = ?', id);
      }
      if (method === 'DELETE') {
        transaction(() => {
          run('UPDATE folders SET parent_id = ?, updated_at = ? WHERE parent_id = ?', f.parentId, now(), id);
          run('UPDATE documents SET folder_id = ?, updated_at = ? WHERE folder_id = ?', f.parentId, now(), id);
          run('DELETE FROM folders WHERE id = ?', id);
        });
        return { deleted: id };
      }
    }
  }

  // ── 文档 ────────────────────────────────────────────────
  if (p[0] === 'documents') {
    if (p.length === 1 && method === 'GET') {
      const keyword = (q.get('q') || '').trim();
      const folderId = q.get('folderId');
      if (keyword) {
        return all('SELECT * FROM documents WHERE title LIKE ? OR content LIKE ? ORDER BY updated_at DESC', `%${keyword}%`, `%${keyword}%`);
      }
      if (folderId != null && folderId !== '') {
        return all('SELECT * FROM documents WHERE folder_id = ? ORDER BY updated_at DESC', Number(folderId));
      }
      return all('SELECT * FROM documents ORDER BY updated_at DESC');
    }
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const mode = normalizeDocMode(b.mode);
      const r = run('INSERT INTO documents(title, content, mode, folder_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
        String(b.title || '未命名文档').trim() || '未命名文档', String(b.content || ''), mode, toInt(b.folderId), now(), now());
      return one('SELECT * FROM documents WHERE id = ?', r.lastInsertRowid);
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      const doc = one('SELECT * FROM documents WHERE id = ?', id);
      if (!doc) fail('文档不存在', 404);
      if (method === 'GET') return doc;
      if (method === 'PUT') {
        const b = await body();
        run(`UPDATE documents SET title = ?, content = ?, mode = ?, folder_id = ?, updated_at = ? WHERE id = ?`,
          b.title === undefined ? doc.title : String(b.title),
          b.content === undefined ? doc.content : String(b.content),
          b.mode === undefined ? doc.mode : normalizeDocMode(b.mode, doc.mode),
          b.folderId === undefined ? doc.folderId : toInt(b.folderId),
          now(), id);
        return one('SELECT * FROM documents WHERE id = ?', id);
      }
      if (method === 'DELETE') {
        run('DELETE FROM documents WHERE id = ?', id);
        return { deleted: id };
      }
    }
  }

  // ── 项目 ────────────────────────────────────────────────
  if (p[0] === 'projects') {
    if (p.length === 1 && method === 'GET') {
      return all(`SELECT p.*, COUNT(t.id) AS task_count,
        COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0) AS done_count
        FROM projects p LEFT JOIN tasks t ON t.project_id = p.id GROUP BY p.id ORDER BY p.id`);
    }
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const name = String(b.name || '').trim();
      if (!name) fail('项目名称不能为空');
      const r = run('INSERT INTO projects(name, color, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?)',
        name, String(b.color || '#0D9488'), 'active', now(), now());
      return one('SELECT * FROM projects WHERE id = ?', r.lastInsertRowid);
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      if (method === 'PUT') {
        const b = await body();
        run('UPDATE projects SET name = COALESCE(?, name), color = COALESCE(?, color), status = COALESCE(?, status), updated_at = ? WHERE id = ?',
          b.name === undefined ? null : String(b.name), b.color === undefined ? null : String(b.color),
          b.status === undefined ? null : String(b.status), now(), id);
        return one('SELECT * FROM projects WHERE id = ?', id);
      }
      if (method === 'DELETE') {
        run('DELETE FROM projects WHERE id = ?', id);
        return { deleted: id };
      }
    }
  }

  // ── 任务 ────────────────────────────────────────────────
  const taskSelect = `SELECT t.*, p.name AS project_name, d.title AS document_title
    FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN documents d ON d.id = t.document_id`;
  if (p[0] === 'tasks') {
    if (p.length === 1 && method === 'GET') {
      generateReminders();
      const where = [];
      const args = [];
      if (q.get('status')) { where.push('t.status = ?'); args.push(q.get('status')); }
      if (q.get('projectId')) { where.push('t.project_id = ?'); args.push(Number(q.get('projectId'))); }
      if (q.get('priority')) { where.push('t.priority = ?'); args.push(q.get('priority')); }
      if (q.get('overdue') === '1') { where.push("t.status != 'done' AND t.due_at IS NOT NULL AND t.due_at < ?"); args.push(Date.now()); }
      if (q.get('q')) { where.push('(t.title LIKE ? OR t.description LIKE ? OR t.tag LIKE ?)'); const k = `%${q.get('q')}%`; args.push(k, k, k); }
      const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      return all(`${taskSelect}${clause} ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.updated_at DESC`, ...args);
    }
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const title = String(b.title || '').trim();
      if (!title) fail('任务标题不能为空');
      const status = STATUSES.includes(b.status) ? b.status : 'todo';
      const priority = PRIORITIES.includes(b.priority) ? b.priority : 'medium';
      const progress = status === 'done' ? 100 : clamp(b.progress ?? 0, 0, 100);
      const r = run(`INSERT INTO tasks(project_id, title, description, status, priority, progress, starts_at, due_at, tag, document_id,
        created_at, updated_at, last_progress_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      toInt(b.projectId), title, String(b.description || ''), status, priority, progress,
      toInt(b.startsAt), toInt(b.dueAt), String(b.tag || ''), toInt(b.documentId), now(), now(), now());
      run('INSERT INTO progress_logs(task_id, from_progress, to_progress, note, created_at) VALUES(?, ?, ?, ?, ?)',
        r.lastInsertRowid, 0, progress, '创建任务', now());
      return one(`${taskSelect} WHERE t.id = ?`, r.lastInsertRowid);
    }
    if (p.length === 3 && p[2] === 'checklists') {
      const taskId = Number(p[1]);
      if (method === 'GET') return all('SELECT * FROM checklists WHERE task_id = ? ORDER BY sort_order, id', taskId);
      if (method === 'POST') {
        const b = await body();
        const title = String(b.title || '').trim();
        if (!title) fail('检查项不能为空');
        const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.dueDate || '')) ? String(b.dueDate) : null;
        const max = one('SELECT COALESCE(MAX(sort_order), 0) AS m FROM checklists WHERE task_id = ?', taskId).m;
        const r = run('INSERT INTO checklists(task_id, title, done, sort_order, due_date) VALUES(?, ?, 0, ?, ?)',
          taskId, title, max + 1, dueDate);
        const created = one('SELECT * FROM checklists WHERE id = ?', r.lastInsertRowid);
        syncTodoForChecklist(created);
        recalcTaskProgress(taskId, `新增待办节点「${title}」`);
        return one('SELECT * FROM checklists WHERE id = ?', r.lastInsertRowid);
      }
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      const task = one('SELECT * FROM tasks WHERE id = ?', id);
      if (!task) fail('任务不存在', 404);
      if (method === 'GET') return one(`${taskSelect} WHERE t.id = ?`, id);
      if (method === 'PUT') {
        const b = await body();
        if (b.status !== undefined && !STATUSES.includes(b.status)) fail('非法状态');
        if (b.priority !== undefined && !PRIORITIES.includes(b.priority)) fail('非法优先级');
        let progress = b.progress === undefined ? task.progress : clamp(b.progress, 0, 100);
        const status = b.status ?? task.status;
        if (status === 'done') progress = 100;
        run(`UPDATE tasks SET project_id = ?, title = ?, description = ?, status = ?, priority = ?, progress = ?,
          starts_at = ?, due_at = ?, tag = ?, document_id = ?, updated_at = ?, last_progress_at = ? WHERE id = ?`,
        b.projectId === undefined ? task.projectId : toInt(b.projectId),
        b.title === undefined ? task.title : String(b.title),
        b.description === undefined ? task.description : String(b.description),
        status, b.priority ?? task.priority, progress,
        b.startsAt === undefined ? task.startsAt : toInt(b.startsAt),
        b.dueAt === undefined ? task.dueAt : toInt(b.dueAt),
        b.tag === undefined ? task.tag : String(b.tag),
        b.documentId === undefined ? task.documentId : toInt(b.documentId),
        now(), b.progress !== undefined || b.status === 'done' ? now() : task.lastProgressAt, id);
        if (progress !== task.progress) {
          run('INSERT INTO progress_logs(task_id, from_progress, to_progress, note, created_at) VALUES(?, ?, ?, ?, ?)',
            id, task.progress, progress, String(b.note || ''), now());
        }
        if (status === 'done') run('DELETE FROM reminders WHERE task_id = ?', id);
        // 有待办节点的任务，进度只认节点完成比例，手工值不生效
        if (one('SELECT COUNT(*) AS c FROM checklists WHERE task_id = ?', id).c > 0) recalcTaskProgress(id, String(b.note || ''));
        return one(`${taskSelect} WHERE t.id = ?`, id);
      }
      if (method === 'DELETE') {
        // 与前端二次确认文案一致：连带清掉检查项、进度日志、提醒和由节点生成的每日待办
        run('DELETE FROM daily_todos WHERE task_id = ?', id);
        run('DELETE FROM checklists WHERE task_id = ?', id);
        run('DELETE FROM progress_logs WHERE task_id = ?', id);
        run('DELETE FROM reminders WHERE task_id = ?', id);
        run('DELETE FROM tasks WHERE id = ?', id);
        return { deleted: id };
      }
    }
  }

  // ── 检查项 ──────────────────────────────────────────────
  if (p[0] === 'checklists' && p.length === 2) {
    const id = Number(p[1]);
    if (method === 'PUT') {
      const b = await body();
      const c = one('SELECT * FROM checklists WHERE id = ?', id);
      if (!c) fail('检查项不存在', 404);
      const nextDue = b.dueDate === undefined
        ? c.dueDate
        : (/^\d{4}-\d{2}-\d{2}$/.test(String(b.dueDate || '')) ? String(b.dueDate) : null);
      run('UPDATE checklists SET title = ?, done = ?, sort_order = ?, due_date = ? WHERE id = ?',
        b.title === undefined ? c.title : String(b.title),
        b.done === undefined ? c.done : (b.done ? 1 : 0),
        b.sortOrder === undefined ? c.sortOrder : Number(b.sortOrder),
        nextDue, id);
      const updated = one('SELECT * FROM checklists WHERE id = ?', id);
      syncTodoForChecklist(updated);
      recalcTaskProgress(updated.taskId, b.done === undefined ? '编辑待办节点' : `${b.done ? '完成' : '取消'}节点「${updated.title}」`);
      return one('SELECT * FROM checklists WHERE id = ?', id);
    }
    if (method === 'DELETE') {
      const c = one('SELECT * FROM checklists WHERE id = ?', id);
      if (c?.todoId) run('DELETE FROM daily_todos WHERE id = ?', c.todoId);
      run('DELETE FROM checklists WHERE id = ?', id);
      if (c) recalcTaskProgress(c.taskId, `删除待办节点「${c.title}」`);
      return { deleted: id };
    }
  }

  // ── 每日待办 ────────────────────────────────────────────
  if (p[0] === 'todos') {
    if (p.length === 1 && method === 'GET') {
      const from = q.get('from');
      const to = q.get('to');
      if (from || to) {
        if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) fail('日期范围格式应为 YYYY-MM-DD');
        return all(`SELECT t.*, k.title AS task_title FROM daily_todos t LEFT JOIN tasks k ON k.id = t.task_id
          WHERE t.date >= ? AND t.date <= ? ORDER BY t.date, t.sort_order, t.id`, from, to);
      }
      const date = q.get('date') || todayKey();
      return all('SELECT t.*, k.title AS task_title FROM daily_todos t LEFT JOIN tasks k ON k.id = t.task_id WHERE t.date = ? ORDER BY t.sort_order, t.id', date);
    }
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const title = String(b.title || '').trim();
      if (!title) fail('待办内容不能为空');
      const date = String(b.date || todayKey());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('日期格式应为 YYYY-MM-DD');
      const priority = PRIORITIES.includes(String(b.priority)) ? String(b.priority) : 'medium';
      const tag = String(b.tag || '').trim().slice(0, 30);
      const note = String(b.note || '').trim().slice(0, 500);
      const taskId = toInt(b.taskId);
      if (taskId && !one('SELECT id FROM tasks WHERE id = ?', taskId)) fail('关联任务不存在');
      const ts = now();
      const done = b.done ? 1 : 0;
      const max = one('SELECT COALESCE(MAX(sort_order), 0) AS m FROM daily_todos WHERE date = ?', date).m;
      const r = run(`INSERT INTO daily_todos(task_id, title, date, done, sort_order, priority, tag, note, done_at, created_at, updated_at)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      taskId, title, date, done, max + 1, priority, tag, note, done ? ts : null, ts, ts);
      return one('SELECT * FROM daily_todos WHERE id = ?', r.lastInsertRowid);
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      if (method === 'PUT') {
        const b = await body();
        const c = one('SELECT * FROM daily_todos WHERE id = ?', id);
        if (!c) fail('待办不存在', 404);
        const title = b.title === undefined ? c.title : String(b.title).trim();
        if (!title) fail('待办内容不能为空');
        const done = b.done === undefined ? c.done : (b.done ? 1 : 0);
        const ts = now();
        const doneAt = b.done === undefined ? c.doneAt : (done ? (c.doneAt || ts) : null);
        const date = b.date === undefined ? c.date : String(b.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('日期格式应为 YYYY-MM-DD');
        const priority = b.priority === undefined ? c.priority : (PRIORITIES.includes(String(b.priority)) ? String(b.priority) : c.priority);
        const tag = b.tag === undefined ? c.tag : String(b.tag).trim().slice(0, 30);
        const note = b.note === undefined ? c.note : String(b.note).trim().slice(0, 500);
        const taskId = b.taskId === undefined ? c.taskId : toInt(b.taskId);
        if (taskId && !one('SELECT id FROM tasks WHERE id = ?', taskId)) fail('关联任务不存在');
        run(`UPDATE daily_todos SET title = ?, done = ?, date = ?, sort_order = ?, priority = ?, tag = ?, note = ?, task_id = ?, done_at = ?, updated_at = ? WHERE id = ?`,
          title, done, date, b.sortOrder === undefined ? c.sortOrder : Number(b.sortOrder), priority, tag, note, taskId, doneAt, ts, id);
        // 首页勾选每日待办 → 回写对应待办节点，任务进度同步重算（双向勾选）
        if (b.done !== undefined && done !== c.done) {
          const linked = one('SELECT * FROM checklists WHERE todo_id = ?', id);
          if (linked) {
            run('UPDATE checklists SET done = ? WHERE id = ?', done, linked.id);
            recalcTaskProgress(linked.taskId, `${done ? '完成' : '取消'}节点「${linked.title}」（来自每日待办）`);
          }
        }
        return one('SELECT * FROM daily_todos WHERE id = ?', id);
      }
      if (method === 'DELETE') {
        run('UPDATE checklists SET todo_id = NULL WHERE todo_id = ?', id);
        run('DELETE FROM daily_todos WHERE id = ?', id);
        return { deleted: id };
      }
    }
  }

  // ── 提醒中心 ────────────────────────────────────────────
  if (p[0] === 'reminders') {
    if (p.length === 1 && method === 'GET') {
      generateReminders();
      return all(`SELECT r.*, t.title AS task_title FROM reminders r LEFT JOIN tasks t ON t.id = r.task_id
        ${q.get('unread') === '1' ? 'WHERE r.read = 0' : ''} ORDER BY r.created_at DESC, r.id DESC LIMIT 100`);
    }
    if (p.length === 2 && method === 'PUT') {
      const b = await body();
      run('UPDATE reminders SET read = ? WHERE id = ?', b.read === false ? 0 : 1, Number(p[1]));
      return one('SELECT * FROM reminders WHERE id = ?', Number(p[1]));
    }
    if (p.length === 2 && p[1] === 'read-all' && method === 'POST') {
      run('UPDATE reminders SET read = 1 WHERE read = 0');
      return { ok: true };
    }
  }

  if (p[0] === 'progress-logs' && method === 'GET') {
    const taskId = q.get('taskId');
    return taskId
      ? all('SELECT * FROM progress_logs WHERE task_id = ? ORDER BY created_at DESC LIMIT 50', Number(taskId))
      : all('SELECT * FROM progress_logs ORDER BY created_at DESC LIMIT 50');
  }

  if (p[0] === 'stats' && p[1] === 'overview' && method === 'GET') return overview();

  // ── 全局搜索 ────────────────────────────────────────────
  if (p[0] === 'search' && method === 'GET') {
    const keyword = (q.get('q') || '').trim();
    if (!keyword) return { documents: [], tasks: [], projects: [] };
    const like = `%${keyword}%`;
    return {
      documents: all('SELECT id, title, mode, folder_id, updated_at FROM documents WHERE title LIKE ? OR content LIKE ? ORDER BY updated_at DESC LIMIT 20', like, like),
      tasks: all('SELECT id, title, status, priority, progress, due_at FROM tasks WHERE title LIKE ? OR description LIKE ? OR tag LIKE ? ORDER BY updated_at DESC LIMIT 20', like, like, like),
      projects: all('SELECT id, name, color FROM projects WHERE name LIKE ? LIMIT 10', like),
    };
  }

  // ── 设置 ────────────────────────────────────────────────
  if (p[0] === 'settings') {
    if (method === 'GET') {
      return {
        stallDays: Number(getSetting('stall_days', '3')),
        favoriteTools: getSetting('favorite_tools', ''),
      };
    }
    if (method === 'PUT') {
      const b = await body();
      if (b.stallDays !== undefined) setSetting('stall_days', clamp(b.stallDays, 1, 30));
      if (b.favoriteTools !== undefined) setSetting('favorite_tools', String(b.favoriteTools));
      return { stallDays: Number(getSetting('stall_days', '3')), favoriteTools: getSetting('favorite_tools', '') };
    }
  }

  // ── API 调试客户端状态 ──────────────────────────────────
  if (p[0] === 'api-client' && p.length === 1) {
    if (method === 'GET') {
      const row = one('SELECT payload FROM api_client_state WHERE id = 1');
      if (!row) return null;
      try { return JSON.parse(row.payload); }
      catch { return null; }
    }
    if (method === 'PUT') {
      const b = await body();
      if (!b || typeof b !== 'object' || Array.isArray(b)) fail('API 调试数据格式不正确');
      const payload = JSON.stringify(b);
      if (payload.length > 4 * 1024 * 1024) fail('API 调试数据超过 4 MB 上限');
      run(`INSERT INTO api_client_state(id, payload, updated_at) VALUES(1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`, payload, now());
      return { saved: true, bytes: payload.length };
    }
  }

  // ── 思维导图（KityMinder 数据，只存内容不解析） ─────────
  if (p[0] === 'mindmaps') {
    const tidyTitle = (v, fallback = '未命名脑图') => {
      const s = String(v ?? '').replace(/\s+/g, ' ').trim();
      return s ? s.slice(0, 120) : fallback;
    };
    // 新建时给一份只含根节点的合法 KityMinder JSON，编辑器可直接 importData
    const blank = (title) => JSON.stringify({
      data: { id: `wb-${Date.now()}`, created: Date.now(), text: title },
      children: [],
      template: 'default',
      theme: 'fresh-blue',
      version: '1.3.5',
    });

    if (p.length === 1 && method === 'GET') {
      return all('SELECT id, title, LENGTH(content) AS size, created_at, updated_at FROM mindmaps ORDER BY updated_at DESC, id DESC');
    }
    if (p.length === 1 && method === 'POST') {
      const b = await body();
      const title = tidyTitle(b.title);
      const t = now();
      const r = run('INSERT INTO mindmaps(title, content, created_at, updated_at) VALUES(?, ?, ?, ?)',
        title, blank(title), t, t);
      return one('SELECT * FROM mindmaps WHERE id = ?', r.lastInsertRowid);
    }
    if (p.length === 2) {
      const id = Number(p[1]);
      const row = one('SELECT * FROM mindmaps WHERE id = ?', id);
      if (!row) fail('脑图不存在或已被删除', 404);
      if (method === 'GET') return row;
      if (method === 'PUT') {
        const b = await body();
        const title = b.title === undefined ? row.title : tidyTitle(b.title, row.title);
        const content = b.content === undefined ? row.content : String(b.content);
        if (Buffer.byteLength(content, 'utf8') > 8 * 1024 * 1024) fail('脑图内容超过 8 MB 上限');
        if (content !== row.content) {
          try { JSON.parse(content); } catch { fail('脑图内容不是合法 JSON'); }
        }
        run('UPDATE mindmaps SET title = ?, content = ?, updated_at = ? WHERE id = ?', title, content, now(), id);
        return one('SELECT * FROM mindmaps WHERE id = ?', id);
      }
      if (method === 'DELETE') {
        run('DELETE FROM mindmaps WHERE id = ?', id);
        return { ok: true };
      }
    }
  }

  // ── 备份 / 恢复 ─────────────────────────────────────────
  if (p[0] === 'backup' && method === 'GET') {
    const tables = {};
    for (const table of BACKUP_TABLES) tables[table] = all(`SELECT * FROM ${table}`);
    return { version: 1, exportedAt: new Date().toISOString(), tables };
  }
  if (p[0] === 'restore' && method === 'POST') {
    const b = await body();
    if (!b || !b.tables || typeof b.tables !== 'object') fail('备份文件格式不正确');
    let restored = 0;
    transaction(() => {
      for (const table of [...BACKUP_TABLES].reverse()) run(`DELETE FROM ${table}`);
      for (const table of BACKUP_TABLES) {
        const cols = BACKUP_COLUMNS[table];
        const records = Array.isArray(b.tables[table]) ? b.tables[table] : [];
        const sql = `INSERT INTO ${table}(${cols.join(', ')}) VALUES(${cols.map(() => '?').join(', ')})`;
        for (const record of records) {
          run(sql, ...cols.map((c) => {
            const value = record[camel(c)];
            if (value !== undefined && value !== null) return value;
            if (table !== 'daily_todos') return null;
            if (c === 'priority') return 'medium';
            if (c === 'tag' || c === 'note') return '';
            return null;
          }));
          restored += 1;
        }
      }
    });
    return { restored, tables: BACKUP_TABLES.length };
  }

  // ── HTTP 请求测试（唯一服务端工具能力） ─────────────────
  if (p[0] === 'http-proxy' && method === 'POST') {
    return proxyRequest(await body());
  }

  fail(`未实现的接口：${method} ${url.pathname}`, 404);
}

export async function handleApi(req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  let parsed;
  const body = async () => {
    if (parsed === undefined) parsed = await readBody(req);
    return parsed;
  };
  try {
    const data = await dispatch(req, url, body);
    sendJson(res, 200, { success: true, data });
  } catch (err) {
    sendJson(res, err.status || 400, { success: false, error: err.message || '服务器内部错误' });
  }
  return true;
}
