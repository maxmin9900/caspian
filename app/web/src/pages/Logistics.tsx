import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fa, kg, sessionLabel } from "../lib/format";
import { useApi } from "../lib/useApi";
import { FleetMap, type FleetPhase, type MapStop, type MapVehicle } from "../components/FleetMap";
import { Empty, Field, Kpi, Modal, PageHead, Pill } from "../components/ui";

type Session = MapStop & { total_weight: number; bag_count: number; absent_reason: string | null; address: string; type: string };
type Bundle = {
  vehicles: (MapVehicle & { sessionCount: number; doneCount: number; collectedKg: number; max_capacity_kg: number })[];
  sessions: Session[];
  staff: { id: string; name: string; mobile: string; position: string; status: string }[];
  shifts: { id: string; type: string; status: string }[];
  assignments: { id: string; shift_type: string; vehicle_name: string; driver_name: string; collector_name: string; vehicle_id: string }[];
  alerts: { id: string; title: string; body: string }[];
  collected: number;
  tolerance: number;
  idleMinutes: number;
  activeContracts: { customer_id: string; center_name: string }[];
  dateLabel: string;
};

function useLogistics() {
  const { date } = useAuth();
  return useApi<Bundle>(date ? `/api/logistics/overview?date=${date}` : null);
}

const phaseLabel: Record<FleetPhase, string> = { on: "در مسیر", delay: "تاخیر", lost: "GPS قطع", load: "در حال بارگیری" };

function fleetPhase(vehicle: { id: string; gps_status: string; connectivity: string }, sessions: { vehicle_id: string; status: string }[]): FleetPhase {
  if (vehicle.gps_status === "lost") return "lost";
  const own = sessions.filter((item) => item.vehicle_id === vehicle.id);
  if (own.some((item) => item.status === "weighing" || item.status === "arrived")) return "load";
  if (vehicle.connectivity === "offline") return "delay";
  return "on";
}

