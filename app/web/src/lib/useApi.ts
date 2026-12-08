import { useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";

export function useApi<T>(path: string | null) {
  const { token, tick } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!path || !token) return;
    let alive = true;
    setLoading(true);
    api<T>(path, token)
      .then((next) => {
        if (alive) {
          setData(next);
          setError("");
        }
      })
      .catch((err: Error) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [path, token, tick]);

  return { data, error, loading };
}
