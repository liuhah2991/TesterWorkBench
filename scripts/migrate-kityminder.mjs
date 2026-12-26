/**
 * 一次性迁移：把旧版 KityMinder 时代的 mindmaps 表记录，转成在线笔记里的脑图文档
 * （documents 表，mode='mindmap'，内容为 simple-mind-map 的 JSON）。
 *
 * 用法：node scripts/migrate-kityminder.mjs
 * 幂等：同标题的脑图文档已存在时跳过该条。
 */
import { all, one, run, now } from '../server/db.mjs';

const toSmapNode = (node) => {
  if (!node || typeof node !== 'object') return null;
  const text = String(node?.data?.text ?? '').trim() || '未命名节点';
  return { data: { text }, children: (node.children || []).map(toSmapNode).filter(Boolean) };
};

const convert = (raw, fallbackTitle) => {
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { /* 坏数据用空图 */ }
  const root = parsed ? toSmapNode(parsed) : null;
  return JSON.stringify({
    root: root || { data: { text: fallbackTitle || '中心主题' }, children: [] },
    layout: 'logicalStructure',
    theme: { template: 'default' },
    view: {},
  });
};

const rows = all('SELECT id, title, content, created_at, updated_at FROM mindmaps ORDER BY id');
if (!rows.length) {
  console.log('mindmaps 表为空，无需迁移。');
  process.exit(0);
}

let inserted = 0;
let skipped = 0;
for (const row of rows) {
  const exists = one("SELECT id FROM documents WHERE mode = 'mindmap' AND title = ?", row.title);
  if (exists) {
    skipped += 1;
    console.log(`跳过（已存在）：${row.title}`);
    continue;
  }
  const content = convert(row.content, row.title);
  const t = now();
  run(
    'INSERT INTO documents(title, content, mode, folder_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
    row.title, content, 'mindmap', null, row.createdAt ?? t, t,
  );
  inserted += 1;
  console.log(`已迁移：${row.title}（${content.length} 字节）`);
}
console.log(`完成：迁移 ${inserted} 张，跳过 ${skipped} 张。旧 mindmaps 表保留未删。`);
