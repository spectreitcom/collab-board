import type {
  CanvasElement,
  ConnectorElement,
  ConnectorEndpoint,
  EntityColumn,
  EntityElement,
} from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { connectorGeometry } from './connectors';
import { createConnectorElement, createElement } from './element-model';

const context = {
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  orderKey: 'a0',
  now: new Date('2026-12-01T10:00:00.000Z'),
};

const column = (id: string, name: string): EntityColumn => ({
  id,
  name,
  type: 'int',
  pk: false,
  fk: false,
});

function entity(id: string, x: number, columns: EntityColumn[]): EntityElement {
  const created = createElement('ENTITY', { x, y: 100, width: 200, height: 1 }, { ...context, id });
  if (created.type !== 'ENTITY') throw new Error('expected an entity');
  return { ...created, properties: { ...created.properties, columns } };
}

function connector(source: ConnectorEndpoint, target: ConnectorEndpoint): ConnectorElement {
  return createConnectorElement(source, target, {
    ...context,
    id: '7c1f0e2a-3b4d-4e5f-8a6b-9c0d1e2f3a4b',
  });
}

const end = (elementId: string, columnId?: string): ConnectorEndpoint => ({
  elementId,
  anchor: 'auto',
  x: 0,
  y: 0,
  ...(columnId === undefined ? {} : { columnId }),
});

const byId = (...elements: CanvasElement[]) => Object.fromEntries(elements.map((e) => [e.id, e]));

const ROW_1_CENTRE = 100 + 30.8 + 28 + 14;
const ROW_0_CENTRE = 100 + 30.8 + 14;

describe('connectorGeometry with entity columns', () => {
  const left = entity('3a1e5b7c-0d2f-4a6b-8c9d-1e2f3a4b5c6d', 0, [column('c0', 'id')]);
  const columns = [column('c0', 'id'), column('c1', 'user_id'), column('c2', 'total')];
  const right = entity('4b2f6c8d-1e3a-4b7c-9d0e-2f3a4b5c6d7e', 600, columns);

  it('attaches an end to the row of its column', () => {
    const c = connector(end(left.id), end(right.id, 'c1'));
    const geometry = connectorGeometry(c, byId(left, right));
    expect(geometry.end.y).toBeCloseTo(ROW_1_CENTRE);
    expect(geometry.end.x).toBeCloseTo(600);
  });

  it('follows the column when the columns are reordered', () => {
    const reordered = {
      ...right,
      properties: { ...right.properties, columns: [columns[1]!, columns[0]!, columns[2]!] },
    };
    const c = connector(end(left.id), end(right.id, 'c1'));
    expect(connectorGeometry(c, byId(left, reordered)).end.y).toBeCloseTo(ROW_0_CENTRE);
  });

  it('falls back to the box sides for an unknown column', () => {
    const withUnknown = connectorGeometry(
      connector(end(left.id), end(right.id, 'gone')),
      byId(left, right),
    );
    const plain = connectorGeometry(connector(end(left.id), end(right.id)), byId(left, right));
    expect(withUnknown.end).toEqual(plain.end);
  });
});

describe('connectorGeometry for self-relations', () => {
  const columns = [column('c0', 'id'), column('c1', 'manager_id')];
  const employees = entity('5c3a7d9e-2f4b-4c8d-8e1f-3a4b5c6d7e8f', 0, columns);

  it('draws a loop on the right side between two columns', () => {
    const c = connector(end(employees.id, 'c1'), end(employees.id, 'c0'));
    const { route } = connectorGeometry(c, byId(employees));
    expect(route.points).toHaveLength(8);
    const xs = route.points.filter((_, i) => i % 2 === 0);
    for (const x of xs) expect(x).toBeGreaterThanOrEqual(200);
    expect(route.points[1]).toBeCloseTo(100 + 30.8 + 28 + 14);
    expect(route.points[7]).toBeCloseTo(100 + 30.8 + 14);
  });

  it('draws an ordinary straight route once a column is deleted', () => {
    const shrunk = {
      ...employees,
      properties: { ...employees.properties, columns: [columns[0]!] },
    };
    const c = connector(end(employees.id, 'c1'), end(employees.id, 'c0'));
    const { route } = connectorGeometry(c, byId(shrunk));
    expect(route.points).toHaveLength(4);
  });
});
