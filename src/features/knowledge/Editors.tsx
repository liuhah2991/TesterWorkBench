/**
 * 知识库编辑器集合（按需懒加载）：
 * - Markdown：原生 textarea + 快捷编辑栏 + GFM 实时预览（不启用 rehype-raw，避免 XSS）
 * - 富文本：TipTap 3 + StarterKit + Placeholder，输出 HTML
 * - 结构化文本：纯文本 / JSON / CSV / XML / YAML / HTML / SQL，带行号、格式化、语法校验与 CSV 表格预览
 */
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import ImageExtension from '@tiptap/extension-image';
import {
  AlertCircle, Bold, Braces, CheckCircle2, Code2, Copy, Eye, FileText,
  Heading1, Heading2, Heading3, Image, Italic, Link2, List, ListOrdered,
  ListTodo, Minus, Pencil, Quote, Redo2, Strikethrough, Table, Undo2, Wand2,
} from 'lucide-react';
import { Tabs } from '../../components/ui';
import { cx } from '../../lib/utils';
import { DOC_FORMAT_MAP, type EditorMode } from '../../types';
import { imageFileToDataUrl, imageFilesFromDataTransfer, markdownUrlTransform } from './images';

interface EditorProps { content: string; onChange: (value: string) => void }

/* ────────────────────────── Markdown ────────────────────────── */

type MdAction =
  | 'h1' | 'h2' | 'h3' | 'bold' | 'italic' | 'strike' | 'code' | 'codeblock'
  | 'quote' | 'ul' | 'ol' | 'todo' | 'link' | 'image' | 'table' | 'hr';

const TABLE_TPL = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n| 内容 | 内容 | 内容 |';

