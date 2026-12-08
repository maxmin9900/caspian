import crypto from "crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import { runCommand, subscribe } from "./bus";
import { audit, openDatabase, setting, type Db } from "./db";
import "./handlers";
import { addDays, formatKey, todayKey } from "./jalali";
import { monthCollected } from "./handlers";
import { seed } from "./seed";

const SECRET = process.env.CASPIAN_SECRET ?? "caspian-dev-secret";
let db!: Db;

type AuthUser = { id: string; name: string; role: string; mobile: string };

function signToken(user: AuthUser) {
  const body = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + 7 * 86400000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function readToken(token: string): AuthUser | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const data = JSON.parse(Buffer.from(body, "base64url").toString()) as AuthUser & { exp: number };
  if (data.exp < Date.now()) return null;
  return { id: data.id, name: data.name, role: data.role, mobile: data.mobile };
}

function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  const next = crypto.scryptSync(password, salt, 32, { N: 2048, r: 8, p: 1 });
  const prev = Buffer.from(hash, "hex");
  return next.length === prev.length && crypto.timingSafeEqual(next, prev);
}

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const app = Fastify({ logger: false });
app.register(cors, { origin: true });

app.decorateRequest("authUser", null);
declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

app.addHook("preHandler", async (request, reply) => {
  if (request.url.startsWith("/api/auth/login") || request.url.startsWith("/api/health") || request.url.startsWith("/api/stream")) {
    return;
  }
  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const user = token ? readToken(token) : null;
  if (!user) {
    reply.code(401).send({ message: "ابتدا وارد شوید" });
    return;
  }
  request.authUser = user;
});

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof ApiError) {
    reply.code(error.status).send({ message: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    reply.code(400).send({ message: "اطلاعات فرم کامل نیست" });
    return;
  }
  const message = error instanceof Error ? error.message : "خطای سرور";
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "23505" || message.includes("duplicate key") || message.includes("UNIQUE")) {
    reply.code(409).send({ message: "این مقدار قبلاً ثبت شده است" });
    return;
  }
  console.error(error);
  reply.code(500).send({ message: "خطای داخلی سرور" });
});

function userOf(request: { authUser: AuthUser | null }) {
  if (!request.authUser) throw new ApiError(401, "ابتدا وارد شوید");
  return request.authUser;
}

function allow(request: { authUser: AuthUser | null }, roles: string[]) {
  const user = userOf(request);
  if (user.role !== "management" && !roles.includes(user.role)) throw new ApiError(403, "به این بخش دسترسی ندارید");
  return user;
}

app.get("/api/health", async () => ({ ok: true, date: todayKey() }));

app.post("/api/auth/login", async (request) => {
  const body = z.object({ mobile: z.string().min(8), password: z.string().min(4) }).parse(request.body);
  const row = await (db.prepare("select * from users where mobile = ?").get(body.mobile)) as
    | { id: string; name: string; mobile: string; role: string; status: string; password_hash: string }
    | undefined;
  if (!row || row.status !== "active" || !verifyPassword(body.password, row.password_hash)) {
    throw new ApiError(401, "شماره یا رمز درست نیست");
  }
  await (db.prepare("update users set last_login = ? where id = ?").run(new Date().toISOString(), row.id));
  const user = { id: row.id, name: row.name, role: row.role, mobile: row.mobile };
  return { token: signToken(user), user };
});

app.get("/api/auth/me", async (request) => ({ user: userOf(request), date: todayKey(), dateLabel: formatKey(todayKey()) }));

app.get("/api/stream", async (request, reply) => {
  const token = String((request.query as { token?: string }).token ?? "");
  const user = readToken(token);
  if (!user) throw new ApiError(401, "ابتدا وارد شوید");
  reply.hijack();
  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  reply.raw.write(`data: ${JSON.stringify({ type: "ready" })}\n\n`);
  const stop = subscribe((event) => {
    reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
  });
  const beat = setInterval(() => reply.raw.write(": ping\n\n"), 25000);
  request.raw.on("close", () => {
    clearInterval(beat);
    stop();
  });
});

app.get("/api/notifications", async (request) => {
  const user = userOf(request);
  const rows =
    user.role === "management"
      ? await (db.prepare("select * from notifications order by at desc limit 40").all())
      : await (db.prepare("select * from notifications where audience = ? order by at desc limit 40").all(user.role));
  return { items: rows };
});

app.post("/api/notifications/:id/read", async (request) => {
  userOf(request);
  const { id } = request.params as { id: string };
  await (db.prepare("update notifications set read = 1 where id = ?").run(id));
  return { ok: true };
});

app.post("/api/notifications/read-all", async (request) => {
  const user = userOf(request);
  if (user.role === "management") await (db.prepare("update notifications set read = 1").run());
  else await (db.prepare("update notifications set read = 1 where audience = ?").run(user.role));
  return { ok: true };
});

