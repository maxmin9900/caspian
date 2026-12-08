import { useState } from "react";
import { Link } from "react-router-dom";
import jalaali from "jalaali-js";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fa, kg, roleLabel, when } from "../lib/format";
import { useApi } from "../lib/useApi";
import { Bars, Empty, Field, Kpi, Modal, PageHead } from "../components/ui";

type Overview = {
  customers: number;
  contracts: number;
  collected: number;
  alerts: number;
  chart: { date: string; label: string; weight: number }[];
  activity: { id: string; actor_name: string; action: string; entity: string; at: string }[];
  openAlerts: { id: string; title: string; body: string }[];
  sessions: { status: string; n: number }[];
  leadCount: number;
  importBatch: { success: number; total: number } | null;
};
type UserRow = { id: string; name: string; mobile: string; role: string; status: string; last_login: string | null };
type Setting = { key: string; value: string; version: number };
type Audit = { id: string; actor_name: string; action: string; entity: string; entity_id: string; at: string };
type Batch = { id: string; status: string; total: number; success: number; rejected: number; duplicate: number; records: { id: string; name: string; phone: string; status: string; note: string | null }[] };
type Alert = { id: string; title: string; body: string; status: string; severity: string; workspace: string; at: string };

const settingTitle: Record<string, string> = {
  contractTemplate: "متن ثابت قرارداد",
  smsTemplate: "قالب پیامک",
  idleThresholdMinutes: "آستانه توقف بی‌دلیل (دقیقه)",
  weightTolerancePercent: "تلورانس مغایرت وزن (درصد)",
};

function dayName(key: string) {
  const [y, m, d] = key.split("/").map(Number);
  if (!y || !m || !d) return key;
  const g = jalaali.toGregorian(y, m, d);
  return ["ی", "د", "س", "چ", "پ", "ج", "ش"][new Date(g.gy, g.gm - 1, g.gd).getDay()];
}

export function ManagementHome() {
  const { data, error } = useApi<Overview>("/api/management/overview");
  const { dateLabel } = useAuth();
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <p className="muted">در حال چیدن نمای مدیریت…</p>;
  const overview = data;
  const done = overview.sessions.find((item) => item.status === "completed")?.n ?? 0;
  const all = data.sessions.reduce((sum, item) => sum + item.n, 0);
  const logistics = all ? Math.round((done / all) * 100) : 0;
  const crm = data.customers ? Math.round((data.contracts / data.customers) * 100) : 0;
  const migration = data.importBatch?.total ? Math.round((data.importBatch.success / data.importBatch.total) * 100) : 0;
  const ops = data.alerts ? Math.max(8, 100 - data.alerts * 12) : 100;
  function report() {
    const lines = ["شاخص,مقدار", `مشتریان,${overview.customers}`, `قراردادها,${overview.contracts}`, `جمع‌آوری امروز,${overview.collected}`, `هشدارها,${overview.alerts}`];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "caspian-overview.csv";
    link.click();
  }
  return (
    <>
      <PageHead kicker="نمای سازمانی" title="مرکز کنترل کاسپین" text="تصویر یکپارچه از عملکرد عملیاتی و تجاری امروز">
        <span className="date-chip">{dateLabel ? fa(dateLabel) : "امروز"}</span>
        <button className="primary" type="button" onClick={report}>دریافت گزارش</button>
      </PageHead>
      <div className="kpis">
        <Kpi tone="green" label="مشتریان فعال" value={fa(data.customers)} hint="کارت‌های قابل سرویس" />
        <Kpi tone="blue" label="قراردادهای فعال" value={fa(data.contracts)} hint="متن ثابت قفل پس از امضا" />
        <Kpi tone="purple" label="جمع‌آوری امروز" value={kg(data.collected)} hint="از تاریخچه تحویل همین روز" />
        <Kpi tone="amber" label="هشدارهای باز" value={fa(data.alerts)} hint="مغایرت، GPS و توقف" />
      </div>
      <div className="split">
        <section className="card">
          <h2>نبض عملیات</h2>
          <div className="pulse">
            <div className="pulse-card"><b>لجستیک {fa(logistics)}٪</b><span>{fa(done)} از {fa(all)} مأموریت امروز بسته شده</span><div className="track"><i style={{ width: `${logistics}%` }} /></div></div>
            <div className="pulse-card"><b>مشتریان {fa(crm)}٪</b><span>{fa(data.leadCount)} سرنخ باز · {fa(data.contracts)} قرارداد فعال</span><div className="track"><i style={{ width: `${crm}%` }} /></div></div>
            <div className="pulse-card"><b>عملیات {fa(ops)}٪</b><span>{fa(data.alerts)} هشدار باز روی تطبیق و ناوگان</span><div className="track"><i style={{ width: `${ops}%` }} /></div></div>
            <div className="pulse-card"><b>مهاجرت {fa(migration)}٪</b><span>{data.importBatch ? `${fa(data.importBatch.success)} از ${fa(data.importBatch.total)} رکورد وارد شده` : "هنوز دسته‌ای تأیید نشده"}</span><div className="track"><i style={{ width: `${migration}%` }} /></div></div>
          </div>
        </section>
        <section className="card">
          <h2>روند جمع‌آوری</h2>
          <p className="muted">هفت روز اخیر، از روی وزن ثبت‌شده</p>
          <Bars items={data.chart.map((item) => ({ label: dayName(item.date), value: item.weight }))} />
        </section>
      </div>
      <div className="split">
        <section className="card">
          <h2>فعالیت‌های اخیر</h2>
          {data.activity.map((item) => (
            <div className="rowline" key={item.id}><b>{item.action}</b><span>{item.actor_name} · {item.entity}</span><small>{when(item.at)}</small></div>
          ))}
        </section>
        <section className="card">
          <div className="page-head"><h2>هشدارهای کلیدی</h2><Link to="/management/alerts">مشاهده همه</Link></div>
          {data.openAlerts.length === 0 && <Empty title="هشدار بازی نیست" text="انحراف‌ها اینجا جمع می‌شوند." />}
          {data.openAlerts.map((alert) => (
            <div className="rowline warn" key={alert.id}><b>{alert.title}</b><span>{alert.body}</span></div>
          ))}
        </section>
      </div>
    </>
  );
}