export function MarkdownEditor({ content, onChange }: EditorProps) {
  const [view, setView] = useState('split');
  const [imageNotice, setImageNotice] = useState('');
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef(content);
  contentRef.current = content;

  /** 把图片文件转成 Markdown 内嵌图片；直接粘贴图片也会走这里。 */
  const insertImages = async (files: File[]) => {
    setImageNotice('');
    try {
      const images = await Promise.all(files.map(async (file) => ({
        alt: (file.name || '图片').replace(/\.[^.]+$/, '').replace(/[\[\]]/g, ' ').trim() || '图片',
        src: await imageFileToDataUrl(file),
      })));
      const ta = taRef.current;
      const start = ta?.selectionStart ?? contentRef.current.length;
      const end = ta?.selectionEnd ?? start;
      const before = start > 0 && !/\n$/.test(contentRef.current.slice(0, start)) ? '\n\n' : '';
      const after = end < contentRef.current.length && !/^\n/.test(contentRef.current.slice(end)) ? '\n\n' : '';
      const snippet = before + images.map(({ alt, src }) => `![${alt}](${src})`).join('\n\n') + after;
      onChange(contentRef.current.slice(0, start) + snippet + contentRef.current.slice(end));
      requestAnimationFrame(() => {
        const next = ta ?? taRef.current;
        if (!next) return;
        next.focus();
        const pos = start + snippet.length;
        next.setSelectionRange(pos, pos);
      });
    } catch (e) {
      setImageNotice((e as Error).message);
    }
  };

  const replace = (from: number, to: number, text: string, selFrom: number, selTo: number) => {
    onChange(content.slice(0, from) + text + content.slice(to));
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(selFrom, selTo);
    });
  };

  const apply = (kind: MdAction) => {
    const ta = taRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = content.slice(start, end);
    const lineStart = content.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = content.indexOf('\n', end);
    const lineEnd = nextBreak === -1 ? content.length : nextBreak;

    // 行内包裹
    const wrap = (before: string, after: string, placeholder: string) => {
      const text = selected || placeholder;
      replace(start, end, before + text + after, start + before.length, start + before.length + text.length);
    };
    // 逐行加前缀（支持多行选区）
    const prefix = (getPrefix: (i: number) => string, placeholder: string) => {
      const block = content.slice(lineStart, lineEnd);
      const lines = block.length ? block.split('\n') : [placeholder];
      const text = lines.map((line, i) => getPrefix(i) + (line || (i === 0 ? placeholder : ''))).join('\n');
      const first = getPrefix(0).length;
      replace(lineStart, lineEnd, text, lineStart + first, lineStart + first + (lines[0].length || placeholder.length));
    };
    // 块级插入
    const block = (text: string, placeholder: string) => {
      const before = start > lineStart ? '\n' : '';
      const inserted = before + text + '\n';
      const pos = text.indexOf(placeholder);
      const selFrom = start + before.length + (pos >= 0 ? pos : 0);
      replace(start, end, inserted, selFrom, selFrom + (pos >= 0 ? placeholder.length : 0));
    };

    switch (kind) {
      case 'h1': prefix(() => '# ', '一级标题'); break;
      case 'h2': prefix(() => '## ', '二级标题'); break;
      case 'h3': prefix(() => '### ', '三级标题'); break;
      case 'bold': wrap('**', '**', '加粗文字'); break;
      case 'italic': wrap('*', '*', '斜体文字'); break;
      case 'strike': wrap('~~', '~~', '删除线'); break;
      case 'code': wrap('`', '`', 'code'); break;
      case 'quote': prefix(() => '> ', '引用内容'); break;
      case 'ul': prefix(() => '- ', '列表项'); break;
      case 'ol': prefix((i) => `${i + 1}. `, '列表项'); break;
      case 'todo': prefix(() => '- [ ] ', '待办事项'); break;
      case 'link': wrap('[', '](https://)', '链接文字'); break;
      case 'image': wrap('![', '](https://)', '图片描述'); break;
      case 'codeblock': wrap('```\n', '\n```', '// 代码'); break;
      case 'table': block(TABLE_TPL, '列 1'); break;
      case 'hr': block('---', '---'); break;
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); apply('bold'); }
    else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); apply('italic'); }
    else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); apply('link'); }
    else if (e.key === 'Tab') { e.preventDefault(); replace(e.currentTarget.selectionStart, e.currentTarget.selectionEnd, '  ', e.currentTarget.selectionStart + 2, e.currentTarget.selectionStart + 2); }
  };

  const btn = (label: string, icon: ReactNode, kind: MdAction, shortcut = '') => (
    <button type="button" title={shortcut ? `${label}（${shortcut}）` : label} aria-label={label}
      onClick={() => apply(kind)}
      className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] shrink-0">
      {icon}
    </button>
  );
  const sep = <span className="w-px h-5 bg-[var(--border)] mx-1 shrink-0" />;

  return (
    <div className="flex flex-col h-full border border-[var(--border)] rounded-md bg-white overflow-hidden">
      {/* 快捷编辑栏 */}
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-[var(--border)] bg-[var(--bg-sidebar)]">
        {btn('一级标题', <Heading1 size={14} />, 'h1')}
        {btn('二级标题', <Heading2 size={14} />, 'h2')}
        {btn('三级标题', <Heading3 size={14} />, 'h3')}
        {sep}
        {btn('加粗', <Bold size={14} />, 'bold', 'Ctrl+B')}
        {btn('斜体', <Italic size={14} />, 'italic', 'Ctrl+I')}
        {btn('删除线', <Strikethrough size={14} />, 'strike')}
        {btn('行内代码', <Code2 size={14} />, 'code')}
        {btn('代码块', <Braces size={14} />, 'codeblock')}
        {sep}
        {btn('引用', <Quote size={14} />, 'quote')}
        {btn('无序列表', <List size={14} />, 'ul')}
        {btn('有序列表', <ListOrdered size={14} />, 'ol')}
        {btn('任务列表', <ListTodo size={14} />, 'todo')}
        {sep}
        {btn('链接', <Link2 size={14} />, 'link', 'Ctrl+K')}
        <button type="button" title="插入图片（也可直接粘贴图片）" aria-label="插入图片"
          onClick={() => imageInputRef.current?.click()}
          className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] shrink-0">
          <Image size={14} />
        </button>
        <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif" multiple className="hidden"
          onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) void insertImages(files); }} />
        {btn('表格', <Table size={14} />, 'table')}
        {btn('分割线', <Minus size={14} />, 'hr')}
        {imageNotice && <span className="ml-auto text-[11px] text-[var(--danger)]">{imageNotice}</span>}
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border)] bg-white">
        <Tabs value={view} onChange={setView} items={[
          { key: 'edit', label: '编辑', icon: <Pencil size={12} /> },
          { key: 'split', label: '分屏' },
          { key: 'preview', label: '预览', icon: <Eye size={12} /> },
        ]} />
        <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">
          {content.length} 字符 · GFM 表格 / 任务列表 · 支持图片粘贴与插入
        </span>
      </div>
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {(view === 'edit' || view === 'split') && (
          <textarea ref={taRef} value={content} onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const files = imageFilesFromDataTransfer(e.clipboardData);
              if (!files.length) return;
              e.preventDefault();
              void insertImages(files);
            }}
            spellCheck={false} wrap="off"
            placeholder="使用快捷编辑栏或 Markdown 语法编写，支持直接粘贴图片..."
            className={cx('flex-1 p-4 resize-none focus:outline-none text-sm leading-relaxed mono bg-transparent min-h-0',
              view === 'split' && 'w-1/2 border-r border-[var(--border)]')} />
        )}
        {(view === 'preview' || view === 'split') && (
          <div className={cx('flex-1 overflow-y-auto', view === 'split' && 'w-1/2')}>
            <div className="markdown-preview max-w-none mx-auto">
              <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={markdownUrlTransform}>{content || '*暂无内容*'}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ────────────────────────── 富文本 ────────────────────────── */

export function RichTextEditor({ content, onChange }: EditorProps) {
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const editorRef = useRef<Editor | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [imageNotice, setImageNotice] = useState('');

  /** 插入本地图片或剪贴板图片；失败时在工具栏右侧给出提示。 */
  const insertImages = async (files: File[]) => {
    setImageNotice('');
    const instance = editorRef.current;
    if (!instance) return;
    try {
      const images = await Promise.all(files.map(async (file) => ({
        src: await imageFileToDataUrl(file),
        alt: (file.name || '图片').replace(/\.[^.]+$/, '').trim() || '图片',
      })));
      instance.chain().focus().insertContent(images.map(({ src, alt }) => ({
        type: 'image', attrs: { src, alt },
      }))).run();
    } catch (e) {
      setImageNotice((e as Error).message);
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit,
      ImageExtension.configure({ inline: false, allowBase64: true }),
      Placeholder.configure({ placeholder: '开始书写，支持标题、列表、引用与代码块，可直接粘贴图片…' }),
    ],
    content,
    onCreate: ({ editor: instance }) => { editorRef.current = instance; },
    onUpdate: ({ editor: instance }) => changeRef.current(instance.getHTML()),
    editorProps: {
      handlePaste: (_view, event) => {
        const files = imageFilesFromDataTransfer(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = imageFilesFromDataTransfer(event.dataTransfer);
        if (!files.length) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
    },
  });

  const btn = (label: string, icon: ReactNode, action: () => void, active = false) => (
    <button type="button" title={label} onClick={action}
      className={cx('w-7 h-7 rounded flex items-center justify-center text-xs hover:bg-[var(--bg-hover)]',
        active ? 'bg-[var(--accent-light)] text-[var(--accent)]' : 'text-[var(--text-secondary)]')}>
      {icon}
    </button>
  );

  return (
    <div className="flex flex-col h-full border border-[var(--border)] rounded-md bg-white overflow-hidden">
      <div className="flex flex-wrap items-center gap-0.5 px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-sidebar)]">
        {btn('加粗', <Bold size={14} />, () => editor?.chain().focus().toggleBold().run(), editor?.isActive('bold'))}
        {btn('斜体', <Italic size={14} />, () => editor?.chain().focus().toggleItalic().run(), editor?.isActive('italic'))}
        {btn('删除线', <Strikethrough size={14} />, () => editor?.chain().focus().toggleStrike().run(), editor?.isActive('strike'))}
        <span className="w-px h-5 bg-[var(--border)] mx-1" />
        {btn('一级标题', <Heading1 size={14} />, () => editor?.chain().focus().toggleHeading({ level: 1 }).run(), editor?.isActive('heading', { level: 1 }))}
        {btn('二级标题', <Heading2 size={14} />, () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), editor?.isActive('heading', { level: 2 }))}
        {btn('无序列表', <List size={14} />, () => editor?.chain().focus().toggleBulletList().run(), editor?.isActive('bulletList'))}
        {btn('有序列表', <ListOrdered size={14} />, () => editor?.chain().focus().toggleOrderedList().run(), editor?.isActive('orderedList'))}
        {btn('引用', <Quote size={14} />, () => editor?.chain().focus().toggleBlockquote().run(), editor?.isActive('blockquote'))}
        {btn('代码块', <Code2 size={14} />, () => editor?.chain().focus().toggleCodeBlock().run(), editor?.isActive('codeBlock'))}
        <span className="w-px h-5 bg-[var(--border)] mx-1" />
        {btn('插入图片（也可直接粘贴）', <Image size={14} />, () => imageInputRef.current?.click())}
        <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif" multiple className="hidden"
          onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) void insertImages(files); }} />
        {btn('撤销', <Undo2 size={14} />, () => editor?.chain().focus().undo().run())}
        {btn('重做', <Redo2 size={14} />, () => editor?.chain().focus().redo().run())}
        {imageNotice && <span className="ml-auto text-[11px] text-[var(--danger)]">{imageNotice}</span>}
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-none mx-auto"><EditorContent editor={editor} /></div>
      </div>
    </div>
  );
}

