/**
 * AI opponents for Dots & Boxes.
 *
 *   easy   - greedy: take a box if one is available, otherwise play randomly.
 *   medium - safe greedy: take boxes, otherwise never draw the 3rd side of a
 *            box if it can avoid it; when forced, give away the fewest boxes.
 *   hard   - negamax search with alpha-beta pruning, iterative deepening,
 *            move ordering and a transposition table, under a node budget.
 *
 * All agents read the state and return a line id; they never leave the state
 * modified (the search undoes every move it tries).
 */
import {
  legalMoves, makeMove, undoMove, boxesCompletedBy, createsThirdSide, isGameOver,
} from './game.js';

export const DIFFICULTIES = ['easy', 'medium', 'hard'];

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

/** Moves that complete the most boxes right now (empty if none complete any). */
function bestCaptures(s, moves) {
  let best = 0;
  let out = [];
  for (const m of moves) {
    const k = boxesCompletedBy(s, m);
    if (k > best) { best = k; out = [m]; } else if (k === best && k > 0) out.push(m);
  }
  return out;
}

export function greedyMove(s, rng = Math.random) {
  const moves = legalMoves(s);
  const caps = bestCaptures(s, moves);
  return pick(caps.length ? caps : moves, rng);
}

/**
 * Number of boxes the opponent can collect after we play `m`, assuming they
 * keep taking every box that is available (greedy run-out of the chain).
 */
export function boxesConceded(s, m) {
  const recs = [makeMove(s, m)];
  let conceded = 0;
  for (;;) {
    const caps = bestCaptures(s, legalMoves(s));
    if (!caps.length) break;
    const rec = makeMove(s, caps[0]);
    conceded += rec.completed.length;
    recs.push(rec);
  }
  for (let i = recs.length - 1; i >= 0; i--) undoMove(s, recs[i]);
  return conceded;
}

export function safeMove(s, rng = Math.random) {
  const moves = legalMoves(s);
  const caps = bestCaptures(s, moves);
  if (caps.length) return pick(caps, rng);
  const safe = moves.filter((m) => !createsThirdSide(s, m));
  if (safe.length) return pick(safe, rng);
  // Every move hands over a chain: give away the shortest one.
  let min = Infinity;
  let out = [];
  for (const m of moves) {
    const c = boxesConceded(s, m);
    if (c < min) { min = c; out = [m]; } else if (c === min) out.push(m);
  }
  return pick(out, rng);
}

// ---------------------------------------------------------------- minimax --

const EXACT = 0;
const LOWER = 1;
const UPPER = 2;

class BudgetExceeded extends Error {}

/**
 * Transposition-table key. Only *which* lines are drawn matters: the value is
 * stored relative to the side to move and counts only boxes still to be won,
 * so positions reached by different move orders share an entry.
 */
function keyOf(s) {
  let key = '';
  let chunk = 0;
  let bits = 0;
  for (let i = 0; i < s.lines.length; i++) {
    chunk = chunk * 2 + (s.lines[i] ? 1 : 0);
    if (++bits === 30) { key += chunk.toString(36) + '.'; chunk = 0; bits = 0; }
  }
  return key + chunk.toString(36);
}