app.get("/api/search", async (request) => {
  const user = userOf(request);
  const q = String((request.query as { q?: string }).q ?? "").trim();
  if (q.length < 2) return { items: [] };
  const like = `%${q}%`;
  const items: { kind: string; id: string; title: string; subtitle: string; href: string }[] = [];
  const push = (rows: { kind: string; id: string; title: string; subtitle: string; href: string }[]) => items.push(...rows);
  if (user.role === "management" || user.role === "crm") {
    push(
      await (db
        .prepare(
          `select 'مشتری' as kind, id, center_name as title, address as subtitle, '/crm/customers/' || id as href
           from customers where center_name like ? or name like ? or phone like ? limit 6`,
        )
        .all(like, like, like)) as never,
    );
    push(
      await (db
        .prepare(
          `select 'سرنخ' as kind, id, name as title, phone as subtitle, '/crm/leads' as href
           from leads where name like ? or phone like ? limit 4`,
        )
        .all(like, like)) as never,
    );
  }
  if (user.role === "management" || user.role === "logistics") {
    push(
      await (db
        .prepare(
          `select 'ناوگان' as kind, id, name as title, plate as subtitle, '/logistics/fleet' as href
           from vehicles where name like ? or plate like ? limit 4`,
        )
        .all(like, like)) as never,
    );
    push(
      await (db
        .prepare(
          `select 'مأموریت' as kind, s.id, c.center_name as title, s.status as subtitle, '/logistics/sessions' as href
           from sessions s join customers c on c.id = s.customer_id
           where c.center_name like ? or s.status like ? limit 4`,
        )
        .all(like, like)) as never,
    );
  }
  if (user.role === "management" || user.role === "operations") {
    push(
      await (db
        .prepare(
          `select 'تحویل' as kind, r.id, v.name as title, r.status as subtitle, '/operations' as href
           from receipts r join vehicles v on v.id = r.vehicle_id
           where v.name like ? or r.status like ? limit 4`,
        )
        .all(like, like)) as never,
    );
  }
  if (user.role === "management") {
    push(
      await (db
        .prepare(`select 'کاربر' as kind, id, name as title, mobile as subtitle, '/management/users' as href from users where name like ? or mobile like ? limit 4`)
        .all(like, like)) as never,
    );
  }
  return { items: items.slice(0, 12) };
});

app.get("/api/management/overview", async (request) => {
  allow(request, ["management"]);
  const today = todayKey();
  const customers = (await (db.prepare("select count(*) as n from customers where status = 'active'").get()) as { n: number }).n;
  const contracts = (await (db.prepare("select count(*) as n from contracts where status = 'active'").get()) as { n: number }).n;
  const collected = (await (db.prepare("select coalesce(sum(weight),0) as n from delivery_history where date_key = ?").get(today)) as { n: number }).n;
  const alerts = (await (db.prepare("select count(*) as n from alerts where status = 'open'").get()) as { n: number }).n;
  const sessions = await (db.prepare("select status, count(*) as n from sessions where date_key = ? group by status").all(today)) as { status: string; n: number }[];
  const chart = [];
  for (let i = 6; i >= 0; i -= 1) {
    const key = addDays(today, -i);
    const weight = (await (db.prepare("select coalesce(sum(weight),0) as n from delivery_history where date_key = ?").get(key)) as { n: number }).n;
    chart.push({ date: key, label: formatKey(key), weight });
  }
  const activity = await (db.prepare("select * from audit_log order by at desc limit 8").all());
  const openAlerts = await (db.prepare("select * from alerts where status = 'open' order by at desc limit 5").all());
  const leadCount = (await (db.prepare("select count(*) as n from leads where status = 'open'").get()) as { n: number }).n;
  const importBatch = await (db.prepare("select * from import_batches order by created_at desc limit 1").get());
  return { today, todayLabel: formatKey(today), customers, contracts, collected, alerts, sessions, chart, activity, openAlerts, leadCount, importBatch };
});

app.get("/api/management/alerts", async (request) => {
  allow(request, ["management"]);
  return { items: await (db.prepare("select * from alerts order by at desc").all()) };
});

app.post("/api/management/alerts/:id/ack", async (request) => {
  const user = allow(request, ["management"]);
  const { id } = request.params as { id: string };
  await runCommand(db, async (emit) => {
    await (db.prepare("update alerts set status = 'ack' where id = ?").run(id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "مشاهده و بستن هشدار", entity: "Alert", entityId: id });
    await emit({ type: "alert.acknowledged", payload: { alertId: id }, actorId: user.id, actorName: user.name, message: "یک هشدار سازمانی بسته شد", href: "/management/alerts", audiences: ["management"] });
  });
  return { ok: true };
});

app.get("/api/management/users", async (request) => {
  allow(request, ["management"]);
  return {
    items: await (db.prepare("select id, name, mobile, role, status, last_login, created_at from users order by created_at").all()),
  };
});

app.post("/api/management/users", async (request) => {
  const user = allow(request, ["management"]);
  const body = z
    .object({
      name: z.string().min(2),
      mobile: z.string().min(10),
      role: z.enum(["management", "logistics", "crm", "operations"]),
      password: z.string().min(6),
    })
    .parse(request.body);
  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = `${salt}:${crypto.scryptSync(body.password, salt, 32, { N: 2048, r: 8, p: 1 }).toString("hex")}`;
  await runCommand(db, async (emit) => {
    await (db.prepare("insert into users (id, name, mobile, password_hash, role, status, created_at) values (?, ?, ?, ?, ?, 'active', ?)").run(
      id,
      body.name,
      body.mobile,
      passwordHash,
      body.role,
      new Date().toISOString(),
    ));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ایجاد کاربر", entity: "User", entityId: id, after: body });
    await emit({ type: "user.created", payload: { userId: id }, actorId: user.id, actorName: user.name, message: `کاربر ${body.name} ساخته شد`, href: "/management/users", audiences: ["management"] });
  });
  return { id };
});

