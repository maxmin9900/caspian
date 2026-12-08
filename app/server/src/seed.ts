import crypto from "crypto";
import type { Db } from "./db";
import { addDays, todayKey } from "./jalali";

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32, { N: 2048, r: 8, p: 1 }).toString("hex");
  return `${salt}:${hash}`;
}

export async function seed(db: Db) {
  const now = new Date().toISOString();
  const today = todayKey();
  const insertUser = db.prepare(
    `insert into users (id, name, mobile, password_hash, role, status, created_at) values (?, ?, ?, ?, ?, 'active', ?)`,
  );
  await (insertUser.run("u-mgmt", "مهدی نادری", "09121000001", hashPassword("Mehdi1405"), "management", now));
  await (insertUser.run("u-log", "رضا کاظمی", "09121000002", hashPassword("Fleet1405"), "logistics", now));
  await (insertUser.run("u-crm", "سارا محمدی", "09121000003", hashPassword("Customer1405"), "crm", now));
  await (insertUser.run("u-ops", "امیر حسینی", "09121000004", hashPassword("Operate1405"), "operations", now));

  const set = db.prepare("insert into settings (key, value, version, updated_by, updated_at) values (?, ?, 1, 'u-mgmt', ?)");
  await (set.run(
    "contractTemplate",
    "این قرارداد بر اساس متن ثابت شرکت کاسپین برای جمع‌آوری پسماند منعقد می‌شود. متن ثابت پس از انتشار فقط روی قراردادهای جدید اثر دارد و قرارداد امضاشده قفل می‌شود.",
    now,
  ));
  await (set.run("smsTemplate", "کاسپین: برای تکمیل قرارداد جمع‌آوری پسماند روی لینک اختصاصی خود وارد شوید. کد ورود برای شما پیامک می‌شود.", now));
  await (set.run("idleThresholdMinutes", "20", now));
  await (set.run("weightTolerancePercent", "5", now));

  const customers = [
    ["c1", "مرکز درمانی سپهر", "09131000001", "مرکز درمانی سپهر", "بیمارستان", "بلوار وکیل‌آباد، سپهر", "9187654321", 36.326, 59.548, "new", 40, 9000, 1400],
    ["c2", "آزمایشگاه پارس", "09131000002", "آزمایشگاه پارس", "آزمایشگاه", "بلوار سجاد، پلاک ۲۸", "9181112233", 36.3194, 59.5568, "new", 25, 11000, 900],
    ["c3", "صنایع غذایی توس", "09131000003", "صنایع غذایی توس", "مواد غذایی", "جاده کلات، شهرک صنعتی توس", "9182223344", 36.348, 59.542, "legacy", 80, 7000, 2600],
    ["c4", "درمانگاه سلامت", "09131000004", "درمانگاه سلامت", "درمانگاه", "احمدآباد، بین سنتو و پاستور", "9183334455", 36.2985, 59.5855, "new", 18, 10000, 700],
    ["c5", "بیمارستان رضوی", "09131000005", "بیمارستان رضوی", "بیمارستان", "بلوار امام رضا", "9184445566", 36.2872, 59.6158, "legacy", 120, 8500, 4000],
    ["c6", "کلینیک نوید", "09131000006", "کلینیک نوید", "پلی‌کلینیک تخصصی", "قاسم‌آباد، بلوار هنر", "9185556677", 36.305, 59.57, "new", 15, 12000, 550],
    ["c7", "تصویربرداری سینا", "09131000007", "مرکز تصویربرداری سینا", "سونوگرافی/رادیولوژی", "طبرسی، نرسیده به میدان", "9186667788", 36.2605, 59.615, "new", 22, 9500, 800],
    ["c8", "بازیافت شرق", "09131000008", "صنایع بازیافت شرق", "صنایع بازیافت", "جاده میامی، کیلومتر ۸", "9187778899", 36.24, 59.66, "legacy", 60, 6000, 2000],
  ] as const;

  const insertCustomer = db.prepare(
    `insert into customers (id, name, phone, center_name, center_type, city, address, postal_code, lat, lng, channel, stage, status, economic_code, created_at)
     values (?, ?, ?, ?, ?, 'مشهد', ?, ?, ?, ?, ?, 'active', 'active', ?, ?)`,
  );
  for (const c of customers) {
    await (insertCustomer.run(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], `411${c[6].slice(-6)}`, now));
  }

  const insertContract = db.prepare(
    `insert into contracts (id, customer_id, type, status, template_version, visits_per_week, duration_months, daily_kg, rate_per_kg, monthly_amount, tax, max_agreed_kg, start_date, end_date, signed_at, signature_ref, source, created_at)
     values (?, ?, 'create', 'active', 1, ?, 12, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'digital', ?)`,
  );
  for (let index = 0; index < customers.length; index += 1) {
    const c = customers[index];
    const monthly = c[10] * 30 * c[11];
    await (insertContract.run(
      `k${index + 1}`,
      c[0],
      index % 5 + 2,
      c[10],
      c[11],
      monthly,
      Math.round(monthly * 0.1),
      c[12],
      addDays(today, -40),
      addDays(today, 320),
      now,
      `SIGN-DEMO-${index + 1}`,
      now,
    ));
  }

  await (db.prepare(
    `insert into contracts (id, customer_id, type, status, template_version, visits_per_week, duration_months, daily_kg, rate_per_kg, monthly_amount, tax, max_agreed_kg, start_date, source, created_at)
     values ('k-draft', 'c6', 'renew', 'draft', 1, 3, 12, 20, 12000, 7200000, 720000, 700, ?, 'digital', ?)`,
  ).run(today, now));

  const leads = [
    ["l1", "کلینیک شفا", "09132000001", "الهیه، خیابان هنر", "campaign", "new", "open"],
    ["l2", "آزمایشگاه دانا", "09132000002", "سجاد، پلاک ۱۲", "qr", "new", "open"],
    ["l3", "صنایع چرم مشهد", "09132000003", "جاده کلات", "import", "", "converted"],
    ["l4", "درمانگاه قائم", "09132000004", "طلاب", "sms", "new", "open"],
  ];
  for (const lead of leads) {
    await (db.prepare("insert into leads (id, name, phone, address, source, flag, status, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)").run(
      ...lead,
      now,
    ));
  }
  await (db.prepare("insert into opportunities (id, lead_id, status, entry_path, created_at) values ('o1', 'l3', 'contract', 'sms', ?)").run(now));
  await (db.prepare("insert into opportunities (id, lead_id, status, entry_path, created_at) values ('o2', 'l1', 'open', 'qr', ?)").run(now));

  const staff = [
    ["s1", "حمید رضایی", "09121110001", "driver"],
    ["s2", "مجید اکبری", "09121110002", "driver"],
    ["s3", "سعید نوری", "09121110003", "driver"],
    ["s4", "جواد قاسمی", "09121110004", "driver"],
    ["s5", "علی محمدی", "09121110005", "collector"],
    ["s6", "حسین جعفری", "09121110006", "collector"],
    ["s7", "مهدی کرمی", "09121110007", "collector"],
    ["s8", "امیر صالحی", "09121110008", "collector"],
  ];
  for (const person of staff) {
    await (db.prepare("insert into staff (id, name, mobile, position, status) values (?, ?, ?, ?, 'active')").run(...person));
  }

  const vehicles = [
    ["v1", "خیام ۱۲", "۱۲ب۳۴۵-۶۷", 2000, "fixed", "online", 36.31, 59.59, "active", "scale-v1"],
    ["v2", "توس ۴۵", "۴۵ج۲۱۸-۱۲", 1800, "fixed", "online", 36.3194, 59.5568, "active", "scale-v2"],
    ["v3", "هری ۱۸", "۱۸د۹۰۱-۳۶", 2200, "lost", "online", 36.341, 59.535, "active", "scale-v3"],
    ["v4", "اسپاد ۰۷", "۰۷ص۶۶۰-۴۴", 1600, "fixed", "offline", 36.292, 59.6, "active", "scale-v4"],
  ];
  for (const vehicle of vehicles) {
    await (db.prepare(
      `insert into vehicles (id, name, plate, max_capacity_kg, gps_status, connectivity, lat, lng, status, device_id, last_sync)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...vehicle, now));
  }

  await (db.prepare("insert into shifts (id, type, date_key, status) values ('sh-m', 'morning', ?, 'published')").run(today));
  await (db.prepare("insert into shifts (id, type, date_key, status) values ('sh-e', 'evening', ?, 'published')").run(today));
  const assignments = [
    ["a1", "sh-m", "v1", "s1", "s5"],
    ["a2", "sh-m", "v2", "s2", "s6"],
    ["a3", "sh-m", "v3", "s3", "s7"],
    ["a4", "sh-m", "v4", "s4", "s8"],
  ];
  for (const assignment of assignments) {
    await (db.prepare("insert into shift_assignments (id, shift_id, vehicle_id, driver_id, collector_id) values (?, ?, ?, ?, ?)").run(...assignment));
  }

  const sessions = [
    ["ss1", "c5", "a1", "v1", "completed", 1, 640, 8],
    ["ss2", "c1", "a1", "v1", "en_route", 2, 0, 0],
    ["ss3", "c2", "a2", "v2", "weighing", 1, 0, 0],
    ["ss4", "c6", "a2", "v2", "planned", 2, 0, 0],
    ["ss5", "c3", "a3", "v3", "planned", 1, 0, 0],
    ["ss6", "c4", "a4", "v4", "completed", 1, 510, 6],
    ["ss7", "c7", "a4", "v4", "absent", 2, 0, 0],
  ] as const;
  for (const session of sessions) {
    await (db.prepare(
      `insert into sessions (id, customer_id, shift_id, assignment_id, vehicle_id, type, status, absent_reason, planned_order, source, total_weight, bag_count, date_key, arrived_at, closed_at)
       values (?, ?, 'sh-m', ?, ?, 'regular', ?, ?, ?, 'manual', ?, ?, ?, ?, ?)`,
    ).run(
      session[0],
      session[1],
      session[2],
      session[3],
      session[4],
      session[4] === "absent" ? "مرکز بسته بود" : null,
      session[5],
      session[6],
      session[7],
      today,
      session[4] === "completed" || session[4] === "weighing" ? now : null,
      session[4] === "completed" ? now : null,
    ));
  }

  await (db.prepare(
    `insert into delivery_history (id, customer_id, session_id, date_key, weight, bag_count, status) values
     ('d1', 'c5', 'ss1', ?, 640, 8, 'collected'),
     ('d2', 'c4', 'ss6', ?, 510, 6, 'collected')`,
  ).run(today, today));

  for (let i = 1; i <= 6; i += 1) {
    const key = addDays(today, -i);
    const weights = [4200 + i * 180, 5100 - i * 90, 3600 + i * 70];
    for (let index = 0; index < weights.length; index += 1) {
      const weight = weights[index];
      await (db.prepare(
        "insert into delivery_history (id, customer_id, session_id, date_key, weight, bag_count, status) values (?, ?, null, ?, ?, 10, 'collected')",
      ).run(`past-${i}-${index}`, customers[index][0], key, weight));
    }
  }

  await (db.prepare(
    `insert into receipts (id, assignment_id, vehicle_id, date_key, shift_type, expected_kg, actual_kg, diff_kg, status) values
     ('r1', 'a1', 'v1', ?, 'morning', 640, 410, -230, 'mismatch'),
     ('r2', 'a4', 'v4', ?, 'morning', 510, 500, -10, 'matched')`,
  ).run(today, today));

  await (db.prepare(
    `insert into alerts (id, type, severity, status, title, body, workspace, ref_type, ref_id, at) values
     ('al1', 'weight_mismatch', 'high', 'open', 'مغایرت وزن خیام ۱۲', 'وزن تحویلی ۲۳۰ کیلوگرم کمتر از وزن جمع‌آوری است', 'operations', 'receipt', 'r1', ?),
     ('al2', 'gps_lost', 'medium', 'open', 'GPS ناوگان هری ۱۸ قطع است', 'آخرین موقعیت معتبر روی جاده کلات ثبت شده', 'logistics', 'vehicle', 'v3', ?)`,
  ).run(now, now));

  await (db.prepare(
    `insert into import_batches (id, source, status, total, success, rejected, duplicate, created_at)
     values ('b1', 'ERP', 'preview', 3, 0, 1, 0, ?)`,
  ).run(now));
  await (db.prepare("insert into import_records (id, batch_id, name, phone, address, status, note) values ('ir1', 'b1', 'مطب دکتر صالحی', '09133000011', 'احمدآباد', 'ready', null)").run());
  await (db.prepare("insert into import_records (id, batch_id, name, phone, address, status, note) values ('ir2', 'b1', 'آزمایشگاه پارس', '09131000002', 'سجاد', 'duplicate', 'شماره در مشتریان موجود است')").run());
  await (db.prepare("insert into import_records (id, batch_id, name, phone, address, status, note) values ('ir3', 'b1', 'رکورد ناقص', '', '', 'rejected', 'شماره موبایل خالی است')").run());

  await (db.prepare(
    `insert into notifications (id, audience, title, body, href, read, at) values
     ('n1', 'management', 'مغایرت وزن در تحویل امروز', 'weight_mismatch', '/operations/mismatches', 0, ?),
     ('n2', 'logistics', 'GPS ناوگان هری ۱۸ قطع است', 'gps_lost', '/logistics', 0, ?),
     ('n3', 'operations', 'یک تحویل منتظر تطبیق است', 'receipt', '/operations', 0, ?)`,
  ).run(now, now, now));

  await (db.prepare(
    `insert into audit_log (id, actor_id, actor_name, action, entity, entity_id, after_json, at) values
     ('au1', 'u-mgmt', 'مهدی نادری', 'انتشار متن قرارداد', 'ContractTemplate', 'contractTemplate', '{"version":1}', ?),
     ('au2', 'u-crm', 'سارا محمدی', 'فعال‌سازی قرارداد', 'Contract', 'k1', null, ?),
     ('au3', 'u-log', 'رضا کاظمی', 'تکمیل وزن‌کشی', 'Session', 'ss1', '{"weight":640}', ?)`,
  ).run(now, now, now));
}