export function LogisticsHome() {
  const { data, error } = useLogistics();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <p className="muted">در حال خواندن موقعیت ناوگان…</p>;
  const vehicles = data.vehicles.map((vehicle) => ({ ...vehicle, phase: fleetPhase(vehicle, data.sessions) }));
  const online = vehicles.filter((item) => item.connectivity === "online").length;
  const loading = vehicles.filter((item) => item.phase === "load").length;
  const done = data.sessions.filter((item) => item.status === "completed").length;
  const moving = data.sessions.filter((item) => ["en_route", "arrived", "weighing"].includes(item.status)).length;
  const waiting = data.sessions.filter((item) => item.status === "planned").length;
  const cancelled = data.sessions.filter((item) => item.status === "absent").length;
  const total = data.sessions.length || 1;
  const progress = data.sessions.length ? Math.round((done / data.sessions.length) * 100) : 0;
  const capMax = Math.max(...vehicles.map((item) => item.max_capacity_kg), 1);
  const morning = data.shifts.some((item) => item.type === "morning");
  return (
    <>
      <PageHead kicker={fa(data.dateLabel)} title="نمای زنده لجستیک" text="وضعیت شیفت صبح، ناوگان و Sessionهای جمع‌آوری در مشهد.">
        <button className="primary" type="button" onClick={() => navigate("/logistics/sessions", { state: { create: true } })}>+ Session جدید</button>
        <button className="ghost" data-pop type="button" onClick={() => window.dispatchEvent(new Event("caspian-date"))}>انتخاب تاریخ</button>
      </PageHead>
      <div className="kpis">
        <Kpi tone="green" icon="truck" label="ناوگان فعال" value={`${fa(online)} از ${fa(vehicles.length)}`} hint={`${fa(loading)} در حال بارگیری`} />
        <Kpi tone="blue" icon="route" label="Sessionهای امروز" value={fa(data.sessions.length)} hint={`${fa(done)} تکمیل شده`} />
        <Kpi tone="purple" icon="scale" label="بار جمع‌آوری‌شده" value={kg(data.collected)} hint="از مأموریت‌های تمام‌شده" />
        <Kpi tone="amber" icon="alert" label="هشدارهای فعال" value={fa(data.alerts.length)} hint="نیازمند بررسی" />
      </div>
      <div className="live">
        <section className="card fleet-card">
          <div className="card-head">
            <div>
              <h2>وضعیت ناوگان</h2>
              <div className="chips">
                <span className="chip">{morning ? "شیفت صبح" : "شیفت عصر"}</span>
                <span className="chip ok">{fa(online)} آنلاین</span>
              </div>
            </div>
          </div>
          {vehicles.map((vehicle) => (
            <button className={`fleet ${vehicle.phase}${selected === vehicle.id ? " selected" : ""}`} key={vehicle.id} type="button" onClick={() => setSelected(vehicle.id === selected ? undefined : vehicle.id)}>
              <div className="fleet-top">
                <div><b>{vehicle.name}</b><small>{fa(vehicle.plate)} · {fa(vehicle.doneCount)} از {fa(vehicle.sessionCount)} مرکز</small></div>
                <i className="mark truck" />
              </div>
              <div className={`track ${vehicle.phase}`}><i style={{ width: `${vehicle.progress}%` }} /></div>
              <div className="fleet-meta"><em>{fa(vehicle.progress)}٪</em><span className={`pill ${vehicle.phase}`}>{phaseLabel[vehicle.phase]}</span></div>
            </button>
          ))}
          <Link className="fleet-more" to="/logistics/fleet">مشاهده همه ناوگان</Link>
        </section>
        <section className="card map-card">
          <div className="card-head">
            <div>
              <h2>موقعیت زنده ناوگان</h2>
              <p>آخرین موقعیت ثبت‌شده روی مسیر امروز</p>
            </div>
            <button className="card-link" type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? "بستن" : "مشاهده تمام‌صفحه"}</button>
          </div>
          <FleetMap vehicles={vehicles} stops={data.sessions} selected={selected} expanded={expanded} />
        </section>
      </div>
      <div className="split three">
        <section className="card">
          <div className="card-head"><h2>پیشرفت Sessionها</h2></div>
          <div className="statline"><b>{fa(progress)}٪</b><span>شیفت جاری، نسبت مأموریت بسته‌شده</span></div>
          <div className="seg">
            <i className="done" style={{ width: `${(done / total) * 100}%` }} />
            <i className="wait" style={{ width: `${(waiting / total) * 100}%` }} />
            <i className="move" style={{ width: `${(moving / total) * 100}%` }} />
            <i className="cancel" style={{ width: `${(cancelled / total) * 100}%` }} />
          </div>
          <div className="legend-row">
            <span><i className="done" /> انجام‌شده <b>{fa(done)}</b></span>
            <span><i className="wait" /> در انتظار <b>{fa(waiting)}</b></span>
            <span><i className="move" /> در حال انجام <b>{fa(moving)}</b></span>
            <span><i className="cancel" /> لغو شده <b>{fa(cancelled)}</b></span>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <div><h2>ظرفیت جمع‌آوری</h2><p>ظرفیت خالی هر ناوگان</p></div>
          </div>
          <div className="cap-chart">
            {vehicles.map((vehicle) => (
              <div className="cap-col" key={vehicle.id}>
                <div className="cap-bar" style={{ height: `${Math.max(28, (vehicle.max_capacity_kg / capMax) * 112)}px` }}>
                  <i style={{ height: `${Math.min(100, (vehicle.collectedKg / vehicle.max_capacity_kg) * 100)}%` }} />
                </div>
                <span>{vehicle.name.split(" ")[0]}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>هشدارهای اخیر</h2><Link to="/logistics">همه هشدارها</Link></div>
          {data.alerts.length === 0 && <Empty title="هشدار باز نیست" text="انحراف و مغایرت اینجا می‌آید." />}
          {data.alerts.map((alert) => (
            <div className="alert-row" key={alert.id}><i className="bang" /><div><b>{alert.title}</b><span>{alert.body}</span></div></div>
          ))}
        </section>
      </div>
    </>
  );
}

export function FleetPage() {
  const { data } = useLogistics();
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", plate: "", maxCapacityKg: 1500, lat: 36.3, lng: 59.58 });
  const [error, setError] = useState("");
  return (
    <>
      <PageHead kicker="لجستیک" title="ناوگان" text="هر ماشین پلاک یکتا، ظرفیت و یک دستگاه وزن دارد. موقعیت روی نقشه واقعی مشهد است.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="cards-3">
        {(data?.vehicles ?? []).map((vehicle) => (
          <article className="card" key={vehicle.id}>
            <b>{vehicle.name}</b>
            <p>{fa(vehicle.plate)}</p>
            <small>ظرفیت {kg(vehicle.max_capacity_kg)} · دستگاه {vehicle.id}</small>
            <div className="legend"><span className={vehicle.gps_status === "lost" ? "lost" : vehicle.connectivity === "offline" ? "off" : "on"} />{vehicle.gps_status === "lost" ? "GPS قطع" : vehicle.connectivity}</div>
          </article>
        ))}
      </div>
      {open && (
        <Modal title="ماشین جدید" onClose={() => setOpen(false)}>
          <Field label="نام"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="پلاک"><input value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} /></Field>
          <Field label="ظرفیت کیلوگرم"><input type="number" value={form.maxCapacityKg} onChange={(e) => setForm({ ...form, maxCapacityKg: Number(e.target.value) })} /></Field>
          <Field label="عرض جغرافیایی"><input type="number" step="0.0001" value={form.lat} onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })} /></Field>
          <Field label="طول جغرافیایی"><input type="number" step="0.0001" value={form.lng} onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })} /></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try {
              await api("/api/logistics/vehicles", token, { method: "POST", body: JSON.stringify(form) });
              setOpen(false);
            } catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>ثبت ناوگان</button>
        </Modal>
      )}
    </>
  );
}