app.patch("/api/management/users/:id", async (request) => {
  const user = allow(request, ["management"]);
  const { id } = request.params as { id: string };
  const body = z.object({ status: z.enum(["active", "inactive"]).optional(), role: z.enum(["management", "logistics", "crm", "operations"]).optional() }).parse(request.body);
  if (id === user.id && body.status === "inactive") throw new ApiError(400, "نمی‌توانید حساب خود را غیرفعال کنید");
  const before = await (db.prepare("select role, status from users where id = ?").get(id));
  if (!before) throw new ApiError(404, "کاربر پیدا نشد");
  await runCommand(db, async (emit) => {
    if (body.status) await (db.prepare("update users set status = ? where id = ?").run(body.status, id));
    if (body.role) await (db.prepare("update users set role = ? where id = ?").run(body.role, id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تغییر کاربر", entity: "User", entityId: id, before, after: body });
    await emit({
      type: body.role ? "user.role_changed" : "user.deactivated",
      payload: { userId: id },
      actorId: user.id,
      actorName: user.name,
      message: "وضعیت کاربر تغییر کرد و در گزارش تغییرات ماند",
      href: "/management/audit",
      audiences: ["management"],
    });
  });
  return { ok: true };
});

app.get("/api/management/settings", async (request) => {
  allow(request, ["management"]);
  return { items: await (db.prepare("select * from settings").all()) };
});

app.put("/api/management/settings/:key", async (request) => {
  const user = allow(request, ["management"]);
  const { key } = request.params as { key: string };
  const body = z.object({ value: z.string().min(1) }).parse(request.body);
  const current = await (db.prepare("select * from settings where key = ?").get(key)) as { value: string; version: number } | undefined;
  if (!current) throw new ApiError(404, "این تنظیم وجود ندارد");
  await runCommand(db, async (emit) => {
    await (db.prepare("update settings set value = ?, version = version + 1, updated_by = ?, updated_at = ? where key = ?").run(
      body.value,
      user.id,
      new Date().toISOString(),
      key,
    ));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تغییر تنظیمات", entity: "SystemSetting", entityId: key, before: current.value, after: body.value });
    await emit({
      type: "settings.updated",
      payload: { key, value: body.value },
      actorId: user.id,
      actorName: user.name,
      message: "تنظیم سراسری به‌روز شد و لجستیک همان مقدار را می‌خواند",
      href: "/management/settings",
      audiences: ["management", "logistics", "operations"],
    });
  });
  return { ok: true };
});

app.get("/api/management/audit", async (request) => {
  allow(request, ["management"]);
  const q = String((request.query as { q?: string }).q ?? "").trim();
  if (!q) return { items: await (db.prepare("select * from audit_log order by at desc limit 100").all()) };
  const like = `%${q}%`;
  return {
    items: await (db
      .prepare("select * from audit_log where actor_name like ? or action like ? or entity like ? or entity_id like ? order by at desc limit 100")
      .all(like, like, like, like)),
  };
});

app.get("/api/management/imports", async (request) => {
  allow(request, ["management"]);
  const batches = await (db.prepare("select * from import_batches order by created_at desc").all()) as { id: string }[];
  const items = [];
  for (const batch of batches) {
    items.push({
      ...batch,
      records: await (db.prepare("select * from import_records where batch_id = ?").all(batch.id)),
    });
  }
  return { items };
});

app.post("/api/management/imports", async (request) => {
  const user = allow(request, ["management"]);
  const body = z.object({ name: z.string().min(2), phone: z.string().min(10), address: z.string().min(2) }).parse(request.body);
  const batchId = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare("insert into import_batches (id, source, status, total, success, rejected, duplicate, created_at) values (?, 'ERP', 'preview', 1, 0, 0, 0, ?)").run(
      batchId,
      new Date().toISOString(),
    ));
    const duplicate = await (db.prepare("select id from customers where phone = ?").get(body.phone));
    await (db.prepare("insert into import_records (id, batch_id, name, phone, address, status, note) values (?, ?, ?, ?, ?, ?, ?)").run(
      crypto.randomUUID(),
      batchId,
      body.name,
      body.phone,
      body.address,
      duplicate ? "duplicate" : "ready",
      duplicate ? "شماره تکراری به صف بررسی رفت" : null,
    ));
    if (duplicate) await (db.prepare("update import_batches set duplicate = 1 where id = ?").run(batchId));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ساخت دسته مهاجرت", entity: "ImportBatch", entityId: batchId, after: body });
    await emit({ type: "import.previewed", payload: { batchId }, actorId: user.id, actorName: user.name, message: "دسته مهاجرت ERP برای تأیید آماده شد", href: "/management/migration", audiences: ["management"] });
  });
  return { id: batchId };
});

