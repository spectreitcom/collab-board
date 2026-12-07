/**
 * In-process event (not through the outbox): a thread or one of its comments was written. Published after the
 * transaction commits so realtime listeners see the data. `deleted` means the whole thread is gone.
 */
export class CommentThreadChangedEvent {
  constructor(
    readonly boardId: string,
    readonly threadId: string,
    readonly deleted: boolean,
  ) {}
}