export function AlertsPage() {
  const { data } = useApi<{ items: Alert[] }>("/api/management/alerts");
  const { token } = useAuth();
  const [workspace, setWorkspace] = useState("all");
  const items = (data?.items ?? []).filter((item) => workspace === "all" || item.workspace === workspace);
  return (
    <>
      <PageHead kicker="مدیریت" title="هشدارها" text="انحراف مسیر، مغایرت وزن، قطع GPS و رویدادهای حساس">
        <select value={workspace} onChange={(event) => setWorkspace(event.target.value)}>
          <option value="all">همه بخش‌ها</option>
          <option value="logistics">لجستیک</option>
          <option value="operations">عملیات</option>
          <option value="crm">مشتریان</option>
        </select>
      </PageHead>
      <div className="list">
        {items.map((alert) => (
          <article className="card list-card" key={alert.id}>
            <div>
              <b>{alert.title}</b>
              <p>{alert.body}</p>
              <small>{alert.workspace} · {when(alert.at)}</small>
            </div>
            {alert.status === "open" ? (
              <button className="ghost" type="button" onClick={() => token && api(`/api/management/alerts/${alert.id}/ack`, token, { method: "POST" })}>بستن هشدار</button>
            ) : <span className="pill matched">دیده‌شده</span>}
          </article>
        ))}
      </div>
    </>
  );
}

export function UsersPage() {
  const { data } = useApi<{ items: UserRow[] }>("/api/management/users");
  const { token, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", mobile: "", role: "crm", password: "" });
  const [error, setError] = useState("");
  async function save() {
    try {
      await api("/api/management/users", token, { method: "POST", body: JSON.stringify(form) });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ثبت نشد");
    }
  }
  return (
    <>
      <PageHead kicker="مدیریت" title="کاربران و نقش‌ها" text="هر کاربر داخلی یک نقش اصلی دارد. غیرفعال‌سازی تاریخچه را پاک نمی‌کند.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="table-wrap">
        <table>
          <thead><tr><th>نام</th><th>موبایل</th><th>نقش</th><th>وضعیت</th><th>آخرین ورود</th><th></th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{fa(item.mobile)}</td>
                <td>{roleLabel[item.role]}</td>
                <td><span className={`pill ${item.status === "active" ? "matched" : "absent"}`}>{item.status === "active" ? "فعال" : "غیرفعال"}</span></td>
                <td>{when(item.last_login)}</td>
                <td>{item.id !== user?.id && <button className="ghost" type="button" onClick={() => token && api(`/api/management/users/${item.id}`, token, { method: "PATCH", body: JSON.stringify({ status: item.status === "active" ? "inactive" : "active" }) })}>{item.status === "active" ? "غیرفعال‌سازی" : "فعال‌سازی"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="کاربر جدید" onClose={() => setOpen(false)}>
          <Field label="نام"><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="موبایل"><input value={form.mobile} onChange={(event) => setForm({ ...form, mobile: event.target.value })} /></Field>
          <Field label="نقش"><select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}><option value="management">مدیریت</option><option value="logistics">لجستیک</option><option value="crm">مشتریان</option><option value="operations">عملیات</option></select></Field>
          <Field label="رمز"><input value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={save}>ثبت کاربر</button>
        </Modal>
      )}
    </>
  );
}