export function StaffPage() {
  const { data } = useLogistics();
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", mobile: "", position: "driver" });
  return (
    <>
      <PageHead kicker="لجستیک" title="پرسنل" text="راننده مسیر را می‌بیند. جمع‌آور وزن را با دستگاه ثبت می‌کند و در این مرحله مدیر لجستیک وزن دستی را با دلیل ثبت می‌کند.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="table-wrap">
        <table>
          <thead><tr><th>نام</th><th>موبایل</th><th>جایگاه</th><th>وضعیت</th></tr></thead>
          <tbody>{(data?.staff ?? []).map((person) => <tr key={person.id}><td>{person.name}</td><td>{fa(person.mobile)}</td><td>{person.position === "driver" ? "راننده" : "جمع‌آور"}</td><td>فعال</td></tr>)}</tbody>
        </table>
      </div>
      {open && (
        <Modal title="پرسنل جدید" onClose={() => setOpen(false)}>
          <Field label="نام"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="موبایل"><input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></Field>
          <Field label="جایگاه"><select value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })}><option value="driver">راننده</option><option value="collector">جمع‌آور</option></select></Field>
          <button className="primary" type="button" onClick={() => api("/api/logistics/staff", token, { method: "POST", body: JSON.stringify(form) }).then(() => setOpen(false))}>ثبت</button>
        </Modal>
      )}
    </>
  );
}

