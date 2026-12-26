/**
 * 思维导图页：左侧直接复用在线笔记的文件夹 / 文档树，右侧是 simple-mind-map 画布。
 * 脑图不单独存储——它就是在线笔记里 mode='mindmap' 的文档，读写全部走 /api/documents。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Network, Plus, Sparkles, Trash2,
} from 'lucide-react';
import { useRouter } from '../../router';
import { api } from '../../lib/api';
import { cx } from '../../lib/utils';
import { Button, EmptyState } from '../../components/ui';
import type { Document, Folder as DocFolder, FolderTreeNode } from '../../types';
import { blankData, canConvert, convertToData } from './smap';
import MindMapCanvas from './MindMapCanvas';

function buildTree(folders: DocFolder[], docs: Document[]) {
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

export default function MindMap({ docId }: { docId: number | null }) {
  const { navigate } = useRouter();
  const [folders, setFolders] = useState<DocFolder[]>([]);
  const [docs, setDocs] = useState<Document[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ id: number; content: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadTree = useCallback(async () => {
    const [f, d] = await Promise.all([
      api.get<DocFolder[]>('/api/folders'),
      api.get<Document[]>('/api/documents'),
    ]);
    setFolders(f);
    setDocs(d);
    setOpen((prev) => (prev.size ? prev : new Set(f.map((x) => x.id))));
  }, []);

  useEffect(() => {
    loadTree().catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, [loadTree]);

  const current = useMemo(() => docs.find((d) => d.id === docId) || null, [docs, docId]);
  const isMindmap = current?.mode === 'mindmap';

  // 没指定文档时自动打开最近一张脑图；指定的文档被删掉了则回退到最近一张
  useEffect(() => {
    if (loading || !docs.length) return;
    const mindmaps = docs.filter((d) => d.mode === 'mindmap');
    if (!docId) {
      if (mindmaps.length) navigate(`/mindmap/${mindmaps[0].id}`);
      return;
    }
    if (!docs.some((d) => d.id === docId) && mindmaps.length) navigate(`/mindmap/${mindmaps[0].id}`);
  }, [loading, docs, docId, navigate]);

  /* ── 保存：500ms 防抖 ── */
  const commit = useCallback(async () => {
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    setSaveState('saving');
    try {
      const saved = await api.put<Document>(`/api/documents/${job.id}`, { content: job.content });
      setDocs((prev) => prev.map((d) => (d.id === job.id ? { ...d, content: saved.content, updatedAt: saved.updatedAt } : d)));
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      setError((e as Error).message);
    }
  }, []);

  const schedule = useCallback((id: number, content: string) => {
    pending.current = { id, content };
    setSaveState('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void commit(); }, 500);
  }, [commit]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await commit();
  }, [commit]);

  // 切换文档前先落盘，避免丢掉最后的编辑
  const selectDoc = async (doc: Document) => {
    if (doc.id === docId) return;
    await flush();
    navigate(`/mindmap/${doc.id}`);
  };

  useEffect(() => () => { void flush(); }, [flush]);

  /* ── 新建 / 转脑图 / 删除 ── */
  const createBlank = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await flush();
      const created = await api.post<Document>('/api/documents', {
        title: '未命名脑图',
        mode: 'mindmap',
        content: JSON.stringify(blankData('中心主题')),
      });
      await loadTree();
      navigate(`/mindmap/${created.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const convertDoc = async (doc: Document) => {
    if (busy || !canConvert(doc.mode)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const full = await api.get<Document>(`/api/documents/${doc.id}`);
      const data = convertToData(full.mode, full.content, full.title);
      const created = await api.post<Document>('/api/documents', {
        title: `${doc.title}（脑图）`,
        mode: 'mindmap',
        folderId: doc.folderId,
        content: JSON.stringify(data),
      });
      await loadTree();
      setNotice(`已生成「${created.title}」，原文档保持不变`);
      navigate(`/mindmap/${created.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeDoc = async (doc: Document) => {
    if (!window.confirm(`确定删除「${doc.title}」吗？删除后无法恢复。`)) return;
    try {
      if (pending.current?.id === doc.id) pending.current = null;
      await api.del(`/api/documents/${doc.id}`);
      const rest = docs.filter((d) => d.id !== doc.id);
      await loadTree();
      if (docId === doc.id) {
        const next = rest.find((d) => d.mode === 'mindmap');
        navigate(next ? `/mindmap/${next.id}` : '/mindmap');
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /* ── 树 ── */
  const tree = useMemo(() => buildTree(folders, docs), [folders, docs]);
  const mindmapCount = docs.filter((d) => d.mode === 'mindmap').length;

  const renderDoc = (doc: Document) => (
    <div key={doc.id}
      className={cx('group flex items-center gap-1 rounded px-1.5 py-1 cursor-pointer',
        doc.id === docId ? 'bg-[var(--accent-light)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]')}
      onClick={() => void selectDoc(doc)}>
      {doc.mode === 'mindmap'
        ? <Network size={12} className="shrink-0" />
        : <FileText size={12} className="shrink-0 text-[var(--text-tertiary)]" />}
      <span className={cx('min-w-0 flex-1 truncate text-xs', doc.mode === 'mindmap' ? '' : 'text-[var(--text-secondary)]')}
        title={doc.title}>{doc.title}</span>
      {doc.mode === 'mindmap' && (
        <button type="button" title="删除脑图" aria-label="删除脑图"
          className="p-0.5 rounded opacity-40 group-hover:opacity-100 hover:bg-white hover:text-[var(--danger)]"
          onClick={(e) => { e.stopPropagation(); void removeDoc(doc); }}>
          <Trash2 size={11} />
        </button>
      )}
    </div>
  );

  const renderNode = (node: FolderTreeNode) => {
    const isOpen = open.has(node.folder.id);
    return (
      <div key={node.folder.id}>
        <div className="group flex items-center gap-1 rounded px-1.5 py-1 cursor-pointer hover:bg-[var(--bg-hover)]"
          onClick={() => setOpen((prev) => {
            const next = new Set(prev);
            if (next.has(node.folder.id)) next.delete(node.folder.id);
            else next.add(node.folder.id);
            return next;
          })}>
          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {isOpen
            ? <FolderOpen size={12} className="text-[var(--accent)]" />
            : <Folder size={12} className="text-[var(--text-tertiary)]" />}
          <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-primary)]" title={node.folder.name}>{node.folder.name}</span>
          <span className="text-[10px] text-[var(--text-tertiary)]">{node.documents.length || ''}</span>
        </div>
        {isOpen && (
          <div className="pl-3">
            {node.documents.map(renderDoc)}
            {node.children.map(renderNode)}
          </div>
        )}
      </div>
    );
  };

  const saveLabel = saveState === 'saving' ? '保存中…' : saveState === 'error' ? '保存失败' : '已保存';

  return (
    <div className="-mx-3 md:-mx-5 -my-4 h-[calc(100vh-56px)] min-h-[560px] flex bg-white">
      <aside className="w-[250px] shrink-0 border-r border-[var(--border)] flex flex-col bg-[var(--bg-sidebar)]">
        <div className="px-3 pt-3 pb-2 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
              <Network size={15} className="text-[var(--accent)]" />思维导图
            </div>
            <Button variant="soft" className="h-7 px-2 text-xs" onClick={() => void createBlank()} disabled={busy}>
              <Plus size={13} />新建
            </Button>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">脑图就是在「在线笔记」里的普通文档，改动自动保存</p>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
          {loading && <p className="px-2 py-3 text-xs text-[var(--text-tertiary)]">加载中...</p>}
          {!loading && !docs.length && (
            <p className="px-2 py-6 text-xs leading-relaxed text-[var(--text-tertiary)]">
              笔记里还没有文档。点右上「新建」创建一张空脑图，或到在线笔记里先写一篇 Markdown 再转过来。
            </p>
          )}
          {tree.rootDocs.map(renderDoc)}
          {tree.roots.map(renderNode)}
        </div>
        <div className="shrink-0 border-t border-[var(--border)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
          {error ? <span className="text-[var(--danger)]">{error}</span>
            : notice ? <span className="text-[var(--accent)]">{notice}</span>
              : <>共 {mindmapCount} 张脑图 · 内核 simple-mind-map<br />Markdown / JSON 文档可转脑图</>}
        </div>
      </aside>

      <section className="flex-1 min-w-0 flex flex-col">
        {current ? (
          <>
            <div className="shrink-0 flex items-center gap-2 px-3 h-11 border-b border-[var(--border)]">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate" title={current.title}>{current.title}</span>
              {isMindmap && (
                <span className={cx('text-[11px]', saveState === 'error' ? 'text-[var(--danger)]' : 'text-[var(--text-tertiary)]')}>
                  {saveLabel}
                </span>
              )}
              <span className="ml-auto flex items-center gap-2">
                {!isMindmap && canConvert(current.mode) && (
                  <Button variant="soft" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void convertDoc(current)}>
                    <Sparkles size={13} />转为脑图
                  </Button>
                )}
                {!isMindmap && !canConvert(current.mode) && (
                  <span className="text-[11px] text-[var(--text-tertiary)]">该格式暂不支持转脑图</span>
                )}
              </span>
            </div>
            {isMindmap ? (
              <MindMapCanvas key={current.id} className="flex-1 min-h-0" content={current.content}
                title={current.title} onChange={(next) => schedule(current.id, next)} />
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <EmptyState icon={<Sparkles size={28} />} title="这是一篇笔记，还不是脑图"
                  description={canConvert(current.mode)
                    ? '点右上「转为脑图」会在同一文件夹下新建一张脑图，原文档保留不变。'
                    : '只有 Markdown / JSON 文档可以直接转成脑图。'}
                  action={canConvert(current.mode)
                    ? <Button variant="primary" disabled={busy} onClick={() => void convertDoc(current)}><Sparkles size={14} />转为脑图</Button>
                    : undefined} />
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState icon={<Network size={28} />} title="还没有打开脑图"
              description="左侧选一张脑图开始编辑，或新建一张空白的。"
              action={<Button variant="primary" onClick={() => void createBlank()} disabled={busy}><Plus size={14} />新建脑图</Button>} />
          </div>
        )}
      </section>
    </div>
  );
}