app.post("/api/management/imports/:id/approve", async (request) => {
  const user = allow(request, ["management"]);
  const { id } = request.params as { id: string };
  const batch = await (db.prepare("select * from import_batches where id = ?").get(id)) as { status: string } | undefined;
  if (!batch) throw new ApiError(404, "دسته پیدا نشد");
  if (batch.status === "imported") throw new ApiError(400, "این دسته قبلاً وارد شده است");
  await runCommand(db, async (emit) => {
    await (db.prepare("update import_batches set status = 'approved', approved_by = ? where id = ?").run(user.id, id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تأیید نهایی مهاجرت", entity: "ImportBatch", entityId: id });
    await emit({ type: "import.approved", payload: { batchId: id }, actorId: user.id, actorName: user.name, message: "مهاجرت تأیید شد و مشتریان Legacy در CRM ساخته شدند", href: "/crm/customers", audiences: ["management", "crm"] });
  });
  return { ok: true };
});

async function logisticsBundle(date: string) {
  const vehicles = await (db.prepare("select * from vehicles where status != 'deleted'").all()) as {
    id: string;
    max_capacity_kg: number;
    name: string;
  }[];
  const sessions = await (db
    .prepare(
      `select s.*, c.center_name, c.address, c.lat as customer_lat, c.lng as customer_lng, c.phone
       from sessions s join customers c on c.id = s.customer_id where s.date_key = ? order by s.planned_order`,
    )
    .all(date)) as { status: string; vehicle_id: string; total_weight: number }[];
  const staff = await (db.prepare("select * from staff").all());
  const shifts = await (db.prepare("select * from shifts where date_key = ?").all(date));
  const assignments = await (db
    .prepare(
      `select a.*, sh.type as shift_type, sh.date_key, v.name as vehicle_name, d.name as driver_name, col.name as collector_name
       from shift_assignments a
       join shifts sh on sh.id = a.shift_id
       join vehicles v on v.id = a.vehicle_id
       join staff d on d.id = a.driver_id
       join staff col on col.id = a.collector_id
       where sh.date_key = ?`,
    )
    .all(date));
  const collected = sessions.filter((s) => s.status === "completed").reduce((sum, s) => sum + s.total_weight, 0);
  return {
    date,
    dateLabel: formatKey(date),
    vehicles: vehicles.map((vehicle) => {
      const own = sessions.filter((s) => s.vehicle_id === vehicle.id);
      const done = own.filter((s) => s.status === "completed").length;
      const weight = own.reduce((sum, s) => sum + (s.total_weight || 0), 0);
      return { ...vehicle, sessionCount: own.length, doneCount: done, collectedKg: weight, progress: own.length ? Math.round((done / own.length) * 100) : 0 };
    }),
    sessions,
    staff,
    shifts,
    assignments,
    alerts: await (db.prepare("select * from alerts where status = 'open' and workspace in ('logistics','operations') order by at desc").all()),
    collected,
    tolerance: Number(await setting(db, "weightTolerancePercent", "5")),
    idleMinutes: Number(await setting(db, "idleThresholdMinutes", "20")),
    activeContracts: await (db
      .prepare(
        `select c.id, cu.center_name, cu.id as customer_id from contracts c join customers cu on cu.id = c.customer_id where c.status = 'active'`,
      )
      .all()),
  };
}

app.get("/api/logistics/overview", async (request) => {
  allow(request, ["logistics"]);
  const date = String((request.query as { date?: string }).date ?? todayKey());
  return await logisticsBundle(date);
});

app.post("/api/logistics/vehicles", async (request) => {
  const user = allow(request, ["logistics"]);
  const body = z.object({ name: z.string().min(2), plate: z.string().min(3), maxCapacityKg: z.number().positive(), lat: z.number(), lng: z.number() }).parse(request.body);
  const id = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare(
      `insert into vehicles (id, name, plate, max_capacity_kg, gps_status, connectivity, lat, lng, status, device_id, last_sync)
       values (?, ?, ?, ?, 'fixed', 'online', ?, ?, 'active', ?, ?)`,
    ).run(id, body.name, body.plate, body.maxCapacityKg, body.lat, body.lng, `scale-${id.slice(0, 8)}`, new Date().toISOString()));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تعریف ناوگان", entity: "Vehicle", entityId: id, after: body });
    await emit({ type: "vehicle.created", payload: { vehicleId: id }, actorId: user.id, actorName: user.name, message: `ناوگان ${body.name} به ناوگان اضافه شد`, href: "/logistics/fleet", audiences: ["logistics", "management"] });
  });
  return { id };
});

app.post("/api/logistics/staff", async (request) => {
  const user = allow(request, ["logistics"]);
  const body = z.object({ name: z.string().min(2), mobile: z.string().min(10), position: z.enum(["driver", "collector"]) }).parse(request.body);
  const id = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare("insert into staff (id, name, mobile, position, status) values (?, ?, ?, ?, 'active')").run(id, body.name, body.mobile, body.position));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تعریف پرسنل", entity: "Staff", entityId: id, after: body });
    await emit({ type: "staff.created", payload: { staffId: id }, actorId: user.id, actorName: user.name, message: `${body.name} به پرسنل لجستیک اضافه شد`, href: "/logistics/staff", audiences: ["logistics", "management"] });
  });
  return { id };
});

app.post("/api/logistics/assignments", async (request) => {
  const user = allow(request, ["logistics"]);
  const body = z.object({ shiftId: z.string(), vehicleId: z.string(), driverId: z.string(), collectorId: z.string() }).parse(request.body);
  const id = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare("insert into shift_assignments (id, shift_id, vehicle_id, driver_id, collector_id) values (?, ?, ?, ?, ?)").run(
      id,
      body.shiftId,
      body.vehicleId,
      body.driverId,
      body.collectorId,
    ));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تخصیص شیفت", entity: "ShiftAssignment", entityId: id, after: body });
    await emit({ type: "shift.assigned", payload: { assignmentId: id }, actorId: user.id, actorName: user.name, message: "ماشین و پرسنل به شیفت اختصاص یافت", href: "/logistics/shifts", audiences: ["logistics", "management"] });
  });
  return { id };
});