/* ──────────────── 结构化文本 / 纯文本编辑器 ──────────────── */

interface Validation { ok: boolean; message: string }

/** 轻量 CSV 解析，支持双引号转义与字段内换行。 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',' || ch === '\t') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function validateDoc(mode: EditorMode, text: string): Validation {
  if (!text.trim()) return { ok: true, message: '空文档' };
  switch (mode) {
    case 'json':
      try { JSON.parse(text); return { ok: true, message: 'JSON 语法有效' }; }
      catch (e) { return { ok: false, message: `JSON 语法错误：${(e as Error).message}` }; }
    case 'csv': {
      const rows = parseCsv(text).filter((r) => r.some((c) => c !== ''));
      if (!rows.length) return { ok: true, message: '空表格' };
      const cols = rows[0].length;
      const bad = rows.findIndex((r) => r.length !== cols);
      return bad === -1
        ? { ok: true, message: `${rows.length} 行 × ${cols} 列，列数一致` }
        : { ok: false, message: `第 ${bad + 1} 行列数为 ${rows[bad].length}，与首行 ${cols} 列不一致` };
    }
    case 'xml': {
      const stack: string[] = [];
      const re = /<\/?([A-Za-z_][\w:.-]*)(?:\s[^<>]*?)?\s*(\/?)>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const raw = m[0];
        if (raw.startsWith('<?') || raw.startsWith('<!')) continue;
        if (raw.startsWith('</')) {
          const top = stack.pop();
          if (top !== m[1]) return { ok: false, message: `标签未正确闭合：期望 </${top || '?'}>，实际 </${m[1]}>` };
        } else if (!m[2] && !raw.endsWith('/>')) stack.push(m[1]);
      }
      return stack.length ? { ok: false, message: `存在未闭合标签：<${stack.join('>、<')}>` } : { ok: true, message: 'XML 标签配对正常' };
    }
    case 'yaml':
      return /\t/.test(text)
        ? { ok: false, message: 'YAML 不允许使用 Tab 缩进，请改用空格' }
        : { ok: true, message: '缩进检查通过（未启用完整 YAML 语义校验）' };
    case 'sql': {
      const open = (text.match(/\(/g) || []).length;
      const close = (text.match(/\)/g) || []).length;
      return open === close ? { ok: true, message: '括号配对正常' } : { ok: false, message: `括号不匹配：( ${open} 个、) ${close} 个` };
    }
    case 'html':
      return { ok: true, message: 'HTML 源码仅编辑，不渲染执行' };
    default:
      return { ok: true, message: '纯文本，无语法校验' };
  }
}

function formatDoc(mode: EditorMode, text: string): string {
  switch (mode) {
    case 'json': return JSON.stringify(JSON.parse(text), null, 2);
    case 'csv': {
      const rows = parseCsv(text).filter((r) => r.length);
      const cols = Math.max(...rows.map((r) => r.length), 1);
      return rows.map((r) => Array.from({ length: cols }, (_, i) => {
        const v = r[i] ?? '';
        return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
      }).join(',')).join('\n');
    }
    case 'xml':
    case 'html': {
      const parts = text.replace(/>\s*</g, '><').split(/(?=<)|(?<=>)/).map((s) => s.trim()).filter(Boolean);
      let depth = 0;
      return parts.map((part) => {
        const token = part.replace(/\s+/g, ' ');
        const closing = /^<\//.test(token);
        const selfClose = /\/>$/.test(token) || /^<[?!]/.test(token);
        if (closing) depth = Math.max(0, depth - 1);
        const line = '  '.repeat(depth) + token;
        if (/^<[^/!?]/.test(token) && !selfClose && !closing) depth += 1;
        return line;
      }).join('\n');
    }
    case 'sql':
      return text.replace(/\s+/g, ' ').trim()
        .replace(/\s+(SELECT|FROM|WHERE|JOIN|LEFT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|LIMIT)\b/gi, '\n$1')
        .replace(/\s*;\s*/g, ';\n').trim();
    default:
      return text.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n');
  }
}

