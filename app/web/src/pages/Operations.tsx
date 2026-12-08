import { useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fa, kg, receiptLabel } from "../lib/format";
import { useApi } from "../lib/useApi";
import { Empty, Field, Kpi, Modal, PageHead, Pill } from "../components/ui";

type Receipt = { id: string; vehicle_name: string; plate: string; driver_name: string | null; shift_type: string; expected_kg: number; actual_kg: number | null; diff_kg: number | null; status: string };
type Bundle = { items: Receipt[]; open: number; matched: number; mismatch: number; expected: number; tolerance: number; dateLabel: string };

function useOps() {
  const { date } = useAuth();
  return useApi<Bundle>(date ? `/api/operations/deliveries?date=${date}` : null);
}

export function OperationsHome() {
  const { data, error: loadError } = useOps();
  const { token } = useAuth();
  const pendingPage = useLocation().pathname.endsWith("/reconcile");
  const [filter, setFilter] = useState(pendingPage ? "pending" : "all");
  const [row, setRow] = useState<Receipt | null>(null);
  const [actual, setActual] = useState(0);
  const [error, setError] = useState("");
  if (loadError) return <p className="form-error">{loadError}</p>;
  if (!data) return <p className="muted">در حال خواندن تحویل‌ها…</p>;
  const received = data.items.reduce((sum, item) => sum + (item.actual_kg ?? 0), 0);
  const visible = data.items.filter((item) => filter === "all" || item.status === filter);
  const pending = data.items.find((item) => item.status === "pending");
  return (
    <>
      <PageHead kicker="کنترل ورود به سایت" title="تحویل و تطبیق بار" text={`مقایسه وزن جمع‌آوری‌شده با وزن تحویل ناوگان. تلورانس فعلی ${fa(data.tolerance)} درصد است.`}>
        <button className="primary" type="button" onClick={() => { if (!pending) { setError("تحویل بازی برای ثبت نیست"); return; } setRow(pending); setActual(pending.expected_kg); setError(""); }}>+ ثبت تحویل</button>
      </PageHead>
      <div className="kpis">
        <Kpi tone="green" label="تحویل‌های امروز" value={fa(data.items.length)} hint={`${fa(data.open)} مورد در انتظار`} />
        <Kpi tone="blue" label="وزن دریافتی" value={kg(received)} hint={`انتظار ${kg(data.expected)}`} />
        <Kpi tone="purple" label="تطبیق کامل" value={fa(data.matched)} hint="داخل تلورانس" />
        <Kpi tone="amber" label="مغایرت باز" value={fa(data.mismatch)} hint="اختلاف بیش از تلورانس" />
      </div>
      <div className="filters">
        {[["all", "همه"], ["pending", "در انتظار"], ["matched", "تطبیق‌شده"], ["mismatch", "مغایرت"]].map(([id, label]) => (
          <button key={id} className={filter === id ? "ghost active" : "ghost"} type="button" onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {error && !row && <p className="form-error">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>ناوگان</th><th>شیفت</th><th>راننده</th><th>وزن مورد انتظار</th><th>وزن تحویلی</th><th>اختلاف</th><th>وضعیت</th><th></th></tr></thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <td>{item.vehicle_name}<small>{fa(item.plate)}</small></td>
                <td>{item.shift_type === "morning" ? "صبح" : "عصر"}</td>
                <td>{item.driver_name || "—"}</td>
                <td>{kg(item.expected_kg)}</td>
                <td>{item.actual_kg == null ? "—" : kg(item.actual_kg)}</td>
                <td>{item.diff_kg == null ? "—" : kg(item.diff_kg)}</td>
                <td><Pill value={item.status} map={receiptLabel} /></td>
                <td>{item.status === "pending" && <button className="ghost" type="button" onClick={() => { setRow(item); setActual(item.expected_kg); setError(""); }}>تطبیق</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <Empty title="برای این فیلتر رسیدی نیست" text="با تمام شدن وزن‌کشی، رسید تحویل همین‌جا ساخته می‌شود." />}
      </div>
      {row && (
        <Modal title={`تطبیق ${row.vehicle_name}`} onClose={() => setRow(null)}>
          <p>مورد انتظار {kg(row.expected_kg)}. اگر اختلاف از {fa(data.tolerance)}٪ بیشتر شود، هشدار به لجستیک و مدیریت می‌رود.</p>
          <Field label="وزن تحویلی کیلوگرم"><input type="number" value={actual} onChange={(e) => setActual(Number(e.target.value))} /></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try { await api(`/api/operations/receipts/${row.id}/reconcile`, token, { method: "POST", body: JSON.stringify({ actualKg: actual }) }); setRow(null); }
            catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ثبت تطبیق</button>
        </Modal>
      )}
    </>
  );
}

export function MismatchesPage() {
  const { data, error } = useOps();
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <p className="muted">در حال خواندن مغایرت‌ها…</p>;
  const items = data.items.filter((item) => item.status === "mismatch");
  return (
    <>
      <PageHead kicker="عملیات" title="مغایرت‌ها" text="اختلاف وزن جمع‌آوری و وزن تحویل که از تلورانس تنظیمات مدیریت گذشته است." />
      <div className="list">
        {items.map((item) => (
          <article className="card list-card" key={item.id}>
            <div><b>{item.vehicle_name}</b><p>انتظار {kg(item.expected_kg)} · تحویل {item.actual_kg == null ? "—" : kg(item.actual_kg)} · اختلاف {item.diff_kg == null ? "—" : kg(item.diff_kg)}</p></div>
            <span className="pill mismatch">مغایرت</span>
          </article>
        ))}
        {items.length === 0 && <Empty title="مغایرت باز نیست" text="اگر تطبیق خارج از تلورانس باشد اینجا دیده می‌شود." />}
      </div>
    </>
  );
}

export function OpsReports() {
  const { data } = useApi<{ byVehicle: { name: string; expected: number; actual: number; mismatches: number }[] }>("/api/operations/reports");
  return (
    <>
      <PageHead kicker="عملیات" title="گزارش تحویل" text="جمع مورد انتظار، وزن تحویلی و تعداد مغایرت هر ناوگان." />
      <div className="table-wrap">
        <table>
          <thead><tr><th>ناوگان</th><th>مورد انتظار</th><th>تحویلی</th><th>مغایرت</th></tr></thead>
          <tbody>{(data?.byVehicle ?? []).map((item) => <tr key={item.name}><td>{item.name}</td><td>{kg(item.expected)}</td><td>{kg(item.actual)}</td><td>{fa(item.mismatches)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