export function SettingsPage() {
  const { data } = useApi<{ items: Setting[] }>("/api/management/settings");
  const { token } = useAuth();
  const [edit, setEdit] = useState<Setting | null>(null);
  const [value, setValue] = useState("");
  return (
    <>
      <PageHead kicker="مدیریت" title="تنظیمات" text="متن قرارداد، پیامک، آستانه توقف و تلورانس وزن. لجستیک و عملیات همین مقدار را می‌خوانند." />
      <div className="cards-3">
        {(data?.items ?? []).map((item) => (
          <article className="card" key={item.key}>
            <b>{settingTitle[item.key] ?? item.key}</b>
            <p>{item.value}</p>
            <small>نسخه {fa(item.version)}</small>
            <button className="ghost" type="button" onClick={() => { setEdit(item); setValue(item.value); }}>ویرایش</button>
          </article>
        ))}
      </div>
      {edit && (
        <Modal title={settingTitle[edit.key] ?? edit.key} onClose={() => setEdit(null)}>
          <Field label="مقدار">{edit.value.length > 80 ? <textarea value={value} onChange={(event) => setValue(event.target.value)} /> : <input value={value} onChange={(event) => setValue(event.target.value)} />}</Field>
          <button className="primary" type="button" onClick={() => token && api(`/api/management/settings/${edit.key}`, token, { method: "PUT", body: JSON.stringify({ value }) }).then(() => setEdit(null))}>ذخیره نسخه جدید</button>
        </Modal>
      )}
    </>
  );
}

export function MigrationPage() {
  const { data } = useApi<{ items: Batch[] }>("/api/management/imports");
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const [error, setError] = useState("");
  return (
    <>
      <PageHead kicker="مدیریت" title="مهاجرت داده" text="بارگذاری، بررسی تکراری بر اساس موبایل، سپس تأیید نهایی. تا قبل از تأیید، مشتری ساخته نمی‌شود.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      {(data?.items ?? []).map((batch) => (
        <section className="card" key={batch.id}>
          <div className="page-head">
            <div><b>دسته ERP</b><p>موفق {fa(batch.success)} · تکراری {fa(batch.duplicate)} · ردشده {fa(batch.rejected)} · وضعیت {batch.status}</p></div>
            {batch.status !== "imported" && <button className="primary" type="button" onClick={() => token && api(`/api/management/imports/${batch.id}/approve`, token, { method: "POST" })}>تأیید و ورود به CRM</button>}
          </div>
          <table>
            <thead><tr><th>نام</th><th>موبایل</th><th>وضعیت</th><th>یادداشت</th></tr></thead>
            <tbody>{batch.records.map((record) => <tr key={record.id}><td>{record.name}</td><td>{fa(record.phone || "—")}</td><td>{record.status}</td><td>{record.note}</td></tr>)}</tbody>
          </table>
        </section>
      ))}
      {open && (
        <Modal title="رکورد ERP" onClose={() => setOpen(false)}>
          <Field label="نام مرکز"><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="موبایل"><input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
          <Field label="آدرس"><input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try {
              await api("/api/management/imports", token, { method: "POST", body: JSON.stringify(form) });
              setOpen(false);
            } catch (err) {
              setError(err instanceof Error ? err.message : "ثبت نشد");
            }
          }}>افزودن به پیش‌نمایش</button>
        </Modal>
      )}
    </>
  );
}

export function AuditPage() {
  const [q, setQ] = useState("");
  const { data } = useApi<{ items: Audit[] }>(`/api/management/audit?q=${encodeURIComponent(q)}`);
  return (
    <>
      <PageHead kicker="مدیریت" title="گزارش تغییرات" text="این گزارش قابل حذف نیست. هر تغییر حساس با کاربر، موجودیت و زمان می‌ماند.">
        <input className="search-inline" value={q} onChange={(event) => setQ(event.target.value)} placeholder="جستجو بر اساس کاربر، عمل یا موجودیت" />
      </PageHead>
      <div className="table-wrap">
        <table>
          <thead><tr><th>زمان</th><th>کاربر</th><th>عمل</th><th>موجودیت</th><th>شناسه</th></tr></thead>
          <tbody>{(data?.items ?? []).map((item) => <tr key={item.id}><td>{when(item.at)}</td><td>{item.actor_name}</td><td>{item.action}</td><td>{item.entity}</td><td>{item.entity_id}</td></tr>)}</tbody>
        </table>
        {(data?.items.length ?? 0) === 0 && <Empty title="موردی نیست" text="با این عبارت چیزی در گزارش پیدا نشد." />}
      </div>
    </>
  );
}
