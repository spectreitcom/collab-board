import { AggregateRoot } from './aggregate-root';
import type { DomainEvent } from './domain-event';

class Renamed implements DomainEvent {
  readonly eventName = 'test.renamed';
  readonly occurredAt = new Date();
  constructor(readonly name: string) {}
}

class TestAggregate extends AggregateRoot<string> {
  constructor(id: string) {
    super(id);
  }

  rename(name: string): void {
    this.raise(new Renamed(name));
  }
}

describe('AggregateRoot', () => {
  it('collects raised events and clears them when pulled', () => {
    const aggregate = new TestAggregate('a-1');
    aggregate.rename('first');
    aggregate.rename('second');

    const events = aggregate.pullDomainEvents();

    expect(events.map((e) => (e as Renamed).name)).toEqual(['first', 'second']);
    expect(aggregate.pullDomainEvents()).toEqual([]);
  });
});
