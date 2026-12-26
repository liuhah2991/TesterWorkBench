/** 任务监督：看板（四列流转/拖拽）、列表、任务详情（进度/检查项/关联文档）、项目管理。 */
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, ChartGantt,
  FolderKanban, KanbanSquare, LayoutList, Link2, Plus, Search, Trash2,
} from 'lucide-react';
import { useRouter } from '../../router';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { cx, formatTs, PRIORITY_COLOR, STATUS_COLOR, toDateTimeLocal } from '../../lib/utils';
import {
  Alert, Badge, Button, EmptyState, Field, IconButton, Input, Modal,
  ProgressBar, Select, Spinner, Textarea,
} from '../../components/ui';
import {
  PRIORITY_LABEL, STATUS_LABEL, STATUS_ORDER,
  type AppSettings, type Checklist, type Document, type Priority, type Project,
  type ProgressLog, type Task, type TaskStatus,
} from '../../types';
import { TaskCalendar, TaskGantt } from './TaskTimeline';

type View = 'board' | 'list' | 'calendar' | 'gantt';
const VIEW_KEYS: View[] = ['board', 'list', 'calendar', 'gantt'];
const VIEW_TABS: { key: View; label: string; icon: typeof KanbanSquare }[] = [
  { key: 'board', label: '看板', icon: KanbanSquare },
  { key: 'list', label: '列表', icon: LayoutList },
  { key: 'calendar', label: '日历', icon: CalendarDays },
  { key: 'gantt', label: '甘特', icon: ChartGantt },
];

interface TaskForm {
  title: string; description: string; status: TaskStatus; priority: Priority; progress: number;
  startsAt: number | null; dueAt: number | null; tag: string; projectId: number | null; documentId: number | null;
}
const emptyForm = (): TaskForm => ({ title: '', description: '', status: 'todo', priority: 'medium', progress: 0, startsAt: null, dueAt: null, tag: '', projectId: null, documentId: null });

