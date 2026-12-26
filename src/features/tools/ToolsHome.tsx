import { useState } from 'react';
import { ArrowRight, Globe, Search, Wrench } from 'lucide-react';
import { useRouter } from '../../router';
import { Badge, Card, EmptyState, Input, PageHeader } from '../../components/ui';
import { CATEGORIES, PHASE1_TOOLS, toolsByCategory } from './registry';
import { ToolIcon } from './icons';
import type { ToolDef } from './registry';

const toolPath = (slug: string) => slug === 'http-tester' ? '/api-client' : `/tools/${slug}`;

export default function ToolsHome() {
  const { navigate } = useRouter();
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLowerCase();
  const matched = keyword
    ? PHASE1_TOOLS.filter((t) => `${t.name}${t.slug}${t.description}${t.category}`.toLowerCase().includes(keyword))
    : null;

  return (
    <div>
      <PageHeader
        title="在线测试工具箱"
        actions={<Badge tone="teal">零外部 API 调用</Badge>}
      />
      <div className="relative max-w-xl mb-5">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索工具名称、slug 或功能描述…" className="pl-8" />
      </div>

      {matched ? (
        <Card title={`搜索结果（${matched.length}）`}>
          {matched.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2">{matched.map((t) => <ToolCard key={t.slug} tool={t} onClick={() => navigate(toolPath(t.slug))} />)}</div>
          ) : <EmptyState icon={<Search size={22} />} title="没有匹配的工具" description="试试「JSON」「Base64」「二维码」等关键词" />}
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 min-h-[calc(100vh-230px)]">
          {CATEGORIES.map((cat) => {
            const list = toolsByCategory(cat.name);
            return (
              <Card key={cat.name}
                title={<span className="flex items-center gap-2"><ToolIcon name={cat.icon} size={15} className="text-[var(--accent)]" />{cat.name}</span>}
                extra={<Badge>{list.length} 个工具</Badge>}>
                <p className="text-xs text-[var(--text-tertiary)] -mt-1 mb-3">{cat.description}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {list.map((t) => <ToolCard key={t.slug} tool={t} onClick={() => navigate(toolPath(t.slug))} />)}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ToolCard({ tool, onClick }: { tool: ToolDef; onClick: () => void }) {
  const proxy = tool.slug === 'http-tester';
  return (
    <button type="button" onClick={onClick}
      className="group relative flex items-start gap-2.5 p-3 rounded-md border border-[var(--border)] text-left hover:border-[var(--accent)] hover:bg-[var(--accent-light)] transition-all">
      {proxy && (
        <span aria-hidden="true" className="pointer-events-none absolute right-2 top-2 z-10 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--bg-elevated,#fff)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
          该工具会走服务端代理
        </span>
      )}
      <span className="mt-0.5 text-[var(--accent)] shrink-0"><ToolIcon name={tool.icon} size={15} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="text-xs font-medium truncate">{tool.name}</span>
          {proxy ? <Globe size={11} className="text-[var(--warning)] shrink-0" /> : <Wrench size={11} className="text-[var(--text-tertiary)] shrink-0" />}
        </span>
        <span className="block mt-1 text-[11px] text-[var(--text-tertiary)] line-clamp-2 leading-relaxed">{tool.description}</span>
      </span>
      <ArrowRight size={12} className="mt-1 text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 shrink-0" />
    </button>
  );
}
