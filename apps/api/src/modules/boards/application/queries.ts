import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { BoardViews } from './board-views';
import type { BoardView } from './views';

export class GetBoardQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

@QueryHandler(GetBoardQuery)
export class GetBoardHandler implements IQueryHandler<GetBoardQuery, BoardView> {
  constructor(private readonly views: BoardViews) {}

  execute(query: GetBoardQuery): Promise<BoardView> {
    return this.views.byId(query.boardId, query.userId);
  }
}

export class ListBoardsQuery {
  constructor(
    readonly userId: string,
    readonly options: {
      workspaceId?: string;
      query?: string;
      status?: 'ACTIVE' | 'ARCHIVED';
      /** `favorites`: only favorites; `recent`: most recently updated across workspaces. */
      scope?: 'all' | 'favorites' | 'recent';
    },
  ) {}
}

/** Workspace boards, search (GetWorkspaceBoards / SearchBoards), favorites and recent boards. */
@QueryHandler(ListBoardsQuery)
export class ListBoardsHandler implements IQueryHandler<ListBoardsQuery, BoardView[]> {
  constructor(private readonly views: BoardViews) {}

  execute(query: ListBoardsQuery): Promise<BoardView[]> {
    const { scope = 'all', ...options } = query.options;
    return this.views.list(query.userId, {
      ...options,
      favoritesOnly: scope === 'favorites',
      limit: scope === 'recent' ? 12 : 100,
    });
  }
}
