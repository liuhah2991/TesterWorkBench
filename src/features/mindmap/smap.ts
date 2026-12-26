/**
 * 脑图数据（simple-mind-map 原生结构）与文档格式之间的转换。
 * 结构：{ root: { data: { text }, children: [] }, layout, theme, view }
 * 这里只做纯数据加工，不碰 DOM，方便在页面、笔记页复用。
 */

export interface SmapNode {
  data: { text: string; uid?: string; expandState?: string; [key: string]: unknown };
  children: SmapNode[];
}

export interface SmapData {
  root: SmapNode;
  layout: string;
  theme: { template: string; [key: string]: unknown };
  view: Record<string, unknown>;
}

export const LAYOUTS: { value: string; label: string }[] = [
  { value: 'logicalStructure', label: '逻辑结构图' },
  { value: 'logicalStructureLeft', label: '向左逻辑结构图' },
  { value: 'mindMap', label: '思维导图' },
  { value: 'organizationStructure', label: '组织结构图' },
  { value: 'catalogOrganization', label: '目录组织图' },
  { value: 'timeline', label: '时间轴' },
  { value: 'verticalTimeline', label: '竖向时间轴' },
  { value: 'fishbone', label: '鱼骨图' },
];

export function newNode(text: string): SmapNode {
  return { data: { text: String(text ?? '').slice(0, 200) }, children: [] };
}

export function blankData(title = '中心主题'): SmapData {
  return {
    root: newNode(title || '中心主题'),
    layout: 'logicalStructure',
    theme: { template: 'default' },
    view: {},
  };
}

/** 宽松校验：只要能拿到 root.text 就认为是可以渲染的脑图数据。 */
export function isSmapData(value: unknown): value is SmapData {
  if (!value || typeof value !== 'object') return false;
  const root = (value as { root?: unknown }).root;
  return !!root && typeof root === 'object' && !!(root as SmapNode).data;
}

/** 把文档 content 解析成脑图数据；坏数据回退成只含根节点的空图。 */
export function parseData(content: string, title = '中心主题'): SmapData {
  if (!content || !content.trim()) return blankData(title);
  try {
    const parsed = JSON.parse(content) as unknown;
    if (isSmapData(parsed)) {
      const d = parsed as SmapData;
      return {
        root: d.root,
        layout: typeof d.layout === 'string' ? d.layout : 'logicalStructure',
        theme: d.theme && typeof d.theme === 'object' ? d.theme : { template: 'default' },
        view: d.view && typeof d.view === 'object' ? d.view : {},
      };
    }
  } catch {
    /* 落到下面的兜底 */
  }
  return blankData(title);
}

const MAX_NODES = 600;

/* ───────────────── Markdown → 脑图 ───────────────── */

const cleanText = (text: string) =>
  text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

/** 标题层级（#～######）与列表缩进建树；代码块、表格、frontmatter 忽略。 */
export function markdownToData(markdown: string, title: string): SmapData {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  let index = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0) index = end + 1;
  }

  let root: SmapNode | null = null;
  let count = 0;
  const headings: { level: number; node: SmapNode }[] = [];
  const lists: { indent: number; node: SmapNode }[] = [];
  let inFence = false;

  const attach = (parent: SmapNode, text: string) => {
    const t = cleanText(text);
    if (!t || count >= MAX_NODES) return null;
    count += 1;
    const node = newNode(t);
    parent.children.push(node);
    return node;
  };

  for (; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*\|/.test(line)) continue;
    if (!line.trim()) continue;

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = cleanText(heading[2]);
      lists.length = 0;
      if (!root) {
        root = newNode(text || title || '中心主题');
        headings.length = 0;
        headings.push({ level: 1, node: root });
        continue;
      }
      while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
      const parent = headings.length ? headings[headings.length - 1].node : root;
      const node = attach(parent, text);
      if (node) headings.push({ level, node });
      continue;
    }

    const list = /^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (list) {
      const indent = list[1].replace(/\t/g, '  ').length;
      while (lists.length && lists[lists.length - 1].indent >= indent) lists.pop();
      const base = headings.length ? headings[headings.length - 1].node : root;
      if (!base) continue;
      const parent = lists.length ? lists[lists.length - 1].node : base;
      const node = attach(parent, list[2]);
      if (node) lists.push({ indent, node });
      continue;
    }

    // 普通段落：挂到当前标题下
    const parent = headings.length ? headings[headings.length - 1].node : root;
    if (parent) attach(parent, line);
  }

  const data = blankData(title);
  if (root) data.root = root;
  return data;
}