app.post("/api/logistics/sessions", async (request) => {
  const user = allow(request, ["logistics"]);
  const body = z.object({ customerId: z.string(), assignmentId: z.string(), type: z.enum(["regular", "extra"]) }).parse(request.body);
  const contract = await (db.prepare("select id from contracts where customer_id = ? and status = 'active'").get(body.customerId));
  if (!contract) throw new ApiError(400, "برای این مرکز قرارداد فعال وجود ندارد");
  const assignment = await (db.prepare("select a.*, sh.date_key, sh.id as shift_id from shift_assignments a join shifts sh on sh.id = a.shift_id where a.id = ?").get(body.assignmentId)) as
    | { vehicle_id: string; date_key: string; shift_id: string }
    | undefined;
  if (!assignment) throw new ApiError(404, "تخصیص شیفت پیدا نشد");
  const id = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    const order = (await (db.prepare("select count(*) as n from sessions where shift_id = ?").get(assignment.shift_id)) as { n: number }).n + 1;
    await (db.prepare(
      `insert into sessions (id, customer_id, shift_id, assignment_id, vehicle_id, type, status, planned_order, source, total_weight, bag_count, date_key)
       values (?, ?, ?, ?, ?, ?, 'planned', ?, 'manual', 0, 0, ?)`,
    ).run(id, body.customerId, assignment.shift_id, body.assignmentId, assignment.vehicle_id, body.type, order, assignment.date_key));
    await audit(db, { actorId: user.id, actorName: user.name, action: "افزودن مأموریت", entity: "Session", entityId: id, after: body });
    await emit({ type: "session.created", payload: { sessionId: id }, actorId: user.id, actorName: user.name, message: "مأموریت جدید به شیفت امروز اضافه شد", href: "/logistics/sessions", audiences: ["logistics", "crm", "management"] });
  });
  return { id };
});

app.post("/api/logistics/sessions/:id/arrive", async (request) => {
  const user = allow(request, ["logistics"]);
  const { id } = request.params as { id: string };
  const session = await (db.prepare("select * from sessions where id = ?").get(id)) as { status: string } | undefined;
  if (!session) throw new ApiError(404, "مأموریت پیدا نشد");
  if (!["planned", "en_route"].includes(session.status)) throw new ApiError(400, "این مأموریت در وضعیت رسیدن نیست");
  await runCommand(db, async (emit) => {
    await (db.prepare("update sessions set status = 'arrived', arrived_at = ?, source = 'manual' where id = ?").run(new Date().toISOString(), id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "اعلام رسیدن", entity: "Session", entityId: id });
    await emit({ type: "session.arrived", payload: { sessionId: id }, actorId: user.id, actorName: user.name, message: "ناوگان به مرکز رسید و وضعیت مأموریت عوض شد", href: "/logistics", audiences: ["logistics", "management"] });
  });
  return { ok: true };
});

app.post("/api/logistics/sessions/:id/weigh", async (request) => {
  const user = allow(request, ["logistics"]);
  const { id } = request.params as { id: string };
  const body = z.object({ weights: z.array(z.number().positive()).min(1) }).parse(request.body);
  const session = await (db.prepare("select * from sessions where id = ?").get(id)) as { status: string } | undefined;
  if (!session) throw new ApiError(404, "مأموریت پیدا نشد");
  if (!["arrived", "weighing"].includes(session.status)) throw new ApiError(400, "وزن فقط بعد از رسیدن به مرکز ثبت می‌شود");
  const total = body.weights.reduce((sum, n) => sum + n, 0);
  await runCommand(db, async (emit) => {
    for (let index = 0; index < body.weights.length; index += 1) {
      const weight = body.weights[index];
      await (db.prepare(
        `insert into bag_weighings (id, session_id, bag_index, weight, stable_seconds, recorded_at, idempotency_key)
         values (?, ?, ?, ?, 4, ?, ?)`,
      ).run(crypto.randomUUID(), id, index + 1, weight, new Date().toISOString(), `${id}-${index + 1}-${Date.now()}`));
    }
    await (db.prepare("update sessions set status = 'completed', total_weight = ?, bag_count = ?, closed_at = ?, source = 'manual' where id = ?").run(
      total,
      body.weights.length,
      new Date().toISOString(),
      id,
    ));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ثبت وزن کیسه‌ها", entity: "Session", entityId: id, after: { total, bags: body.weights.length } });
    await emit({
      type: "session.weighing_completed",
      payload: { sessionId: id },
      actorId: user.id,
      actorName: user.name,
      message: `وزن‌کشی تمام شد؛ ${Math.round(total)} کیلوگرم در سامانه ثبت شد`,
      href: "/logistics/sessions",
      audiences: ["logistics", "management"],
    });
  });
  return { ok: true, total };
});

