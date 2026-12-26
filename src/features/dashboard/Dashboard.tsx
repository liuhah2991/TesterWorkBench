import type { ReactNode } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, ListTodo,
} from 'lucide-react';
import { useRouter } from '../../router';
import { useApi } from '../../lib/useApi';
import { cx, formatTs, STATUS_COLOR } from '../../lib/utils';
import { Badge, Button, Card, ProgressBar, Spinner } from '../../components/ui';
import { Donut, StatusBars } from '../../components/Charts';
import { PRIORITY_LABEL, STATUS_LABEL, type Overview, type Task } from '../../types';
import DailyTodos from './DailyTodos';

export default function Dashboard() {
  const { navigate } = useRouter();
  const overdue = useApi<Task[]>('/api/tasks?overdue=1');
  const stats = useApi<Overview>('/api/stats/overview');

  if (stats.loading && !stats.data) return <Spinner />;
  const s = stats.data;

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="任务总数" value={s?.totalTasks ?? 0} sub={`跨 ${s?.projectCount ?? 0} 个项目`} icon={<ClipboardList size={16} />} onClick={() => navigate('/tasks')} />
        <Metric label="整体完成率" value={`${s?.completionRate ?? 0}%`} sub={`已完成 ${s?.doneTasks ?? 0} 项`} icon={<CheckCircle2 size={16} />} tone="teal" onClick={() => navigate('/tasks')} />
        <Metric label="逾期任务" value={s?.overdueCount ?? 0} sub="需优先处理" icon={<AlertTriangle size={16} />} tone={s?.overdueCount ? 'red' : 'gray'} onClick={() => navigate('/tasks')} />
        <Metric label="今日待办" value={`${s?.todayTodos.done ?? 0}/${s?.todayTodos.total ?? 0}`} sub={`连续完成 ${s?.streakDays ?? 0} 天`} icon={<ListTodo size={16} />}
          onClick={() => document.getElementById('daily-todos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-5 items-stretch">
        <Card title="进度概览" className="h-full">
          <div className="flex items-center gap-4">
            <Donut value={s?.completionRate ?? 0} label="完成率" />
            <div className="flex-1">
              <StatusBars data={[
                { label: STATUS_LABEL.todo, value: s?.statusDistribution.todo || 0, color: STATUS_COLOR.todo },
                { label: STATUS_LABEL.doing, value: s?.statusDistribution.doing || 0, color: STATUS_COLOR.doing },
                { label: STATUS_LABEL.blocked, value: s?.statusDistribution.blocked || 0, color: STATUS_COLOR.blocked },
                { label: STATUS_LABEL.done, value: s?.statusDistribution.done || 0, color: STATUS_COLOR.done },
              ]} />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-[var(--border)] grid grid-cols-2 gap-2 text-center">
            <div><div className="text-lg font-semibold text-[var(--danger)]">{s?.stalledCount ?? 0}</div><div className="text-xs text-[var(--text-tertiary)]">停滞任务</div></div>
            <div><div className="text-lg font-semibold text-[var(--accent)]">{s?.todayTodos.total ?? 0}</div><div className="text-xs text-[var(--text-tertiary)]">今日待办</div></div>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><AlertTriangle size={15} className="text-[var(--danger)]" />逾期任务</span>}
          extra={<Button className="!p-0 !h-auto" onClick={() => navigate('/tasks')}>查看全部 <ArrowRight size={13} /></Button>}
          className="h-full" bodyClass="p-0">
          {!overdue.data?.length ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center py-14">暂无逾期任务</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {overdue.data.slice(0, 6).map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => navigate(`/tasks?focus=${t.id}`)}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--bg-hover)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] shrink-0" />
                    <span className="flex-1 text-sm truncate">{t.title}</span>
                    <Badge tone="amber">{PRIORITY_LABEL[t.priority]}</Badge>
                    <span className="text-xs text-[var(--danger)] shrink-0">{formatTs(t.dueAt, false)}</span>
                    <span className="w-20 shrink-0"><ProgressBar value={t.progress} color={STATUS_COLOR[t.status]} /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <DailyTodos onChanged={() => stats.refresh()} />
    </div>
  );
}

function Metric({ label, value, sub, icon, tone = 'gray', onClick }: {
  label: string; value: ReactNode; sub: string; icon: ReactNode; tone?: 'gray' | 'teal' | 'red'; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="wb-card p-4 text-left hover:border-[var(--accent)]">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-[var(--text-secondary)]">{label}</span>
        <span className={cx(tone === 'teal' ? 'text-[var(--accent)]' : tone === 'red' ? 'text-[var(--danger)]' : 'text-[var(--text-tertiary)]')}>{icon}</span>
      </div>
      <div className="text-2xl font-semibold leading-none">{value}</div>
      <div className="mt-2 text-xs text-[var(--text-tertiary)]">{sub}</div>
    </button>
  );
}
