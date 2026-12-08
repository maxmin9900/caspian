import jalaali from "jalaali-js";

export function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function dateKey(y: number, m: number, d: number) {
  return `${y}/${pad(m)}/${pad(d)}`;
}

export function todayKey() {
  const now = new Date();
  const j = jalaali.toJalaali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return dateKey(j.jy, j.jm, j.jd);
}

export function addDays(key: string, delta: number) {
  const [y, m, d] = key.split("/").map(Number);
  const g = jalaali.toGregorian(y, m, d);
  const dt = new Date(g.gy, g.gm - 1, g.gd);
  dt.setDate(dt.getDate() + delta);
  const j = jalaali.toJalaali(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  return dateKey(j.jy, j.jm, j.jd);
}

export function monthOf(key: string) {
  return key.slice(0, 7);
}

export const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

export function formatKey(key: string) {
  const [y, m, d] = key.split("/").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
