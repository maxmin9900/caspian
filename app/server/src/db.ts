import { AsyncLocalStorage } from "async_hooks";
import { Pool, PoolClient, types } from "pg";

types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const SCHEMA = `
begin;
create table users (
  id text primary key,
  name text not null,
  mobile text not null unique,
  password_hash text not null,
  role text not null,
  status text not null,
  last_login text,
  created_at text not null
);
create table settings (
  key text primary key,
  value text not null,
  version integer not null,
  updated_by text,
  updated_at text
);
create table audit_log (
  id text primary key,
  actor_id text,
  actor_name text,
  action text,
  entity text,
  entity_id text,
  before_json text,
  after_json text,
  at text
);
create table domain_events (
  id text primary key,
  type text,
  payload text,
  actor_id text,
  actor_name text,
  message text,
  at text
);
create table notifications (
  id text primary key,
  audience text,
  title text,
  body text,
  href text,
  read integer default 0,
  at text,
  event_id text
);
create table customers (
  id text primary key,
  name text,
  phone text unique,
  center_name text,
  center_type text,
  city text,
  address text,
  postal_code text,
  lat double precision,
  lng double precision,
  channel text,
  stage text,
  status text,
  economic_code text,
  notes text,
  created_at text
);
create table leads (
  id text primary key,
  name text,
  phone text,
  address text,
  source text,
  flag text,
  status text,
  created_at text
);
create table opportunities (
  id text primary key,
  lead_id text,
  customer_id text,
  status text,
  entry_path text,
  created_at text
);
create table contracts (
  id text primary key,
  customer_id text,
  type text,
  status text,
  template_version integer,
  visits_per_week integer,
  duration_months integer,
  daily_kg double precision,
  rate_per_kg double precision,
  monthly_amount double precision,
  tax double precision,
  max_agreed_kg double precision,
  start_date text,
  end_date text,
  signed_at text,
  signature_ref text,
  source text,
  created_at text
);
create table change_requests (
  id text primary key,
  contract_id text,
  description text,
  decision text,
  at text
);
create table vehicles (
  id text primary key,
  name text,
  plate text unique,
  max_capacity_kg double precision,
  gps_status text,
  connectivity text,
  lat double precision,
  lng double precision,
  status text,
  device_id text,
  last_sync text
);
create table staff (
  id text primary key,
  name text,
  mobile text,
  position text,
  status text
);
create table shifts (
  id text primary key,
  type text,
  date_key text,
  status text
);
create table shift_assignments (
  id text primary key,
  shift_id text,
  vehicle_id text,
  driver_id text,
  collector_id text
);
create table sessions (
  id text primary key,
  customer_id text,
  shift_id text,
  assignment_id text,
  vehicle_id text,
  type text,
  status text,
  absent_reason text,
  planned_order integer,
  arrived_at text,
  closed_at text,
  source text,
  total_weight double precision,
  bag_count integer,
  date_key text
);
create table bag_weighings (
  id text primary key,
  session_id text,
  bag_index integer,
  weight double precision,
  stable_seconds integer,
  recorded_at text,
  idempotency_key text unique
);
create table delivery_history (
  id text primary key,
  customer_id text,
  session_id text,
  date_key text,
  weight double precision,
  bag_count integer,
  status text
);
create table receipts (
  id text primary key,
  assignment_id text,
  vehicle_id text,
  date_key text,
  shift_type text,
  expected_kg double precision,
  actual_kg double precision,
  diff_kg double precision,
  status text,
  note text
);
create table alerts (
  id text primary key,
  type text,
  severity text,
  status text,
  title text,
  body text,
  workspace text,
  ref_type text,
  ref_id text,
  at text
);
create table import_batches (
  id text primary key,
  source text,
  status text,
  total integer,
  success integer,
  rejected integer,
  duplicate integer,
  approved_by text,
  created_at text
);
create table import_records (
  id text primary key,
  batch_id text,
  name text,
  phone text,
  address text,
  status text,
  note text
);
commit;
`;

const storage = new AsyncLocalStorage<PoolClient>();
let pool: Pool;

export type Statement = {
  get<T = Record<string, unknown>>(...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(...params: unknown[]): Promise<T[]>;
  run(...params: unknown[]): Promise<void>;
};

export type Db = {
  prepare(sql: string): Statement;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
};

function toPg(sql: string) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function query(sql: string, params: unknown[]) {
  const runner = storage.getStore() ?? pool;
  const result = await runner.query(toPg(sql), params);
  return result.rows;
}

function prepare(sql: string): Statement {
  return {
    async get<T>(...params: unknown[]) {
      const rows = await query(sql, params);
      return rows[0] as T | undefined;
    },
    async all<T>(...params: unknown[]) {
      return (await query(sql, params)) as T[];
    },
    async run(...params: unknown[]) {
      await query(sql, params);
    },
  };
}

async function transaction<T>(fn: () => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await storage.run(client, fn);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const db: Db = { prepare, transaction };

export async function openDatabase() {
  const connectionString = process.env.DATABASE_URL ?? "postgres://caspian:caspian@127.0.0.1:5432/caspian";
  pool = new Pool({ connectionString });
  let lastError: unknown;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await pool.query("select 1");
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  if (lastError) throw lastError;
  const existing = await pool.query("select to_regclass('public.users') as name");
  if (!existing.rows[0].name) await pool.query(SCHEMA);
  return db;
}

export async function audit(
  database: Db,
  row: {
    actorId: string;
    actorName: string;
    action: string;
    entity: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
  },
) {
  await database
    .prepare(
      `insert into audit_log (id, actor_id, actor_name, action, entity, entity_id, before_json, after_json, at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
    cryptoRandom(),
    row.actorId,
    row.actorName,
    row.action,
    row.entity,
    row.entityId,
    row.before === undefined ? null : JSON.stringify(row.before),
    row.after === undefined ? null : JSON.stringify(row.after),
    new Date().toISOString(),
  );
}

export function cryptoRandom() {
  return require("crypto").randomUUID() as string;
}

export async function setting(database: Db, key: string, fallback = "") {
  const row = await database.prepare("select value from settings where key = ?").get<{ value: string }>(key);
  return row?.value ?? fallback;
}
