/** 最小自研 UI 组件：避免引入 shadcn/ui 等成套组件库。 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { Loader2, X } from 'lucide-react';
import { cx } from '../lib/utils';

type Variant = 'primary' | 'soft' | 'ghost' | 'danger';
type Tone = 'teal' | 'gray' | 'red' | 'amber' | 'green';

export function Button({ variant = 'ghost', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={cx('wb-btn', `wb-btn-${variant}`, className)} {...rest} />;
}

export function IconButton({ title, onClick, children, active, danger, className, disabled }: {
  title: string; onClick?: () => void; children: ReactNode; active?: boolean; danger?: boolean; className?: string; disabled?: boolean;
}) {
  return (
    <button
      type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className={cx('w-8 h-8 rounded-md flex items-center justify-center shrink-0 hover:bg-[var(--bg-hover)]',
        active && 'bg-[var(--accent-light)] text-[var(--accent)]',
        danger && 'text-[var(--danger)] hover:bg-red-50',
        !active && !danger && 'text-[var(--text-secondary)]', className)}
    >{children}</button>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx('wb-input', props.className)} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx('wb-textarea', props.className)} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx('wb-select', props.className)} />;
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-xs text-[var(--text-tertiary)]">{hint}</span>}
    </label>
  );
}

export function Card({ title, extra, children, className, bodyClass }: {
  title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={cx('wb-card', className)}>
      {(title || extra) && (
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border)]">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
          {extra}
        </header>
      )}
      <div className={cx('p-4', bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-5">
      <div>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-[var(--text-secondary)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function Tabs({ items, value, onChange }: {
  items: { key: string; label: string; icon?: ReactNode }[]; value: string; onChange: (key: string) => void;
}) {
  return (
    <div className="flex items-center gap-1 p-1 bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md w-fit">
      {items.map((item) => (
        <button key={item.key} type="button" onClick={() => onChange(item.key)}
          className={cx('px-3 py-1.5 text-xs rounded flex items-center gap-1.5',
            value === item.key ? 'bg-white text-[var(--accent)] font-medium border border-[var(--border)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]')}>
          {item.icon}{item.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, width = 'max-w-lg' }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4" onMouseDown={onClose}>
      <div className={cx('wb-card w-full max-h-[88vh] flex flex-col', width)} onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)]">
          <h3 className="text-sm font-semibold">{title}</h3>
          <IconButton title="关闭" onClick={onClose}><X size={16} /></IconButton>
        </header>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-5 py-3 border-t border-[var(--border)]">{footer}</footer>}
      </div>
    </div>
  );
}

const TONE_CLASS: Record<Tone, string> = {
  teal: 'bg-[var(--accent-light)] text-[var(--accent)]',
  gray: 'bg-[var(--bg-active)] text-[var(--text-secondary)]',
  red: 'bg-red-50 text-[var(--danger)]',
  amber: 'bg-amber-50 text-[var(--warning)]',
  green: 'bg-green-50 text-[var(--success)]',
};
export function Badge({ children, tone = 'gray', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cx('inline-flex items-center px-2 py-0.5 rounded text-xs font-medium', TONE_CLASS[tone], className)}>{children}</span>;
}

export function ProgressBar({ value, color, height = 6 }: { value: number; color?: string; height?: number }) {
  return (
    <div className="w-full rounded-full bg-[var(--bg-active)] overflow-hidden" style={{ height }}>
      <div className="h-full rounded-full transition-all duration-200 ease-in-out"
        style={{ width: `${Math.min(Math.max(value, 0), 100)}%`, background: color || 'var(--accent)' }} />
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-3 text-[var(--text-tertiary)]">{icon}</div>
      <p className="text-sm font-medium text-[var(--text-secondary)]">{title}</p>
      {description && <p className="mt-1 text-xs text-[var(--text-tertiary)] max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ label = '加载中...' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-secondary)]"><Loader2 size={16} className="animate-spin" />{label}</div>;
}

export function Alert({ tone = 'teal', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx('text-xs px-3 py-2 rounded-md mb-3', TONE_CLASS[tone])}>{children}</div>;
}
