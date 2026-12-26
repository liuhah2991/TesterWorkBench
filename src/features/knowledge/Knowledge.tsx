/**
 * 在线笔记：文件夹树（≤5 层）+ 10 种文档格式编辑器（含脑图）。
 * 输入后 500ms 防抖自动保存到 SQLite；编辑器按格式懒加载。
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen, ChevronDown, ChevronRight, Download, FileCode2, FileDown, FilePlus2, FileText,
  Folder as FolderIcon, FolderOpen, FolderPlus, Move, Network, Pencil, Plus, Search,
  Trash2, Upload, X,
} from 'lucide-react';
import { useRouter } from '../../router';
import { api, qs } from '../../lib/api';
import { download, escapeHtml } from '../../lib/utils';
import { buildPdfHtml, PdfSheet, sanitizeRichHtml, type PdfDoc } from './PdfExport';
import { Badge, Button, EmptyState, IconButton, Input, Modal, Select, Spinner, Alert } from '../../components/ui';
import {
  DOC_FORMATS, DOC_FORMAT_MAP, MAX_FOLDER_DEPTH, formatExt,
  modeFromFileName, type Document, type EditorMode, type Folder, type FolderTreeNode,
} from '../../types';

const MarkdownEditor = lazy(() => import('./Editors').then((m) => ({ default: m.MarkdownEditor })));
const RichTextEditor = lazy(() => import('./Editors').then((m) => ({ default: m.RichTextEditor })));
const CodeEditor = lazy(() => import('./Editors').then((m) => ({ default: m.CodeEditor })));
const MindMapCanvas = lazy(() => import('../mindmap/MindMapCanvas'));

/** 文档树中的格式短标签 */
const SHORT_LABEL: Record<EditorMode, string> = {
  plaintext: 'TXT', richtext: '富文本', markdown: 'MD', json: 'JSON', csv: 'CSV',
  xml: 'XML', yaml: 'YAML', html: 'HTML', sql: 'SQL', mindmap: '脑图',
};

type DialogType = 'newFolder' | 'renameFolder' | 'moveFolder' | 'renameDoc' | 'moveDoc' | 'newDoc';
interface DialogState { type: DialogType; id?: number; parentId?: number | null; mode?: EditorMode }
interface Draft { id: number; title: string; content: string; mode: EditorMode; folderId: number | null }

function buildTree(folders: Folder[], docs: Document[]) {
  const map = new Map<number, FolderTreeNode>();
  for (const f of folders) map.set(f.id, { folder: f, depth: 0, children: [], documents: [] });
  const roots: FolderTreeNode[] = [];
  for (const f of folders) {
    const node = map.get(f.id)!;
    if (f.parentId != null && map.has(f.parentId)) map.get(f.parentId)!.children.push(node);
    else roots.push(node);
  }
  const setDepth = (node: FolderTreeNode, depth: number) => {
    node.depth = depth;
    node.children.forEach((c) => setDepth(c, depth + 1));
  };
  roots.forEach((r) => setDepth(r, 0));
  for (const d of docs) if (d.folderId != null && map.has(d.folderId)) map.get(d.folderId)!.documents.push(d);
  return { roots, rootDocs: docs.filter((d) => d.folderId == null || !map.has(d.folderId)) };
}

