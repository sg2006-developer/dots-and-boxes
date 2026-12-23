/**
 * Pure Dots & Boxes game logic. No DOM access, so it runs in the browser,
 * in Node (vitest) and inside the AI search.
 *
 * Board model for a grid of `n x n` dots:
 *   - (n-1) x (n-1) boxes
 *   - n * (n-1) horizontal lines + (n-1) * n vertical lines
 *
 * Every line has a flat integer id so a move is a single number:
 *   horizontal (row r in 0..n-1, col c in 0..n-2) -> r * (n-1) + c
 *   vertical   (row r in 0..n-2, col c in 0..n-1) -> H + r * n + c,  H = n * (n-1)
 *
 * State is mutated in place by makeMove() and restored by undoMove(). That
 * keeps the minimax search allocation-free and gives the UI undo for free.
 */

export const MIN_SIZE = 3;
export const MAX_SIZE = 7;

const topologyCache = new Map();

/** Precomputed adjacency for a board size (shared by all states of that size). */
export function topology(n) {
  if (!Number.isInteger(n) || n < MIN_SIZE || n > MAX_SIZE) {
    throw new RangeError(`grid size must be an integer in [${MIN_SIZE}, ${MAX_SIZE}], got ${n}`);
  }
  if (topologyCache.has(n)) return topologyCache.get(n);

  const b = n - 1;
  const H = n * b;
  const lineCount = 2 * n * b;
  const boxCount = b * b;
  const boxLines = [];                                   // box id -> its 4 line ids
  const lineBoxes = Array.from({ length: lineCount }, () => []); // line id -> 1 or 2 box ids

  for (let r = 0; r < b; r++) {
    for (let c = 0; c < b; c++) {
      const box = r * b + c;
      const sides = [r * b + c, (r + 1) * b + c, H + r * n + c, H + r * n + c + 1];
      boxLines.push(sides);
      for (const l of sides) lineBoxes[l].push(box);
    }
  }

  const topo = { n, b, H, lineCount, boxCount, boxLines, lineBoxes };
  topologyCache.set(n, topo);
  return topo;
}

/** Convert UI coordinates {type: 'h'|'v', row, col} to a line id. */
export function lineId(n, type, row, col) {
  const b = n - 1;
  if (type === 'h') {
    if (row < 0 || row >= n || col < 0 || col >= b) throw new RangeError('h line out of range');
    return row * b + col;
  }
  if (type === 'v') {
    if (row < 0 || row >= b || col < 0 || col >= n) throw new RangeError('v line out of range');
    return n * b + row * n + col;
  }
  throw new TypeError(`unknown line type ${type}`);
}

/** Inverse of lineId(). */
export function lineCoords(n, id) {
  const b = n - 1;
  const H = n * b;
  if (id < H) return { type: 'h', row: Math.floor(id / b), col: id % b };
  const k = id - H;
  return { type: 'v', row: Math.floor(k / n), col: k % n };
}

export function createGame(n = 5) {
  const topo = topology(n);
  return {
    n,
    topo,
    lines: new Int8Array(topo.lineCount),   // 0 = empty, otherwise player (1|2) who drew it
    boxes: new Int8Array(topo.boxCount),    // 0 = open,  otherwise owner (1|2)
    sides: new Int8Array(topo.boxCount),    // number of drawn sides per box (0..4)
    scores: [0, 0],
    current: 1,
    movesLeft: topo.lineCount,
  };
}

export function cloneGame(s) {
  return {
    ...s,
    lines: s.lines.slice(),
    boxes: s.boxes.slice(),
    sides: s.sides.slice(),
    scores: [...s.scores],
  };
}

export const isLegal = (s, id) => Number.isInteger(id) && id >= 0 && id < s.lines.length && s.lines[id] === 0;
export const isGameOver = (s) => s.movesLeft === 0;

export function legalMoves(s) {
  const out = [];
  for (let i = 0; i < s.lines.length; i++) if (s.lines[i] === 0) out.push(i);
  return out;
}

/** How many boxes a move would complete right now (0, 1 or 2) without playing it. */
export function boxesCompletedBy(s, id) {
  let k = 0;
  for (const box of s.topo.lineBoxes[id]) if (s.sides[box] === 3) k++;
  return k;
}

/** Does this move give the opponent a box (draw the 3rd side of some box)? */
export function createsThirdSide(s, id) {
  for (const box of s.topo.lineBoxes[id]) if (s.sides[box] === 2) return true;
  return false;
}

/**
 * Play line `id` for the current player. Completing a box scores it and the
 * same player moves again; otherwise the turn passes.
 * Returns an undo record: { line, player, completed: boxIds[] }.
 */
export function makeMove(s, id) {
  if (!isLegal(s, id)) throw new Error(`illegal move ${id}`);
  const player = s.current;
  const completed = [];
  s.lines[id] = player;
  s.movesLeft--;
  for (const box of s.topo.lineBoxes[id]) {
    if (++s.sides[box] === 4) {
      s.boxes[box] = player;
      completed.push(box);
    }
  }
  s.scores[player - 1] += completed.length;
  if (completed.length === 0) s.current = 3 - player;
  return { line: id, player, completed };
}

/** Exact inverse of makeMove(). Records must be undone in LIFO order. */
export function undoMove(s, rec) {
  s.lines[rec.line] = 0;
  s.movesLeft++;
  for (const box of s.topo.lineBoxes[rec.line]) {
    s.sides[box]--;
    s.boxes[box] = 0;
  }
  s.scores[rec.player - 1] -= rec.completed.length;
  s.current = rec.player;
}

/** 1, 2, 0 for a draw, or null while the game is still running. */
export function winner(s) {
  if (!isGameOver(s)) return null;
  const [a, b] = s.scores;
  return a > b ? 1 : b > a ? 2 : 0;
}
