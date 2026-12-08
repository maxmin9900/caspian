export class ApiError extends Error {}

const hooks = {
  wrote: () => undefined as void,
  failed: (_message: string) => undefined as void,
};

export function bindApi(next: { wrote: () => void; failed: (message: string) => void }) {
  hooks.wrote = next.wrote;
  hooks.failed = next.failed;
}

export async function api<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  const method = (options.method ?? "GET").toUpperCase();
  const message = (data as { message?: string }).message || "درخواست انجام نشد";
  if (!response.ok) {
    if (method !== "GET") hooks.failed(message);
    throw new ApiError(message);
  }
  if (method !== "GET" && !path.startsWith("/api/auth")) hooks.wrote();
  return data as T;
}
