/** 任务日历 / 甘特视图：沿用 dec-2026-key-events-calendar.html 的版式与克制的蓝灰配色。 */
import { useMemo, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx, formatTs } from '../../lib/utils';
import {
  STATUS_LABEL,
  type Task, type TaskStatus,
} from '../../types';

const DAY = 86400000;
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'];
const GANTT_MIN_DAY_W = 26;
const GANTT_LABEL_W = 232;

const STATUS_TONE: Record<TaskStatus, { fg: string; bg: string }> = {
  todo: { fg: '#57534e', bg: '#f1f5f9' },
  doing: { fg: '#0d9488', bg: '#ccfbf1' },
  blocked: { fg: '#dc2626', bg: '#fee2e2' },
  done: { fg: '#15803d', bg: '#dcfce7' },
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const mondayOffset = (d: Date) => (d.getDay() + 6) % 7;
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
const sameMonthDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
const monthTitle = (d: Date) => `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
const isOverdue = (t: Task) => t.status !== 'done' && !!t.dueAt && t.dueAt < Date.now();

const CAL_HEAD_H = 32;
const CAL_LANE_H = 26;
const CAL_WEEK_MIN_H = 96;

interface CalendarSegment {
  task: Task;
  lane: number;
  startCol: number;
  endCol: number;
  continuesLeft: boolean;
  continuesRight: boolean;
}

interface CalendarWeek {
  days: Date[];
  segments: CalendarSegment[];
  lanes: number;
}

function taskRange(task: Task): [number, number] | null {
  const startSource = task.startsAt ?? task.dueAt;
  const endSource = task.dueAt ?? task.startsAt;
  if (startSource == null || endSource == null) return null;
  const a = startOfDay(new Date(startSource)).getTime();
  const b = startOfDay(new Date(endSource)).getTime();
  return [Math.min(a, b), Math.max(a, b)];
}

interface TaskViewProps {
  tasks: Task[];
  month: Date;
  onShiftMonth: (delta: number) => void;
  onToday: () => void;
  onOpen: (id: number) => void;
}

function MonthNav({ month, onShiftMonth, onToday, hint }: Pick<TaskViewProps, 'month' | 'onShiftMonth' | 'onToday'> & { hint: string }) {
  return (
    <div className="ts-view-bar">
      <div className="ts-view-title">{monthTitle(month)}<em>{hint}</em></div>
      <div className="ts-view-nav">
        <button type="button" title="上个月" onClick={() => onShiftMonth(-1)}><ChevronLeft size={14} /></button>
        <button type="button" className="ts-today-btn" onClick={onToday}>今天</button>
        <button type="button" title="下个月" onClick={() => onShiftMonth(1)}><ChevronRight size={14} /></button>
      </div>
    </div>
  );
}

/** 月历：纯 7 列日期网格，任务条作为同宽绝对浮层对齐到列边界。 */
export function TaskCalendar({ tasks, month, onShiftMonth, onToday, onOpen }: TaskViewProps) {
  const todayIso = isoOf(new Date());
  const weeks = useMemo<CalendarWeek[]>(() => {
    const first = startOfMonth(month);
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const weekCount = Math.ceil((mondayOffset(first) + daysInMonth) / 7);
    const gridStart = addDays(first, -mondayOffset(first));

    return Array.from({ length: weekCount }, (_, weekIndex) => {
      const days = Array.from({ length: 7 }, (_, i) => addDays(gridStart, weekIndex * 7 + i));
      const weekStart = startOfDay(days[0]).getTime();
      const weekEnd = startOfDay(days[6]).getTime();
      const candidates: Omit<CalendarSegment, 'lane'>[] = [];

      for (const task of tasks) {
        const range = taskRange(task);
        if (!range) continue;
        const [rangeStart, rangeEnd] = range;
        if (rangeEnd < weekStart || rangeStart > weekEnd) continue;

        const clippedStart = Math.max(rangeStart, weekStart);
        const clippedEnd = Math.min(rangeEnd, weekEnd);
        candidates.push({
          task,
          startCol: Math.round((clippedStart - weekStart) / DAY),
          endCol: Math.round((clippedEnd - weekStart) / DAY),
          continuesLeft: rangeStart < weekStart,
          continuesRight: rangeEnd > weekEnd,
        });
      }

      candidates.sort((a, b) => a.startCol - b.startCol || b.endCol - a.endCol || a.task.id - b.task.id);
      const laneEnds: number[] = [];
      const segments = candidates.map((candidate) => {
        let lane = 0;
        while (laneEnds[lane] !== undefined && laneEnds[lane] >= candidate.startCol) lane += 1;
        laneEnds[lane] = candidate.endCol + 1;
        return { ...candidate, lane };
      });

      return { days, segments, lanes: laneEnds.length };
    });
  }, [tasks, month]);

  const maxLanes = Math.max(1, ...weeks.map((week) => week.lanes));
  const weekHeight = Math.max(CAL_WEEK_MIN_H, CAL_HEAD_H + maxLanes * CAL_LANE_H + 8);
  const rowsStyle: CSSProperties = {
    gridTemplateRows: `repeat(${weeks.length}, minmax(${weekHeight}px, 1fr))`,
  };

  return (
    <div className="ts-calendar-view">
      <MonthNav month={month} onShiftMonth={onShiftMonth} onToday={onToday} hint="日历视图 · 周一起始，按起止日入历" />

      <div className="ts-cal">
        <div className="ts-weekdays">
          {WEEK_HEAD.map((w, i) => <div key={w} className={cx(i >= 5 && 'wk')}>{w}</div>)}
        </div>
        <div className="ts-cal-rows" style={rowsStyle}>
          {weeks.map((week, weekIndex) => (
            <div className="ts-week" key={isoOf(week.days[0])}>
              <div className="ts-week-grid">
                {week.days.map((day) => {
                  const key = isoOf(day);
                  const out = !sameMonthDay(day, month);
                  const today = key === todayIso;
                  return (
                    <div key={key} className={cx('ts-day', out && 'out', today && 'today')}>
                      <span className="ts-day-num">{day.getDate()}</span>
                      {today && <i className="ts-day-today">今天</i>}
                    </div>
                  );
                })}
              </div>
              <div className="ts-week-bars">
                {week.segments.map((segment) => {
                  const tone = STATUS_TONE[segment.task.status];
                  const barStyle: CSSProperties = {
                    left: `calc(${(segment.startCol / 7) * 100}% + 3px)`,
                    width: `calc(${((segment.endCol - segment.startCol + 1) / 7) * 100}% - 6px)`,
                    top: segment.lane * CAL_LANE_H,
                    background: tone.bg,
                    color: tone.fg,
                    borderColor: `${tone.fg}59`,
                  };
                  return (
                    <button key={`${weekIndex}-${segment.task.id}`} type="button"
                      className={cx('ts-cal-bar', segment.continuesLeft && 'cont-left', segment.continuesRight && 'cont-right', isOverdue(segment.task) && 'late')}
                      style={barStyle}
                      title={`${segment.task.title} · ${STATUS_LABEL[segment.task.status]} · 进度 ${segment.task.progress}%`}
                      onClick={() => onOpen(segment.task.id)}>
                      <i className="ts-cal-bar-fill" style={{ width: `${Math.min(100, Math.max(0, segment.task.progress))}%`, background: tone.fg }} />
                      <span className="ts-cal-bar-title">{segment.task.title}</span>
                      <span className="ts-cal-bar-meta">{segment.task.progress}%</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 甘特：左侧任务列 + 按月日铺开的轨道，条形范围 = 创建日 → 截止日。 */
export function TaskGantt({ tasks, month, onShiftMonth, onToday, onOpen }: TaskViewProps) {
  const days = useMemo(() => {
    const first = startOfMonth(month);
    const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => addDays(first, i));
  }, [month]);
  const from = startOfDay(startOfMonth(month)).getTime();
  const to = addDays(startOfMonth(month), days.length).getTime();
  const todayIso = isoOf(new Date());
  const todayIdx = days.findIndex((d) => isoOf(d) === todayIso);
  const dayCount = days.length;
  const minWidth = GANTT_LABEL_W + dayCount * GANTT_MIN_DAY_W;
  const noDueTasks = useMemo(() => tasks.filter((t) => !t.dueAt), [tasks]);

  const rows = useMemo(() => tasks.map((task) => {
    const start = startOfDay(new Date(task.startsAt ?? task.createdAt)).getTime();
    const due = task.dueAt ? startOfDay(new Date(task.dueAt)).getTime() + DAY : 0;
    const end = Math.max(start + DAY, due);
    return { task, start, end, noDue: !task.dueAt, late: isOverdue(task) };
  })
    .filter((r) => r.start < to && r.end > from)
    .sort((a, b) => a.start - b.start || a.task.id - b.task.id), [tasks, from, to]);

  return (
    <div>
      <MonthNav month={month} onShiftMonth={onShiftMonth} onToday={onToday} hint="甘特视图 · 按创建日 → 截止日成条" />

      <div className="ts-gantt">
        <div className="ts-gantt-scroll">
          <div className="ts-gantt-inner" style={{ minWidth: minWidth }}>
            <div className="ts-gantt-head">
              <div className="ts-gantt-corner" style={{ width: GANTT_LABEL_W }}>
                <span>任务</span><span>{rows.length} 项</span>
              </div>
              <div className="ts-gantt-days">
                {days.map((d, i) => (
                  <div key={i} className={cx('ts-gantt-day', isWeekend(d) && 'wk', i === todayIdx && 'today')}>
                    <span>{WEEK[d.getDay()]}</span><b>{d.getDate()}</b>
                  </div>
                ))}
              </div>
            </div>

            {rows.length === 0 ? (
              <div className="ts-empty" style={{ margin: 12 }}>本月范围内没有任务。切换月份，或给任务补上截止日再看。</div>
            ) : rows.map((r) => {
              const tone = STATUS_TONE[r.task.status];
              const clippedStart = Math.max(r.start, from);
              const clippedEnd = Math.min(r.end, to);
              const startDay = (clippedStart - from) / DAY;
              const spanDays = (clippedEnd - clippedStart) / DAY;
              const leftPct = (startDay / dayCount) * 100;
              const widthPct = (spanDays / dayCount) * 100;
              const showBarText = spanDays >= 2;
              return (
                <div key={r.task.id} className="ts-gantt-row" role="button" tabIndex={0}
                  onClick={() => onOpen(r.task.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(r.task.id); } }}>
                  <div className="ts-gantt-label" style={{ width: GANTT_LABEL_W }}>
                    <div className="ts-gantt-title">{r.task.title}</div>
                    <div className="ts-gantt-sub">
                      <i className="ts-mini-dot" style={{ background: tone.fg }} />
                      <span className="ts-gantt-subtext">
                        {STATUS_LABEL[r.task.status]} · {r.task.progress}%
                        {r.late && <i className="ts-late-flag">逾期</i>}
                        {r.task.projectName ? ` · ${r.task.projectName}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="ts-gantt-track">
                    {days.map((d, i) => (
                      <span key={i} className={cx('ts-gantt-cellbg', isWeekend(d) && 'wk', i === todayIdx && 'today')} />
                    ))}
                    {todayIdx >= 0 && <span className="ts-now" style={{ left: `${((todayIdx + 0.5) / dayCount) * 100}%` }} />}
                    <span className={cx('ts-bar', r.noDue && 'milestone', r.late && 'late')}
                      style={{ left: `calc(${leftPct}% + 2px)`, width: `calc(${widthPct}% - 4px)`, background: tone.bg, color: tone.fg, borderColor: `${tone.fg}59` }}
                      title={`${r.task.title}｜${formatTs(r.start, false)} → ${r.noDue ? '无截止日' : formatTs(r.task.dueAt, false)}｜进度 ${r.task.progress}%`}>
                      <span className="ts-bar-fill" style={{ width: `${Math.min(100, Math.max(0, r.task.progress))}%`, background: tone.fg }} />
                      {showBarText && <span className="ts-bar-text">{r.noDue ? '无截止日' : `${r.task.progress}%`}</span>}
                    </span>
                    {r.noDue && <span className="ts-milestone" style={{ left: `calc(${leftPct + widthPct}% + 6px)`, color: tone.fg }}>无截止日</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {noDueTasks.length > 0 && (
        <div className="ts-nodue">
          <div className="ts-nodue-title">未设置截止日 · {noDueTasks.length} 项<em>（无截止日不计入甘特轨道）</em></div>
          <div className="ts-nodue-list">
            {noDueTasks.map((t) => (
              <button key={t.id} type="button" className={cx('ts-chip', t.status)} onClick={() => onOpen(t.id)}>{t.title}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
