import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { homeOf, useAuth } from "../lib/auth";

const accounts = [
  { name: "مهدی نادری", role: "مدیریت، همه بخش‌ها", mobile: "09121000001", password: "Mehdi1405" },
  { name: "رضا کاظمی", role: "لجستیک", mobile: "09121000002", password: "Fleet1405" },
  { name: "سارا محمدی", role: "مدیریت مشتریان", mobile: "09121000003", password: "Customer1405" },
  { name: "امیر حسینی", role: "عملیات", mobile: "09121000004", password: "Operate1405" },
];

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState(accounts[0].mobile);
  const [password, setPassword] = useState(accounts[0].password);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const signedIn = await login(mobile, password);
      navigate(homeOf(signedIn.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "ورود انجام نشد");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="login">
      <section className="login-brand">
        <div className="logo big">▣</div>
        <h1>کاسپین</h1>
        <p>سامانه یکپارچه جمع‌آوری پسماند. مدیریت، مشتریان، لجستیک و عملیات روی یک رویداد مشترک کار می‌کنند.</p>
      </section>
      <form className="login-card" onSubmit={submit}>
        <h2>ورود به میز کار</h2>
        <label>شماره موبایل<input value={mobile} onChange={(event) => setMobile(event.target.value)} /></label>
        <label>رمز<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <div className="form-error">{error}</div>}
        <button className="primary" disabled={pending} type="submit">{pending ? "در حال ورود" : "ورود"}</button>
        <div className="accounts">
          {accounts.map((account) => (
            <button key={account.mobile} type="button" onClick={() => { setMobile(account.mobile); setPassword(account.password); }}>
              <b>{account.name}</b>
              <small>{account.role}</small>
              <small>{account.mobile} · {account.password}</small>
            </button>
          ))}
        </div>
      </form>
    </div>
  );
}
