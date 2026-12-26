import { useState, type ReactNode } from 'react';
import { ArrowLeft, Star } from 'lucide-react';
import { useRouter } from '../router';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { Alert, Badge, Button, IconButton } from './ui';
import type { ToolDef } from '../features/tools/registry';
import { ToolIcon } from '../features/tools/icons';
import type { AppSettings } from '../types';

/** 工具页统一外壳：标题、分类、说明、收藏、返回。 */
export function ToolLayout({ tool, children }: { tool: ToolDef; children: ReactNode }) {
  const { navigate } = useRouter();
  const settings = useApi<AppSettings>('/api/settings');
  const [busy, setBusy] = useState(false);
  const favorites = (settings.data?.favoriteTools || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isFav = favorites.includes(tool.slug);

  const toggleFavorite = async () => {
    setBusy(true);
    try {
      const next = isFav ? favorites.filter((s) => s !== tool.slug) : [...favorites, tool.slug];
      await api.put('/api/settings', { favoriteTools: next.join(',') });
      settings.refresh();
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-start gap-3 min-w-0">
          <IconButton title="返回工具箱" onClick={() => navigate('/tools')} className="mt-0.5"><ArrowLeft size={17} /></IconButton>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ToolIcon name={tool.icon} size={19} className="text-[var(--accent)]" />
              <h1 className="text-xl font-semibold">{tool.name}</h1>
              <Badge tone="teal">{tool.category}</Badge>
              <Badge tone={tool.slug === 'http-tester' ? 'amber' : 'gray'}>
                {tool.slug === 'http-tester' ? '服务端代理' : '浏览器计算'}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{tool.description}</p>
          </div>
        </div>
        <Button variant={isFav ? 'soft' : 'ghost'} onClick={() => void toggleFavorite()} disabled={busy}>
          <Star size={14} fill={isFav ? 'currentColor' : 'none'} />{isFav ? '已收藏' : '收藏'}
        </Button>
      </div>
      {tool.note && <Alert tone="amber">{tool.note}</Alert>}
      {children}
    </div>
  );
}
