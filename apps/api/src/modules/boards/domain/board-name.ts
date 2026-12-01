import { InvalidBoardNameException } from './board.exceptions';

const NAME_MAX = 120;
const DESCRIPTION_MAX = 1000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export class BoardName {
  private constructor(readonly value: string) {}

  static create(raw: string): BoardName {
    const value = raw.trim();
    if (
      value.length === 0 ||
      value.length > NAME_MAX ||
      /[\r\n\t]/.test(value) ||
      CONTROL_CHARS.test(value)
    ) {
      throw new InvalidBoardNameException(
        `Board name must be 1-${NAME_MAX} characters on one line`,
      );
    }
    return new BoardName(value);
  }

  equals(other: BoardName): boolean {
    return this.value === other.value;
  }
}

/** Free text; line breaks allowed, other control characters rejected. */
export class BoardDescription {
  private constructor(readonly value: string) {}

  static create(raw: string): BoardDescription {
    const value = raw.trim();
    if (value.length > DESCRIPTION_MAX || CONTROL_CHARS.test(value)) {
      throw new InvalidBoardNameException(
        `Description must be at most ${DESCRIPTION_MAX} characters`,
      );
    }
    return new BoardDescription(value);
  }

  static empty(): BoardDescription {
    return new BoardDescription('');
  }
}
