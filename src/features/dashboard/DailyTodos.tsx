import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Circle,
  Link2, List, ListTodo, Pencil, Plus, Search, Trash2, X,
} from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { cx, todayKey } from '../../lib/utils';
import { Alert, Badge, Button, Field, IconButton, Input, Select, Textarea } from '../../components/ui';
import { PRIORITY_LABEL, type DailyTodo, type Priority, type Task } from '../../types';

const VIEW_KEY = 'wb.todos.view.v2';
const PRIORITY_COLOR: Record<Priority, string> = {
  low: 'var(--text-tertiary)',
  medium: 'var(--accent)',
  high: 'var(--warning)',
  urgent: 'var(--danger)',
};
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

interface Draft {
  id?: number;
  title: string;
  date: string;
  priority: Priority;
  tag: string;
  note: string;
  taskId: string;
  done: boolean;
}

function monthKey(date: string) { return date.slice(0, 7); }
function keyOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dateFromKey(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((offset + days) / 7) * 7;
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - offset);
  return Array.from({ length: cells }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { date: keyOf(d), day: d.getDate(), inMonth: d.getMonth() === month.getMonth() };
  });
}
function dayLabel(date: string) {
  const d = dateFromKey(date);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 周${WEEK[(d.getDay() + 6) % 7]}`;
}

export default function DailyTodos({ onChanged }: { onChanged?: () => void }) {
  const today = todayKey();
  const [view, setView] = useState<'list' | 'calendar'>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'calendar'; } catch { return 'calendar'; }
  });
  const [cursor, setCursor] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState('');
  const [status, setStatus] = useState<'all' | 'open' | 'done'>('all');
  const [tagFilter, setTagFilter] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* 忽略隐私模式限制 */ }
  }, [view]);

  const monthStart = keyOf(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  const monthEnd = keyOf(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
  const grid = useMemo(() => monthGrid(cursor), [cursor]);
  const rangeStart = view === 'calendar' ? grid[0].date : monthStart;
  const rangeEnd = view === 'calendar' ? grid[grid.length - 1].date : monthEnd;

  const month = useApi<DailyTodo[]>(`/api/todos${qs({ from: rangeStart, to: rangeEnd })}`, [rangeStart, rangeEnd]);
  const todayApi = useApi<DailyTodo[]>(`/api/todos${qs({ date: today })}`, [today]);
  const tasks = useApi<Task[]>('/api/tasks');

  const reload = () => {
    month.refresh();
    todayApi.refresh();
    onChanged?.();
  };

  const all = month.data || [];
  const monthList = all.filter((t) => monthKey(t.date) === monthKey(monthStart));
  const tags = useMemo(() => Array.from(new Set(all.map((t) => t.tag).filter(Boolean)).values()), [all]);

  const filtered = useMemo(() => {
    const k = query.trim().toLowerCase();
    return all.filter((t) => {
      if (priority && t.priority !== priority) return false;
      if (status === 'open' && t.done) return false;
      if (status === 'done' && !t.done) return false;
      if (tagFilter && t.tag !== tagFilter) return false;
      if (!k) return true;
      return `${t.title} ${t.tag} ${t.note} ${t.taskTitle || ''}`.toLowerCase().includes(k);
    });
  }, [all, priority, status, tagFilter, query]);

  const selectedTodos = useMemo(
    () => all.filter((t) => t.date === selectedDate).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
    [all, selectedDate],
  );
  const filteredByDate = useMemo(() => {
    const map = new Map<string, DailyTodo[]>();
    for (const t of filtered) {
      const list = map.get(t.date) || [];
      list.push(t);
      map.set(t.date, list);
    }
    return map;
  }, [filtered]);

  const monthDone = monthList.filter((t) => t.done).length;
  const monthRate = monthList.length ? Math.round((monthDone / monthList.length) * 100) : 0;
  const todayDone = (todayApi.data || []).filter((t) => t.done).length;
  const todayTotal = todayApi.data?.length || 0;
  const overdue = monthList.filter((t) => !t.done && t.date < today).length;

  const moveMonth = (delta: number) => {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(next);
    if (monthKey(selectedDate) !== `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`) {
      setSelectedDate(keyOf(next));
    }
  };
  const jumpToday = () => {
    setCursor(new Date());
    setSelectedDate(today);
  };
  const pickDate = (date: string) => {
    setSelectedDate(date);
    const d = dateFromKey(date);
    if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) setCursor(d);
  };

  const openNew = (date = selectedDate) => {
    setError('');
    setDraft({ title: '', date, priority: 'medium', tag: '', note: '', taskId: '', done: false });
  };
  const openEdit = (t: DailyTodo) => {
    setError('');
    setDraft({
      id: t.id, title: t.title, date: t.date, priority: t.priority || 'medium',
      tag: t.tag || '', note: t.note || '', taskId: t.taskId ? String(t.taskId) : '', done: !!t.done,
    });
  };

  const save = async () => {
    if (!draft || saving) return;
    if (!draft.title.trim()) { setError('待办内容不能为空'); return; }
    setSaving(true);
    setError('');
    try {
      const payload = {
        title: draft.title.trim(), date: draft.date, priority: draft.priority,
        tag: draft.tag.trim(), note: draft.note.trim(),
        taskId: draft.taskId ? Number(draft.taskId) : null,
        ...(draft.id ? { done: draft.done } : {}),
      };
      if (draft.id) await api.put(`/api/todos/${draft.id}`, payload);
      else await api.post('/api/todos', payload);
      setDraft(null);
      const d = dateFromKey(draft.date);
      setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
      setSelectedDate(draft.date);
      reload();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  };

  const toggle = async (t: DailyTodo) => {
    try { await api.put(`/api/todos/${t.id}`, { done: t.done ? 0 : 1 }); reload(); }
    catch (err) { setError((err as Error).message); }
  };
  const remove = async (t: DailyTodo, closeEditor = false) => {
    if (!window.confirm(`删除待办「${t.title}」？`)) return;
    try {
      await api.del(`/api/todos/${t.id}`);
      if (closeEditor) setDraft(null);
      reload();
    } catch (err) { setError((err as Error).message); }
  };

  const filtersActive = !!query.trim() || !!priority || status !== 'all' || !!tagFilter;

  return (
    <section id="daily-todos" className="wb-card overflow-hidden mb-5">
      <div className="px-4 lg:px-5 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-md bg-[var(--accent-light)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <ListTodo size={17} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">每日待办</h3>
              <Badge tone={todayTotal && todayDone === todayTotal ? 'green' : 'gray'}>{todayDone}/{todayTotal} 今日完成</Badge>
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">按天安排、勾选完成，支持优先级、标签、备注与任务关联</p>
          </div>
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-1.5">
          <div className="flex rounded-md border border-[var(--border)] p-0.5 bg-[var(--bg-primary)]">
            <button type="button" onClick={() => setView('list')}
              className={cx('h-7 px-2.5 rounded text-[11px] flex items-center gap-1',
                view === 'list' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]')}>
              <List size={12} />列表
            </button>
            <button type="button" onClick={() => setView('calendar')}
              className={cx('h-7 px-2.5 rounded text-[11px] flex items-center gap-1',
                view === 'calendar' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]')}>
              <CalendarDays size={12} />日历
            </button>
          </div>
          <div className="flex items-center gap-1">
            <IconButton title="上个月" onClick={() => moveMonth(-1)}><ChevronLeft size={16} /></IconButton>
            <button type="button" onClick={jumpToday} className="h-8 px-2 rounded-md text-xs font-medium hover:bg-[var(--bg-hover)] min-w-[92px]">
              {cursor.getFullYear()} 年 {cursor.getMonth() + 1} 月
            </button>
            <IconButton title="下个月" onClick={() => moveMonth(1)}><ChevronRight size={16} /></IconButton>
          </div>
          <Button variant="primary" onClick={() => openNew()}><Plus size={14} />新增待办</Button>
        </div>
      </div>

      <div className="px-4 lg:px-5 py-2.5 border-b border-[var(--border)] flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--text-tertiary)]">本月 {monthList.length} 条</span>
        <span className="text-[11px] text-[var(--text-tertiary)]">完成率 <b className="text-[var(--text-primary)]">{monthRate}%</b></span>
        <span className="text-[11px] text-[var(--text-tertiary)]">未完成 <b className="text-[var(--text-primary)]">{monthList.length - monthDone}</b></span>
        <span className="text-[11px] text-[var(--text-tertiary)]">逾期 <b className={overdue ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}>{overdue}</b></span>
        <div className="flex-1" />
        <div className="relative w-full sm:w-[220px]">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索待办 / 标签 / 备注"
            className="pl-8 h-9 py-0 text-xs" />
        </div>
        <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-9 py-0 text-xs w-[104px]">
          <option value="">全部优先级</option>
          {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value as 'all' | 'open' | 'done')} className="h-9 py-0 text-xs w-[96px]">
          <option value="all">全部状态</option>
          <option value="open">未完成</option>
          <option value="done">已完成</option>
        </Select>
        <Select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="h-9 py-0 text-xs w-[100px]">
          <option value="">全部标签</option>
          {tags.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
        {filtersActive && (
          <button type="button" onClick={() => { setQuery(''); setPriority(''); setStatus('all'); setTagFilter(''); }}
            className="h-9 px-2 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent)] flex items-center gap-1">
            <X size={12} />清除筛选
          </button>
        )}
      </div>

      {error && !draft && <div className="px-4 lg:px-5 pt-3"><Alert tone="red">{error}</Alert></div>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 p-3 lg:p-4">
          {view === 'calendar' ? (
            <div className="border border-[var(--border)] rounded-md overflow-hidden">
              <div className="grid grid-cols-7 bg-[var(--bg-secondary)] border-b border-[var(--border)]">
                {WEEK.map((w, i) => (
                  <div key={w} className={cx('py-1.5 text-center text-[11px] font-medium',
                    i >= 5 ? 'text-[var(--danger)]' : 'text-[var(--text-tertiary)]')}>{w}</div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {grid.map((cell, idx) => {
                  const list = filteredByDate.get(cell.date) || [];
                  const done = list.filter((t) => t.done).length;
                  const isToday = cell.date === today;
                  const isSelected = cell.date === selectedDate;
                  return (
                    <div key={cell.date} role="button" tabIndex={0}
                      onClick={() => pickDate(cell.date)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') pickDate(cell.date); }}
                      className={cx('relative min-h-[96px] p-1.5 border-b border-r border-[var(--border)] text-left cursor-pointer transition-colors',
                        'last:border-r-0 hover:bg-[var(--accent-light)]/40',
                        !cell.inMonth && 'opacity-45',
                        isSelected && 'bg-[var(--accent-light)]',
                        idx >= grid.length - 7 && 'border-b-0')}>
                      <div className="flex items-center justify-between mb-1">
                        <span className={cx('text-[11px] tabular-nums w-5 h-5 flex items-center justify-center rounded-full',
                          isToday ? 'bg-[var(--accent)] text-white font-semibold' : 'text-[var(--text-secondary)]')}>{cell.day}</span>
                        {!!list.length && <span className="text-[10px] text-[var(--text-tertiary)]">{done}/{list.length}</span>}
                      </div>
                      <div className="space-y-0.5">
                        {list.slice(0, 3).map((t) => (
                          <div key={t.id} className={cx('flex items-center gap-1 rounded px-1 py-0.5 text-[10px] leading-4',
                            t.done ? 'text-[var(--text-tertiary)] line-through' : 'text-[var(--text-primary)]')}>
                            <span className="w-1 h-1 rounded-full shrink-0" style={{ background: PRIORITY_COLOR[t.priority] }} />
                            <span className="truncate">{t.title}</span>
                          </div>
                        ))}
                        {list.length > 3 && <div className="text-[10px] text-[var(--text-tertiary)] pl-2">+{list.length - 3} 条</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {!filtered.length ? (
                <div className="text-center py-12">
                  <ListTodo size={30} className="mx-auto text-[var(--text-tertiary)] mb-2" />
                  <p className="text-sm text-[var(--text-secondary)]">{filtersActive ? '没有匹配的待办' : '本月还没有待办'}</p>
                  <p className="text-xs text-[var(--text-tertiary)] mt-1">{filtersActive ? '换一个筛选条件试试' : '从右上角新增，或切换到日历按天安排'}</p>
                </div>
              ) : (
                Array.from(filteredByDate.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => (
                  <div key={date} className="border border-[var(--border)] rounded-md overflow-hidden">
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--bg-secondary)]">
                      <button type="button" onClick={() => pickDate(date)}
                        className="flex items-center gap-2 text-left hover:text-[var(--accent)]">
                        <span className={cx('text-xs font-medium', date === today ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]')}>
                          {dayLabel(date)}
                        </span>
                        {date === today && <Badge tone="teal">今天</Badge>}
                      </button>
                      <span className="flex-1" />
                      <span className="text-[10px] text-[var(--text-tertiary)]">{list.filter((t) => t.done).length}/{list.length}</span>
                      <button type="button" onClick={() => openNew(date)} title="在这一天添加"
                        className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-tertiary)] hover:bg-[var(--accent-light)] hover:text-[var(--accent)]">
                        <Plus size={12} />
                      </button>
                    </div>
                    <ul className="divide-y divide-[var(--border)]">
                      {list.map((t) => <TodoRow key={t.id} todo={t} onToggle={toggle} onEdit={openEdit} onDelete={remove} />)}
                    </ul>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <aside className="border-t xl:border-t-0 xl:border-l border-[var(--border)] p-4 bg-[var(--bg-secondary)]/40">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <div className="text-sm font-semibold">{dayLabel(selectedDate)}</div>
              <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
                {selectedTodos.length ? `${selectedTodos.filter((t) => t.done).length} / ${selectedTodos.length} 项已完成` : '这一天还没有安排'}
              </p>
            </div>
            <Button variant="soft" className="h-8 px-2 text-xs shrink-0" onClick={() => openNew(selectedDate)}>
              <Plus size={13} />添加
            </Button>
          </div>
          {selectedTodos.length > 0 && (
            <div className="mb-3 h-1.5 rounded-full bg-[var(--border)] overflow-hidden">
              <div className="h-full bg-[var(--accent)] transition-[width]"
                style={{ width: `${Math.round((selectedTodos.filter((t) => t.done).length / selectedTodos.length) * 100)}%` }} />
            </div>
          )}
          {!selectedTodos.length ? (
            <div className="text-center py-8 border border-dashed border-[var(--border)] rounded-md">
              <CalendarDays size={22} className="mx-auto text-[var(--text-tertiary)] mb-1.5" />
              <p className="text-[11px] text-[var(--text-tertiary)]">给这一天加一条待办</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {selectedTodos.map((t) => (
                <li key={t.id} className="group rounded-md border border-[var(--border)] bg-white px-2.5 py-2">
                  <div className="flex items-start gap-2">
                    <button type="button" onClick={() => toggle(t)}
                      title={t.done ? '标记为未完成' : '标记完成'}
                      className={cx('mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0',
                        t.done ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] hover:border-[var(--accent)]')}>
                      {!!t.done && <Check size={10} />}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className={cx('text-xs leading-5 break-words', !!t.done && 'line-through text-[var(--text-tertiary)]')}>{t.title}</div>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        <span className="inline-flex items-center gap-0.5 text-[10px]" style={{ color: PRIORITY_COLOR[t.priority] }}>
                          <Circle size={7} fill="currentColor" />{PRIORITY_LABEL[t.priority]}
                        </span>
                        {!!t.tag && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-light)] text-[var(--accent)]">{t.tag}</span>}
                        {!!t.taskTitle && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-tertiary)] max-w-full truncate" title={t.taskTitle}>
                            <Link2 size={9} />{t.taskTitle}
                          </span>
                        )}
                      </div>
                      {!!t.note && <p className="text-[10px] text-[var(--text-tertiary)] mt-1 whitespace-pre-wrap break-words">{t.note}</p>}
                    </div>
                    <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <IconButton title="编辑" onClick={() => openEdit(t)} className="w-6 h-6"><Pencil size={12} /></IconButton>
                      <IconButton title="删除" onClick={() => remove(t)} danger className="w-6 h-6"><Trash2 size={12} /></IconButton>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {draft && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/30" onClick={() => !saving && setDraft(null)}>
          <div className="w-full max-w-[520px] max-h-[calc(100vh-2rem)] overflow-y-auto wb-card bg-white shadow-lg" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Escape' && !saving) setDraft(null); }}>
            <header className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
              <div>
                <h3 className="text-sm font-semibold">{draft.id ? '编辑待办' : '新增待办'}</h3>
                <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">安排到具体日期，可关联任务并补充备注</p>
              </div>
              <IconButton title="关闭" onClick={() => setDraft(null)} disabled={saving}><X size={16} /></IconButton>
            </header>
            <div className="p-4 space-y-3">
              {error && <Alert tone="red">{error}</Alert>}
              <Field label="待办内容">
                <Input autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void save(); } }}
                  placeholder="例如：复核设备监控 PRD 的告警流转" className="h-10" />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="日期">
                  <Input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="h-10" />
                </Field>
                <Field label="优先级">
                  <Select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Priority })} className="h-10">
                    {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="标签" hint="可复用已有标签">
                  <Input list="todo-tags" value={draft.tag} onChange={(e) => setDraft({ ...draft, tag: e.target.value })}
                    placeholder="需求评审 / 日报 / 联调" className="h-10" />
                  <datalist id="todo-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
                </Field>
                <Field label="关联任务" hint="可选">
                  <Select value={draft.taskId} onChange={(e) => setDraft({ ...draft, taskId: e.target.value })} className="h-10">
                    <option value="">不关联任务</option>
                    {(tasks.data || []).map((t) => <option key={t.id} value={String(t.id)}>{t.title}</option>)}
                  </Select>
                </Field>
              </div>
              <Field label="备注" hint="上下文、验收点、阻塞原因都可以写在这里">
                <Textarea rows={3} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                  placeholder="补充说明（可选）" />
              </Field>
              {draft.id && (
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input type="checkbox" checked={draft.done} onChange={(e) => setDraft({ ...draft, done: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent)]" />
                  已完成
                </label>
              )}
            </div>
            <footer className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border)] bg-[var(--bg-secondary)]/50">
              {draft.id && <Button variant="danger" onClick={() => { const t = all.find((x) => x.id === draft.id); if (t) void remove(t, true); }}>删除</Button>}
              <span className="flex-1" />
              <Button onClick={() => setDraft(null)} disabled={saving}>取消</Button>
              <Button variant="primary" onClick={() => void save()} disabled={saving}>{saving ? '保存中…' : '保存'}</Button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

function TodoRow({ todo, onToggle, onEdit, onDelete }: {
  todo: DailyTodo; onToggle: (t: DailyTodo) => void; onEdit: (t: DailyTodo) => void; onDelete: (t: DailyTodo) => void;
}) {
  return (
    <li className="group flex items-start gap-2 px-3 py-2 hover:bg-[var(--bg-hover)] border-l-2"
      style={{ borderLeftColor: PRIORITY_COLOR[todo.priority] }}>
      <input type="checkbox" checked={!!todo.done} onChange={() => onToggle(todo)}
        className="mt-0.5 w-4 h-4 accent-[var(--accent)] cursor-pointer shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={cx('text-xs leading-5 break-words flex-1', !!todo.done && 'line-through text-[var(--text-tertiary)]')}>{todo.title}</span>
          {!!todo.tag && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-light)] text-[var(--accent)] shrink-0">{todo.tag}</span>}
          <span className="text-[10px] shrink-0 inline-flex items-center gap-0.5" style={{ color: PRIORITY_COLOR[todo.priority] }}>
            <Circle size={7} fill="currentColor" />{PRIORITY_LABEL[todo.priority]}
          </span>
        </div>
        {(!!todo.taskTitle || !!todo.note) && (
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            {!!todo.taskTitle && <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-tertiary)] max-w-[240px] truncate" title={todo.taskTitle}><Link2 size={9} />{todo.taskTitle}</span>}
            {!!todo.note && <span className="text-[10px] text-[var(--text-tertiary)] truncate max-w-[320px]" title={todo.note}>{todo.note}</span>}
          </div>
        )}
      </div>
      <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
        <IconButton title="编辑" onClick={() => onEdit(todo)} className="w-6 h-6"><Pencil size={12} /></IconButton>
        <IconButton title="删除" onClick={() => onDelete(todo)} danger className="w-6 h-6"><Trash2 size={12} /></IconButton>
      </div>
    </li>
  );
}

