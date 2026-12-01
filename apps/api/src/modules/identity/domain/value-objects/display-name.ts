import { InvalidDisplayNameException } from '../exceptions/identity.exceptions';

const MAX_LENGTH = 64;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export class DisplayName {
  private constructor(readonly value: string) {}

  static create(raw: string): DisplayName {
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_LENGTH) {
      throw new InvalidDisplayNameException(`Display name must be 1-${MAX_LENGTH} characters long`);
    }
    if (CONTROL_CHARS.test(value)) {
      throw new InvalidDisplayNameException('Display name contains invalid characters');
    }
    return new DisplayName(value);
  }

  equals(other: DisplayName): boolean {
    return this.value === other.value;
  }
}
