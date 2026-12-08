import { fa } from "../lib/format";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} type="button" aria-label="بستن">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Kpi({ label, value, hint, tone, icon }: { label: string; value: string; hint: string; tone: string; icon?: string }) {
  return (
    <article className="kpi">
      <div>
        <div className="kpi-label">{label}</div>
        <div className="kpi-value">{value}</div>
        <div className="kpi-hint">{hint}</div>
      </div>
      <div className={`kpi-icon ${tone}${icon ? ` ${icon}` : ""}`} />
    </article>
  );
}

export function Pill({ value, map }: { value: string; map: Record<string, string> }) {
  return <span className={`pill ${value}`}>{map[value] ?? value}</span>;
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <div className="empty-mark" />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

export function Bars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="bars">
      {items.map((item) => (
        <div key={item.label} className="bar-col">
          <div className="bar" style={{ height: `${Math.max(8, (item.value / max) * 120)}px` }} />
          <span>{fa(item.label.split("/")[2] ?? item.label)}</span>
        </div>
      ))}
    </div>
  );
}

export function PageHead({ kicker, title, text, children }: { kicker: string; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="kicker">{kicker}</div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      <div className="page-actions">{children}</div>
    </div>
  );
}
