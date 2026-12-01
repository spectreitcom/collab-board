import { InvalidWorkspaceNameException } from './workspace.exceptions';

const MAX_LENGTH = 80;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export class WorkspaceName {
  private constructor(readonly value: string) {}

  static create(raw: string): WorkspaceName {
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_LENGTH || CONTROL_CHARS.test(value)) {
      throw new InvalidWorkspaceNameException(
        `Workspace name must be 1-${MAX_LENGTH} visible characters`,
      );
    }
    return new WorkspaceName(value);
  }

  equals(other: WorkspaceName): boolean {
    return this.value === other.value;
  }
}
