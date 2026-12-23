#!/usr/bin/env node
/**
 * Captures README screenshots into docs/screenshots/ with headless Chrome.
 *   BASE_URL=http://localhost:8080 node scripts/screenshots.js
 * Uses the system Chrome (channel "chrome"); set CHROME_PATH to override.
 */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const OUT = 'docs/screenshots';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);

async function page(viewport) {
  const p = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  return p;
}

// 1. Lobby (desktop)
let p = await page({ width: 1280, height: 1100 });
await p.screenshot({ path: `${OUT}/lobby.png`, fullPage: true });

// 2. Mid-game vs the hard AI (desktop)
await p.selectOption('#difficulty', 'hard');
await p.click('#btn-ai');
for (let i = 0; i < 9; i++) {
  await p.waitForFunction(() => document.querySelector('#turn-indicator').textContent.includes('Your Turn'));
  // Prefer a move that does not hand the AI a box, like a sensible human.
  await p.evaluate(() => {
    const { app, play } = window.__dotsAndBoxes;
    const g = app.game;
    const free = [...g.lines.keys()].filter((id) => !g.lines[id]);
    const safe = free.filter((id) => g.topo.lineBoxes[id].every((b) => g.sides[b] < 2));
    const pool = safe.length ? safe : free;
    play(pool[Math.floor(Math.random() * pool.length)]);
  });
}
await p.waitForFunction(() => document.querySelector('#turn-indicator').textContent.includes('Your Turn'));
await p.waitForTimeout(1300);
await p.screenshot({ path: `${OUT}/vs-ai-hard.png`, fullPage: true });

// 3. Game over overlay: switch to local mode so the script plays both sides
//    to the end quickly (the overlay then reports "Player N Wins").
await p.evaluate(() => {
  const { app, play } = window.__dotsAndBoxes;
  clearTimeout(app.aiTimer);
  app.mode = 'local';
  const g = app.game;
  while (g.movesLeft) play([...g.lines.keys()].find((id) => !g.lines[id]));
});
await p.waitForSelector('#overlay.show');
await p.waitForTimeout(1200);
await p.screenshot({ path: `${OUT}/game-over.png` });
await p.close();

// 4. Mobile: local two-player on a 6x6 board
p = await page({ width: 390, height: 844 });
await p.selectOption('#grid-size', '6');
await p.click('#btn-local');
await p.evaluate(() => {
  const { play } = window.__dotsAndBoxes;
  [0, 5, 30, 31, 1, 6, 36, 12, 18, 42, 45].forEach((id) => play(id));
});
await p.waitForTimeout(1300);
await p.screenshot({ path: `${OUT}/mobile-local.png`, fullPage: true });

await browser.close();
console.log(`screenshots written to ${OUT}/`);
