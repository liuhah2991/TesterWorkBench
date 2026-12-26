/**
 * REST API 端到端冒烟测试（需先启动 npm run dev 或 npm start）。
 * 流程：导出原备份 → 创建/修改/删除各类实体 → 校验 → 恢复备份还原现场。
 * 运行：npm run test:api
 */
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:5000';
let passed = 0;

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, ...json };
}
function ok(result, label) {
  assert.equal(result.status, 200, `${label} → HTTP ${result.status}: ${result.error}`);
  assert.equal(result.success, true, `${label} → ${result.error}`);
  passed += 1;
  console.log(`  ✓ ${label}`);
  return result.data;
}
const check = (label, condition) => { assert.ok(condition, label); passed += 1; console.log(`  ✓ ${label}`); };

const health = ok(await call('GET', '/api/health'), 'GET /api/health');
check('运行时为 node:http + node:sqlite', health.runtime.includes('node:sqlite'));

const original = ok(await call('GET', '/api/backup'), 'GET /api/backup（保存现场）');
check('备份包含 10 张表', Object.keys(original.tables).length === 10);

// ── 文件夹 ────────────────────────────────────────────────
const folder = ok(await call('POST', '/api/folders', { name: '冒烟测试文件夹' }), 'POST /api/folders');
const child = ok(await call('POST', '/api/folders', { name: '子文件夹', parentId: folder.id }), 'POST /api/folders（子级）');
ok(await call('PUT', `/api/folders/${child.id}`, { name: '子文件夹-改名' }), 'PUT /api/folders/:id（重命名）');
ok(await call('PUT', `/api/folders/${child.id}`, { parentId: null }), 'PUT /api/folders/:id（移动到根）');
const folders = ok(await call('GET', '/api/folders'), 'GET /api/folders');
check('文件夹列表包含新建项', folders.some((f) => f.id === folder.id && f.name === '冒烟测试文件夹'));

// ── 文档 ──────────────────────────────────────────────────
const doc = ok(await call('POST', '/api/documents', { title: '冒烟文档', mode: 'markdown', folderId: folder.id, content: '# 标题' }), 'POST /api/documents');
ok(await call('PUT', `/api/documents/${doc.id}`, { content: '# 标题\n\n内容已更新', title: '冒烟文档-改' }), 'PUT /api/documents/:id（自动保存）');
const docDetail = ok(await call('GET', `/api/documents/${doc.id}`), 'GET /api/documents/:id');
check('文档内容与标题已持久化', docDetail.title === '冒烟文档-改' && docDetail.content.includes('内容已更新'));
const searched = ok(await call('GET', '/api/documents?q=内容已更新'), 'GET /api/documents?q=（全文搜索）');
check('文档搜索命中', searched.some((d) => d.id === doc.id));

// ── 9 种文档格式白名单 ───────────────────────────────────
const DOC_MODES = ['plaintext', 'richtext', 'markdown', 'json', 'csv', 'xml', 'yaml', 'html', 'sql'];
const formatDocs = [];
for (const mode of DOC_MODES) {
  formatDocs.push(ok(await call('POST', '/api/documents', { title: `格式-${mode}`, mode, content: '示例内容', folderId: folder.id }), `POST /api/documents（${mode}）`));
}
check('9 种文档格式均按原值持久化', formatDocs.every((d, i) => d.mode === DOC_MODES[i]));
const fallback = ok(await call('POST', '/api/documents', { title: '非法格式回退', mode: '__unknown__' }), 'POST /api/documents（非法格式）');
check('未知格式回退为 markdown', fallback.mode === 'markdown');
const switched = ok(await call('PUT', `/api/documents/${fallback.id}`, { mode: 'csv' }), 'PUT /api/documents/:id（切换格式）');
check('PUT 可切换到 CSV 格式', switched.mode === 'csv');

// ── 项目 / 任务 / 进度日志 ─────────────────────────────────
const project = ok(await call('POST', '/api/projects', { name: '冒烟项目', color: '#0D9488' }), 'POST /api/projects');
const taskStart = Date.now() - 5 * 86400000;
const task = ok(await call('POST', '/api/tasks', {
  projectId: project.id, title: '冒烟任务', description: '端到端验证', priority: 'high',
  progress: 20, documentId: doc.id, startsAt: taskStart, dueAt: Date.now() - 86400000, tag: '冒烟',
}), 'POST /api/tasks');
check('任务开始时间保存', task.startsAt === taskStart);
ok(await call('PUT', `/api/tasks/${task.id}`, { progress: 60, note: '推进到 60%' }), 'PUT /api/tasks/:id（进度变更）');
const taskDetail = ok(await call('GET', `/api/tasks/${task.id}`), 'GET /api/tasks/:id（起止时间）');
check('任务开始时间可读回', taskDetail.startsAt === taskStart);
const logs = ok(await call('GET', `/api/progress-logs?taskId=${task.id}`), 'GET /api/progress-logs（进度日志）');
check('进度变更写入日志', logs.some((l) => l.toProgress === 60 && l.note === '推进到 60%'));
const checklist = ok(await call('POST', `/api/tasks/${task.id}/checklists`, { title: '检查项 A' }), 'POST /api/tasks/:id/checklists');
ok(await call('PUT', `/api/checklists/${checklist.id}`, { done: 1 }), 'PUT /api/checklists/:id（勾选）');
const overdue = ok(await call('GET', '/api/tasks?overdue=1'), 'GET /api/tasks?overdue=1');
check('逾期过滤命中', overdue.some((t) => t.id === task.id));

