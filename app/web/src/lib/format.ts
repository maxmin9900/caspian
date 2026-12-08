export function fa(value: number | string) {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

export function kg(value: number) {
  if (Math.abs(value) >= 1000) {
    const tons = value / 1000;
    const text = Number.isInteger(tons) ? String(tons) : tons.toFixed(1);
    return `${fa(text)} تن`;
  }
  return `${fa(Math.round(value))} کیلو`;
}

export function toman(value: number) {
  return `${fa(Math.round(value).toLocaleString("en-US"))} تومان`;
}

export function when(iso?: string | null) {
  if (!iso) return "—";
  return fa(new Date(iso).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
}

export const roleLabel: Record<string, string> = {
  management: "مدیر سیستم",
  logistics: "مدیر لجستیک",
  crm: "مدیر مشتریان",
  operations: "مدیر عملیات",
};

export const sessionLabel: Record<string, string> = {
  planned: "برنامه‌ریزی",
  en_route: "در مسیر",
  arrived: "رسیده",
  weighing: "در حال وزن‌کشی",
  completed: "انجام شد",
  absent: "غایب",
  open_at_shift_end: "باز مانده",
};

export const receiptLabel: Record<string, string> = {
  pending: "در انتظار",
  matched: "تطبیق شد",
  mismatch: "مغایرت",
};

export const contractLabel: Record<string, string> = {
  draft: "پیش‌نویس",
  sent: "ارسال‌شده",
  active: "فعال",
  terminated: "فسخ",
  expired: "تمام‌شده",
};