app.post("/api/logistics/sessions/:id/absent", async (request) => {
  const user = allow(request, ["logistics"]);
  const { id } = request.params as { id: string };
  const body = z.object({ reason: z.string().min(2) }).parse(request.body);
  await runCommand(db, async (emit) => {
    await (db.prepare("update sessions set status = 'absent', absent_reason = ?, closed_at = ? where id = ?").run(body.reason, new Date().toISOString(), id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ثبت غیبت مرکز", entity: "Session", entityId: id, after: body });
    await emit({ type: "session.absent", payload: { sessionId: id }, actorId: user.id, actorName: user.name, message: "مرکز غایب شد و در فهرست مشتریان هم دیده می‌شود", href: "/crm", audiences: ["logistics", "crm", "management"] });
  });
  return { ok: true };
});

app.post("/api/logistics/sessions/:id/reactivate", async (request) => {
  const user = allow(request, ["logistics"]);
  const { id } = request.params as { id: string };
  await runCommand(db, async (emit) => {
    await (db.prepare("update sessions set status = 'planned', absent_reason = null, closed_at = null where id = ?").run(id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "فعال‌سازی مجدد مأموریت", entity: "Session", entityId: id });
    await emit({ type: "session.reactivated", payload: { sessionId: id }, actorId: user.id, actorName: user.name, message: "مأموریت غایب دوباره فعال شد", href: "/logistics/sessions", audiences: ["logistics", "crm", "management"] });
  });
  return { ok: true };
});

app.get("/api/crm/overview", async (request) => {
  allow(request, ["crm"]);
  const today = todayKey();
  const leads = (await (db.prepare("select count(*) as n from leads where status = 'open'").get()) as { n: number }).n;
  const opportunities = (await (db.prepare("select count(*) as n from opportunities where status != 'customer'").get()) as { n: number }).n;
  const customers = (await (db.prepare("select count(*) as n from customers").get()) as { n: number }).n;
  const active = (await (db.prepare("select count(*) as n from contracts where status = 'active'").get()) as { n: number }).n;
  const drafts = (await (db.prepare("select count(*) as n from contracts where status = 'draft'").get()) as { n: number }).n;
  const sent = (await (db.prepare("select count(*) as n from contracts where status = 'sent'").get()) as { n: number }).n;
  const ending = (await (db.prepare("select count(*) as n from contracts where status = 'active' and end_date is not null and end_date <= ? and end_date >= ?").get(addDays(today, 45), today)) as { n: number }).n;
  const recent = await (db.prepare("select id, center_name, channel, stage, status, center_type from customers order by created_at desc limit 6").all());
  const expiring = await (db
    .prepare(
      `select c.id, c.status, c.end_date, c.visits_per_week, cu.center_name from contracts c join customers cu on cu.id = c.customer_id
       order by case c.status when 'sent' then 0 when 'draft' then 1 when 'active' then 2 else 3 end, c.end_date limit 5`,
    )
    .all());
  return { leads, opportunities, customers, active, drafts, sent, ending, recent, expiring };
});

app.get("/api/crm/leads", async (request) => {
  allow(request, ["crm"]);
  return { items: await (db.prepare("select * from leads order by created_at desc").all()), opportunities: await (db.prepare("select o.*, l.name, l.phone from opportunities o join leads l on l.id = o.lead_id").all()) };
});

app.post("/api/crm/leads", async (request) => {
  const user = allow(request, ["crm"]);
  const body = z.object({ name: z.string().min(2), phone: z.string().min(10), address: z.string().min(2) }).parse(request.body);
  const id = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare("insert into leads (id, name, phone, address, source, flag, status, created_at) values (?, ?, ?, ?, 'manual', 'new', 'open', ?)").run(
      id,
      body.name,
      body.phone,
      body.address,
      new Date().toISOString(),
    ));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ثبت سرنخ", entity: "Lead", entityId: id, after: body });
    await emit({ type: "lead.created", payload: { leadId: id }, actorId: user.id, actorName: user.name, message: `سرنخ ${body.name} ثبت شد`, href: "/crm/leads", audiences: ["crm", "management"] });
  });
  return { id };
});

app.post("/api/crm/leads/:id/opportunity", async (request) => {
  const user = allow(request, ["crm"]);
  const { id } = request.params as { id: string };
  const lead = await (db.prepare("select * from leads where id = ?").get(id)) as { status: string; name: string } | undefined;
  if (!lead) throw new ApiError(404, "سرنخ پیدا نشد");
  const oid = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare("update leads set status = 'converted' where id = ?").run(id));
    await (db.prepare("insert into opportunities (id, lead_id, status, entry_path, created_at) values (?, ?, 'open', 'manual', ?)").run(oid, id, new Date().toISOString()));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تبدیل سرنخ به فرصت", entity: "Opportunity", entityId: oid });
    await emit({ type: "opportunity.created", payload: { opportunityId: oid }, actorId: user.id, actorName: user.name, message: `${lead.name} به فرصت فروش تبدیل شد`, href: "/crm/opportunities", audiences: ["crm", "management"] });
  });
  return { id: oid };
});