const FORMATABLE: EditorMode[] = ['json', 'csv', 'xml', 'yaml', 'html', 'sql', 'plaintext'];
const VALIDATABLE: EditorMode[] = ['json', 'csv', 'xml', 'yaml', 'sql'];

export function CodeEditor({ mode, content, onChange }: EditorProps & { mode: EditorMode }) {
  const [view, setView] = useState<'source' | 'preview'>('source');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const meta = DOC_FORMAT_MAP[mode];
  const validation = useMemo(() => validateDoc(mode, content), [mode, content]);
  const lines = useMemo(() => content.split('\n'), [content]);
  const csvRows = useMemo(() => mode === 'csv' ? parseCsv(content).filter((r) => r.some((c) => c !== '')) : [], [mode, content]);
  const bytes = useMemo(() => new TextEncoder().encode(content).length, [content]);

  const doFormat = () => {
    try {
      const next = formatDoc(mode, content);
      onChange(next);
      setNotice({ ok: true, text: '已格式化' });
    } catch (e) { setNotice({ ok: false, text: `格式化失败：${(e as Error).message}` }); }
  };
  const copyAll = async () => {
    try { await navigator.clipboard.writeText(content); setNotice({ ok: true, text: '已复制全部内容' }); }
    catch { setNotice({ ok: false, text: '复制失败，请手动选中文本' }); }
  };

  return (
    <div className="flex flex-col h-full border border-[var(--border)] rounded-md bg-white overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-sidebar)]">
        <span className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
          <FileText size={13} className="text-[var(--accent)]" />{meta.label}
        </span>
        <span className="text-[11px] text-[var(--text-tertiary)] hidden sm:inline">{meta.description}</span>
        <div className="flex-1" />
        {FORMATABLE.includes(mode) && (
          <button type="button" onClick={doFormat} className="wb-btn wb-btn-ghost !text-xs !py-1 !px-2">
            <Wand2 size={13} />格式化
          </button>
        )}
        {mode === 'csv' && (
          <Tabs value={view} onChange={(v) => setView(v as 'source' | 'preview')} items={[
            { key: 'source', label: '源码' }, { key: 'preview', label: '表格预览', icon: <Table size={12} /> },
          ]} />
        )}
        <button type="button" onClick={() => void copyAll()} className="wb-btn wb-btn-ghost !text-xs !py-1 !px-2">
          <Copy size={13} />复制
        </button>
      </div>

      {view === 'preview' && mode === 'csv' ? (
        <div className="flex-1 min-h-0 overflow-auto p-4">
          {!csvRows.length ? <p className="text-xs text-[var(--text-tertiary)] text-center py-10">暂无可预览的数据</p> : (
            <table className="w-full text-xs border-collapse">
              <thead><tr>{csvRows[0].map((c, i) => <th key={i} className="border border-[var(--border)] bg-[var(--bg-sidebar)] px-2 py-1.5 text-left font-medium">{c || `列 ${i + 1}`}</th>)}</tr></thead>
              <tbody>
                {csvRows.slice(1, 201).map((row, ri) => (
                  <tr key={ri}>{csvRows[0].map((_, ci) => <td key={ci} className="border border-[var(--border)] px-2 py-1.5 mono">{row[ci] ?? ''}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
          {csvRows.length > 201 && <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">仅预览前 200 行数据</p>}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div ref={gutterRef} aria-hidden="true"
            className="w-11 shrink-0 overflow-hidden select-none bg-[var(--bg-sidebar)] border-r border-[var(--border)] pt-3 pr-2 text-right mono text-[11px] leading-[21px] text-[var(--text-tertiary)]">
            {lines.map((_, i) => <div key={i}>{i + 1}</div>)}
          </div>
          <textarea ref={taRef} value={content} onChange={(e) => { onChange(e.target.value); setNotice(null); }}
            onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const ta = e.currentTarget;
                const from = ta.selectionStart;
                onChange(content.slice(0, from) + '  ' + content.slice(ta.selectionEnd));
                requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(from + 2, from + 2); });
              }
            }}
            spellCheck={false} wrap="off"
            placeholder={`在此输入 ${meta.label} 内容…`}
            className="flex-1 min-h-0 w-full p-3 mono text-xs leading-[21px] bg-transparent border-0 resize-none focus:outline-none"
            style={{ whiteSpace: 'pre' }} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 border-t border-[var(--border)] bg-[var(--bg-sidebar)] text-[11px]">
        <span className={cx('flex items-center gap-1', validation.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]')}>
          {validation.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
          {VALIDATABLE.includes(mode) ? validation.message : '无语法校验'}
        </span>
        {notice && <span className={notice.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>{notice.text}</span>}
        <div className="flex-1" />
        <span className="text-[var(--text-tertiary)]">{lines.length} 行 · {content.length} 字符 · {bytes} B</span>
        <span className="text-[var(--text-tertiary)]">.{meta.ext}</span>
      </div>
    </div>
  );
}

