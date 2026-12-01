import { InvalidEmailException } from '../exceptions/identity.exceptions';

const MAX_LENGTH = 254;
// Pragmatic check; deliverability is not verified here.
const SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email address, normalized (trimmed, lower-cased) so uniqueness is case-insensitive. */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Email {
    const value = raw.trim().toLowerCase();
    if (value.length > MAX_LENGTH || !SHAPE.test(value)) throw new InvalidEmailException();
    return new Email(value);
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }
}
