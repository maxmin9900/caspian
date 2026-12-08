import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, bindApi } from "./api";

export type Role = "management" | "logistics" | "crm" | "operations";
export type User = { id: string; name: string; role: Role; mobile: string };
type Notice = { id: string; message: string };

type AuthValue = {
  user: User | null;
  token: string | null;
  loading: boolean;
  date: string;
  dateLabel: string;
  setDate: (value: string, label: string) => void;
  tick: number;
  toast: Notice | null;
  login: (mobile: string, password: string) => Promise<User>;
  logout: () => void;
};

const AuthContext = createContext<AuthValue | null>(null);

export function homeOf(role: Role) {
  if (role === "logistics") return "/logistics";
  if (role === "crm") return "/crm";
  if (role === "operations") return "/operations";
  return "/management";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("caspian-token"));
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [date, setDateValue] = useState("");
  const [dateLabel, setDateLabel] = useState("");
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState<Notice | null>(null);

  useEffect(() => {
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    api<{ user: User; date: string; dateLabel: string }>("/api/auth/me", token)
      .then((data) => {
        setUser(data.user);
        setDateValue((current) => current || data.date);
        setDateLabel((current) => current || data.dateLabel);
      })
      .catch(() => {
        localStorage.removeItem("caspian-token");
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    bindApi({
      wrote: () => setTick((value) => value + 1),
      failed: (message) => {
        setToast({ id: String(Date.now()), message });
        window.setTimeout(() => setToast(null), 4200);
      },
    });
  }, []);

  useEffect(() => {
    if (!token) return;
    const source = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
    source.onmessage = (event) => {
      const data = JSON.parse(event.data) as { type?: string; message?: string; id?: string };
      if (!data.type || data.type === "ready") return;
      setTick((value) => value + 1);
      if (data.message) {
        setToast({ id: data.id || String(Date.now()), message: data.message });
        window.setTimeout(() => setToast(null), 4200);
      }
    };
    return () => source.close();
  }, [token]);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      token,
      loading,
      date,
      dateLabel,
      setDate: (next, label) => {
        setDateValue(next);
        setDateLabel(label);
        setTick((item) => item + 1);
      },
      tick,
      toast,
      login: async (mobile, password) => {
        const data = await api<{ token: string; user: User }>("/api/auth/login", null, {
          method: "POST",
          body: JSON.stringify({ mobile, password }),
        });
        localStorage.setItem("caspian-token", data.token);
        setToken(data.token);
        setUser(data.user);
        return data.user;
      },
      logout: () => {
        localStorage.removeItem("caspian-token");
        setToken(null);
        setUser(null);
      },
    }),
    [user, token, loading, date, dateLabel, tick, toast],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("auth");
  return value;
}