export function ShiftsPage() {
  const { data } = useLogistics();
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ shiftId: "sh-m", vehicleId: "", driverId: "", collectorId: "" });
  return (
    <>
      <PageHead kicker="لجستیک" title="شیفت‌ها" text="دو شیفت ثابت صبح و عصر. اول مأموریت‌ها چیده می‌شوند، بعد ماشین و بعد پرسنل.">
        <button className="primary" type="button" onClick={() => setOpen(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="cards-3">
        {(data?.shifts ?? []).map((shift) => (
          <article className="card" key={shift.id}>
            <b>{shift.type === "morning" ? "شیفت صبح" : "شیفت عصر"}</b>
            <p>{shift.status === "published" ? "منتشر شده" : shift.status}</p>
            {(data?.assignments ?? []).filter((item) => (shift.type === "morning" ? item.shift_type === "morning" : item.shift_type === "evening")).map((item) => (
              <div className="rowline" key={item.id}><b>{item.vehicle_name}</b><span>{item.driver_name} / {item.collector_name}</span></div>
            ))}
          </article>
        ))}
      </div>
      {open && data && (
        <Modal title="تخصیص به شیفت" onClose={() => setOpen(false)}>
          <Field label="شیفت"><select value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })}>{data.shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.type === "morning" ? "صبح" : "عصر"}</option>)}</select></Field>
          <Field label="ماشین"><select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}><option value="">انتخاب</option>{data.vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="راننده"><select value={form.driverId} onChange={(e) => setForm({ ...form, driverId: e.target.value })}><option value="">انتخاب</option>{data.staff.filter((s) => s.position === "driver").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="جمع‌آور"><select value={form.collectorId} onChange={(e) => setForm({ ...form, collectorId: e.target.value })}><option value="">انتخاب</option>{data.staff.filter((s) => s.position === "collector").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <button className="primary" type="button" onClick={() => api("/api/logistics/assignments", token, { method: "POST", body: JSON.stringify(form) }).then(() => setOpen(false))}>ثبت تخصیص</button>
        </Modal>
      )}
    </>
  );
}

