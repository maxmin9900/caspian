import crypto from "crypto";
import { onEvent, type Publish } from "./bus";
import { setting, type Db } from "./db";
import { monthOf, todayKey } from "./jalali";

async function row<T>(db: Db, sql: string, ...params: unknown[]) {
  return db.prepare(sql).get<T>(...params);
}

onEvent("contract.activated", async (db, event, publish) => {
  const customerId = String(event.payload.customerId);
  await db.prepare("update customers set stage = 'active', status = 'active' where id = ?").run(customerId);
  await db.prepare("update contracts set status = 'terminated' where customer_id = ? and id != ? and status = 'active'").run(customerId, event.payload.contractId);
  const date = todayKey();
  const open = await row<{ id: string }>(
    db,
    `select id from sessions where customer_id = ? and date_key = ? and status in ('planned','en_route','arrived','weighing')`,
    customerId,
    date,
  );
  if (open) return;
  const shift = await row<{ id: string }>(db, `select id from shifts where date_key = ? and type = 'morning'`, date);
  if (!shift) return;
  const assignment = await row<{ id: string; vehicle_id: string }>(
    db,
    `select id, vehicle_id from shift_assignments where shift_id = ? order by id limit 1`,
    shift.id,
  );
  if (!assignment) return;
  const order = ((await row<{ n: number }>(db, `select count(*) as n from sessions where shift_id = ?`, shift.id))?.n ?? 0) + 1;
  const id = crypto.randomUUID();
  await db.prepare(
    `insert into sessions (id, customer_id, shift_id, assignment_id, vehicle_id, type, status, planned_order, source, total_weight, bag_count, date_key)
     values (?, ?, ?, ?, ?, 'extra', 'planned', ?, 'manual', 0, 0, ?)`,
  ).run(id, customerId, shift.id, assignment.id, assignment.vehicle_id, order, date);
  await publish({
    type: "session.created",
    payload: { sessionId: id, customerId },
    actorId: event.actorId,
    actorName: "سامانه",
    message: "فعال شدن قرارداد، مأموریت امروز را در لجستیک ساخت",
    href: "/logistics/sessions",
    audiences: ["logistics", "management"],
  });
});

onEvent("contract.terminated", async (db, event) => {
  const customerId = String(event.payload.customerId);
  await db.prepare("update customers set status = 'inactive' where id = ?").run(customerId);
  await db.prepare(
    `update sessions set status = 'absent', absent_reason = 'فسخ قرارداد', closed_at = ?
     where customer_id = ? and status in ('planned','en_route')`,
  ).run(new Date().toISOString(), customerId);
});

onEvent("session.arrived", async (db, event) => {
  const session = await row<{ vehicle_id: string; customer_id: string }>(
    db,
    "select vehicle_id, customer_id from sessions where id = ?",
    event.payload.sessionId,
  );
  if (!session) return;
  const customer = await row<{ lat: number; lng: number }>(db, "select lat, lng from customers where id = ?", session.customer_id);
  if (!customer) return;
  await db.prepare(
    `update vehicles set lat = ?, lng = ?, connectivity = 'online', gps_status = 'fixed', last_sync = ? where id = ?`,
  ).run(customer.lat, customer.lng, new Date().toISOString(), session.vehicle_id);
});

onEvent("session.weighing_completed", async (db, event, publish) => {
  const session = await row<{
    id: string;
    customer_id: string;
    assignment_id: string;
    vehicle_id: string;
    total_weight: number;
    bag_count: number;
    date_key: string;
    shift_id: string;
  }>(db, "select * from sessions where id = ?", event.payload.sessionId);
  if (!session) return;
  const exists = await row<{ id: string }>(db, "select id from delivery_history where session_id = ?", session.id);
  if (!exists) {
    await db.prepare(
      `insert into delivery_history (id, customer_id, session_id, date_key, weight, bag_count, status)
       values (?, ?, ?, ?, ?, ?, 'collected')`,
    ).run(crypto.randomUUID(), session.customer_id, session.id, session.date_key, session.total_weight, session.bag_count);
  }
  const shift = await row<{ type: string }>(db, "select type from shifts where id = ?", session.shift_id);
  const receipt = await row<{ id: string; expected_kg: number; actual_kg: number | null; status: string }>(
    db,
    "select * from receipts where assignment_id = ? and date_key = ?",
    session.assignment_id,
    session.date_key,
  );
  if (!receipt) {
    await db.prepare(
      `insert into receipts (id, assignment_id, vehicle_id, date_key, shift_type, expected_kg, actual_kg, diff_kg, status, note)
       values (?, ?, ?, ?, ?, ?, null, null, 'pending', null)`,
    ).run(crypto.randomUUID(), session.assignment_id, session.vehicle_id, session.date_key, shift?.type ?? "morning", session.total_weight);
  } else if (receipt.actual_kg == null) {
    await db.prepare("update receipts set expected_kg = expected_kg + ?, status = 'pending' where id = ?").run(session.total_weight, receipt.id);
  } else {
    const expected = receipt.expected_kg + session.total_weight;
    const diff = receipt.actual_kg - expected;
    await db.prepare("update receipts set expected_kg = ?, diff_kg = ? where id = ?").run(expected, diff, receipt.id);
    await considerMismatch(db, { ...receipt, expected_kg: expected, diff_kg: diff }, publish, event);
  }
  await publish({
    type: "collection.recorded",
    payload: { customerId: session.customer_id, weight: session.total_weight },
    actorId: event.actorId,
    actorName: "سامانه",
    message: "وزن جمع‌آوری در تاریخچه مشتری و تحویل عملیات ثبت شد",
    href: "/crm/customers/" + session.customer_id,
    audiences: ["crm", "operations", "management"],
  });
});

