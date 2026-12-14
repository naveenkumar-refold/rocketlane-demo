import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ConditionGroup, DomainEvent } from '@rl/shared';
import { nextId, schema } from '../db/client.js';
import { buildPayload } from './payload.js';
import { matchesFilter } from './conditions.js';
import { emitProjectPhaseEvents } from './settings.js';

/** Internal knobs. The timeout default is 10 s (API ref Part 4); tests shorten it. */
export const deliveryOptions = { timeoutMs: 10_000 };
const BODY_LIMIT = 4096;

type WebhookRow = typeof schema.webhooks.$inferSelect;

export async function sendDelivery(
  app: FastifyInstance,
  o: { webhook: WebhookRow; automationId: number | null; payload: Record<string, any>; eventId: string; attempt?: number; retryOf?: number | null },
) {
  const { webhook, payload } = o;
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'Rocketlane-Webhooks-Mock/1.0' };
  if (webhook.basicAuthUser) headers.authorization = 'Basic ' + Buffer.from(`${webhook.basicAuthUser}:${webhook.basicAuthPass ?? ''}`).toString('base64');
  const body = JSON.stringify(payload);
  const sentAt = Date.now();
  let responseStatus: number | null = null, responseBody: string | null = null, error: string | null = null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deliveryOptions.timeoutMs);
  try {
    const res = await fetch(webhook.url, { method: 'POST', headers, body, signal: ctl.signal, redirect: 'manual' });
    responseStatus = res.status;
    responseBody = (await res.text().catch(() => '')).slice(0, BODY_LIMIT);
  } catch (e: any) {
    error = ctl.signal.aborted ? `Timed out after ${deliveryOptions.timeoutMs} ms` : String(e?.cause?.message ?? e?.message ?? e);
  } finally { clearTimeout(timer); }
  const latencyMs = Date.now() - sentAt;
  const ok = responseStatus === 200 || responseStatus === 204;
  if (!ok && !error) error = `Unexpected status ${responseStatus} (expected 200 or 204)`;
  const id = await nextId(app.db);
  const row = {
    id, eventId: o.eventId, webhookId: webhook.id, automationId: o.automationId, url: webhook.url,
    // The stored copy masks the password-bearing header; the wire request carries the real one.
    requestHeaders: webhook.basicAuthUser ? { ...headers, authorization: 'Basic ***' } : headers,
    requestBody: payload, responseStatus, responseBody, latencyMs, ok, error,
    attempt: o.attempt ?? 1, retryOf: o.retryOf ?? null, sentAt,
  };
  await app.db.insert(schema.webhookDeliveries).values(row);
  return row;
}

/** Fan a domain event out to every enabled automation that matches it. */
export async function dispatch(app: FastifyInstance, evt: DomainEvent) {
  if (evt.resourceType !== 'TASK' && !(await emitProjectPhaseEvents(app.db))) return;
  const autos = await app.db.select().from(schema.automations)
    .where(and(eq(schema.automations.trigger, evt.eventType), eq(schema.automations.enabled, true)));
  const subject = (evt.after ?? evt.before ?? {}) as Record<string, any>;
  const jobs: Promise<unknown>[] = [];
  for (const a of autos) {
    if (!matchesFilter(subject, a.filter as ConditionGroup | null)) continue;
    const webhook = await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, a.webhookId) });
    if (!webhook || !webhook.enabled) continue;
    jobs.push(sendDelivery(app, { webhook, automationId: a.id, eventId: evt.eventId, payload: buildPayload(evt, { id: webhook.id, name: webhook.name }) }));
  }
  await Promise.all(jobs);
}

export async function retryDelivery(app: FastifyInstance, deliveryId: number) {
  const d = await app.db.query.webhookDeliveries.findFirst({ where: eq(schema.webhookDeliveries.id, deliveryId) });
  if (!d) return null;
  const webhook = await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, d.webhookId) });
  if (!webhook) return { error: 'webhook no longer exists' as const };
  const payload = { ...(d.requestBody as Record<string, any>), eventTriggeredAt: Date.now() };
  return sendDelivery(app, { webhook, automationId: d.automationId, eventId: d.eventId, payload, attempt: d.attempt + 1, retryOf: d.id });
}
