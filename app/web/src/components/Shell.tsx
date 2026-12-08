import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import jalaali from "jalaali-js";
import { api } from "../lib/api";
import { homeOf, useAuth, type Role } from "../lib/auth";
import { fa, roleLabel } from "../lib/format";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

const workspaces = [
  { role: "management" as Role, to: "/management", title: "مدیریت", text: "راهبری و نظارت کلان", icon: "grid" },
  { role: "logistics" as Role, to: "/logistics", title: "لجستیک", text: "ناوگان و جمع‌آوری", icon: "truck" },
  { role: "crm" as Role, to: "/crm", title: "مدیریت مشتریان", text: "فروش و قراردادها", icon: "people" },
  { role: "operations" as Role, to: "/operations", title: "عملیات", text: "تحویل و تطبیق", icon: "scale" },
];

const tabs: Record<string, { to: string; label: string }[]> = {
  "/management": [
    { to: "/management", label: "نمای کلی" },
    { to: "/management/alerts", label: "هشدارها" },
    { to: "/management/users", label: "کاربران و نقش‌ها" },
    { to: "/management/settings", label: "تنظیمات" },
    { to: "/management/migration", label: "مهاجرت داده" },
    { to: "/management/audit", label: "گزارش تغییرات" },
  ],
  "/logistics": [
    { to: "/logistics", label: "نمای زنده" },
    { to: "/logistics/fleet", label: "ناوگان" },
    { to: "/logistics/staff", label: "پرسنل" },
    { to: "/logistics/shifts", label: "شیفت‌ها" },
    { to: "/logistics/sessions", label: "مأموریت‌ها" },
    { to: "/logistics/reports", label: "گزارش‌ها" },
  ],
  "/crm": [
    { to: "/crm", label: "نمای کلی" },
    { to: "/crm/leads", label: "سرنخ‌ها" },
    { to: "/crm/opportunities", label: "فرصت‌ها" },
    { to: "/crm/customers", label: "مشتریان" },
    { to: "/crm/contracts", label: "قراردادها" },
    { to: "/crm/surplus", label: "مازاد" },
  ],
  "/operations": [
    { to: "/operations", label: "تحویل‌های امروز" },
    { to: "/operations/reconcile", label: "تطبیق بار" },
    { to: "/operations/mismatches", label: "مغایرت‌ها" },
    { to: "/operations/reports", label: "گزارش‌ها" },
  ],
};

type SearchHit = { kind: string; id: string; title: string; subtitle: string; href: string };
type Note = { id: string; title: string; body: string; href: string; read: number; at: string };

