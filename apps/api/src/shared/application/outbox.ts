import type { DomainEvent } from '../domain';

/** A domain event published reliably to other modules (spec section 28). Payload must be JSON-serializable. */
export interface IntegrationEvent {
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

export interface DeliveredEvent extends IntegrationEvent {
  id: string;
  occurredAt: string;
  correlationId: string | null;
  /** Id of the event whose handling produced this one, if any. */
  causationId: string | null;
}

export const OUTBOX = Symbol('Outbox');

export interface Outbox {
  /** Must be called inside `TransactionManager.run` so events commit atomically with the state change. */
  enqueue(events: readonly IntegrationEvent[]): Promise<void>;
}

/**
 * Consumer of integration events. Delivery is at-least-once, so handlers must be idempotent.
 * A handler's database writes run in the same transaction that marks the event processed.
 */
export interface OutboxEventHandler {
  /** Stable name for logs. */
  readonly name: string;
  readonly eventType: string;
  handle(event: DeliveredEvent): Promise<void>;
}

export const OUTBOX_HANDLER_REGISTRY = Symbol('OutboxHandlerRegistry');

/** Modules register their consumers at startup (`onModuleInit`). */
export interface OutboxHandlerRegistry {
  register(handler: OutboxEventHandler): void;
}

/** Domain events used with the outbox expose their aggregate. */
export interface OutboxableDomainEvent extends DomainEvent {
  readonly aggregateType: string;
  readonly aggregateId: string;
}

/** Converts a domain event into an integration event; public fields become the payload (dates as ISO strings). */
export function toIntegrationEvent(event: OutboxableDomainEvent): IntegrationEvent {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if (key === 'eventName' || key === 'aggregateType') continue;
    payload[key] = value instanceof Date ? value.toISOString() : value;
  }
  return {
    type: event.eventName,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    payload,
  };
}
