// 将 PLAN.md 的 Markdown 标题结构转换为可编辑的 XMind 文件（XMind 2020+ 格式）
// 用法: node scripts/md-to-xmind.mjs [输入.md] [输出.xmind]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const scriptDir = import.meta.dirname;
const projectRoot = path.resolve(scriptDir, '..');
const input = path.resolve(projectRoot, process.argv[2] ?? 'PLAN.md');
const output = path.resolve(projectRoot, process.argv[3] ?? 'PLAN.xmind');

const md = fs.readFileSync(input, 'utf8');
const lines = md.split(/\r?\n/);

const rootNode = { title: '', children: [] };
const root = { level: 0, node: rootNode };
const stack = [root];
let inCodeBlock = false;

const clean = (text) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

for (const line of lines) {
  if (/^\s*```/.test(line)) {
    inCodeBlock = !inCodeBlock;
    continue;
  }
  if (inCodeBlock) continue;

  const match = /^(#{1,4})\s+(.+)$/.exec(line);
  if (!match) continue;

  const level = match[1].length;
  const title = clean(match[2]);
  if (!title) continue;

  if (level === 1) {
    rootNode.title = title;
    continue;
  }

  while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
  const parent = stack[stack.length - 1].node;
  const node = { title, children: [] };
  parent.children.push(node);
  stack.push({ level, node });
}

const toTopic = (node) => ({
  id: crypto.randomUUID(),
  class: 'topic',
  title: node.title,
  ...(node.children.length
    ? { children: { attached: node.children.map(toTopic) } }
    : {}),
});

const sheetId = crypto.randomUUID();
const content = [
  {
    id: sheetId,
    class: 'sheet',
    title: '项目规划',
    rootTopic: {
      id: crypto.randomUUID(),
      class: 'topic',
      title: rootNode.title || '项目规划',
      structureClass: 'org.xmind.ui.map.unbalanced',
      children: { attached: rootNode.children.map(toTopic) },
    },
  },
];

const metadata = {
  creator: { name: 'CodeBuddy', version: '1.0' },
  dataStructureVersion: '2',
  layoutEngineVersion: '3',
  activeSheetId: sheetId,
};

const manifest = {
  'file-entries': {
    'content.json': {},
    'metadata.json': {},
    'manifest.json': {},
  },
};

const tmpDir = fs.mkdtempSync(path.join(process.env.TEMP ?? '/tmp', 'xmind-'));
fs.writeFileSync(path.join(tmpDir, 'content.json'), JSON.stringify(content), 'utf8');
fs.writeFileSync(path.join(tmpDir, 'metadata.json'), JSON.stringify(metadata), 'utf8');
fs.writeFileSync(path.join(tmpDir, 'manifest.json'), JSON.stringify(manifest), 'utf8');

const zipPath = path.join(tmpDir, 'map.zip');
execFileSync(
  'powershell',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `Compress-Archive -Path '${path.join(tmpDir, '*').replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
  ],
  { stdio: 'inherit' },
);

fs.copyFileSync(zipPath, output);
fs.rmSync(tmpDir, { recursive: true, force: true });

const topicCount = content[0].rootTopic.children.attached.reduce(
  (sum, topic) => sum + 1 + (topic.children?.attached?.length ?? 0),
  0,
);
console.log(`已生成 ${path.relative(projectRoot, output)}（顶层分支 ${content[0].rootTopic.children.attached.length} 个，合计 ${topicCount} 个主题）`);
console.log('用 XMind 打开后可直接编辑；如需重新生成，修改 PLAN.md 后重跑本脚本。');
