import { describe, it, expect } from 'vitest';
import { generateRoomCode, parseMessage } from '../src/net.js';
import { seeded } from './helpers.js';

describe('room codes', () => {
  it('are 5 chars from an unambiguous alphabet', () => {
    const rng = seeded(1);
    for (let i = 0; i < 200; i++) expect(generateRoomCode(rng)).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
  });
});

describe('parseMessage', () => {
  it('accepts well-formed messages and strips extra fields', () => {
    expect(parseMessage({ type: 'move', lineType: 'h', row: 1, col: 2, evil: true }))
      .toEqual({ type: 'move', lineType: 'h', row: 1, col: 2 });
    expect(parseMessage({ type: 'config', gridSize: 5 })).toEqual({ type: 'config', gridSize: 5 });
  });

  it.each([
    null, 'move', 42, {}, { type: 'move', lineType: 'x', row: 0, col: 0 },
    { type: 'move', lineType: 'h', row: '1', col: 0 }, { type: 'config', gridSize: 'big' }, { type: 'rematch' },
  ])('rejects %j', (m) => expect(parseMessage(m)).toBeNull());
});
