import { Inject, Injectable } from '@nestjs/common';

import {
  type Workspace,
  WorkspaceId,
  WorkspaceNotFoundException,
  WORKSPACE_REPOSITORY,
  type WorkspaceRepository,
} from '../domain';

/** Loads a workspace by an untrusted id; unknown, malformed and deleted ids all look the same. */
@Injectable()
export class WorkspaceLoader {
  constructor(@Inject(WORKSPACE_REPOSITORY) private readonly workspaces: WorkspaceRepository) {}

  async load(rawId: string): Promise<Workspace> {
    const id = WorkspaceId.parse(rawId);
    const workspace = id ? await this.workspaces.findById(id) : null;
    if (!workspace || workspace.isDeleted) throw new WorkspaceNotFoundException();
    return workspace;
  }
}
