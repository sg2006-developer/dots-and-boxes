import { describe, it, expect } from 'vitest';
import { createGame, cloneGame, lineId, legalMoves, makeMove, isGameOver, createsThirdSide } from '../src/game.js';
import { chooseMove, greedyMove, safeMove, alphaBetaSearch, boxesConceded, DIFFICULTIES } from '../src/ai.js';
import { drawAll, seeded } from './helpers.js';

/** Plays a full game between two agents and returns the final scores. */
function playMatch(n, agentFor, rng) {
  const g = createGame(n);
  while (!isGameOver(g)) makeMove(g, agentFor(g.current)(g, rng));
  return g.scores;
}

/** Exhaustive minimax (no pruning, no TT) used as a ground truth on tiny boards. */
function bruteForce(g) {
  if (isGameOver(g)) return 0;
  let best = -Infinity;
  for (const m of legalMoves(g)) {
    const c = cloneGame(g);
    const rec = makeMove(c, m);
    const k = rec.completed.length;
    const v = k > 0 ? k + bruteForce(c) : -bruteForce(c);
    best = Math.max(best, v);
  }
  return best;
}

describe('every difficulty', () => {
  it.each(DIFFICULTIES)('%s returns a legal move and leaves the state untouched', (d) => {
    const g = createGame(4);
    drawAll(g, [['h', 0, 0], ['v', 1, 1], ['h', 2, 2]]);
    const before = cloneGame(g);
    const m = chooseMove(g, d, { rng: seeded(1), maxNodes: 5000 });
    expect(legalMoves(g)).toContain(m);
    expect(Array.from(g.lines)).toEqual(Array.from(before.lines));
    expect(g.current).toBe(before.current);
    expect(g.scores).toEqual(before.scores);
  });

  it.each(DIFFICULTIES)('%s takes a free box', (d) => {
    const g = createGame(3);
    drawAll(g, [['h', 0, 0], ['h', 1, 0], ['v', 0, 0]]);
    expect(chooseMove(g, d, { rng: seeded(3) })).toBe(lineId(3, 'v', 0, 1));
  });

  it('rejects unknown difficulty and finished games', () => {
    const g = createGame(3);
    expect(() => chooseMove(g, 'impossible')).toThrow();
    while (!isGameOver(g)) makeMove(g, legalMoves(g)[0]);
    expect(() => chooseMove(g, 'easy')).toThrow(/over/);
  });
});

describe('safe greedy (medium)', () => {
  it('avoids drawing the third side of a box when a safe move exists', () => {
    const g = createGame(4);
    drawAll(g, [['h', 0, 0], ['h', 1, 0]]); // box (0,0) now has 2 sides
    const rng = seeded(11);
    for (let i = 0; i < 25; i++) expect(createsThirdSide(g, safeMove(g, rng))).toBe(false);
  });

  it('counts how many boxes a sacrifice concedes', () => {
    const g = createGame(3);
    // Box (0,0) has 2 sides; drawing its 3rd side concedes exactly that box
    drawAll(g, [['h', 0, 0], ['v', 0, 0]]);
    expect(boxesConceded(g, lineId(3, 'h', 1, 0))).toBeGreaterThanOrEqual(1);
    expect(boxesConceded(g, lineId(3, 'h', 2, 1))).toBe(0);
  });

  it('beats random-capturing greedy most of the time on 4x4', () => {
    const rng = seeded(2024);
    let wins = 0;
    const games = 40;
    for (let i = 0; i < games; i++) {
      const safeIs = (i % 2) + 1; // alternate who moves first
      const [a, b] = playMatch(4, (p) => (p === safeIs ? safeMove : greedyMove), rng);
      if ((safeIs === 1 ? a - b : b - a) > 0) wins++;
    }
    expect(wins / games).toBeGreaterThan(0.6);
  });
});

describe('alpha-beta (hard)', () => {
  it('matches brute-force minimax values on small endgames', () => {
    const rng = seeded(99);
    for (let trial = 0; trial < 15; trial++) {
      const g = createGame(3);
      // random opening, leave 6-8 lines for an exact solve
      const keep = 6 + (trial % 3);
      while (g.movesLeft > keep) {
        const ms = legalMoves(g);
        makeMove(g, ms[Math.floor(rng() * ms.length)]);
      }
      const res = alphaBetaSearch(g, { maxNodes: 1e6, rng });
      expect(res.solved).toBe(true);
      expect(res.value).toBe(bruteForce(g));
    }
  });

  it('solves a two-chain endgame exactly', () => {
    // 3x3 dots: two 2-box chains, the top one already opened. Whether to take
    // the boxes or hand some back (double-dealing) is exactly what greedy gets
    // wrong; the search must agree with exhaustive minimax.
    const g = createGame(3);
    drawAll(g, [
      ['h', 0, 0], ['h', 0, 1], ['v', 0, 0], ['v', 0, 2], // top row chain walls
      ['h', 2, 0], ['h', 2, 1], ['v', 1, 0], ['v', 1, 2], // bottom row chain walls
      ['h', 1, 0],                                          // opens the top chain (3 sides on box 0)
    ]);
    const res = alphaBetaSearch(g, { maxNodes: 1e6, rng: seeded(5) });
    expect(res.solved).toBe(true);
    expect(res.value).toBe(bruteForce(g));
  });

  it('respects the node budget and still returns a legal move', () => {
    const g = createGame(6);
    const res = alphaBetaSearch(g, { maxNodes: 2000, rng: seeded(1) });
    expect(res.nodes).toBeLessThanOrEqual(2001);
    expect(legalMoves(g)).toContain(res.move);
    expect(res.solved).toBe(false);
  });

  it('never loses to easy greedy on 3x3 dots', () => {
    const rng = seeded(8);
    for (let i = 0; i < 10; i++) {
      const hardIs = (i % 2) + 1;
      const hard = (g, r) => alphaBetaSearch(g, { maxNodes: 50_000, rng: r }).move;
      const [a, b] = playMatch(3, (p) => (p === hardIs ? hard : greedyMove), rng);
      expect(hardIs === 1 ? a >= b : b >= a).toBe(true);
    }
  });
});