/** Captures first, then safe moves, then sacrifices; TT move (if any) at the very front. */
function orderMoves(s, ttMove, rng) {
  const caps = [];
  const safe = [];
  const sacrifices = [];
  for (const m of legalMoves(s)) {
    if (boxesCompletedBy(s, m)) caps.push(m);
    else if (!createsThirdSide(s, m)) safe.push(m);
    else sacrifices.push(m);
  }
  if (rng) shuffle(safe, rng);
  const ordered = caps.concat(safe, sacrifices);
  if (ttMove !== undefined) {
    const i = ordered.indexOf(ttMove);
    if (i > 0) { ordered.splice(i, 1); ordered.unshift(ttMove); }
  }
  return ordered;
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/** Static evaluation at the search horizon: the mover can grab every 3-sided box. */
function evaluate(s) {
  let v = 0;
  for (let i = 0; i < s.sides.length; i++) if (s.sides[i] === 3) v++;
  return v;
}

/**
 * Negamax: returns (boxes the side to move will still win) minus (boxes the
 * opponent will still win) under best play, searched `depth` plies deep.
 * Dots & Boxes has the "move again after a capture" rule, so a capture adds
 * its boxes and recurses *without* flipping the sign, and captures don't
 * consume depth (a cheap quiescence extension that avoids horizon blunders).
 */
function negamax(s, depth, alpha, beta, ctx) {
  if (isGameOver(s)) return 0;
  if (depth <= 0) return evaluate(s);
  if (++ctx.nodes > ctx.maxNodes) throw new BudgetExceeded();

  const alphaOrig = alpha;
  const key = keyOf(s);
  const hit = ctx.tt.get(key);
  if (hit && hit.depth >= depth) {
    if (hit.flag === EXACT) return hit.value;
    if (hit.flag === LOWER) alpha = Math.max(alpha, hit.value);
    else beta = Math.min(beta, hit.value);
    if (alpha >= beta) return hit.value;
  }

  let best = -Infinity;
  let bestMove;
  for (const m of orderMoves(s, hit?.move)) {
    const rec = makeMove(s, m);
    const gained = rec.completed.length;
    let v;
    try {
      v = gained > 0
        ? gained + negamax(s, depth, alpha - gained, beta - gained, ctx)
        : -negamax(s, depth - 1, -beta, -alpha, ctx);
    } finally {
      undoMove(s, rec); // also runs when the node budget aborts the search
    }
    if (v > best) { best = v; bestMove = m; }
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }

  const flag = best <= alphaOrig ? UPPER : best >= beta ? LOWER : EXACT;
  ctx.tt.set(key, { depth, value: best, flag, move: bestMove });
  return best;
}

/**
 * Iterative deepening driver. Searches depth 1, 2, ... until the node budget
 * runs out or the whole game tree has been solved, and returns the best move
 * of the deepest *completed* iteration.
 */
export function alphaBetaSearch(s, { maxNodes = 150_000, maxDepth = Infinity, rng = Math.random } = {}) {
  const ctx = { nodes: 0, maxNodes, tt: new Map() };
  const rootMoves = orderMoves(s, undefined, rng);
  let result = { move: rootMoves[0], value: 0, depth: 0, nodes: 0, solved: false };
  const limit = Math.min(maxDepth, s.movesLeft);

  for (let depth = 1; depth <= limit; depth++) {
    try {
      let alpha = -Infinity;
      let bestMove = rootMoves[0];
      for (const m of rootMoves) {
        const rec = makeMove(s, m);
        const gained = rec.completed.length;
        let v;
        try {
          v = gained > 0
            ? gained + negamax(s, depth, alpha - gained, Infinity, ctx)
            : -negamax(s, depth - 1, -Infinity, -alpha, ctx);
        } finally {
          undoMove(s, rec);
        }
        if (v > alpha) { alpha = v; bestMove = m; }
      }
      result = { move: bestMove, value: alpha, depth, nodes: ctx.nodes, solved: depth === s.movesLeft };
      // Principal variation first on the next, deeper iteration.
      rootMoves.splice(rootMoves.indexOf(bestMove), 1);
      rootMoves.unshift(bestMove);
    } catch (e) {
      if (e instanceof BudgetExceeded) break;
      throw e;
    }
  }
  result.nodes = ctx.nodes;
  return result;
}

/** Single entry point used by the UI. */
export function chooseMove(s, difficulty = 'medium', opts = {}) {
  if (isGameOver(s)) throw new Error('game is over');
  const rng = opts.rng ?? Math.random;
  switch (difficulty) {
    case 'easy': return greedyMove(s, rng);
    case 'medium': return safeMove(s, rng);
    case 'hard': return alphaBetaSearch(s, { ...opts, rng }).move;
    default: throw new Error(`unknown difficulty ${difficulty}`);
  }
}
