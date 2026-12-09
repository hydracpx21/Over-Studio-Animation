import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';

export function Section({
  title, children, defaultOpen = true, right, dense,
}: {
  title: string; children: React.ReactNode; defaultOpen?: boolean; right?: React.ReactNode; dense?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="section">
      <div className="section-head" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span>{title}</span>
        <span className="spacer" />
        {right && <div onClick={(e) => e.stopPropagation()}>{right}</div>}
      </div>
      {open && <div className="section-body" style={dense ? { gap: 4 } : undefined}>{children}</div>}
    </div>
  );
}

export function Field({ label, children, col }: { label: string; children: React.ReactNode; col?: boolean }) {
  return (
    <div className={`field${col ? ' col' : ''}`}>
      <label>{label}</label>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

export function NumberField({
  value, onChange, step = 0.01, min, max, precision = 3, disabled, title,
}: {
  value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number;
  precision?: number; disabled?: boolean; title?: string;
}) {
  const [text, setText] = useState(String(Number(value.toFixed(precision))));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(String(Number(value.toFixed(precision)))); }, [value, precision, focused]);
  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) {
      let v = n;
      if (min !== undefined) v = Math.max(min, v);
      if (max !== undefined) v = Math.min(max, v);
      onChange(v);
    } else setText(String(value));
  };
  return (
    <input
      className="num"
      title={title}
      disabled={disabled}
      value={text}
      inputMode="decimal"
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); commit(text); }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); onChange(value + step); }
        if (e.key === 'ArrowDown') { e.preventDefault(); onChange(value - step); }
      }}
    />
  );
}

export function Vec3Field({
  value, onChange, step = 0.01, precision = 3, suffix,
}: {
  value: [number, number, number]; onChange: (v: [number, number, number]) => void;
  step?: number; precision?: number; suffix?: string[];
}) {
  return (
    <div className="vec3">
      {(['x', 'y', 'z'] as const).map((axis, i) => (
        <div className="wrap" key={axis}>
          <span className={`axis ${axis}`}>{suffix?.[i] ?? axis.toUpperCase()}</span>
          <NumberField
            value={value[i]}
            step={step}
            precision={precision}
            onChange={(v) => {
              const next: [number, number, number] = [...value];
              next[i] = v;
              onChange(next);
            }}
          />
        </div>
      ))}
    </div>
  );
}

export function SliderField({
  label, value, min, max, step = 0.01, onChange, format, disabled,
}: {
  label?: string; value: number; min: number; max: number; step?: number;
  onChange: (v: number) => void; format?: (v: number) => string; disabled?: boolean;
}) {
  return (
    <div className="field col" style={{ gap: 3 }}>
      {label && (
        <div className="row between">
          <label style={{ fontSize: 10.5, color: 'var(--muted)' }}>{label}</label>
          <span className="mono" style={{ fontSize: 10, color: 'var(--text-2)' }}>{format ? format(value) : value.toFixed(2)}</span>
        </div>
      )}
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="colorfield">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="hex">{value}</span>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" className={`switch${on ? ' on' : ''}`} aria-label={label} title={label}
      onClick={() => onChange(!on)} />
  );
}

export function ToggleRow({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div className="row between" style={{ minHeight: 24 }}>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <span style={{ fontSize: 10.5, color: 'var(--text-2)' }}>{label}</span>
        {hint && <span className="dim" style={{ fontSize: 9 }}>{hint}</span>}
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

export function SelectField({
  value, onChange, options, label,
}: {
  value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; label?: string;
}) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function IconButton({
  title, onClick, active, disabled, children, className = '',
}: {
  title: string; onClick?: () => void; active?: boolean; disabled?: boolean;
  children: React.ReactNode; className?: string;
}) {
  return (
    <button type="button" title={title} aria-label={title} disabled={disabled}
      className={`iconbtn${active ? ' active' : ''} ${className}`} onClick={onClick}>
      {children}
    </button>
  );
}

export function Modal({
  title, children, footer, onClose, wide,
}: {
  title: string; children: React.ReactNode; footer?: React.ReactNode; onClose: () => void; wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal>
        <div className="modal-head">
          <h2>{title}</h2>
          <span className="spacer" />
          <button className="iconbtn" onClick={onClose} aria-label="Fechar"><X size={15} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  value, onChange, items,
}: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }> }) {
  return (
    <div className="inspector-tabs">
      {items.map((i) => (
        <button key={i.value} className={value === i.value ? 'active' : ''} onClick={() => onChange(i.value)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function TextField({
  value, onChange, placeholder, autoFocus, onEnter,
}: {
  value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; onEnter?: () => void;
}) {
  return (
    <input
      className="input"
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }}
    />
  );
}

export function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const show = (msg: string) => {
    setMessage(msg);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 2600);
  };
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  return { message, show };
}

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="toast">{message}</div>;
}

export function ColorSwatch({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <span style={{
      width: size, height: size, borderRadius: 4, background: color, border: '1px solid rgba(255,255,255,0.15)',
      display: 'inline-block', flex: 'none',
    }} />
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <div className="muted" style={{ fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 700 }}>{children}</div>;
}

export function useIdSafe() {
  return useId();
}