/* ───────────────── JSON → 脑图 ───────────────── */

const pickLabel = (value: Record<string, unknown>, key: string): { text: string; usedKey?: string } => {
  for (const field of ['text', 'name', 'title', 'label', 'key', 'id']) {
    const v = value[field];
    if (typeof v === 'string' && v.trim()) return { text: v.trim().slice(0, 80), usedKey: field };
    if (typeof v === 'number') return { text: String(v), usedKey: field };
  }
  return { text: key };
};

function fromJsonValue(value: unknown, key: string, budget: { left: number }): SmapNode | null {
  if (budget.left <= 0) return null;
  budget.left -= 1;
  if (value === null || value === undefined) return newNode(key);
  if (typeof value !== 'object') return newNode(`${key}${key ? '：' : ''}${String(value).slice(0, 60)}`);
  if (Array.isArray(value)) {
    const node = newNode(key);
    value.slice(0, 100).forEach((item, i) => {
      const child = fromJsonValue(item, `#${i + 1}`, budget);
      if (child) node.children.push(child);
    });
    return node;
  }
  const obj = value as Record<string, unknown>;
  const { text, usedKey } = pickLabel(obj, key);
  const node = newNode(text);
  for (const [k, v] of Object.entries(obj)) {
    // 作为标题用掉的那个字段不再重复挂一个同名子节点
    if (k === usedKey && (v === null || typeof v !== 'object')) continue;
    if (v === null || typeof v === 'object' || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      const child = fromJsonValue(v, k, budget);
      if (child) node.children.push(child);
    }
  }
  return node;
}

/** JSON 文档转脑图：本身就是脑图数据就原样还原，否则按键值递归成树。 */
export function jsonToData(content: string, title: string): SmapData {
  const data = blankData(title);
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('JSON 无法解析，先修好语法再转脑图');
  }
  if (isSmapData(parsed)) {
    const d = parsed as SmapData;
    return {
      root: d.root,
      layout: typeof d.layout === 'string' ? d.layout : 'logicalStructure',
      theme: d.theme && typeof d.theme === 'object' ? d.theme : { template: 'default' },
      view: d.view && typeof d.view === 'object' ? d.view : {},
    };
  }
  const budget = { left: MAX_NODES };
  const node = fromJsonValue(parsed, title, budget);
  if (node) data.root = node;
  return data;
}

/** 按扩展名/格式决定能不能转脑图。 */
export function canConvert(mode: string): boolean {
  return mode === 'markdown' || mode === 'json';
}

export function convertToData(mode: string, content: string, title: string): SmapData {
  if (mode === 'markdown') return markdownToData(content, title);
  if (mode === 'json') return jsonToData(content, title);
  throw new Error('只有 Markdown / JSON 文档可以转成脑图');
}

/* ───────────────── 脑图 → Markdown / JSON ───────────────── */

export function dataToMarkdown(data: SmapData): string {
  const out: string[] = [];
  const walk = (node: SmapNode, depth: number) => {
    const text = String(node.data?.text ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (text) {
      if (depth <= 6) out.push(`${'#'.repeat(depth)} ${text}`);
      else out.push(`${'  '.repeat(depth - 7)}- ${text}`);
    }
    node.children?.forEach((child) => walk(child, depth + 1));
  };
  walk(data.root, 1);
  return `${out.join('\n')}\n`;
}
