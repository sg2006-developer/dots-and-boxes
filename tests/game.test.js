import { describe, it, expect } from 'vitest';
import {
  createGame, cloneGame, topology, lineId, lineCoords, legalMoves, isLegal, makeMove, undoMove,
  boxesCompletedBy, createsThirdSide, isGameOver, winner,
} from '../src/game.js';
import { drawAll, seeded } from './helpers.js';

describe('topology', () => {
  it.each([3, 4, 5, 6, 7])('has the right counts for %i x %i dots', (n) => {
    const t = topology(n);
    expect(t.lineCount).toBe(2 * n * (n - 1));
    expect(t.boxCount).toBe((n - 1) ** 2);
    // every box has 4 distinct sides; every line touches 1 or 2 boxes
    for (const sides of t.boxLines) expect(new Set(sides).size).toBe(4);
    for (const boxes of t.lineBoxes) expect([1, 2]).toContain(boxes.length);
  });

  it('rejects unsupported sizes', () => {
    expect(() => topology(2)).toThrow(RangeError);
    expect(() => topology(8)).toThrow(RangeError);
    expect(() => topology(4.5)).toThrow(RangeError);
  });

  it('is cached per size', () => {
    expect(topology(5)).toBe(topology(5));
  });
});

describe('line ids', () => {
  it('round-trips every line through coords', () => {
    const n = 5;
    for (let id = 0; id < topology(n).lineCount; id++) {
      const { type, row, col } = lineCoords(n, id);
      expect(lineId(n, type, row, col)).toBe(id);
    }
  });

  it('rejects out-of-range coordinates', () => {
    expect(() => lineId(3, 'h', 3, 0)).toThrow();
    expect(() => lineId(3, 'v', 0, 3)).toThrow();
    expect(() => lineId(3, 'x', 0, 0)).toThrow();
  });
});

describe('moves and scoring', () => {
  it('starts empty with player 1 to move', () => {
    const g = createGame(4);
    expect(g.current).toBe(1);
    expect(g.scores).toEqual([0, 0]);
    expect(legalMoves(g)).toHaveLength(24);
    expect(isGameOver(g)).toBe(false);
    expect(winner(g)).toBeNull();
  });

  it('passes the turn when no box is completed', () => {
    const g = createGame(3);
    makeMove(g, lineId(3, 'h', 0, 0));
    expect(g.current).toBe(2);
    expect(g.movesLeft).toBe(11);
  });

  it('rejects illegal moves', () => {
    const g = createGame(3);
    const id = lineId(3, 'h', 0, 0);
    makeMove(g, id);
    expect(isLegal(g, id)).toBe(false);
    expect(() => makeMove(g, id)).toThrow(/illegal/);
    expect(() => makeMove(g, -1)).toThrow();
    expect(() => makeMove(g, 999)).toThrow();
  });

  it('awards a box to the player who draws the 4th side and gives them another turn', () => {
    const g = createGame(3);
    drawAll(g, [['h', 0, 0], ['h', 1, 0], ['v', 0, 0]]); // P1, P2, P1
    expect(g.current).toBe(2);
    const last = lineId(3, 'v', 0, 1);
    expect(boxesCompletedBy(g, last)).toBe(1);
    const rec = makeMove(g, last);
    expect(rec.completed).toEqual([0]);
    expect(g.boxes[0]).toBe(2);
    expect(g.scores).toEqual([0, 1]);
    expect(g.current).toBe(2); // extra turn
  });

  it('can complete two boxes with one line', () => {
    const g = createGame(3);
    // Everything around boxes (0,0) and (0,1) except their shared side v(0,1).
    drawAll(g, [['h', 0, 0], ['h', 0, 1], ['h', 1, 0], ['h', 1, 1], ['v', 0, 0], ['v', 0, 2]]);
    const shared = lineId(3, 'v', 0, 1);
    expect(boxesCompletedBy(g, shared)).toBe(2);
    const player = g.current;
    makeMove(g, shared);
    expect(g.scores[player - 1]).toBe(2);
  });

  it('detects moves that draw the third side of a box', () => {
    const g = createGame(3);
    drawAll(g, [['h', 0, 0], ['h', 1, 0]]);
    expect(createsThirdSide(g, lineId(3, 'v', 0, 0))).toBe(true);
    expect(createsThirdSide(g, lineId(3, 'h', 0, 1))).toBe(false);
  });
});

describe('undo', () => {
  it('restores the exact previous state after a random game', () => {
    const rng = seeded(7);
    const g = createGame(5);
    const snapshots = [];
    const recs = [];
    while (!isGameOver(g)) {
      snapshots.push(cloneGame(g));
      const moves = legalMoves(g);
      recs.push(makeMove(g, moves[Math.floor(rng() * moves.length)]));
    }
    expect(g.scores[0] + g.scores[1]).toBe(16);
    expect(winner(g)).not.toBeNull();
    while (recs.length) {
      undoMove(g, recs.pop());
      const snap = snapshots.pop();
      expect(Array.from(g.lines)).toEqual(Array.from(snap.lines));
      expect(Array.from(g.boxes)).toEqual(Array.from(snap.boxes));
      expect(Array.from(g.sides)).toEqual(Array.from(snap.sides));
      expect(g.scores).toEqual(snap.scores);
      expect(g.current).toBe(snap.current);
      expect(g.movesLeft).toBe(snap.movesLeft);
    }
  });
});

describe('game over', () => {
  it('reports the winner, or 0 for a draw', () => {
    const g = createGame(3);
    while (!isGameOver(g)) makeMove(g, legalMoves(g)[0]);
    expect(g.scores[0] + g.scores[1]).toBe(4);
    const [a, b] = g.scores;
    expect(winner(g)).toBe(a > b ? 1 : b > a ? 2 : 0);
  });

  it('cloneGame is independent of the original', () => {
    const g = createGame(3);
    const c = cloneGame(g);
    makeMove(c, 0);
    expect(g.lines[0]).toBe(0);
    expect(g.movesLeft).toBe(12);
  });
});
