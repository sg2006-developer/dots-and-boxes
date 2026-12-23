#!/usr/bin/env node
/**
 * Head-to-head benchmark of the AI levels. Prints win/draw/loss rates and the
 * mean/max time per move. Deterministic: uses a seeded PRNG.
 *
 *   node scripts/benchmark.js [games=40] [size=4]
 */
import { createGame, makeMove, isGameOver } from '../src/game.js';
import { chooseMove } from '../src/ai.js';
import { seeded } from '../tests/helpers.js';

const games = Number(process.argv[2] ?? 40);
const size = Number(process.argv[3] ?? 4);
const rng = seeded(12345);
const timing = {};

function playOne(p1, p2) {
  const g = createGame(size);
  while (!isGameOver(g)) {
    const level = g.current === 1 ? p1 : p2;
    const t0 = performance.now();
    const m = chooseMove(g, level, { rng });
    const dt = performance.now() - t0;
    (timing[level] ??= []).push(dt);
    makeMove(g, m);
  }
  return g.scores;
}

function match(a, b) {
  let w = 0, d = 0, l = 0;
  for (let i = 0; i < games; i++) {
    const aFirst = i % 2 === 0; // alternate who moves first
    const [s1, s2] = aFirst ? playOne(a, b) : playOne(b, a);
    const diff = aFirst ? s1 - s2 : s2 - s1;
    if (diff > 0) w++; else if (diff < 0) l++; else d++;
  }
  const pct = (x) => `${((100 * x) / games).toFixed(0)}%`.padStart(4);
  console.log(`${a.padEnd(6)} vs ${b.padEnd(6)}  win ${pct(w)}  draw ${pct(d)}  loss ${pct(l)}`);
}

console.log(`Board ${size}x${size} dots, ${games} games per pairing (first move alternates)\n`);
match('medium', 'easy');
match('hard', 'easy');
match('hard', 'medium');
console.log('\nTime per move (ms):');
for (const [level, ts] of Object.entries(timing)) {
  const mean = ts.reduce((s, x) => s + x, 0) / ts.length;
  console.log(`  ${level.padEnd(6)} mean ${mean.toFixed(2).padStart(7)}  max ${Math.max(...ts).toFixed(1).padStart(7)}`);
}