export default function Knowledge({ docId }: { docId: number | null }) {
  const { navigate } = useRouter();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [docs, setDocs] = useState<Document[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [dialogTarget, setDialogTarget] = useState('root');
  const [dialogMode, setDialogMode] = useState<EditorMode>('markdown');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [error, setError] = useState('');
  const [pdfJob, setPdfJob] = useState<PdfDoc | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLDivElement>(null);
  const pdfBusyRef = useRef(false);

  const loadTree = useCallback(async () => {
    const [f, d] = await Promise.all([
      api.get<Folder[]>('/api/folders'),
      api.get<Document[]>(`/api/documents${qs({ q: query.trim() })}`),
    ]);
    setFolders(f); setDocs(d);
  }, [query]);

  useEffect(() => { loadTree().catch((e: Error) => setError(e.message)); }, [loadTree]);

  // ── 500ms 防抖自动保存（切换文档前强制 flush，避免丢失最后输入） ──
  const pending = useRef<{ id: number; payload: Partial<Draft> } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commit = useCallback(async () => {
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    setSaveState('saving');
    try {
      await api.put(`/api/documents/${job.id}`, job.payload);
      setSaveState('saved');
      await loadTree();
    } catch (e) { setSaveState('error'); setError((e as Error).message); }
  }, [loadTree]);
  const schedule = (d: Draft) => {
    pending.current = { id: d.id, payload: { title: d.title, content: d.content, mode: d.mode } };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void commit(); }, 500);
  };
  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await commit();
  }, [commit]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    let alive = true;
    void (async () => {
      await flushRef.current();
      if (!docId) { if (alive) setDraft(null); return; }
      try {
        const d = await api.get<Document>(`/api/documents/${docId}`);
        if (alive) {
          setDraft({ id: d.id, title: d.title, content: d.content, mode: d.mode, folderId: d.folderId });
          setSaveState('saved');
          setExpanded((prev) => new Set(prev).add(d.folderId ?? 0));
        }
      } catch (e) { if (alive) setError((e as Error).message); }
    })();
    return () => { alive = false; };
  }, [docId]);

  const updateDraft = (patch: Partial<Draft>) => setDraft((prev) => {
    if (!prev) return prev;
    const next = { ...prev, ...patch };
    schedule(next);
    return next;
  });

  const openDialog = (state: DialogState, value = '', target = 'root') => {
    setDialog(state); setDialogValue(value); setDialogTarget(target);
    setDialogMode(state.mode || 'markdown');
  };

  const confirmDialog = async () => {
    if (!dialog) return;
    try {
      switch (dialog.type) {
        case 'newFolder':
          if (!dialogValue.trim()) { setError('名称不能为空'); return; }
          await api.post('/api/folders', { name: dialogValue.trim(), parentId: dialog.parentId ?? null });
          break;
        case 'renameFolder': await api.put(`/api/folders/${dialog.id}`, { name: dialogValue.trim() || '未命名文件夹' }); break;
        case 'moveFolder': await api.put(`/api/folders/${dialog.id}`, { parentId: dialogTarget === 'root' ? null : Number(dialogTarget) }); break;
        case 'renameDoc': await api.put(`/api/documents/${dialog.id}`, { title: dialogValue.trim() || '未命名文档' }); if (draft?.id === dialog.id) updateDraft({ title: dialogValue.trim() || '未命名文档' }); break;
        case 'moveDoc': await api.put(`/api/documents/${dialog.id}`, { folderId: dialogTarget === 'root' ? null : Number(dialogTarget) }); break;
        case 'newDoc': {
          const doc = await api.post<Document>('/api/documents', {
            title: dialogValue.trim() || '未命名文档', mode: dialogMode, folderId: dialog.parentId ?? null,
          });
          await loadTree();
          setDialog(null);
          navigate(`/knowledge/${doc.id}`);
          return;
        }
      }
      await loadTree();
      setDialog(null);
      setError('');
    } catch (e) { setError((e as Error).message); }
  };

  const deleteDoc = async (id: number, title: string) => {
    if (!window.confirm(`确定删除文档「${title}」吗？此操作不可撤销。`)) return;
    try { await api.del(`/api/documents/${id}`); await loadTree(); if (draft?.id === id) navigate('/knowledge'); }
    catch (e) { setError((e as Error).message); }
  };
  const deleteFolder = async (id: number, name: string) => {
    if (!window.confirm(`确定删除文件夹「${name}」吗？\n其中的文档与子文件夹将移至上级目录。`)) return;
    try { await api.del(`/api/folders/${id}`); await loadTree(); }
    catch (e) { setError((e as Error).message); }
  };
  /** 导入时按扩展名自动识别文档格式（未知扩展名按纯文本处理）。 */
  const importFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const doc = await api.post<Document>('/api/documents', {
          title: file.name.replace(/\.[^.]+$/, '') || '导入文档',
          mode: modeFromFileName(file.name),
          content: String(reader.result || ''), folderId: null,
        });
        await loadTree();
        navigate(`/knowledge/${doc.id}`);
      } catch (e) { setError((e as Error).message); }
    };
    reader.readAsText(file);
  };
  /** 导出按格式使用对应扩展名与 MIME；富文本补充 HTML 外壳。 */
  const exportDocument = (d: { title: string; content: string; mode: EditorMode }) => {
    const meta = DOC_FORMAT_MAP[d.mode] || DOC_FORMAT_MAP.plaintext;
    const content = d.mode === 'richtext'
      ? `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(d.title)}</title></head><body>${d.content}</body></html>`
      : d.content;
    download(`${d.title}.${meta.ext}`, content, meta.mime);
  };
  const exportDoc = () => { if (draft) exportDocument(draft); };

  /** 生成 PDF：先把文档渲染成打印页，再交给本机浏览器的无头打印引擎。 */
  const exportPdf = (d: { id?: number; title: string; content: string; mode: EditorMode }) => {
    if (pdfBusyRef.current) return;
    if (d.mode === 'mindmap') { setError('脑图暂不支持导出 PDF，可用脑图页的「导出」下载 Markdown / JSON'); return; }
    const source = draft && d.id !== undefined && draft.id === d.id ? draft : d;
    pdfBusyRef.current = true;
    setPdfBusy(true);
    setError('');
    setPdfJob({
      title: source.title || '未命名文档',
      content: source.mode === 'richtext' ? sanitizeRichHtml(source.content) : source.content,
      mode: source.mode,
    });
  };

  useEffect(() => {
    if (!pdfJob) return;
    let cancelled = false;
    const run = async () => {
      try {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const inner = pdfRef.current?.innerHTML;
        if (!inner) throw new Error('打印页尚未准备好，请重试');
        const res = await fetch('/api/export/pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: pdfJob.title, html: buildPdfHtml(inner, pdfJob.title) }),
        });
        if (!res.ok) {
          let message = `导出失败（HTTP ${res.status}）`;
          try {
            const payload = await res.json() as { error?: string };
            if (payload.error) message = payload.error;
          } catch { /* 非 JSON 错误 */ }
          throw new Error(message);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(pdfJob.title || '未命名文档').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80)}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) {
          pdfBusyRef.current = false;
          setPdfBusy(false);
          setPdfJob(null);
        }
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [pdfJob]);

  const tree = useMemo(() => buildTree(folders, docs), [folders, docs]);
  const selectDoc = (id: number) => { if (docId !== id) navigate(`/knowledge/${id}`); };
  const toggleFolder = (id: number) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const folderMenu = (id: number, name: string, depth: number) => (
    <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
      <button type="button" title="在此新建文档" onClick={() => openDialog({ type: 'newDoc', parentId: id }, '未命名文档')} className="p-1 rounded hover:bg-[var(--bg-active)]"><FilePlus2 size={12} className="text-[var(--accent)]" /></button>
      {depth < MAX_FOLDER_DEPTH - 1 && <button type="button" title="新建子文件夹" onClick={() => openDialog({ type: 'newFolder', parentId: id })} className="p-1 rounded hover:bg-[var(--bg-active)]"><FolderPlus size={12} /></button>}
      <button type="button" title="重命名" onClick={() => openDialog({ type: 'renameFolder', id }, name)} className="p-1 rounded hover:bg-[var(--bg-active)]"><Pencil size={12} /></button>
      <button type="button" title="移动到" onClick={() => openDialog({ type: 'moveFolder', id }, '', String(folders.find((f) => f.id === id)?.parentId ?? 'root'))} className="p-1 rounded hover:bg-[var(--bg-active)]"><Move size={12} /></button>
      <button type="button" title="删除" onClick={() => void deleteFolder(id, name)} className="p-1 rounded hover:bg-red-50 text-[var(--danger)]"><Trash2 size={12} /></button>
    </span>
  );

  const docItem = (doc: Document, depth: number) => (
    <div key={doc.id}
      className={`group flex items-center gap-1.5 py-1.5 pr-1 rounded-md cursor-pointer text-sm mb-0.5 ${draft?.id === doc.id ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'}`}
      style={{ paddingLeft: `${depth * 14 + 8}px` }}
      onClick={() => selectDoc(doc.id)}>
      {['markdown', 'json', 'csv', 'xml', 'yaml', 'html', 'sql'].includes(doc.mode)
        ? <FileCode2 size={13} className="text-[var(--text-tertiary)] shrink-0" />
        : doc.mode === 'mindmap'
          ? <Network size={13} className="text-[var(--accent)] shrink-0" />
          : <FileText size={13} className="text-[var(--text-tertiary)] shrink-0" />}
      <span className="flex-1 truncate text-xs">{doc.title}</span>
      <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">{SHORT_LABEL[doc.mode] || formatExt(doc.mode).toUpperCase()}</span>
      <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
        <button type="button" title="重命名" onClick={() => openDialog({ type: 'renameDoc', id: doc.id }, doc.title)} className="p-0.5 rounded hover:bg-[var(--bg-active)]"><Pencil size={11} /></button>
        <button type="button" title="移动到" onClick={() => openDialog({ type: 'moveDoc', id: doc.id }, '', String(doc.folderId ?? 'root'))} className="p-0.5 rounded hover:bg-[var(--bg-active)]"><Move size={11} /></button>
        <button type="button" title="导出" onClick={() => exportDocument(doc)} className="p-0.5 rounded hover:bg-[var(--bg-active)]"><Download size={11} /></button>
        <button type="button" title={doc.mode === 'mindmap' ? '脑图暂不支持 PDF' : '导出 PDF'} disabled={doc.mode === 'mindmap'}
          onClick={() => exportPdf(doc)} className="p-0.5 rounded hover:bg-[var(--bg-active)] disabled:opacity-30"><FileDown size={11} /></button>
        <button type="button" title="删除" onClick={() => void deleteDoc(doc.id, doc.title)} className="p-0.5 rounded hover:bg-red-50 text-[var(--danger)]"><Trash2 size={11} /></button>
      </span>
    </div>
  );

  const folderNode = (node: FolderTreeNode): ReactNode => {
    const isOpen = expanded.has(node.folder.id);
    return (
      <div key={node.folder.id}>
        <div className="group flex items-center gap-1 py-1.5 pr-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          style={{ paddingLeft: `${node.depth * 14 + 8}px` }} onClick={() => toggleFolder(node.folder.id)}>
          <span className="w-4 shrink-0 text-[var(--text-tertiary)]">{isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
          {isOpen ? <FolderOpen size={14} className="text-[var(--accent)] shrink-0" /> : <FolderIcon size={14} className="text-[var(--accent)] shrink-0" />}
          <span className="flex-1 text-xs font-medium truncate">{node.folder.name}</span>
          {folderMenu(node.folder.id, node.folder.name, node.depth)}
        </div>
        {isOpen && (
          <div>
            {node.children.map(folderNode)}
            {node.documents.map((d) => docItem(d, node.depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const dialogTitle: Record<DialogType, string> = {
    newFolder: '新建文件夹', renameFolder: '重命名文件夹', moveFolder: '移动文件夹',
    renameDoc: '重命名文档', moveDoc: '移动文档', newDoc: '新建文档',
  };

  return (
    <div className="flex gap-3 h-[calc(100vh-92px)] min-h-[560px]">
      {/* 文件夹树 */}
      {collapsed ? (
        <aside className="w-11 shrink-0 bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md flex flex-col items-center py-3 gap-2">
          <IconButton title="展开侧栏" onClick={() => setCollapsed(false)}><BookOpen size={17} /></IconButton>
          <IconButton title="新建文档" onClick={() => openDialog({ type: 'newDoc', parentId: null }, '未命名文档')}><Plus size={17} /></IconButton>
        </aside>
      ) : (
        <aside className="w-[240px] shrink-0 bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md flex flex-col overflow-hidden">
          <div className="px-3 pt-3 pb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold"><BookOpen size={16} className="text-[var(--accent)]" />在线笔记</div>
            <IconButton title="收起侧栏" onClick={() => setCollapsed(true)}><X size={14} /></IconButton>
          </div>
          <div className="px-3 pb-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索文档标题与内容…" className="pl-8 h-8 py-0 text-xs" />
            </div>
          </div>
          <div className="px-3 pb-2 flex gap-2">
            <Button variant="soft" className="flex-1 !text-[11px] !px-1.5 !gap-1" onClick={() => openDialog({ type: 'newDoc', parentId: null }, '未命名文档')}><Plus size={13} />新建</Button>
            <Button variant="soft" className="flex-1 !text-[11px] !px-1.5 !gap-1" onClick={() => fileRef.current?.click()}><Upload size={13} />导入</Button>
            <Button variant="soft" className="flex-1 !text-[11px] !px-1.5 !gap-1" onClick={() => openDialog({ type: 'newFolder', parentId: null })}><FolderPlus size={13} />文件夹</Button>
            <input ref={fileRef} type="file" accept=".md,.markdown,.txt,.html,.htm,.json,.csv,.tsv,.xml,.yaml,.yml,.sql" className="hidden" onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-2 border-t border-[var(--border)] pt-2">
            {query.trim() ? (
              docs.length ? docs.map((d) => docItem(d, 0)) : <p className="text-xs text-center text-[var(--text-tertiary)] py-8">没有匹配的文档</p>
            ) : (
              <>
                {tree.roots.map(folderNode)}
                {tree.rootDocs.map((d) => docItem(d, 0))}
                {!tree.roots.length && !tree.rootDocs.length && <p className="text-xs text-center text-[var(--text-tertiary)] py-8">暂无内容，点击上方按钮创建</p>}
              </>
            )}
          </div>
          <div className="px-3 py-2 border-t border-[var(--border)] text-[11px] text-[var(--text-tertiary)] flex justify-between">
            <span>{folders.length} 个文件夹</span><span>{docs.length} 篇文档</span><span>最多 {MAX_FOLDER_DEPTH} 层</span>
          </div>
        </aside>
      )}

      {/* 编辑器主区 */}
      <section className="flex-1 min-w-0 flex flex-col">
        {error && <Alert tone="red">{error}</Alert>}
        {!draft ? (
          <div className="wb-card flex-1 flex items-center justify-center">
            <EmptyState icon={<FileText size={28} />} title="选择一篇文档开始编辑"
              description="左侧可新建文件夹与文档，支持纯文本、富文本、Markdown、JSON、CSV、XML、YAML、HTML、SQL、脑图共 10 种格式，内容 500ms 防抖自动保存。"
              action={<Button variant="primary" onClick={() => openDialog({ type: 'newDoc', parentId: null }, '未命名文档')}><Plus size={14} />新建文档</Button>} />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <input value={draft.title} onChange={(e) => updateDraft({ title: e.target.value })}
                className="flex-1 min-w-[180px] text-lg font-semibold bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--accent)] outline-none px-1 py-1" />
              <Badge tone={saveState === 'error' ? 'red' : saveState === 'saving' ? 'amber' : 'green'}>
                {saveState === 'saving' ? '保存中…' : saveState === 'error' ? '保存失败' : '已保存'}
              </Badge>
              <Select value={draft.mode} onChange={(e) => {
                const mode = e.target.value as EditorMode;
                if (mode === draft.mode) return;
                if (!window.confirm('切换格式不会自动转换已有内容，是否继续？')) return;
                updateDraft({ mode });
              }} className="!w-44 shrink-0" title="切换文档格式">
                {DOC_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}（.{f.ext}）</option>)}
              </Select>
              <Button onClick={exportDoc}><Download size={13} />导出</Button>
              <Button variant="soft" disabled={pdfBusy || draft.mode === 'mindmap'} onClick={() => exportPdf(draft)}
                title={draft.mode === 'mindmap' ? '脑图暂不支持导出 PDF' : '导出为 PDF（A4）'}>
                <FileDown size={13} />{pdfBusy ? '生成中…' : '导出 PDF'}
              </Button>
              <Button variant="danger" onClick={() => void deleteDoc(draft.id, draft.title)}><Trash2 size={13} />删除</Button>
            </div>
            <div className="flex-1 min-h-0">
              <Suspense fallback={<Spinner label="正在加载编辑器..." />}>
                {draft.mode === 'mindmap'
                  ? <MindMapCanvas key={`${draft.id}-mm`} className="h-full min-h-[420px] rounded-md border border-[var(--border)]"
                    content={draft.content} title={draft.title} onChange={(v) => updateDraft({ content: v })} />
                  : draft.mode === 'richtext'
                    ? <RichTextEditor key={`${draft.id}-rt`} content={draft.content} onChange={(v) => updateDraft({ content: v })} />
                    : draft.mode === 'markdown'
                      ? <MarkdownEditor key={`${draft.id}-md`} content={draft.content} onChange={(v) => updateDraft({ content: v })} />
                      : <CodeEditor key={`${draft.id}-${draft.mode}`} mode={draft.mode} content={draft.content} onChange={(v) => updateDraft({ content: v })} />}
              </Suspense>
            </div>
            <div className="mt-2 text-[11px] text-[var(--text-tertiary)]">
              {DOC_FORMAT_MAP[draft.mode]?.label || '文档'} · 自动保存已启用（500ms 防抖） · 数据位于本地 SQLite
              {draft.mode === 'mindmap' && ' · 也可在「思维导图」页全屏编辑'}
            </div>
          </>
        )}
      </section>

      {/* 通用对话框 */}
      <Modal open={!!dialog} title={dialog ? dialogTitle[dialog.type] : ''} onClose={() => setDialog(null)}
        footer={<><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" onClick={() => void confirmDialog()}>确定</Button></>}>
        {dialog && (
          <div className="space-y-4">
            {(dialog.type === 'newFolder' || dialog.type === 'renameFolder' || dialog.type === 'renameDoc' || dialog.type === 'newDoc') && (
              <label className="block">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">名称</span>
                <Input value={dialogValue} onChange={(e) => setDialogValue(e.target.value)} autoFocus
                  onKeyDown={(e) => { if (e.key === 'Enter') void confirmDialog(); }} />
              </label>
            )}
            {dialog.type === 'newDoc' && (
              <label className="block">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">文档格式</span>
                <Select value={dialogMode} onChange={(e) => setDialogMode(e.target.value as EditorMode)}>
                  {DOC_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}（.{f.ext}）· {f.description}</option>)}
                </Select>
              </label>
            )}
            {(dialog.type === 'moveFolder' || dialog.type === 'moveDoc') && (
              <label className="block">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">目标位置</span>
                <Select value={dialogTarget} onChange={(e) => setDialogTarget(e.target.value)}>
                  <option value="root">根目录</option>
                  {folders.filter((f) => f.id !== dialog.id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
                <span className="block mt-1 text-[11px] text-[var(--text-tertiary)]">服务端会校验层级上限与循环引用</span>
              </label>
            )}
          </div>
        )}
      </Modal>

      {pdfJob && <PdfSheet doc={pdfJob} innerRef={pdfRef} />}
    </div>
  );
}