async function considerMismatch(
  db: Db,
  receipt: { id: string; expected_kg: number; actual_kg: number | null; diff_kg?: number | null },
  publish: Publish,
  event: { actorId: string },
) {
  if (receipt.actual_kg == null || receipt.expected_kg <= 0) return;
  const tolerance = Number(await setting(db, "weightTolerancePercent", "5"));
  const diff = receipt.actual_kg - receipt.expected_kg;
  const percent = (Math.abs(diff) / receipt.expected_kg) * 100;
  if (percent > tolerance) {
    await db.prepare("update receipts set status = 'mismatch', diff_kg = ? where id = ?").run(diff, receipt.id);
    const id = crypto.randomUUID();
    await db.prepare(
      `insert into alerts (id, type, severity, status, title, body, workspace, ref_type, ref_id, at)
       values (?, 'weight_mismatch', 'high', 'open', ?, ?, 'operations', 'receipt', ?, ?)`,
    ).run(
      id,
      "مغایرت وزن تحویل",
      `اختلاف ${Math.round(diff)} کیلوگرم از تلورانس ${tolerance} درصد بیشتر است`,
      receipt.id,
      new Date().toISOString(),
    );
    await publish({
      type: "alert.raised",
      payload: { alertId: id, receiptId: receipt.id },
      actorId: event.actorId,
      actorName: "سامانه",
      message: "مغایرت وزن جمع‌آوری و تحویل به لجستیک و مدیریت اعلام شد",
      href: "/operations/mismatches",
      audiences: ["logistics", "management", "operations"],
    });
  } else {
    await db.prepare("update receipts set status = 'matched', diff_kg = ? where id = ?").run(diff, receipt.id);
  }
}

onEvent("receipt.reconciled", async (db, event, publish) => {
  const receipt = await row<{ id: string; expected_kg: number; actual_kg: number | null }>(
    db,
    "select * from receipts where id = ?",
    event.payload.receiptId,
  );
  if (!receipt) return;
  await considerMismatch(db, receipt, publish, event);
});

onEvent("import.approved", async (db, event) => {
  const records = await db
    .prepare("select * from import_records where batch_id = ? and status = 'ready'")
    .all<{ id: string; name: string; phone: string; address: string }>(event.payload.batchId);
  for (const record of records) {
    const existing = await row<{ id: string }>(db, "select id from customers where phone = ?", record.phone);
    if (existing) {
      await db.prepare("update import_records set status = 'duplicate', note = 'شماره تکراری به صف بررسی رفت' where id = ?").run(record.id);
      continue;
    }
    const id = crypto.randomUUID();
    await db.prepare(
      `insert into customers (id, name, phone, center_name, center_type, city, address, lat, lng, channel, stage, status, created_at)
       values (?, ?, ?, ?, 'سایر', 'مشهد', ?, 36.3, 59.57, 'legacy', 'active', 'active', ?)`,
    ).run(id, record.name, record.phone, record.name, record.address, new Date().toISOString());
    await db.prepare("update import_records set status = 'imported' where id = ?").run(record.id);
  }
  const counts = await db
    .prepare(
      `select
         sum(case when status = 'imported' then 1 else 0 end) as success,
         sum(case when status = 'duplicate' then 1 else 0 end) as duplicate,
         sum(case when status = 'rejected' then 1 else 0 end) as rejected,
         count(*) as total
       from import_records where batch_id = ?`,
    )
    .get<{ success: number; duplicate: number; rejected: number; total: number }>(event.payload.batchId);
  await db.prepare("update import_batches set success = ?, duplicate = ?, rejected = ?, total = ?, status = 'imported' where id = ?").run(
    counts?.success ?? 0,
    counts?.duplicate ?? 0,
    counts?.rejected ?? 0,
    counts?.total ?? 0,
    event.payload.batchId,
  );
});

export async function monthCollected(db: Db, customerId: string, dateKey: string) {
  const month = monthOf(dateKey);
  const rowSum = await db
    .prepare("select coalesce(sum(weight), 0) as w from delivery_history where customer_id = ? and date_key like ?")
    .get<{ w: number }>(customerId, month + "%");
  return rowSum?.w ?? 0;
}