export function SessionsPage() {
  const { data } = useLogistics();
  const { token } = useAuth();
  const location = useLocation();
  const [create, setCreate] = useState(false);
  useEffect(() => {
    if ((location.state as { create?: boolean } | null)?.create) setCreate(true);
  }, [location.state]);
  const [weigh, setWeigh] = useState<Session | null>(null);
  const [absent, setAbsent] = useState<Session | null>(null);
  const [form, setForm] = useState({ customerId: "", assignmentId: "", type: "extra" });
  const [count, setCount] = useState(2);
  const [weights, setWeights] = useState<number[]>([10, 12]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <>
      <PageHead kicker="لجستیک" title="مأموریت‌ها" text="هر Session یک مراجعه به یک مشتری در یک شیفت است. وزن بعد از رسیدن ثبت می‌شود و تاریخچه مشتری و تحویل عملیات را به‌روز می‌کند.">
        <button className="primary" type="button" onClick={() => setCreate(true)}>+ افزودن مورد جدید</button>
      </PageHead>
      <div className="table-wrap">
        <table>
          <thead><tr><th>مرکز</th><th>وضعیت</th><th>وزن</th><th>کیسه</th><th>اقدام</th></tr></thead>
          <tbody>
            {(data?.sessions ?? []).map((session) => (
              <tr key={session.id}>
                <td>{session.center_name}<small>{session.address}</small></td>
                <td><Pill value={session.status} map={sessionLabel} /></td>
                <td>{session.total_weight ? kg(session.total_weight) : "—"}</td>
                <td>{fa(session.bag_count || "—")}</td>
                <td className="actions">
                  {["planned", "en_route"].includes(session.status) && <button className="ghost" type="button" onClick={() => token && api(`/api/logistics/sessions/${session.id}/arrive`, token, { method: "POST" })}>رسیدم</button>}
                  {["arrived", "weighing"].includes(session.status) && <button className="ghost" type="button" onClick={() => { setWeigh(session); setError(""); }}>وزن‌کشی</button>}
                  {["planned", "en_route", "arrived"].includes(session.status) && <button className="ghost" type="button" onClick={() => setAbsent(session)}>غایب</button>}
                  {session.status === "absent" && <button className="ghost" type="button" onClick={() => token && api(`/api/logistics/sessions/${session.id}/reactivate`, token, { method: "POST" })}>فعال‌سازی</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {create && data && (
        <Modal title="مأموریت جدید" onClose={() => setCreate(false)}>
          <Field label="مرکز دارای قرارداد فعال"><select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}><option value="">انتخاب</option>{data.activeContracts.map((c) => <option key={c.customer_id} value={c.customer_id}>{c.center_name}</option>)}</select></Field>
          <Field label="شیفت و ماشین"><select value={form.assignmentId} onChange={(e) => setForm({ ...form, assignmentId: e.target.value })}><option value="">انتخاب</option>{data.assignments.map((a) => <option key={a.id} value={a.id}>{a.shift_type === "morning" ? "صبح" : "عصر"} · {a.vehicle_name}</option>)}</select></Field>
          <Field label="نوع"><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="extra">مراجعه اضافه</option><option value="regular">برنامه ثابت</option></select></Field>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try {
              await api("/api/logistics/sessions", token, { method: "POST", body: JSON.stringify(form) });
              setCreate(false);
            } catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>افزودن به شیفت</button>
        </Modal>
      )}
      {weigh && (
        <Modal title={`وزن کیسه‌های ${weigh.center_name}`} onClose={() => setWeigh(null)}>
          <Field label="تعداد کیسه"><input type="number" min={1} value={count} onChange={(e) => { const n = Number(e.target.value); setCount(n); setWeights(Array.from({ length: n }, (_, i) => weights[i] ?? 0)); }} /></Field>
          {weights.slice(0, count).map((weight, index) => (
            <Field key={index} label={`کیسه ${fa(index + 1)} به کیلوگرم`}><input type="number" value={weight} onChange={(e) => setWeights(weights.map((item, i) => i === index ? Number(e.target.value) : item))} /></Field>
          ))}
          <p>جمع: {kg(weights.slice(0, count).reduce((s, n) => s + n, 0))} · ثبت مدیر، چون دستگاه هنوز وصل نیست</p>
          {error && <div className="form-error">{error}</div>}
          <button className="primary" type="button" onClick={async () => {
            try {
              await api(`/api/logistics/sessions/${weigh.id}/weigh`, token, { method: "POST", body: JSON.stringify({ weights: weights.slice(0, count) }) });
              setWeigh(null);
            } catch (err) { setError(err instanceof Error ? err.message : "ثبت نشد"); }
          }}>اتمام و ثبت در سامانه</button>
        </Modal>
      )}
      {absent && (
        <Modal title="غیبت مرکز" onClose={() => setAbsent(null)}>
          <Field label="دلیل"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً مرکز بسته بود" /></Field>
          <button className="primary" type="button" onClick={() => api(`/api/logistics/sessions/${absent.id}/absent`, token, { method: "POST", body: JSON.stringify({ reason }) }).then(() => setAbsent(null))}>ثبت غیبت</button>
        </Modal>
      )}
    </>
  );
}

export function LogisticsReports() {
  const { data } = useLogistics();
  const rows = (data?.sessions ?? []).filter((item) => item.status === "completed" || item.status === "absent");
  return (
    <>
      <PageHead kicker="لجستیک" title="گزارش‌ها" text="گزارش از داده ثبت‌شده همان روز انتخابی در تقویم ساخته می‌شود." />
      <div className="table-wrap">
        <table>
          <thead><tr><th>مرکز</th><th>وضعیت</th><th>وزن</th><th>کیسه</th><th>منبع</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}><td>{row.center_name}</td><td><Pill value={row.status} map={sessionLabel} /></td><td>{row.total_weight ? kg(row.total_weight) : "—"}</td><td>{fa(row.bag_count || "—")}</td><td>ثبت مدیر</td></tr>)}</tbody>
        </table>
        {rows.length === 0 && <Empty title="برای این تاریخ گزارشی نیست" text="تاریخ را از بالای صفحه عوض کنید." />}
      </div>
    </>
  );
}