export default function Tasks() {
  const { route } = useRouter();
  const [view, setView] = useState<View>(() => {
    const fromRoute = route.params.get('view');
    if (fromRoute && VIEW_KEYS.includes(fromRoute as View)) return fromRoute as View;
    try {
      const saved = localStorage.getItem('wb.tasks.view');
      if (saved && VIEW_KEYS.includes(saved as View)) return saved as View;
    } catch { /* localStorage 不可用时退回看板 */ }
    return 'board';
  });
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [projectFilter, setProjectFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TaskForm>(emptyForm());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [projectOpen, setProjectOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState('');

  const tasks = useApi<Task[]>(`/api/tasks${qs({ projectId: projectFilter, priority: priorityFilter, q: keyword })}`);
  const projects = useApi<Project[]>('/api/projects');
  const docs = useApi<Document[]>('/api/documents');
  const settings = useApi<AppSettings>('/api/settings');
  const stallMs = (settings.data?.stallDays || 3) * 86400000;

  useEffect(() => {
    const focus = route.params.get('focus');
    if (focus) setDetailId(Number(focus));
    const nextView = route.params.get('view');
    if (nextView && VIEW_KEYS.includes(nextView as View)) {
      setView(nextView as View);
      try { localStorage.setItem('wb.tasks.view', nextView); } catch { /* ignore */ }
    }
  }, [route.params]);

  const changeView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem('wb.tasks.view', next);
      window.history.replaceState(null, '', `#/tasks?view=${next}`);
    } catch { /* ignore */ }
  };
  const shiftMonth = (delta: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  const goToday = () => {
    const now = new Date();
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
  };

  const refreshAll = () => { tasks.refresh(); projects.refresh(); };
  const grouped = useMemo(() => {
    const map: Record<TaskStatus, Task[]> = { todo: [], doing: [], blocked: [], done: [] };
    for (const t of tasks.data || []) map[t.status].push(t);
    return map;
  }, [tasks.data]);

  const openCreate = (status: TaskStatus = 'todo') => {
    setEditingId(null);
    setForm({ ...emptyForm(), status, projectId: projectFilter ? Number(projectFilter) : null });
    setFormOpen(true);
    setError('');
  };
  const openEdit = (task: Task) => {
    setEditingId(task.id);
    setForm({ title: task.title, description: task.description, status: task.status, priority: task.priority,
      progress: task.progress, startsAt: task.startsAt, dueAt: task.dueAt, tag: task.tag, projectId: task.projectId, documentId: task.documentId });
    setFormOpen(true);
    setError('');
  };
  const saveTask = async () => {
    if (!form.title.trim()) { setError('任务标题不能为空'); return; }
    if (form.startsAt && form.dueAt && form.startsAt > form.dueAt) { setError('开始时间不能晚于截止时间'); return; }
    try {
      if (editingId) await api.put(`/api/tasks/${editingId}`, form);
      else await api.post('/api/tasks', form);
      setFormOpen(false);
      refreshAll();
      setError('');
    } catch (e) { setError((e as Error).message); }
  };
  const deleteTask = async (id: number, title: string) => {
    if (!window.confirm(`确定删除任务「${title}」吗？关联的检查项与进度日志也会删除。`)) return;
    try { await api.del(`/api/tasks/${id}`); refreshAll(); if (detailId === id) setDetailId(null); }
    catch (e) { setError((e as Error).message); }
  };
  const setStatus = async (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    try { await api.put(`/api/tasks/${task.id}`, { status }); tasks.refresh(); }
    catch (e) { setError((e as Error).message); }
  };
  const createProject = async () => {
    if (!projectName.trim()) return;
    try { await api.post('/api/projects', { name: projectName.trim() }); setProjectName(''); projects.refresh(); }
    catch (e) { setError((e as Error).message); }
  };
  const deleteProject = async (id: number) => {
    if (!window.confirm('删除项目后，其任务将变为「未归属项目」，确定继续？')) return;
    try { await api.del(`/api/projects/${id}`); projects.refresh(); refreshAll(); }
    catch (e) { setError((e as Error).message); }
  };

  const isOverdue = (t: Task) => t.status !== 'done' && !!t.dueAt && t.dueAt < Date.now();
  const isStalled = (t: Task) => t.status !== 'done' && Date.now() - (t.lastProgressAt || t.updatedAt) >= stallMs;
  const allTasks = tasks.data || [];

  return (
    <div className="task-studio">
      <div className={cx('ts-page', view === 'calendar' && 'ts-page-cal')}>
        <header className="ts-head">
          <h1>任务进度与待办监督</h1>
          <div className="ts-legend">
            {STATUS_ORDER.map((s) => (
              <span key={s}><i className="ts-dot" style={{ background: STATUS_COLOR[s] }} />{STATUS_LABEL[s]}</span>
            ))}
          </div>
        </header>

        <div className="ts-body">
          {error && <Alert tone="red">{error}</Alert>}

          <div className="ts-toolbar">
            <div className="ts-tabs">
              {VIEW_TABS.map(({ key, label, icon: Icon }) => (
                <button key={key} type="button" onClick={() => changeView(key)} className={cx('ts-tab', view === key && 'on')}>
                  <Icon size={13} />{label}
                </button>
              ))}
            </div>
            <div className="ts-filters">
              <div className="relative w-52"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
                <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索任务…" className="pl-8 !h-8 py-0 text-xs" /></div>
              <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="!w-44 !h-8 py-0 text-xs">
                <option value="">全部项目</option>
                {(projects.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="!w-32 !h-8 py-0 text-xs">
                <option value="">全部优先级</option>
                {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
              <span className="ts-count">共 {allTasks.length} 项</span>
            </div>
            <div className="ts-actions">
              <Button onClick={() => setProjectOpen(true)}><FolderKanban size={14} />项目管理</Button>
              <Button variant="primary" onClick={() => openCreate()}><Plus size={14} />新建任务</Button>
            </div>
          </div>

      {tasks.loading && !tasks.data ? <Spinner /> : view === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {STATUS_ORDER.map((status) => (
            <div key={status}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = Number(e.dataTransfer.getData('text/plain'));
                const task = (tasks.data || []).find((t) => t.id === id);
                if (task) void setStatus(task, status);
              }}
              className="ts-col flex flex-col min-h-[320px]">
              <div className="ts-col-head flex items-center justify-between px-3 py-2.5 border-b border-[var(--border)]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full" style={{ background: STATUS_COLOR[status] }} />
                  <span className="text-xs font-semibold">{STATUS_LABEL[status]}</span>
                  <Badge>{grouped[status].length}</Badge>
                </div>
                <IconButton title={`在${STATUS_LABEL[status]}中新建`} onClick={() => openCreate(status)}><Plus size={14} /></IconButton>
              </div>
              <div className="flex-1 p-2 space-y-2">
                {grouped[status].map((t) => (
                  <div key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}
                    onClick={() => setDetailId(t.id)}
                    style={{ borderLeftColor: STATUS_COLOR[t.status] }}
                    className="ts-task-card group p-3 rounded-md border bg-white cursor-pointer">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 text-xs font-medium leading-relaxed">{t.title}</span>
                      <Badge tone={t.priority === 'urgent' ? 'red' : t.priority === 'high' ? 'amber' : 'gray'}>{PRIORITY_LABEL[t.priority]}</Badge>
                    </div>
                    {t.tag && <div className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">#{t.tag}</div>}
                    <div className="mt-2.5"><ProgressBar value={t.progress} color={STATUS_COLOR[t.status]} height={4} />
                      <div className="mt-1 text-[11px] text-[var(--text-tertiary)]">进度 {t.progress}%</div></div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {t.projectName && <span className="px-1.5 py-0.5 rounded bg-[var(--bg-active)] text-[var(--text-secondary)] truncate max-w-[120px]">{t.projectName}</span>}
                      {isOverdue(t) && <Badge tone="red"><AlertTriangle size={10} />逾期 {formatTs(t.dueAt, false)}</Badge>}
                      {!isOverdue(t) && t.dueAt && <span className="text-[var(--text-tertiary)]"><CalendarDays size={10} className="inline" /> {formatTs(t.dueAt, false)}</span>}
                      {isStalled(t) && <Badge tone="amber">停滞</Badge>}
                    </div>
                    <div className="mt-2 flex justify-end gap-1 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                      {STATUS_ORDER.indexOf(status) > 0 && <button title="上一状态" onClick={() => void setStatus(t, STATUS_ORDER[STATUS_ORDER.indexOf(status) - 1])} className="p-1 rounded hover:bg-[var(--bg-hover)]"><ArrowLeft size={12} /></button>}
                      {STATUS_ORDER.indexOf(status) < 3 && <button title="下一状态" onClick={() => void setStatus(t, STATUS_ORDER[STATUS_ORDER.indexOf(status) + 1])} className="p-1 rounded hover:bg-[var(--bg-hover)]"><ArrowRight size={12} /></button>}
                      <button title="编辑" onClick={() => openEdit(t)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)]">✎</button>
                      <button title="删除任务" aria-label="删除任务" onClick={() => void deleteTask(t.id, t.title)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--danger)]"><Trash2 size={12} /></button>
                    </div>
                  </div>
                ))}
                {!grouped[status].length && <div className="text-center text-xs text-[var(--text-tertiary)] py-10">拖拽任务卡片到此列</div>}
              </div>
            </div>
          ))}
        </div>
      ) : view === 'list' ? (
        <div className="ts-list">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--bg-sidebar)] text-[var(--text-secondary)]">
                <tr>{['任务', '项目', '状态', '优先级', '进度', '起止时间', '最近更新', '操作'].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(tasks.data || []).map((t) => (
                  <tr key={t.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="px-3 py-2.5 max-w-[260px] truncate"><button className="wb-link text-left" onClick={() => setDetailId(t.id)}>{t.title}</button></td>
                    <td className="px-3 py-2.5 text-[var(--text-secondary)] truncate max-w-[160px]">{t.projectName || '—'}</td>
                    <td className="px-3 py-2.5"><Badge tone={t.status === 'done' ? 'green' : t.status === 'blocked' ? 'red' : t.status === 'doing' ? 'teal' : 'gray'}>{STATUS_LABEL[t.status]}</Badge></td>
                    <td className="px-3 py-2.5"><span style={{ color: PRIORITY_COLOR[t.priority] }}>{PRIORITY_LABEL[t.priority]}</span></td>
                    <td className="px-3 py-2.5 w-32"><div className="flex items-center gap-2"><ProgressBar value={t.progress} color={STATUS_COLOR[t.status]} height={4} /><span>{t.progress}%</span></div></td>
                    <td className={cx('px-3 py-2.5 whitespace-nowrap', isOverdue(t) && 'text-[var(--danger)]')}>
                      {t.startsAt ? (
                        <>
                          <span>{formatTs(t.startsAt, false)}</span>
                          <span className="mx-1 text-[var(--text-tertiary)]">→</span>
                          <span>{formatTs(t.dueAt, false)}</span>
                        </>
                      ) : (
                        <span className={t.dueAt ? '' : 'text-[var(--text-tertiary)]'}>{formatTs(t.dueAt, false)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-tertiary)]">{formatTs(t.updatedAt, false)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Button className="!p-0 !h-auto" onClick={() => openEdit(t)}>编辑</Button>
                      <span className="mx-1 text-[var(--border)]">|</span>
                      <Button className="!p-0 !h-auto" onClick={() => void deleteTask(t.id, t.title)}>删除</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!tasks.data?.length && <EmptyState icon={<LayoutList size={22} />} title="没有符合条件的任务" />}
          </div>
        </div>
      ) : view === 'calendar' ? (
        <TaskCalendar tasks={allTasks} month={month} onShiftMonth={shiftMonth} onToday={goToday} onOpen={(id) => setDetailId(id)} />
      ) : (
        <TaskGantt tasks={allTasks} month={month} onShiftMonth={shiftMonth} onToday={goToday} onOpen={(id) => setDetailId(id)} />
      )}
        </div>
      </div>

      {/* 新建 / 编辑任务 */}
      <Modal open={formOpen} title={editingId ? '编辑任务' : '新建任务'} onClose={() => setFormOpen(false)} width="max-w-2xl"
        footer={<><Button onClick={() => setFormOpen(false)}>取消</Button><Button variant="primary" onClick={() => void saveTask()}>保存</Button></>}>
        {error && <Alert tone="red">{error}</Alert>}
        <div className="grid grid-cols-2 gap-4">
          <Field label="任务标题" className="col-span-2"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="例如：设备管理模块用例评审" /></Field>
          <Field label="任务描述" className="col-span-2"><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="状态"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select></Field>
          <Field label="优先级"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>{(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</Select></Field>
          <Field label="所属项目"><Select value={form.projectId ?? ''} onChange={(e) => setForm({ ...form, projectId: e.target.value ? Number(e.target.value) : null })}><option value="">未归属</option>{(projects.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="关联知识库文档"><Select value={form.documentId ?? ''} onChange={(e) => setForm({ ...form, documentId: e.target.value ? Number(e.target.value) : null })}><option value="">不关联</option>{(docs.data || []).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select></Field>
          <Field label="开始时间" hint="甘特图以此为条形起点"><Input type="datetime-local" value={toDateTimeLocal(form.startsAt)} onChange={(e) => setForm({ ...form, startsAt: e.target.value ? new Date(e.target.value).getTime() : null })} /></Field>
          <Field label="截止时间"><Input type="datetime-local" value={toDateTimeLocal(form.dueAt)} onChange={(e) => setForm({ ...form, dueAt: e.target.value ? new Date(e.target.value).getTime() : null })} /></Field>
          <Field label="进度" hint="由任务详情里的待办节点自动计算"><div className="h-9 flex items-center px-3 rounded-md border border-[var(--border)] bg-[var(--muted)] text-xs text-[var(--muted-foreground)]">{form.progress}% · 节点勾选自动更新</div></Field>
          <Field label="标签"><Input value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} placeholder="例如：需求评审 / 自动化" /></Field>
        </div>
      </Modal>

      {/* 项目管理 */}
      <Modal open={projectOpen} title="项目管理" onClose={() => setProjectOpen(false)}
        footer={<Button onClick={() => setProjectOpen(false)}>关闭</Button>}>
        <div className="flex gap-2 mb-4">
          <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="新项目名称" onKeyDown={(e) => { if (e.key === 'Enter') void createProject(); }} />
          <Button variant="primary" onClick={() => void createProject()}><Plus size={14} />新建</Button>
        </div>
        <div className="space-y-2">
          {(projects.data || []).map((p) => (
            <div key={p.id} className="flex items-center gap-2 px-3 py-2 rounded-md border border-[var(--border)]">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
              <span className="flex-1 text-xs">{p.name}</span>
              <Badge>{p.taskCount || 0} 任务 / {p.doneCount || 0} 完成</Badge>
              <button title="删除项目" onClick={() => void deleteProject(p.id)} className="text-[var(--text-tertiary)] hover:text-[var(--danger)]"><Trash2 size={13} /></button>
            </div>
          ))}
          {!projects.data?.length && <p className="text-xs text-center text-[var(--text-tertiary)] py-6">暂无项目</p>}
        </div>
      </Modal>

      {/* 任务详情：检查项 / 进度日志 / 关联文档 */}
      {detailId !== null && (
        <TaskDetail id={detailId} onClose={() => setDetailId(null)} onChanged={refreshAll}
          onDelete={(id, title) => void deleteTask(id, title)}
          docs={docs.data || []} projects={projects.data || []} onEdit={(t) => { setDetailId(null); openEdit(t); }} />
      )}
    </div>
  );
}

function TaskDetail({ id, onClose, onChanged, onDelete, docs, projects, onEdit }: {
  id: number; onClose: () => void; onChanged: () => void; onDelete: (id: number, title: string) => void;
  docs: Document[]; projects: Project[]; onEdit: (task: Task) => void;
}) {
  const { navigate } = useRouter();
  const task = useApi<Task>(`/api/tasks/${id}`);
  const checks = useApi<Checklist[]>(`/api/tasks/${id}/checklists`);
  const logs = useApi<ProgressLog[]>(`/api/progress-logs${qs({ taskId: id })}`);
  const [newCheck, setNewCheck] = useState('');
  const [newDate, setNewDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [error, setError] = useState('');
  const t = task.data;

  const syncAll = () => { checks.refresh(); task.refresh(); logs.refresh(); onChanged(); };
  const addCheck = async () => {
    if (!newCheck.trim()) return;
    try {
      await api.post(`/api/tasks/${id}/checklists`, { title: newCheck.trim(), dueDate: newDate || null });
      setNewCheck(''); syncAll();
    } catch (e) { setError((e as Error).message); }
  };
  const toggleCheck = async (c: Checklist) => {
    try { await api.put(`/api/checklists/${c.id}`, { done: c.done ? 0 : 1 }); syncAll(); }
    catch (e) { setError((e as Error).message); }
  };
  const changeDate = async (c: Checklist, dueDate: string) => {
    try { await api.put(`/api/checklists/${c.id}`, { dueDate: dueDate || null }); syncAll(); }
    catch (e) { setError((e as Error).message); }
  };

  return (
    <Modal open title={t?.title || '任务详情'} onClose={onClose} width="max-w-3xl"
      footer={<>{t && <Button variant="danger" onClick={() => onDelete(id, t.title)}><Trash2 size={14} />删除任务</Button>}<span className="flex-1" /><Button onClick={onClose}>关闭</Button>{t && <Button variant="primary" onClick={() => onEdit(t)}>编辑任务</Button>}</>}>
      {!t ? <Spinner /> : (
        <div className="space-y-5">
          {error && <Alert tone="red">{error}</Alert>}
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone={t.status === 'done' ? 'green' : t.status === 'blocked' ? 'red' : 'teal'}>{STATUS_LABEL[t.status]}</Badge>
            <Badge tone={t.priority === 'urgent' ? 'red' : 'gray'}>优先级 {PRIORITY_LABEL[t.priority]}</Badge>
            {t.projectName && <Badge>{projects.find((p) => p.id === t.projectId)?.name || t.projectName}</Badge>}
            {t.startsAt && <Badge>开始 {formatTs(t.startsAt)}</Badge>}
            {t.dueAt && <Badge tone={t.dueAt < Date.now() && t.status !== 'done' ? 'red' : 'gray'}>截止 {formatTs(t.dueAt)}</Badge>}
            {t.tag && <Badge tone="teal">#{t.tag}</Badge>}
          </div>
          {t.description && <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">{t.description}</p>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div>
              <div className="text-xs font-semibold mb-2 flex items-center gap-2">进度 <Badge>{t.progress}%</Badge></div>
              <ProgressBar value={t.progress} />
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                由下方待办节点的完成比例自动计算：完成首个节点自动转「进行中」，全部完成转「已完成」，取消勾选会回退。
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold mb-2">关联文档</div>
              {t.documentId ? (
                <button onClick={() => { onClose(); navigate(`/knowledge/${t.documentId}`); }}
                  className="flex items-center gap-2 w-full px-3 py-2 rounded-md border border-[var(--border)] text-xs hover:border-[var(--accent)] text-left">
                  <Link2 size={13} className="text-[var(--accent)]" />{docs.find((d) => d.id === t.documentId)?.title || t.documentTitle || '打开文档'}
                </button>
              ) : <p className="text-xs text-[var(--text-tertiary)]">未关联文档，可在「编辑任务」中选择</p>}
              <div className="mt-4 text-xs font-semibold mb-2">最近进度日志</div>
              <div className="space-y-1 max-h-[140px] overflow-y-auto">
                {(logs.data || []).slice(0, 6).map((l) => (
                  <div key={l.id} className="text-[11px] px-2 py-1 rounded bg-[var(--bg-sidebar)]">
                    {formatTs(l.createdAt)} · {l.fromProgress}% → {l.toProgress}% {l.note}
                  </div>
                ))}
                {!logs.data?.length && <p className="text-xs text-[var(--text-tertiary)]">暂无进度日志</p>}
              </div>
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold mb-2 flex items-center gap-2">
              待办节点 <Badge>{checks.data?.filter((c) => c.done).length || 0}/{checks.data?.length || 0}</Badge>
              <span className="font-normal text-[11px] text-[var(--text-tertiary)]">勾选即更新进度；填了日期会同步到首页每日待办</span>
            </div>
            <div className="flex gap-2 mb-2">
              <Input value={newCheck} onChange={(e) => setNewCheck(e.target.value)} placeholder="添加待办节点，回车确认"
                onKeyDown={(e) => { if (e.key === 'Enter') void addCheck(); }} />
              <Input type="date" className="w-[150px] shrink-0" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
              <Button variant="soft" onClick={() => void addCheck()}><Plus size={13} />添加</Button>
            </div>
            <div className="space-y-1 max-h-[240px] overflow-y-auto">
              {(checks.data || []).map((c) => (
                <div key={c.id} className="group flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[var(--bg-hover)]">
                  <input type="checkbox" checked={!!c.done} onChange={() => void toggleCheck(c)} className="w-3.5 h-3.5 accent-[var(--accent)]" />
                  <span className={cx('flex-1 text-xs', !!c.done && 'line-through text-[var(--text-tertiary)]')}>{c.title}</span>
                  {c.todoId != null && <span title="已同步到每日待办" className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-sidebar)] text-[var(--accent)]">待办</span>}
                  <input type="date" value={c.dueDate || ''} onChange={(e) => void changeDate(c, e.target.value)}
                    className="w-[122px] shrink-0 text-[11px] px-1.5 py-1 rounded border border-[var(--border)] bg-transparent text-[var(--text-secondary)]" />
                  <button title="删除" onClick={async () => { await api.del(`/api/checklists/${c.id}`); syncAll(); }}
                    className="text-[var(--text-tertiary)] hover:text-[var(--danger)]"><Trash2 size={12} /></button>
                </div>
              ))}
              {!checks.data?.length && <p className="text-xs text-[var(--text-tertiary)] py-3">暂无待办节点，添加后任务进度会自动跟踪</p>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