app.post("/api/crm/opportunities/:id/customer", async (request) => {
  const user = allow(request, ["crm"]);
  const { id } = request.params as { id: string };
  const body = z
    .object({
      centerName: z.string().min(2),
      centerType: z.string().min(2),
      address: z.string().min(2),
      lat: z.number(),
      lng: z.number(),
    })
    .parse(request.body);
  const opportunity = await (db.prepare("select o.*, l.phone, l.name from opportunities o join leads l on l.id = o.lead_id where o.id = ?").get(id)) as
    | { phone: string; name: string; lead_id: string }
    | undefined;
  if (!opportunity) throw new ApiError(404, "فرصت پیدا نشد");
  const cid = crypto.randomUUID();
  await runCommand(db, async (emit) => {
    await (db.prepare(
      `insert into customers (id, name, phone, center_name, center_type, city, address, lat, lng, channel, stage, status, created_at)
       values (?, ?, ?, ?, ?, 'مشهد', ?, ?, ?, 'new', 'contract', 'active', ?)`,
    ).run(cid, opportunity.name, opportunity.phone, body.centerName, body.centerType, body.address, body.lat, body.lng, new Date().toISOString()));
    await (db.prepare("update opportunities set status = 'customer', customer_id = ? where id = ?").run(cid, id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ساخت مشتری از فرصت", entity: "Customer", entityId: cid, after: body });
    await emit({ type: "customer.created", payload: { customerId: cid }, actorId: user.id, actorName: user.name, message: "کارت مشتری ساخته شد و آماده قرارداد است", href: "/crm/customers/" + cid, audiences: ["crm", "management"] });
  });
  return { id: cid };
});

app.get("/api/crm/customers", async (request) => {
  allow(request, ["crm"]);
  return { items: await (db.prepare("select * from customers order by created_at desc").all()) };
});

app.get("/api/crm/customers/:id", async (request) => {
  allow(request, ["crm"]);
  const { id } = request.params as { id: string };
  const customer = await (db.prepare("select * from customers where id = ?").get(id));
  if (!customer) throw new ApiError(404, "مشتری پیدا نشد");
  const contracts = await (db.prepare("select * from contracts where customer_id = ? order by created_at desc").all(id));
  const history = await (db.prepare("select * from delivery_history where customer_id = ? order by date_key desc").all(id));
  const sessions = await (db
    .prepare("select s.*, v.name as vehicle_name from sessions s left join vehicles v on v.id = s.vehicle_id where s.customer_id = ? order by date_key desc")
    .all(id));
  const active = await (db.prepare("select * from contracts where customer_id = ? and status = 'active' order by created_at desc limit 1").get(id)) as
    | { max_agreed_kg: number }
    | undefined;
  return {
    customer,
    contracts,
    history,
    sessions,
    surplus: active ? Math.max(0, await monthCollected(db, id, todayKey()) - active.max_agreed_kg) : 0,
    collectedMonth: await monthCollected(db, id, todayKey()),
  };
});

app.get("/api/crm/contracts", async (request) => {
  allow(request, ["crm"]);
  return {
    items: await (db
      .prepare(
        `select c.*, cu.center_name, cu.phone from contracts c join customers cu on cu.id = c.customer_id order by c.created_at desc`,
      )
      .all()),
    customers: await (db.prepare("select id, center_name, stage from customers").all()),
    template: await setting(db, "contractTemplate"),
  };
});

app.post("/api/crm/contracts", async (request) => {
  const user = allow(request, ["crm"]);
  const body = z
    .object({
      customerId: z.string(),
      type: z.enum(["create", "renew", "terminate"]),
      visitsPerWeek: z.number().int().min(1).max(7),
      durationMonths: z.number().int().min(1),
      dailyKg: z.number().positive(),
      ratePerKg: z.number().positive(),
      monthlyAmount: z.number().positive(),
      maxAgreedKg: z.number().positive(),
    })
    .parse(request.body);
  const id = crypto.randomUUID();
  const tax = Math.round(body.monthlyAmount * 0.1);
  await runCommand(db, async (emit) => {
    await (db.prepare(
      `insert into contracts (id, customer_id, type, status, template_version, visits_per_week, duration_months, daily_kg, rate_per_kg, monthly_amount, tax, max_agreed_kg, start_date, source, created_at)
       values (?, ?, ?, 'draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, 'digital', ?)`,
    ).run(id, body.customerId, body.type, body.visitsPerWeek, body.durationMonths, body.dailyKg, body.ratePerKg, body.monthlyAmount, tax, body.maxAgreedKg, todayKey(), new Date().toISOString()));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ساخت پیش‌نویس قرارداد", entity: "Contract", entityId: id, after: body });
    await emit({ type: "contract.drafted", payload: { contractId: id }, actorId: user.id, actorName: user.name, message: "پیش‌نویس قرارداد ساخته شد", href: "/crm/contracts", audiences: ["crm", "management"] });
  });
  return { id };
});

app.post("/api/crm/contracts/:id/send", async (request) => {
  const user = allow(request, ["crm"]);
  const { id } = request.params as { id: string };
  await runCommand(db, async (emit) => {
    await (db.prepare("update contracts set status = 'sent' where id = ? and status = 'draft'").run(id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "ارسال قرارداد", entity: "Contract", entityId: id });
    await emit({ type: "contract.sent", payload: { contractId: id }, actorId: user.id, actorName: user.name, message: "قرارداد برای مشتری ارسال شد", href: "/crm/contracts", audiences: ["crm", "management"] });
  });
  return { ok: true };
});

app.post("/api/crm/contracts/:id/sign", async (request) => {
  const user = allow(request, ["crm"]);
  const { id } = request.params as { id: string };
  const contract = await (db.prepare("select * from contracts where id = ?").get(id)) as { customer_id: string; status: string; type: string } | undefined;
  if (!contract) throw new ApiError(404, "قرارداد پیدا نشد");
  if (!["sent", "draft"].includes(contract.status)) throw new ApiError(400, "این قرارداد در وضعیت امضا نیست");
  await runCommand(db, async (emit) => {
    const ref = `SIGN-DEMO-${id.slice(0, 8)}`;
    if (contract.type === "terminate") {
      await (db.prepare("update contracts set status = 'terminated', signed_at = ?, signature_ref = ? where id = ?").run(new Date().toISOString(), ref, id));
      await (db.prepare("update contracts set status = 'terminated' where customer_id = ? and status = 'active' and id != ?").run(contract.customer_id, id));
      await emit({
        type: "contract.terminated",
        payload: { contractId: id, customerId: contract.customer_id },
        actorId: user.id,
        actorName: user.name,
        message: "فسخ ثبت شد و مرکز از مسیر لجستیک خارج می‌شود",
        href: "/logistics/sessions",
        audiences: ["crm", "logistics", "management"],
      });
    } else {
      await (db.prepare("update contracts set status = 'active', signed_at = ?, signature_ref = ?, end_date = ? where id = ?").run(
        new Date().toISOString(),
        ref,
        addDays(todayKey(), 365),
        id,
      ));
      await emit({
        type: "contract.activated",
        payload: { contractId: id, customerId: contract.customer_id },
        actorId: user.id,
        actorName: user.name,
        message: "قرارداد فعال شد. شناسه امضا ذخیره شد و لجستیک مأموریت می‌سازد",
        href: "/logistics/sessions",
        audiences: ["crm", "logistics", "management"],
      });
    }
    await audit(db, { actorId: user.id, actorName: user.name, action: "ثبت امضای آزمایشی قرارداد", entity: "Contract", entityId: id, after: { signature: true } });
  });
  return { ok: true };
});

app.get("/api/crm/surplus", async (request) => {
  allow(request, ["crm"]);
  const rows = await (db
    .prepare(
      `select cu.id, cu.center_name, c.max_agreed_kg, c.daily_kg, c.monthly_amount
       from customers cu join contracts c on c.customer_id = cu.id and c.status = 'active'`,
    )
    .all()) as { id: string; center_name: string; max_agreed_kg: number; daily_kg: number; monthly_amount: number }[];
  const items = [];
  for (const row of rows) {
    const collected = await monthCollected(db, row.id, todayKey());
    items.push({ ...row, collected, surplus: Math.max(0, collected - row.max_agreed_kg) });
  }
  return { items };
});

app.get("/api/operations/deliveries", async (request) => {
  allow(request, ["operations"]);
  const date = String((request.query as { date?: string }).date ?? todayKey());
  const items = await (db
    .prepare(
      `select r.*, v.name as vehicle_name, v.plate, d.name as driver_name
       from receipts r
       join vehicles v on v.id = r.vehicle_id
       left join shift_assignments a on a.id = r.assignment_id
       left join staff d on d.id = a.driver_id
       where r.date_key = ? order by v.name`,
    )
    .all(date));
  const open = (await (db.prepare("select count(*) as n from receipts where date_key = ? and status = 'pending'").get(date)) as { n: number }).n;
  const matched = (await (db.prepare("select count(*) as n from receipts where date_key = ? and status = 'matched'").get(date)) as { n: number }).n;
  const mismatch = (await (db.prepare("select count(*) as n from receipts where date_key = ? and status = 'mismatch'").get(date)) as { n: number }).n;
  const expected = (await (db.prepare("select coalesce(sum(expected_kg),0) as n from receipts where date_key = ?").get(date)) as { n: number }).n;
  return { date, dateLabel: formatKey(date), items, open, matched, mismatch, expected, tolerance: Number(await setting(db, "weightTolerancePercent", "5")) };
});

app.post("/api/operations/receipts/:id/reconcile", async (request) => {
  const user = allow(request, ["operations"]);
  const { id } = request.params as { id: string };
  const body = z.object({ actualKg: z.number().nonnegative() }).parse(request.body);
  const receipt = await (db.prepare("select * from receipts where id = ?").get(id)) as { expected_kg: number } | undefined;
  if (!receipt) throw new ApiError(404, "رسید تحویل پیدا نشد");
  await runCommand(db, async (emit) => {
    const diff = body.actualKg - receipt.expected_kg;
    await (db.prepare("update receipts set actual_kg = ?, diff_kg = ? where id = ?").run(body.actualKg, diff, id));
    await audit(db, { actorId: user.id, actorName: user.name, action: "تطبیق وزن تحویل", entity: "Receipt", entityId: id, after: body });
    await emit({
      type: "receipt.reconciled",
      payload: { receiptId: id },
      actorId: user.id,
      actorName: user.name,
      message: "وزن تحویل ثبت شد و با جمع‌آوری لجستیک مقایسه می‌شود",
      href: "/operations",
      audiences: ["operations", "management"],
    });
  });
  return { ok: true };
});

app.get("/api/operations/reports", async (request) => {
  allow(request, ["operations"]);
  const byVehicle = await (db
    .prepare(
      `select v.name, coalesce(sum(r.expected_kg),0) as expected, coalesce(sum(r.actual_kg),0) as actual, coalesce(sum(case when r.status = 'mismatch' then 1 else 0 end),0) as mismatches
       from vehicles v left join receipts r on r.vehicle_id = v.id group by v.id order by v.name`,
    )
    .all());
  return { byVehicle };
});

app.get("/api/meta/today", async () => ({ date: todayKey(), label: formatKey(todayKey()) }));

async function rollOperationalDay() {
  const today = todayKey();
  const current = await (db.prepare("select count(*) as n from sessions where date_key = ?").get(today)) as { n: number };
  if (current.n > 0) return;
  const latest = await (db.prepare("select max(date_key) as d from sessions").get()) as { d: string | null };
  if (!latest.d || latest.d >= today) return;
  const from = latest.d;
  await (db.prepare("update shifts set date_key = ? where date_key = ?").run(today, from));
  await (db.prepare("update sessions set date_key = ? where date_key = ?").run(today, from));
  await (db.prepare("update receipts set date_key = ? where date_key = ?").run(today, from));
  await (db.prepare("update delivery_history set date_key = ? where date_key = ?").run(today, from));
}

async function start() {
  db = await openDatabase();
  const ready = await (db.prepare("select count(*) as c from users").get()) as { c: number };
  if (ready.c === 0) await seed(db);
  await rollOperationalDay();
  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ port, host: "0.0.0.0" });
  console.log(`caspian api ${port} ${todayKey()}`);
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
