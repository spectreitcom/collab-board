import type { DomainEvent } from './domain-event';

/**
 * Base class for aggregate roots. Collects domain events raised during a use case;
 * the application layer pulls and publishes them after the transaction commits.
 *
 * Deliberately not based on `@nestjs/cqrs` AggregateRoot: the domain layer must not depend on NestJS.
 */
export abstract class AggregateRoot<TId> {
  #domainEvents: DomainEvent[] = [];

  protected constructor(readonly id: TId) {}

  protected raise(event: DomainEvent): void {
    this.#domainEvents.push(event);
  }

  /** Returns and clears pending events, so each event is published exactly once. */
  pullDomainEvents(): DomainEvent[] {
    const events = this.#domainEvents;
    this.#domainEvents = [];
    return events;
  }
}
