/**
 * 脑图编辑器：simple-mind-map 的 React 封装。
 * 只负责画布 + 工具栏，保存交给上层（500ms 防抖后 PUT /api/documents/:id）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, Download, Expand, Maximize2, Minus, Plus, Redo2, Undo2,
} from 'lucide-react';
import MindMap from 'simple-mind-map';
import Drag from 'simple-mind-map/src/plugins/Drag';
import KeyboardNavigation from 'simple-mind-map/src/plugins/KeyboardNavigation';
import Select from 'simple-mind-map/src/plugins/Select';
import 'simple-mind-map/dist/simpleMindMap.esm.css';
import { cx } from '../../lib/utils';
import { LAYOUTS, dataToMarkdown, parseData, type SmapData } from './smap';

MindMap.usePlugin(Drag).usePlugin(KeyboardNavigation).usePlugin(Select);

interface Props {
  content: string;
  title: string;
  /** 画布数据变化（已序列化成 JSON 字符串），上层做防抖保存 */
  onChange?: (next: string) => void;
  className?: string;
}

function download(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const safeName = (name: string) => (name || '脑图').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);

export default function MindMapCanvas({ content, title, onChange, className }: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mmRef = useRef<any>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const layoutRef = useRef('logicalStructure');
  const [layout, setLayout] = useState(layoutRef.current);
  const [menu, setMenu] = useState<'none' | 'layout' | 'export'>('none');
  const [error, setError] = useState('');

  // 只取首帧内容；之后的内容变化由画布自己产生，不再回灌
  const initial: SmapData = useMemo(() => parseData(content, title), []);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    let ready = false;
    let mm: any = null;
    const snapshot = () => {
      try {
        const data = mm?.getData?.(true);
        return data ? JSON.stringify({ ...data, layout: layoutRef.current }) : '';
      } catch {
        return '';
      }
    };
    try {
      mm = new MindMap({
        el,
        // simple-mind-map 的 data 选项要的就是根节点本身（{data, children}）
        data: initial.root || null,
        layout: initial.layout,
        theme: 'default',
        mousewheelAction: 'zoom',
        textAutoWrapWidth: 380,
      });
      mmRef.current = mm;
      layoutRef.current = initial.layout;
      setLayout(initial.layout);
      mm.on('data_change', () => {
        if (!ready || !changeRef.current) return;
        const next = snapshot();
        if (next) changeRef.current(next);
      });
      setTimeout(() => {
        ready = true;
        // 容器尺寸在 flex 布局稳定后才准确，先刷新再居中
        mm?.resize?.();
        mm?.view?.fit?.();
      }, 300);
    } catch (e) {
      setError((e as Error).message || '脑图初始化失败');
    }
    const onResize = () => mmRef.current?.resize?.();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => mmRef.current?.resize?.());
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      try { mm?.destroy?.(); } catch { /* 忽略销毁异常 */ }
      mmRef.current = null;
    };
    // 文档切换由父组件的 key 控制，这里只初始化一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyLayout = (value: string) => {
    layoutRef.current = value;
    setLayout(value);
    const mm = mmRef.current;
    if (!mm) return;
    mm.setLayout?.(value);
    setTimeout(() => {
      mm.resize?.();
      mm.view?.fit?.();
      // 布局属于视图配置，不会触发 data_change，这里主动回写一次
      try {
        const data = mm.getData(true);
        changeRef.current?.(JSON.stringify({ ...data, layout: value }));
      } catch { /* 忽略序列化失败 */ }
    }, 450);
  };

  const exportAs = (kind: 'md' | 'json') => {
    const mm = mmRef.current;
    if (!mm) return;
    let data: any = null;
    try { data = mm.getData(true); } catch { data = null; }
    if (!data) return;
    if (kind === 'json') {
      download(`${safeName(title)}.json`, JSON.stringify({ ...data, layout }, null, 2), 'application/json;charset=utf-8');
    } else {
      download(`${safeName(title)}.md`, dataToMarkdown(data as SmapData), 'text/markdown;charset=utf-8');
    }
    setMenu('none');
  };

  const btn = 'inline-flex items-center gap-1 h-7 px-2 rounded text-xs whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40';

  return (
    <div className={cx('flex flex-col min-h-0 bg-white', className)}>
      <div className="shrink-0 relative flex flex-wrap items-center gap-1 px-2 py-1 min-h-10 border-b border-[var(--border)] bg-[var(--bg-sidebar)]">
        <div className="relative shrink-0">
          <button type="button" className={btn} onClick={() => setMenu(menu === 'layout' ? 'none' : 'layout')}>
            {LAYOUTS.find((l) => l.value === layout)?.label || '布局'}
            <ChevronDown size={12} />
          </button>
          {menu === 'layout' && (
            <div className="absolute z-20 left-0 top-8 w-44 rounded-md border border-[var(--border)] bg-white shadow-lg py-1">
              {LAYOUTS.map((item) => (
                <button key={item.value} type="button"
                  className={cx('block w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]',
                    item.value === layout ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]')}
                  onClick={() => { applyLayout(item.value); setMenu('none'); }}>
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="w-px h-4 bg-[var(--border)] mx-1 shrink-0" />
        <button type="button" className={btn} title="展开全部" aria-label="展开全部" onClick={() => mmRef.current?.expandAll?.()}>
          <Expand size={13} />
        </button>
        <button type="button" className={btn} title="收起全部" aria-label="收起全部" onClick={() => mmRef.current?.unexpandAll?.()}>
          <Expand size={13} className="rotate-180" />
        </button>
        <span className="w-px h-4 bg-[var(--border)] mx-1 shrink-0" />
        <button type="button" className={btn} title="撤销（Ctrl+Z）" aria-label="撤销" onClick={() => mmRef.current?.undo?.()}>
          <Undo2 size={13} />
        </button>
        <button type="button" className={btn} title="重做（Ctrl+Y）" aria-label="重做" onClick={() => mmRef.current?.redo?.()}>
          <Redo2 size={13} />
        </button>
        <span className="w-px h-4 bg-[var(--border)] mx-1 shrink-0" />
        <button type="button" className={btn} title="放大" aria-label="放大" onClick={() => mmRef.current?.view?.enlarge?.()}>
          <Plus size={13} />
        </button>
        <button type="button" className={btn} title="缩小" aria-label="缩小" onClick={() => mmRef.current?.view?.narrow?.()}>
          <Minus size={13} />
        </button>
        <button type="button" className={btn} title="适应画布" aria-label="适应画布" onClick={() => mmRef.current?.view?.fit?.()}>
          <Maximize2 size={13} />
        </button>
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <div className="relative">
            <button type="button" className={btn} onClick={() => setMenu(menu === 'export' ? 'none' : 'export')}>
              <Download size={13} />导出<ChevronDown size={12} />
            </button>
            {menu === 'export' && (
              <div className="absolute z-20 right-0 top-8 w-36 rounded-md border border-[var(--border)] bg-white shadow-lg py-1">
                <button type="button" className="block w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                  onClick={() => exportAs('md')}>导出 Markdown</button>
                <button type="button" className="block w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                  onClick={() => exportAs('json')}>导出 JSON</button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
        <div ref={elRef} className="absolute inset-0" />
        {error && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--danger)]">{error}</div>
        )}
      </div>
    </div>
  );
}
