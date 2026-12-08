import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";
import type { Db } from "./db";

export type Audience = "management" | "logistics" | "crm" | "operations";

export type DomainEvent = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  actorId: string;
  actorName: string;
  message: string;
  href?: string;
  at: string;
};

type PublishInput = {
  type: string;
  payload?: Record<string, unknown>;
  actorId: string;
  actorName: string;
  message: string;
  href?: string;
  audiences?: Audience[];
};

export type Publish = (input: PublishInput) => Promise<void>;
type Handler = (db: Db, event: DomainEvent, publish: Publish) => Promise<void>;
type Command = { db: Db; queue: DomainEvent[] };

const handlers: Handler[] = [];
const clients = new Set<(event: DomainEvent) => void>();
const command = new AsyncLocalStorage<Command>();

export function onEvent(type: string, fn: Handler) {
  handlers.push(async (db, event, publish) => {
    if (event.type === type) await fn(db, event, publish);
  });
}

export function subscribe(listener: (event: DomainEvent) => void) {
  clients.add(listener);
  return () => clients.delete(listener);
}

export async function publish(input: PublishInput) {
  const ctx = command.getStore();
  if (!ctx) throw new Error("رویداد بیرون از یک فرمان دامنه منتشر شده است");
  const event: DomainEvent = {
    id: crypto.randomUUID(),
    type: input.type,
    payload: input.payload ?? {},
    actorId: input.actorId,
    actorName: input.actorName,
    message: input.message,
    href: input.href,
    at: new Date().toISOString(),
  };
  await ctx.db.prepare(
    `insert into domain_events (id, type, payload, actor_id, actor_name, message, at)
     values (?, ?, ?, ?, ?, ?, ?)`,
  ).run(event.id, event.type, JSON.stringify(event.payload), event.actorId, event.actorName, event.message, event.at);

  for (const audience of input.audiences ?? []) {
    await ctx.db.prepare(
      `insert into notifications (id, audience, title, body, href, read, at, event_id)
       values (?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(crypto.randomUUID(), audience, event.message, event.type, event.href ?? "/", event.at, event.id);
  }

  ctx.queue.push(event);
  for (const handler of handlers) await handler(ctx.db, event, publish);
}

export async function runCommand(db: Db, fn: (emit: Publish) => Promise<void>) {
  const local: DomainEvent[] = [];
  await command.run({ db, queue: local }, async () => {
    await db.transaction(async () => {
      await fn(publish);
    });
  });
  for (const event of local) {
    for (const client of clients) client(event);
  }
}
