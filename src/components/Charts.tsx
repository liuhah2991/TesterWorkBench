/** 原生 SVG 图表，不引入 recharts 等图表库。 */
export function Donut({ value, label, size = 112, color = '#0D9488' }: { value: number; label?: string; size?: number; color?: string }) {
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const pct = Math.min(Math.max(value, 0), 100);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`完成率 ${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E7E5E4" strokeWidth="9" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="47%" textAnchor="middle" fontSize="22" fontWeight="600" fill="#1C1917">{pct}%</text>
      {label && <text x="50%" y="64%" textAnchor="middle" fontSize="11" fill="#78716C">{label}</text>}
    </svg>
  );
}

export function StatusBars({ data }: { data: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-3">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-3">
          <span className="w-14 text-xs text-[var(--text-secondary)] shrink-0">{d.label}</span>
          <div className="flex-1 h-2 rounded-full bg-[var(--bg-active)] overflow-hidden">
            <div className="h-full rounded-full transition-all duration-200" style={{ width: `${(d.value / max) * 100}%`, background: d.color }} />
          </div>
          <span className="w-6 text-xs text-right text-[var(--text-primary)]">{d.value}</span>
        </div>
      ))}
    </div>
  );
}