export function Shell() {
  const { user, token, logout, date, dateLabel, setDate, tick, toast } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [panel, setPanel] = useState<null | "notes" | "settings" | "date">(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [openHelp, setOpenHelp] = useState(false);
  const [importantOnly, setImportantOnly] = useState(() => localStorage.getItem("caspian-important") === "1");

  const visible = workspaces.filter((item) => user?.role === "management" || item.role === user?.role);
  const section = "/" + location.pathname.split("/")[1];
  const sectionTabs = tabs[section] ?? [];
  const [view, setView] = useState({ y: 1405, m: 9 });
  useEffect(() => {
    if (!date) return;
    const [y, m] = date.split("/").map(Number);
    if (y && m) setView({ y, m });
  }, [date]);

  useEffect(() => {
    if (!token || query.trim().length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api<{ items: SearchHit[] }>(`/api/search?q=${encodeURIComponent(query.trim())}`, token).then((data) => setHits(data.items)).catch(() => setHits([]));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, token, tick]);

  useEffect(() => {
    const open = () => { setPanel("date"); setSearchOpen(false); };
    window.addEventListener("caspian-date", open);
    return () => window.removeEventListener("caspian-date", open);
  }, []);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const node = event.target as Element | null;
      if (node?.closest("[data-pop]")) return;
      setPanel(null);
      setSearchOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPanel(null);
      setSearchOpen(false);
      setNavOpen(false);
      setOpenHelp(false);
    }
    document.addEventListener("pointerdown", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    setNavOpen(false);
    setPanel(null);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!token) return;
    api<{ items: Note[] }>("/api/notifications", token).then((data) => setNotes(data.items)).catch(() => undefined);
  }, [token, tick, panel]);

  const unread = notes.filter((note) => !note.read).length;
  const shownNotes = importantOnly ? notes.filter((note) => note.title.includes("مغایرت") || note.title.includes("GPS") || note.title.includes("هشدار")) : notes;

  const days = useMemo(() => {
    const length = jalaali.jalaaliMonthLength(view.y, view.m);
    const g = jalaali.toGregorian(view.y, view.m, 1);
    const first = new Date(g.gy, g.gm - 1, g.gd).getDay();
    const offset = (first + 1) % 7;
    return { length, offset };
  }, [view]);

  function pickDay(day: number) {
    const key = `${view.y}/${String(view.m).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
    setDate(key, `${day} ${MONTHS[view.m - 1]} ${view.y}`);
    setPanel(null);
  }

  async function openNote(note: Note) {
    if (token) await api(`/api/notifications/${note.id}/read`, token, { method: "POST" });
    setPanel(null);
    navigate(note.href);
  }

  return (
    <div className="app">
      {navOpen && <button className="nav-scrim" type="button" aria-label="بستن منو" onClick={() => setNavOpen(false)} />}
      <aside className={`side${navOpen ? " open" : ""}`}>
        <div className="brand">
          <div className="logo" aria-hidden="true" />
          <div>
            <strong>کاسپین</strong>
            <small>سامانه هوشمند پسماند</small>
          </div>
        </div>
        <div className="side-label">فضاهای کاری</div>
        <nav>
          {visible.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-item ${isActive || location.pathname.startsWith(item.to) ? "active" : ""}`}>
              <span>
                <b>{item.title}</b>
                <small>{item.text}</small>
              </span>
              <i className={`mark ${item.icon}`} />
            </NavLink>
          ))}
        </nav>
        <div className="status-card">
          <div>
            <b><span className="dot" /> وضعیت سامانه</b>
            <small>همه سرویس‌ها فعال‌اند</small>
          </div>
          <span className="wifi" aria-hidden="true" />
        </div>
        <button className="who" data-pop type="button" onClick={() => { setPanel((current) => current === "settings" ? null : "settings"); setSearchOpen(false); setNavOpen(false); }}>
          <span className="avatar">{user?.name.slice(0, 1)}</span>
          <span>
            <b>{user?.name}</b>
            <small>{user ? roleLabel[user.role] : ""}</small>
          </span>
        </button>
      </aside>
      <section className="workspace">
        <header className="topbar">
          <button className="nav-toggle" type="button" aria-label="منو" onClick={() => { setNavOpen((current) => !current); setPanel(null); setSearchOpen(false); }} />
          <div className="top-main">
            <div className="crumb">کاسپین <span>‹</span> {workspaces.find((item) => item.to === section)?.title}</div>
            <div className="tabbar">
              {sectionTabs.map((tab) => (
                <NavLink key={tab.to} to={tab.to} end={tab.to.split("/").length === 2} className={({ isActive }) => (isActive ? "tab active" : "tab")}>{tab.label}</NavLink>
              ))}
            </div>
          </div>
          <div className="tools">
            <button className={`date-chip${panel === "date" ? " on" : ""}`} data-pop type="button" onClick={() => { setPanel((current) => current === "date" ? null : "date"); setSearchOpen(false); }}>{dateLabel ? fa(dateLabel) : "تاریخ"}</button>
            <button className={`tool bell${panel === "notes" ? " on" : ""}`} data-pop type="button" aria-label="اعلان‌ها" onClick={() => { setPanel((current) => current === "notes" ? null : "notes"); setSearchOpen(false); }}>
              {unread > 0 && <i>{fa(unread)}</i>}
            </button>
            <button className={`tool gear${panel === "settings" ? " on" : ""}`} data-pop type="button" aria-label="تنظیمات میز" onClick={() => { setPanel((current) => current === "settings" ? null : "settings"); setSearchOpen(false); }} />
            <div className="search" data-pop>
              <input value={query} onFocus={() => { setSearchOpen(true); setPanel(null); }} onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); setPanel(null); }} placeholder="جستجو در کاسپین" />
              {searchOpen && hits.length > 0 && (
                <div className="search-pop">
                  {hits.map((hit) => (
                    <button key={hit.kind + hit.id} type="button" onClick={() => { setQuery(""); setHits([]); navigate(hit.href); }}>
                      <em>{hit.kind}</em>
                      <b>{hit.title}</b>
                      <small>{hit.subtitle}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {panel === "notes" && (
          <div className="pop notes" data-pop>
            <div className="pop-head">
              <b>اعلان‌ها</b>
              <button type="button" onClick={() => token && api("/api/notifications/read-all", token, { method: "POST" })}>خواندن همه</button>
            </div>
            {shownNotes.length === 0 && <p className="muted">اعلان خوانده‌نشده‌ای نیست.</p>}
            {shownNotes.map((note) => (
              <button className={note.read ? "note read" : "note"} key={note.id} type="button" onClick={() => openNote(note)}>
                <span><b>{note.title}</b><small>{note.body}</small></span>
              </button>
            ))}
          </div>
        )}
            {panel === "settings" && (
          <div className="pop settings" data-pop>
            <b>تنظیمات همین میز</b>
            <p>{user?.name} · {user ? roleLabel[user.role] : ""}</p>
            <label className="check">
              <input type="checkbox" checked={importantOnly} onChange={(event) => { setImportantOnly(event.target.checked); localStorage.setItem("caspian-important", event.target.checked ? "1" : "0"); }} />
              فقط هشدارهای مهم در زنگوله
            </label>
            {user?.role === "management" && <button className="menu-btn" type="button" onClick={() => { setPanel(null); navigate("/management/settings"); }}>تنظیمات سراسری سامانه</button>}
            <button className="menu-btn" type="button" onClick={() => navigate(homeOf(user?.role || "management"))}>میز کار خودم</button>
            <button className="menu-btn danger" type="button" onClick={logout}>خروج</button>
          </div>
        )}
            {panel === "date" && (
          <div className="pop calendar" data-pop>
            <div className="pop-head">
              <button type="button" onClick={() => setView((v) => ({ y: v.m === 1 ? v.y - 1 : v.y, m: v.m === 1 ? 12 : v.m - 1 }))}>‹</button>
              <b>{MONTHS[view.m - 1]} {fa(view.y)}</b>
              <button type="button" onClick={() => setView((v) => ({ y: v.m === 12 ? v.y + 1 : v.y, m: v.m === 12 ? 1 : v.m + 1 }))}>›</button>
            </div>
            <div className="cal">
              {["ش", "ی", "د", "س", "چ", "پ", "ج"].map((day) => <span className="dow" key={day}>{day}</span>)}
              {Array.from({ length: days.offset }, (_, index) => <span key={`e${index}`} />)}
              {Array.from({ length: days.length }, (_, index) => {
                const key = `${view.y}/${String(view.m).padStart(2, "0")}/${String(index + 1).padStart(2, "0")}`;
                return <button className={key === date ? "picked" : ""} key={index + 1} type="button" onClick={() => pickDay(index + 1)}>{fa(index + 1)}</button>;
              })}
            </div>
          </div>
            )}
          </div>
        </header>
        <div className="page">
          <Outlet />
        </div>
        {toast && <div className="toast">{toast.message}</div>}
        <button className="help-fab" type="button" onClick={() => setOpenHelp(true)} aria-label="راهنما">؟</button>
        {openHelp && (
          <div className="overlay" onMouseDown={() => setOpenHelp(false)}>
            <div className="modal narrow" onMouseDown={(event) => event.stopPropagation()}>
              <div className="modal-head">
                <h3>این صفحه چه می‌کند؟</h3>
                <button className="icon-btn" type="button" onClick={() => setOpenHelp(false)} aria-label="بستن">×</button>
              </div>
              <p>جستجو بین موجودیت‌های همین نقش کار می‌کند. زنگوله رویدادهای تازه را نشان می‌دهد و با کلیک به صفحهٔ مربوط می‌رود. تاریخ شمسی، لجستیک و عملیات همان روز را فیلتر می‌کند. افزودن‌ها در پنجره باز می‌شوند. تغییر وضعیت، با رویداد به بخش‌های دیگر می‌رسد.</p>
              <button className="primary" type="button" onClick={() => setOpenHelp(false)}>باشه</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
