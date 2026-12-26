import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BookOpen, ChefHat, ChevronsLeft, ChevronsRight, FlaskConical,
  LayoutDashboard, Menu, Search, Send, Settings2, Wrench, X, ChevronRight, FileText,
  KanbanSquare, FolderKanban, Network,
} from 'lucide-react';
import { useRouter } from '../router';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/useApi';
import { cx } from '../lib/utils';
import { formatLabel, type AppSettings, type SearchResult } from '../types';
import { getTool, PHASE1_TOOLS } from '../features/tools/registry';
import { ToolIcon } from '../features/tools/icons';
import { IconButton, Badge } from './ui';

const NAV = [
  { key: '', label: '工作台首页', icon: LayoutDashboard, path: '/' },
  { key: 'tools', label: '在线工具箱', icon: Wrench, path: '/tools' },
  { key: 'api-client', label: 'API 调试', icon: Send, path: '/api-client' },
  { key: 'knowledge', label: '在线笔记', icon: BookOpen, path: '/knowledge' },
  { key: 'tasks', label: '任务看板', icon: KanbanSquare, path: '/tasks' },
  { key: 'cyberchef', label: 'CyberChef', icon: ChefHat, path: '/cyberchef' },
  { key: 'mindmap', label: '思维导图', icon: Network, path: '/mindmap' },
  { key: 'settings', label: '设置与备份', icon: Settings2, path: '/settings' },
] as const;

const SIDEBAR_KEY = 'wb.sidebar.collapsed';

/** HTTP 请求测试已升级为独立 API 调试模块，旧工具地址也落到新页面。 */
function toolPath(slug: string): string {
  return slug === 'http-tester' ? '/api-client' : `/tools/${slug}`;
}

function currentNav(segments: string[]) {
  if (segments[0] === 'tools' && segments[1] === 'http-tester') return 'api-client';
  if (segments[0] === 'settings') return 'settings';
  if (!segments.length) return '';
  return segments[0];
}

