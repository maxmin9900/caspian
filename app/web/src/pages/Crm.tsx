import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { contractLabel, fa, kg, sessionLabel, toman, when } from "../lib/format";
import { useApi } from "../lib/useApi";
import { Empty, Field, Kpi, Modal, PageHead, Pill } from "../components/ui";

type Lead = { id: string; name: string; phone: string; address: string; status: string; flag: string; source: string };
type Opportunity = { id: string; name: string; phone: string; status: string; entry_path: string };
type Customer = { id: string; center_name: string; phone: string; address: string; channel: string; stage: string; status: string; center_type: string; lat: number; lng: number };
type Contract = {
  id: string; customer_id: string; center_name: string; type: string; status: string; visits_per_week: number; duration_months: number;
  daily_kg: number; rate_per_kg: number; monthly_amount: number; tax: number; max_agreed_kg: number; signature_ref: string | null; end_date: string | null;
};

export function CrmHome() {
  const { data, error } = useApi<{ leads: number; opportunities: number; customers: number; active: number; drafts: number; sent: number; ending: number; recent: Customer[]; expiring: { id: string; center_name: string; status: string; end_date: string | null; visits_per_week: number }[] }>("/api/crm/overview");
  const { token } = useAuth();
  const navigate = useNavigate();
  const [quick, setQuick] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const [lines, setLines] = useState("");
  const [formError, setFormError] = useState("");
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <p className="muted">در حال چیدن چرخه مشتری…</p>;
  const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
  const funnel = [
    ["f1", "سرنخ", data.leads, rate(data.opportunities, data.leads + data.opportunities)],
    ["f2", "فرصت", data.opportunities, rate(data.drafts, data.opportunities || 1)],
    ["f3", "پیشنهاد تکمیلی", data.drafts, rate(data.sent, data.drafts + data.sent)],
    ["f4", "ارسال‌شده", data.sent, rate(data.active, data.sent + data.active)],
    ["f5", "قرارداد فعال", data.active, rate(data.active, data.customers || 1)],
  ] as const;
  const types = [...new Set(data.recent.map((item) => item.center_type).filter(Boolean))];
  return (
    <>
      <PageHead kicker="چرخه جذب و قرارداد" title="مدیریت ارتباط با مشتریان" text="از سرنخ تا مشتری فعال، در یک مسیر قابل پیگیری.">
        <button className="primary" type="button" onClick={() => { setFormError(""); setQuick(true); }}>+ ثبت سریع</button>
        <button className="ghost" type="button" onClick={() => { setFormError(""); setBulk(true); }}>ورود گروهی</button>
      </PageHead>
      <div className="kpis">
        <Kpi tone="green" icon="people" label="سرنخ‌های جدید" value={fa(data.leads)} hint="در ۳۰ روز اخیر" />
        <Kpi tone="blue" icon="case" label="فرصت‌های باز" value={fa(data.opportunities)} hint={`${fa(data.drafts)} قرارداد آماده امضا`} />
        <Kpi tone="purple" icon="doc" label="در انتظار امضا" value={fa(data.sent + data.drafts)} hint={`${fa(data.sent)} ارسال‌شده`} />
        <Kpi tone="amber" icon="clock" label="قراردادهای رو به اتمام" value={fa(data.ending)} hint="کمتر از ۴۵ روز" />
      </div>
      <div className="section-head">
        <div>
          <h2>مسیر تبدیل مشتری</h2>
          <p>وضعیت فرصت‌های فعال در چرخه فروش</p>
        </div>
        <Link to="/crm/opportunities">مشاهده فرصت‌ها</Link>
      </div>
      <div className="funnel">
        {funnel.map(([tone, label, value, percent]) => (
          <div className={tone} key={label}><b>{fa(value)}</b><span>{label}</span><small>نرخ تبدیل {fa(percent)}٪</small></div>
        ))}
      </div>
      <div className="crm-grid">
        <section className="card">
          <div className="card-head"><div><h2>قراردادهای نیازمند اقدام</h2><p>اولویت‌بندی بر اساس زمان</p></div><Link to="/crm/contracts">همه قراردادها</Link></div>
          {data.expiring.map((item) => {
            const ending = item.status === "active";
            const tag = item.status === "sent" ? "sent" : item.status === "draft" ? "draft" : ending ? "ending" : "change";
            const label = item.status === "sent" ? "ارسال‌شده" : item.status === "draft" ? "پیش‌نویس" : ending ? "رو به اتمام" : contractLabel[item.status] ?? item.status;
            return (
              <div className="deal" key={item.id}>
                <div><b>{item.center_name}</b><small>{fa(item.visits_per_week)} بازدید در هفته{item.end_date ? ` · تا ${fa(item.end_date)}` : ""}</small></div>
                <span className={`tag ${tag}`}>{label}</span>
                <i className="doc" />
              </div>
            );
          })}
        </section>
        <section className="card">
          <div className="card-head"><div><h2>مشتریان اخیر</h2><p>آخرین پروفایل‌های تکمیل‌شده</p></div></div>
          {data.recent.map((item, index) => (
            <Link className="person" key={item.id} to={`/crm/customers/${item.id}`}>
              <i className={`ava c${index % 5}`}>{item.center_name.slice(0, 1)}</i>
              <div><b>{item.center_name}</b><small>{item.center_type}</small></div>
              <span className={`tag type t${index % 4}`}>{item.center_type}</span>
              <i className="chev" />
            </Link>
          ))}
        </section>
        <section className="card">
          <div className="card-head"><h2>مشاهده مشتریان</h2></div>
          {types.map((type) => <div className="cat" key={type}><span className="tag type">{type}</span></div>)}
          <Link className="fleet-more" to="/crm/customers">مشاهده مشتریان</Link>
        </section>
      </div>
      {quick && (
        <Modal title="ثبت سریع سرنخ" onClose={() => setQuick(false)}>
          <Field label="نام مرکز"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="موبایل"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="آدرس"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          {formError && <div className="form-error">{formError}</div>}
          <button className="primary" type="button" onClick={async () => {
            try {
              await api("/api/crm/leads", token, { method: "POST", body: JSON.stringify(form) });
              setQuick(false);
              navigate("/crm/leads");
            } catch (err) { setFormError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ثبت سرنخ</button>
        </Modal>
      )}
      {bulk && (
        <Modal title="ورود گروهی سرنخ" onClose={() => setBulk(false)}>
          <Field label="هر خط: نام، موبایل، آدرس"><textarea value={lines} onChange={(e) => setLines(e.target.value)} placeholder={"کلینیک شفا، 09132000021، الهیه\nآزمایشگاه دانا، 09132000022، سجاد"} /></Field>
          {formError && <div className="form-error">{formError}</div>}
          <button className="primary" type="button" onClick={async () => {
            const rows = lines.split("\n").map((line) => line.split(/[،,]/).map((part) => part.trim())).filter((parts) => parts.length >= 2 && parts[0] && parts[1]);
            if (!rows.length) { setFormError("حداقل یک خط با نام و موبایل بنویسید"); return; }
            try {
              for (const [name, phone, address] of rows) {
                await api("/api/crm/leads", token, { method: "POST", body: JSON.stringify({ name, phone, address: address || "مشهد" }) });
              }
              setBulk(false);
              navigate("/crm/leads");
            } catch (err) { setFormError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ورود سرنخ‌ها</button>
        </Modal>
      )}
    </>
  );
}

export function LeadsPage() {
  const { data } = useApi<{ items: Lead[] }>("/api/crm/leads");
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const [error, setError] = useState("");
  return (
    <>
      <PageHead kicker="مشتریان" title="سرنخ‌ها" text="شماره موبایل یکتاست. سرنخ تا قبل از ثبت‌نام در فهرست مشتریان نمی‌آید.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="table-wrap">
        <table>
          <thead><tr><th>نام</th><th>موبایل</th><th>آدرس</th><th>وضعیت</th><th></th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((lead) => (
              <tr key={lead.id}>
                <td>{lead.name}{lead.flag === "new" && <small> سرنخ جدید</small>}</td>
                <td>{fa(lead.phone)}</td>
                <td>{lead.address}</td>
                <td>{lead.status === "open" ? "باز" : "تبدیل‌شده"}</td>
                <td>{lead.status === "open" && <button className="ghost" type="button" onClick={() => token && api(`/api/crm/leads/${lead.id}/opportunity`, token, { method: "POST" })}>تبدیل به فرصت</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="سرنخ جدید" onClose={() => setOpen(false)}>
          <Field label="نام"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="موبایل"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="آدرس"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try { await api("/api/crm/leads", token, { method: "POST", body: JSON.stringify(form) }); setOpen(false); }
            catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ثبت سرنخ</button>
        </Modal>
      )}
    </>
  );
}

export function OpportunitiesPage() {
  const { data } = useApi<{ opportunities: Opportunity[] }>("/api/crm/leads");
  const { token } = useAuth();
  const [open, setOpen] = useState<Opportunity | null>(null);
  const [form, setForm] = useState({ centerName: "", centerType: "درمانگاه", address: "", lat: 36.3, lng: 59.57 });
  return (
    <>
      <PageHead kicker="مشتریان" title="فرصت‌ها" text="فرصت همان جایی است که مسیر قرارداد شروع می‌شود." />
      <div className="table-wrap">
        <table>
          <thead><tr><th>نام</th><th>موبایل</th><th>مسیر</th><th>وضعیت</th><th></th></tr></thead>
          <tbody>
            {(data?.opportunities ?? []).map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td><td>{fa(item.phone)}</td><td>{item.entry_path}</td><td>{item.status}</td>
                <td>{item.status === "open" && <button className="ghost" type="button" onClick={() => { setOpen(item); setForm({ ...form, centerName: item.name, address: "" }); }}>ساخت مشتری</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(data?.opportunities.length ?? 0) === 0 && <Empty title="فرصتی نیست" text="از سرنخ‌ها یک مورد را تبدیل کنید." />}
      </div>
      {open && (
        <Modal title="کارت مشتری" onClose={() => setOpen(null)}>
          <Field label="نام مرکز"><input value={form.centerName} onChange={(e) => setForm({ ...form, centerName: e.target.value })} /></Field>
          <Field label="نوع مرکز"><input value={form.centerType} onChange={(e) => setForm({ ...form, centerType: e.target.value })} /></Field>
          <Field label="آدرس"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="عرض"><input type="number" step="0.0001" value={form.lat} onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })} /></Field>
          <Field label="طول"><input type="number" step="0.0001" value={form.lng} onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })} /></Field>
          <button className="primary" type="button" onClick={() => api(`/api/crm/opportunities/${open.id}/customer`, token, { method: "POST", body: JSON.stringify(form) }).then(() => setOpen(null))}>ساخت کارت</button>
        </Modal>
      )}
    </>
  );
}

export function CustomersPage() {
  const { data } = useApi<{ items: Customer[] }>("/api/crm/customers");
  const [q, setQ] = useState("");
  const items = (data?.items ?? []).filter((item) => `${item.center_name} ${item.phone} ${item.address}`.includes(q));
  return (
    <>
      <PageHead kicker="مشتریان" title="کارت مشتریان" text="هر مشتری یک کارت با پروفایل، قرارداد و تاریخچه تحویل است.">
        <input className="search-inline" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در نام، موبایل یا آدرس" />
      </PageHead>
      <div className="cards-3">
        {items.map((item) => (
          <Link className="card link-card" key={item.id} to={`/crm/customers/${item.id}`}>
            <b>{item.center_name}</b>
            <p>{item.center_type}</p>
            <small>{fa(item.phone)} · {item.channel === "legacy" ? "Legacy" : "کانال جدید"} · {item.stage === "active" ? "فعال" : item.stage}</small>
          </Link>
        ))}
      </div>
    </>
  );
}

export function CustomerCard() {
  const { id } = useParams();
  const { data } = useApi<{
    customer: Customer;
    contracts: Contract[];
    history: { id: string; date_key: string; weight: number; bag_count: number; status: string }[];
    sessions: { id: string; date_key: string; status: string; total_weight: number; vehicle_name: string | null; absent_reason: string | null }[];
    surplus: number;
    collectedMonth: number;
  }>(id ? `/api/crm/customers/${id}` : null);
  const [tab, setTab] = useState<"profile" | "contract" | "history">("profile");
  if (!data) return <p className="muted">در حال باز کردن کارت…</p>;
  return (
    <>
      <PageHead kicker="کارت مشتری" title={data.customer.center_name} text={`${data.customer.address} · مازاد این ماه ${kg(data.surplus)}`}>
        <Link to="/crm/customers">بازگشت به فهرست</Link>
      </PageHead>
      <div className="tabbar inner">
        <button className={tab === "profile" ? "tab active" : "tab"} type="button" onClick={() => setTab("profile")}>پروفایل</button>
        <button className={tab === "contract" ? "tab active" : "tab"} type="button" onClick={() => setTab("contract")}>قرارداد</button>
        <button className={tab === "history" ? "tab active" : "tab"} type="button" onClick={() => setTab("history")}>تحویل</button>
      </div>
      {tab === "profile" && (
        <section className="card">
          <div className="rowline"><b>نوع مرکز</b><span>{data.customer.center_type}</span></div>
          <div className="rowline"><b>موبایل</b><span>{fa(data.customer.phone)}</span></div>
          <div className="rowline"><b>مرحله پنل</b><span>{data.customer.stage}</span></div>
          <div className="rowline"><b>موقعیت</b><span>{fa(data.customer.lat)} ، {fa(data.customer.lng)}</span></div>
          <div className="rowline"><b>جمع ماه</b><span>{kg(data.collectedMonth)}</span></div>
        </section>
      )}
      {tab === "contract" && (
        <section className="card">
          {data.contracts.map((contract) => (
            <div className="rowline" key={contract.id}>
              <b><Pill value={contract.status} map={contractLabel} /></b>
              <span>{fa(contract.visits_per_week)} بازدید · سقف {kg(contract.max_agreed_kg)} · {toman(contract.monthly_amount)}</span>
              {contract.signature_ref && <small>شناسه امضا {contract.signature_ref}</small>}
            </div>
          ))}
          {data.contracts.length === 0 && <Empty title="قراردادی نیست" text="از بخش قراردادها پیش‌نویس بسازید." />}
        </section>
      )}
      {tab === "history" && (
        <section className="card">
          {data.history.map((item) => <div className="rowline" key={item.id}><b>{fa(item.date_key)}</b><span>{kg(item.weight)} · {fa(item.bag_count)} کیسه</span></div>)}
          <h2>وضعیت مأموریت</h2>
          {data.sessions.map((item) => <div className="rowline" key={item.id}><b>{item.vehicle_name || "ناوگان"}</b><span><Pill value={item.status} map={sessionLabel} /> {item.absent_reason || ""}</span><small>{fa(item.date_key)}</small></div>)}
          {data.history.length === 0 && <Empty title="هنوز تحویلی ثبت نشده" text="با تمام شدن وزن‌کشی در لجستیک، این برگه پر می‌شود." />}
        </section>
      )}
    </>
  );
}

const emptyContract = { customerId: "", type: "create", visitsPerWeek: 3, durationMonths: 12, dailyKg: 20, ratePerKg: 10000, monthlyAmount: 6000000, maxAgreedKg: 800 };

export function ContractsPage() {
  const { data } = useApi<{ items: Contract[]; customers: { id: string; center_name: string }[]; template: string }>("/api/crm/contracts");
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyContract);
  const [error, setError] = useState("");
  const monthly = useMemo(() => Math.round(form.dailyKg * 30 * form.ratePerKg), [form.dailyKg, form.ratePerKg]);
  return (
    <>
      <PageHead kicker="مشتریان" title="قراردادها" text="متن ثابت از مدیریت می‌آید. بخش متغیر تا قبل از امضا قابل ویرایش است و بعد قفل می‌شود.">
        <button className="primary" type="button" onClick={() => { setForm({ ...emptyContract, monthlyAmount: monthly }); setOpen(true); }}>+ افزودن مورد جدید</button>
      </PageHead>
      <section className="card template"><b>متن ثابت منتشرشده</b><p>{data?.template}</p></section>
      <div className="table-wrap">
        <table>
          <thead><tr><th>مرکز</th><th>وضعیت</th><th>بازدید</th><th>سقف</th><th>مبلغ ماهانه</th><th></th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((item) => (
              <tr key={item.id}>
                <td>{item.center_name}</td>
                <td><Pill value={item.status} map={contractLabel} /></td>
                <td>{fa(item.visits_per_week)}</td>
                <td>{kg(item.max_agreed_kg)}</td>
                <td>{toman(item.monthly_amount)}</td>
                <td className="actions">
                  {item.status === "draft" && <button className="ghost" type="button" onClick={() => token && api(`/api/crm/contracts/${item.id}/send`, token, { method: "POST" })}>ارسال</button>}
                  {item.status === "sent" && <button className="ghost" type="button" onClick={() => token && api(`/api/crm/contracts/${item.id}/sign`, token, { method: "POST" })}>ثبت امضای آزمایشی</button>}
                  {item.status === "active" && <button className="ghost" type="button" onClick={() => token && api<{ id: string }>("/api/crm/contracts", token, { method: "POST", body: JSON.stringify({ customerId: item.customer_id, type: "terminate", visitsPerWeek: item.visits_per_week, durationMonths: 1, dailyKg: item.daily_kg, ratePerKg: item.rate_per_kg, monthlyAmount: item.monthly_amount, maxAgreedKg: item.max_agreed_kg }) }).then((created) => api(`/api/crm/contracts/${created.id}/sign`, token, { method: "POST" }))}>فسخ</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="پیش‌نویس قرارداد" onClose={() => setOpen(false)}>
          <Field label="مشتری"><select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}><option value="">انتخاب</option>{(data?.customers ?? []).map((c) => <option key={c.id} value={c.id}>{c.center_name}</option>)}</select></Field>
          <Field label="نوع"><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="create">ایجاد</option><option value="renew">تمدید</option><option value="terminate">فسخ</option></select></Field>
          <Field label="بازدید هفتگی ۱ تا ۷"><input type="number" min={1} max={7} value={form.visitsPerWeek} onChange={(e) => setForm({ ...form, visitsPerWeek: Number(e.target.value) })} /></Field>
          <Field label="مقدار روزانه کیلو"><input type="number" value={form.dailyKg} onChange={(e) => setForm({ ...form, dailyKg: Number(e.target.value), monthlyAmount: Math.round(Number(e.target.value) * 30 * form.ratePerKg) })} /></Field>
          <Field label="نرخ هر کیلو"><input type="number" value={form.ratePerKg} onChange={(e) => setForm({ ...form, ratePerKg: Number(e.target.value), monthlyAmount: Math.round(form.dailyKg * 30 * Number(e.target.value)) })} /></Field>
          <Field label="مبلغ ماهانه قابل اصلاح"><input type="number" value={form.monthlyAmount || monthly} onChange={(e) => setForm({ ...form, monthlyAmount: Number(e.target.value) })} /></Field>
          <Field label="سقف توافقی ماه کیلو"><input type="number" value={form.maxAgreedKg} onChange={(e) => setForm({ ...form, maxAgreedKg: Number(e.target.value) })} /></Field>
          <p>مالیات ده‌درصد جدا حساب می‌شود: {toman((form.monthlyAmount || monthly) * 0.1)}</p>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try { await api("/api/crm/contracts", token, { method: "POST", body: JSON.stringify({ ...form, monthlyAmount: form.monthlyAmount || monthly }) }); setOpen(false); }
            catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ساخت پیش‌نویس</button>
        </Modal>
      )}
    </>
  );
}

export function SurplusPage() {
  const { data } = useApi<{ items: { id: string; center_name: string; collected: number; max_agreed_kg: number; surplus: number; monthly_amount: number }[] }>("/api/crm/surplus");
  return (
    <>
      <PageHead kicker="مشتریان" title="مازاد" text="مازاد یعنی وزن جمع‌آوری‌شده این ماه منهای سقف توافقی قرارداد. این وزن از لجستیک می‌آید و اینجا فقط خوانده می‌شود." />
      <div className="table-wrap">
        <table>
          <thead><tr><th>مرکز</th><th>جمع ماه</th><th>سقف</th><th>مازاد</th><th>مبلغ قرارداد</th></tr></thead>
          <tbody>{(data?.items ?? []).map((item) => <tr key={item.id}><td>{item.center_name}</td><td>{kg(item.collected)}</td><td>{kg(item.max_agreed_kg)}</td><td>{kg(item.surplus)}</td><td>{toman(item.monthly_amount)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
