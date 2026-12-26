/** 设置与备份：停滞阈值、收藏工具、全量 JSON 导出 / 事务恢复、健康检查。 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Database, Download, HardDrive, HeartPulse, Save, ShieldCheck, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { download } from '../../lib/utils';
import { Alert, Badge, Button, Card, Field, Input, PageHeader } from '../../components/ui';
import { PHASE1_TOOLS } from '../tools/registry';
import type { AppSettings, BackupPayload } from '../../types';

export default function SettingsPage() {
  const settings = useApi<AppSettings>('/api/settings');
  const health = useApi<{ status: string; time: string; runtime: string }>('/api/health');
  const [stallDays, setStallDays] = useState(3);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settings.data) {
      setStallDays(settings.data.stallDays);
      setFavorites(settings.data.favoriteTools.split(',').map((s) => s.trim()).filter(Boolean));
    }
  }, [settings.data]);

  const saveSettings = async () => {
    try {
      await api.put('/api/settings', { stallDays, favoriteTools: favorites.join(',') });
      settings.refresh();
      window.dispatchEvent(new Event('wb:settings-changed'));
      setMessage('设置已保存'); setError('');
      setTimeout(() => setMessage(''), 2500);
    } catch (e) { setError((e as Error).message); }
  };

  const exportBackup = async () => {
    try {
      const backup = await api.get<BackupPayload>('/api/backup');
      download(`workbench-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
      setMessage(`备份已导出：共 ${Object.values(backup.tables).reduce((a, b) => a + b.length, 0)} 条记录`);
      setTimeout(() => setMessage(''), 3500);
    } catch (e) { setError((e as Error).message); }
  };

  const restoreBackup = (file: File | undefined) => {
    if (!file) return;
    if (!window.confirm('恢复备份会覆盖当前全部数据（在单个事务内执行），确定继续吗？')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      setRestoring(true); setError('');
      try {
        const payload = JSON.parse(String(reader.result));
        if (!payload.tables) throw new Error('不是有效的备份文件（缺少 tables 字段）');
        const result = await api.post<{ restored: number }>('/api/restore', payload);
        setMessage(`恢复完成：共写入 ${result.restored} 条记录，建议刷新页面`);
        settings.refresh();
      } catch (e) { setError((e as Error).message); }
      finally { setRestoring(false); }
    };
    reader.readAsText(file);
  };

  return (
    <div>
      <PageHeader title="设置与备份" subtitle="单用户本地使用，全部数据保存在 data/workbench.db（SQLite，WAL 模式）" />
      {message && <Alert tone="green">{message}</Alert>}
      {error && <Alert tone="red">{error}</Alert>}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="监督规则">
          <div className="space-y-4">
            <Field label="停滞判定阈值（天）" hint="任务超过该天数未更新进度即生成停滞提醒，范围 1–30 天">
              <Input type="number" min={1} max={30} value={stallDays} onChange={(e) => setStallDays(Number(e.target.value))} />
            </Field>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">常用工具收藏（侧边栏快捷入口）</div>
              <div className="grid grid-cols-2 gap-1.5 max-h-[260px] overflow-y-auto pr-1">
                {PHASE1_TOOLS.map((t) => (
                  <label key={t.slug} className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer px-2 py-1 rounded hover:bg-[var(--bg-hover)]">
                    <input type="checkbox" className="w-3.5 h-3.5 accent-[var(--accent)]" checked={favorites.includes(t.slug)}
                      onChange={(e) => setFavorites((prev) => e.target.checked ? [...prev, t.slug] : prev.filter((s) => s !== t.slug))} />
                    <span className="truncate">{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <Button variant="primary" onClick={() => void saveSettings()}><Save size={14} />保存设置</Button>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="数据备份与恢复">
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                导出全量 JSON（文件夹、文档、项目、任务、检查项、每日待办、进度日志、提醒、设置）；
                恢复时在单个事务内重建全部表，失败自动回滚。
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="soft" onClick={() => void exportBackup()}><Download size={14} />导出全量备份</Button>
                <Button onClick={() => fileRef.current?.click()} disabled={restoring}><Upload size={14} />{restoring ? '恢复中...' : '从 JSON 恢复'}</Button>
                <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => restoreBackup(e.target.files?.[0])} />
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1"><ShieldCheck size={12} />建议定期导出备份文件，并妥善保管 data/ 目录</div>
            </div>
          </Card>

          <Card title="运行状态">
            <div className="space-y-2 text-xs">
              <InfoRow icon={<HeartPulse size={13} />} label="健康检查"
                value={health.data ? <Badge tone="green">{health.data.status === 'ok' ? '正常 /api/health 200' : health.data.status}</Badge> : '检查中…'} />
              <InfoRow icon={<Database size={13} />} label="运行时" value={health.data?.runtime || 'node:http + node:sqlite'} />
              <InfoRow icon={<HardDrive size={13} />} label="数据文件" value="E:/project/TesterWorkBench/data/workbench.db" />
              <InfoRow icon={<ShieldCheck size={13} />} label="架构" value="SPA + 单进程 Node（端口 5000），无 Python / 数据库服务" />
              <InfoRow icon={<Database size={13} />} label="工具分层" value="23 个浏览器计算 + 1 个服务端 HTTP 代理（含 SSRF 防护）" />
            </div>
          </Card>

          <Card title="运行与构建">
            <pre className="mono text-[11px] leading-relaxed bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 overflow-x-auto">{`npm install       # 安装依赖（已执行）
npm run dev       # 开发：单进程 5000，Vite HMR 同进程
npm run build     # 类型检查 + 生产构建到 dist/
npm start         # 生产：静态托管 dist/ + /api/*
PORT=6000 npm run dev   # 覆盖默认端口`}</pre>
            <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">Node 22.5+ 使用内置 node:sqlite，无需原生模块编译；data/*.db 已加入 .gitignore。</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1 border-b border-[var(--border)] last:border-0">
      <span className="text-[var(--accent)] shrink-0">{icon}</span>
      <span className="w-20 shrink-0 text-[var(--text-secondary)]">{label}</span>
      <span className="flex-1 text-[var(--text-primary)] break-all">{value}</span>
    </div>
  );
}