export function AppShell({ children }: { children: ReactNode }) {
  const { route, navigate } = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) === '1'; } catch { return false; }
  });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const active = currentNav(route.segments);
  const settings = useApi<AppSettings>('/api/settings', [route.path]);
  const favoriteTools = (settings.data?.favoriteTools || '')
    .split(',').map((s) => s.trim()).filter(Boolean)
    .map((slug) => getTool(slug)).filter(Boolean) as NonNullable<ReturnType<typeof getTool>>[];
  // 移动端抽屉始终展开完整侧栏；桌面端按收起状态渲染纯图标模式
  const compact = collapsed && !mobileOpen;

  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0'); } catch { /* 忽略隐私模式限制 */ }
  }, [collapsed]);

  useEffect(() => {
    const refreshFavorites = () => settings.refresh();
    window.addEventListener('wb:settings-changed', refreshFavorites);
    return () => window.removeEventListener('wb:settings-changed', refreshFavorites);
  }, [settings.refresh]);

  useEffect(() => {
    if (!query.trim()) { setResults(null); return; }
    const timer = setTimeout(() => {
      api.get<SearchResult>(`/api/search${qs({ q: query.trim() })}`)
        .then(setResults)
        .catch(() => setResults(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const toolMatches = useMemo(() => {
    const k = query.trim().toLowerCase();
    if (!k) return [];
    return PHASE1_TOOLS.filter((t) => `${t.name}${t.slug}${t.description}`.toLowerCase().includes(k)).slice(0, 5);
  }, [query]);

  const go = (path: string) => {
    navigate(path);
    setMobileOpen(false);
    setSearchOpen(false);
    setQuery('');
  };

  const totalHits = (results?.documents.length || 0) + (results?.tasks.length || 0) + (results?.projects.length || 0) + toolMatches.length;
  const title = NAV.find((n) => n.key === active)?.label || '测试工程师个人工作台';

  const navButton = (key: string, label: string, Icon: typeof Wrench, path: string, badge?: number) => {
    const isActive = active === key;
    return (
      <button key={key} type="button" onClick={() => go(path)}
        title={compact ? label : undefined} aria-label={label}
        className={cx('w-full flex items-center rounded-md text-sm text-left relative',
          compact ? 'justify-center py-2.5' : 'gap-2.5 px-3 py-2',
          isActive ? 'bg-[var(--accent-light)] text-[var(--accent)] font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]')}>
        <Icon size={16} className="shrink-0" />
        {!compact && <span className="flex-1">{label}</span>}
        {!!badge && (compact
          ? <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-[var(--danger)]" />
          : <Badge tone="red">{badge}</Badge>)}
      </button>
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-primary)]">
      {/* 侧边栏：桌面可收起为纯图标；移动端为抽屉 */}
      {mobileOpen && <div className="fixed inset-0 bg-black/20 z-30 md:hidden" onClick={() => setMobileOpen(false)} />}
      <aside className={cx(
        'shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border)] flex-col z-40 transition-[width] duration-200',
        compact ? 'w-[64px]' : 'w-[240px]',
        mobileOpen ? 'fixed inset-y-0 left-0 flex' : 'hidden md:flex'
      )}>
        <div className={cx('pt-4 pb-3 flex items-center', compact ? 'flex-col gap-2 px-0' : 'px-4 justify-between')}>
          <div className={cx('flex items-center', compact ? '' : 'gap-2.5')}>
            <div className="w-9 h-9 rounded-md bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
              <FlaskConical size={19} />
            </div>
            {!compact && (
              <div className="min-w-0">
                <div className="text-[14px] font-semibold leading-tight truncate">测试工程师工作台</div>
                <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">本地 · 单进程 · 离线可用</div>
              </div>
            )}
          </div>
          <div className={compact ? 'hidden' : 'md:hidden'}>
            <IconButton title="收起" onClick={() => setMobileOpen(false)}><X size={16} /></IconButton>
          </div>
        </div>

        {/* 收起 / 展开切换 */}
        <div className={cx('pb-2', compact ? 'flex justify-center px-0' : 'px-3')}>
          <button type="button"
            onClick={() => compact ? setCollapsed(false) : setCollapsed(true)}
            title={compact ? '展开侧边栏' : '收起侧边栏（仅显示图标）'}
            aria-label={compact ? '展开侧边栏' : '收起侧边栏'}
            className={cx('flex items-center justify-center gap-1.5 rounded-md text-[11px] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]',
              compact ? 'w-9 h-8' : 'w-full h-7')}>
            {compact ? <ChevronsRight size={16} /> : <><ChevronsLeft size={14} /><span>收起侧边栏</span></>}
          </button>
        </div>

        <nav className={cx('flex-1 overflow-y-auto space-y-0.5', compact ? 'px-2' : 'px-3')}>
          {compact
            ? <div className="mx-2 mb-2 border-t border-[var(--border)]" />
            : <div className="px-2 pb-2 pt-1 text-[11px] font-medium tracking-wide text-[var(--text-tertiary)]">工作区</div>}
          {NAV.map((item) => navButton(item.key, item.label, item.icon, item.path))}
          {!!favoriteTools.length && (
            <>
              {compact
                ? <div className="mx-2 my-3 border-t border-[var(--border)]" />
                : <div className="px-2 pb-2 pt-6 text-[11px] font-medium tracking-wide text-[var(--text-tertiary)]">快捷入口</div>}
              {favoriteTools.map((tool) => (
                <button key={tool.slug} type="button" onClick={() => go(toolPath(tool.slug))}
                  title={compact ? tool.name : undefined} aria-label={tool.name}
                  className={cx('w-full flex items-center rounded-md text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-left',
                    compact ? 'justify-center py-2' : 'gap-2.5 px-3 py-1.5')}>
                  <ToolIcon name={tool.icon} size={14} className="shrink-0 text-[var(--text-tertiary)]" />
                  {!compact && <span className="truncate">{tool.name}</span>}
                </button>
              ))}
            </>
          )}
        </nav>
        <div className={cx('border-t border-[var(--border)] text-[11px] text-[var(--text-tertiary)]',
          compact ? 'py-3 flex justify-center' : 'px-4 py-3 space-y-1')}>
          {compact
            ? <span title="本地服务运行正常" className="w-2 h-2 rounded-full bg-[var(--accent)]" />
            : <>
              <div className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />本地服务运行正常</div>
              <div>Node 单进程 · SQLite 单文件 · 端口 5000</div>
            </>}
        </div>
      </aside>

      {/* 主区：铺满剩余宽度，去掉居中最大宽度限制 */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 border-b border-[var(--border)] bg-[var(--bg-primary)] flex items-center gap-2 px-3 md:px-5 relative z-20">
          <div className="md:hidden"><IconButton title="菜单" onClick={() => setMobileOpen(true)}><Menu size={18} /></IconButton></div>
          <div className="hidden md:block">
            <IconButton title={compact ? '展开侧边栏' : '收起侧边栏'} onClick={() => setCollapsed((v) => !v)}>
              {compact ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
            </IconButton>
          </div>
          <div className="hidden sm:block text-sm font-medium text-[var(--text-secondary)] shrink-0">{title}</div>
          <div className="flex-1" />
          <div className="relative w-full max-w-[420px]">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => { if (e.key === 'Escape') { setSearchOpen(false); setQuery(''); } }}
              placeholder="全局搜索：文档 / 任务 / 工具 / 项目"
              className="wb-input pl-8 pr-3 h-8 py-0 text-xs bg-white"
            />
            {searchOpen && query.trim() && (
              <div className="absolute left-0 right-0 top-full mt-2 wb-card shadow-sm max-h-[420px] overflow-y-auto z-50">
                <div className="px-3 py-2 text-[11px] text-[var(--text-tertiary)] border-b border-[var(--border)]">
                  {totalHits ? `找到 ${totalHits} 条结果` : '没有匹配结果'}
                </div>
                {!!toolMatches.length && (
                  <Group title="工具">
                    {toolMatches.map((t) => (
                      <Row key={t.slug} icon={<Wrench size={13} />} label={t.name} hint={t.category} onClick={() => go(toolPath(t.slug))} />
                    ))}
                  </Group>
                )}
                {!!results?.documents.length && (
                  <Group title="文档">
                    {results.documents.map((d) => (
                      <Row key={d.id} icon={<FileText size={13} />} label={d.title} hint={formatLabel(d.mode)} onClick={() => go(`/knowledge/${d.id}`)} />
                    ))}
                  </Group>
                )}
                {!!results?.tasks.length && (
                  <Group title="任务">
                    {results.tasks.map((t) => (
                      <Row key={t.id} icon={<KanbanSquare size={13} />} label={t.title} hint={`进度 ${t.progress}%`} onClick={() => go(`/tasks?focus=${t.id}`)} />
                    ))}
                  </Group>
                )}
                {!!results?.projects.length && (
                  <Group title="项目">
                    {results.projects.map((p) => (
                      <Row key={p.id} icon={<FolderKanban size={13} />} label={p.name} hint="项目" onClick={() => go('/tasks')} />
                    ))}
                  </Group>
                )}
              </div>
            )}
          </div>
        </header>
        <main className="flex-1 min-h-0 overflow-y-auto" onClick={() => setSearchOpen(false)}>
          <div className="w-full px-3 md:px-5 py-4">{children}</div>
        </main>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="py-1 border-b border-[var(--border)] last:border-0">
      <div className="px-3 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">{title}</div>
      {children}
    </div>
  );
}
function Row({ icon, label, hint, onClick }: { icon: ReactNode; label: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--bg-hover)] text-left">
      <span className="text-[var(--accent)]">{icon}</span>
      <span className="flex-1 truncate text-[var(--text-primary)]">{label}</span>
      <span className="text-[var(--text-tertiary)] shrink-0">{hint}</span>
      <ChevronRight size={12} className="text-[var(--text-tertiary)]" />
    </button>
  );
}
