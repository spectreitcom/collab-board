/** Something meaningful that happened in the domain. Framework-independent. */
export interface DomainEvent {
  readonly eventName: string;
  readonly occurredAt: Date;
}
