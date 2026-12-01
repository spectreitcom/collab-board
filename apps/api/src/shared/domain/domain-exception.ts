/**
 * Category of a business-rule failure. Transport layers map it to HTTP status codes or
 * WebSocket error payloads; the domain itself knows nothing about transports.
 */
export type DomainErrorCategory =
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'VERSION_CONFLICT'
  | 'RULE_VIOLATION';

export abstract class DomainException extends Error {
  /** Machine-readable, domain-specific reason, e.g. `BOARD_NOT_FOUND`. */
  abstract readonly reason: string;
  abstract readonly category: DomainErrorCategory;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
