/** 知识库支持的文档格式；服务端 routes.mjs 使用同一份白名单。 */
export type EditorMode =
  | 'plaintext' | 'richtext' | 'markdown' | 'json' | 'csv'
  | 'xml' | 'yaml' | 'html' | 'sql' | 'mindmap';

export interface DocFormat {
  value: EditorMode;
  label: string;
  ext: string;
  mime: string;
  description: string;
}

export const DOC_FORMATS: DocFormat[] = [
  { value: 'plaintext', label: '纯文本', ext: 'txt', mime: 'text/plain;charset=utf-8', description: '无格式文本 / 日志片段' },
  { value: 'richtext', label: '富文本', ext: 'html', mime: 'text/html;charset=utf-8', description: '所见即所得排版，支持图片粘贴/插入' },
  { value: 'markdown', label: 'Markdown', ext: 'md', mime: 'text/markdown;charset=utf-8', description: '快捷编辑栏与实时预览，支持图片粘贴/插入' },
  { value: 'json', label: 'JSON', ext: 'json', mime: 'application/json;charset=utf-8', description: '格式化 / 语法校验' },
  { value: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv;charset=utf-8', description: '表格预览 / 列数校验' },
  { value: 'xml', label: 'XML', ext: 'xml', mime: 'application/xml;charset=utf-8', description: '缩进整理 / 标签配对校验' },
  { value: 'yaml', label: 'YAML', ext: 'yaml', mime: 'text/yaml;charset=utf-8', description: '配置文本编辑' },
  { value: 'html', label: 'HTML 源码', ext: 'html', mime: 'text/html;charset=utf-8', description: '源码编辑，不渲染执行' },
  { value: 'sql', label: 'SQL', ext: 'sql', mime: 'application/sql;charset=utf-8', description: '语句编辑与关键字整理' },
  { value: 'mindmap', label: '脑图', ext: 'json', mime: 'application/json;charset=utf-8', description: 'simple-mind-map 画布，在「思维导图」页编辑' },
];

export const DOC_FORMAT_MAP: Record<EditorMode, DocFormat> = Object.fromEntries(
  DOC_FORMATS.map((f) => [f.value, f]),
) as Record<EditorMode, DocFormat>;

export function isDocMode(value: unknown): value is EditorMode {
  return typeof value === 'string' && value in DOC_FORMAT_MAP;
}
export function formatLabel(mode: string): string {
  return isDocMode(mode) ? DOC_FORMAT_MAP[mode].label : '文档';
}
export function formatExt(mode: string, fallback = 'txt'): string {
  return isDocMode(mode) ? DOC_FORMAT_MAP[mode].ext : fallback;
}
/** 导入文件时按扩展名推断格式，未知扩展名默认按纯文本处理。 */
export function modeFromFileName(name: string): EditorMode {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'json') return 'json';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'xml') return 'xml';
  if (ext === 'yaml' || ext === 'yml') return 'yaml';
  if (ext === 'sql') return 'sql';
  if (ext === 'html' || ext === 'htm') return 'richtext';
  return 'plaintext';
}

export const MAX_FOLDER_DEPTH = 5;

export interface Folder {
  id: number;
  name: string;
  parentId: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Document {
  id: number;
  title: string;
  content: string;
  mode: EditorMode;
  folderId: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface FolderTreeNode {
  folder: Folder;
  depth: number;
  children: FolderTreeNode[];
  documents: Document[];
}

export interface Project {
  id: number;
  name: string;
  color: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  taskCount?: number;
  doneCount?: number;
}

export type TaskStatus = 'todo' | 'doing' | 'blocked' | 'done';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export interface Task {
  id: number;
  projectId: number | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  progress: number;
  startsAt: number | null;
  dueAt: number | null;
  tag: string;
  documentId: number | null;
  createdAt: number;
  updatedAt: number;
  lastProgressAt: number | null;
  projectName?: string | null;
  documentTitle?: string | null;
  taskTitle?: string | null;
}

export interface Checklist {
  id: number;
  taskId: number;
  title: string;
  done: number;
  sortOrder: number;
  /** 节点日期（YYYY-MM-DD），有值时同步成首页每日待办 */
  dueDate: string | null;
  /** 对应每日待办的 id，用于双向勾选 */
  todoId: number | null;
}

export interface DailyTodo {
  id: number;
  taskId: number | null;
  title: string;
  date: string;
  done: number;
  sortOrder: number;
  priority: Priority;
  tag: string;
  note: string;
  doneAt: number | null;
  createdAt: number | null;
  updatedAt: number | null;
  taskTitle?: string | null;
}

export interface ProgressLog {
  id: number;
  taskId: number;
  fromProgress: number;
  toProgress: number;
  note: string;
  createdAt: number;
  taskTitle?: string | null;
}

export interface Reminder {
  id: number;
  taskId: number | null;
  type: 'due' | 'overdue' | 'stalled' | 'daily';
  message: string;
  read: number;
  createdAt: number;
  taskTitle?: string | null;
}

export interface Overview {
  totalTasks: number;
  doneTasks: number;
  completionRate: number;
  overdueCount: number;
  statusDistribution: Record<TaskStatus, number>;
  stalledCount: number;
  stalledTasks: Task[];
  stalledDaysThreshold: number;
  todayTodos: { total: number; done: number };
  todoHistory: { date: string; total: number; done: number }[];
  streakDays: number;
  trend: { date: string; progress: number; logs: number }[];
  recentLogs: ProgressLog[];
  projectCount: number;
  documentCount: number;
  unreadReminders: number;
}

export interface AppSettings {
  stallDays: number;
  favoriteTools: string;
}

export interface SearchResult {
  documents: Pick<Document, 'id' | 'title' | 'mode' | 'folderId' | 'updatedAt'>[];
  tasks: Pick<Task, 'id' | 'title' | 'status' | 'priority' | 'progress' | 'dueAt'>[];
  projects: Pick<Project, 'id' | 'name' | 'color'>[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

export interface ProxyResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
  truncated: boolean;
  finalUrl: string;
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: '待办', doing: '进行中', blocked: '阻塞', done: '已完成',
};
export const PRIORITY_LABEL: Record<Priority, string> = {
  low: '低', medium: '中', high: '高', urgent: '紧急',
};
export const STATUS_ORDER: TaskStatus[] = ['todo', 'doing', 'blocked', 'done'];