// ── 待办 / 提醒 / 统计 / 设置 ─────────────────────────────
const today = new Date();
const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const todo = ok(await call('POST', '/api/todos', {
  title: '冒烟待办', date, taskId: task.id, priority: 'high', tag: '冒烟标签', note: '待办备注',
}), 'POST /api/todos');
check('每日待办保存优先级 / 标签 / 备注', todo.priority === 'high' && todo.tag === '冒烟标签' && todo.note === '待办备注');
ok(await call('PUT', `/api/todos/${todo.id}`, { done: 1 }), 'PUT /api/todos/:id（勾选）');
const todos = ok(await call('GET', `/api/todos?date=${date}`), 'GET /api/todos?date=');
check('每日待办按日期返回', todos.some((t) => t.id === todo.id && t.done === 1));
const todoRange = ok(await call('GET', `/api/todos?from=${date}&to=${date}`), 'GET /api/todos?from=&to=');
check('每日待办按日期区间返回', todoRange.some((t) => t.id === todo.id));
const edited = ok(await call('PUT', `/api/todos/${todo.id}`, { note: '更新后的备注', priority: 'urgent' }), 'PUT /api/todos/:id（编辑字段）');
check('每日待办可更新备注与优先级', edited.note === '更新后的备注' && edited.priority === 'urgent');
const stats = ok(await call('GET', '/api/stats/overview'), 'GET /api/stats/overview');
check('统计含状态分布与 7 日趋势', stats.trend.length === 7 && typeof stats.statusDistribution.done === 'number');
check('统计含待办历史', Array.isArray(stats.todoHistory) && stats.todoHistory.length === 7);
const reminders = ok(await call('GET', '/api/reminders'), 'GET /api/reminders');
check('逾期任务生成逾期提醒', reminders.some((r) => r.type === 'overdue' && r.taskId === task.id));
ok(await call('POST', '/api/reminders/read-all'), 'POST /api/reminders/read-all');
const settings = ok(await call('GET', '/api/settings'), 'GET /api/settings');
ok(await call('PUT', '/api/settings', { stallDays: 5, favoriteTools: 'json-format,base64' }), 'PUT /api/settings');
const settings2 = ok(await call('GET', '/api/settings'), 'GET /api/settings（验证写入）');
check('设置已持久化', settings2.stallDays === 5 && settings2.favoriteTools === 'json-format,base64');

// ── HTTP 代理 SSRF 防护 ───────────────────────────────────
const blocked = await call('POST', '/api/http-proxy', { url: 'http://127.0.0.1:5000/api/health', method: 'GET' });
check('环回地址被拦截', blocked.status === 400 && blocked.error.includes('禁止访问'));
const blockedPrivate = await call('POST', '/api/http-proxy', { url: 'http://192.168.1.1/', method: 'GET' });
check('内网地址被拦截', blockedPrivate.status === 400 && blockedPrivate.error.includes('禁止访问'));
const invalid = await call('POST', '/api/http-proxy', { url: 'file:///etc/passwd', method: 'GET' });
check('非 http/https 协议被拒绝', invalid.status === 400 && invalid.error.includes('仅允许'));

// ── 全局搜索 ─────────────────────────────────────────────
const global = ok(await call('GET', '/api/search?q=冒烟'), 'GET /api/search?q=');
check('全局搜索命中文档与任务', global.documents.some((d) => d.id === doc.id) && global.tasks.some((t) => t.id === task.id));

// ── API 调试客户端状态 ────────────────────────────────────
const apiClientState = {
  version: 1,
  collections: [{ id: 'smoke-collection', name: '冒烟集合', createdAt: 1 }],
  requests: [],
  variables: [{ id: 'smoke-var', key: 'baseUrl', value: 'https://example.com', enabled: true }],
  history: [],
};
ok(await call('PUT', '/api/api-client', apiClientState), 'PUT /api/api-client（保存客户端状态）');
const apiClientLoaded = ok(await call('GET', '/api/api-client'), 'GET /api/api-client（读取客户端状态）');
check('API 调试集合与变量已持久化',
  apiClientLoaded.collections?.[0]?.name === '冒烟集合' && apiClientLoaded.variables?.[0]?.key === 'baseUrl');

// ── 恢复现场 ─────────────────────────────────────────────
const restored = ok(await call('POST', '/api/restore', original), 'POST /api/restore（事务恢复）');
check('恢复写入记录数大于 0', restored.restored > 0);
const after = ok(await call('GET', '/api/backup'), 'GET /api/backup（恢复后校验）');
check('冒烟数据已清除', !after.tables.folders.some((f) => f.id === folder.id));
check('原始文档数量一致', after.tables.documents.length === original.tables.documents.length);
const settingsAfter = ok(await call('GET', '/api/settings'), 'GET /api/settings（恢复后）');
check('原始停滞阈值已还原', settingsAfter.stallDays === Number(original.tables.app_settings.find((s) => s.key === 'stall_days')?.value || 3));

console.log(`\nAPI 冒烟测试全部通过：${passed} 项`);
