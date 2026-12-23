/**
 * UI controller: wires the DOM to the pure game logic (game.js), the AI
 * (ai.js) and the peer-to-peer session (net.js).
 *
 * Game loop: user/AI/peer picks a line -> play(id) -> makeMove() mutates the
 * state -> render() -> either the game is over (overlay) or the next turn
 * starts (scheduleAi() if it is the computer's turn).
 */
import {
  createGame, makeMove, undoMove, isLegal, isGameOver, winner, lineId, lineCoords,
} from './game.js';
import { chooseMove } from './ai.js';
import { OnlineSession, generateRoomCode } from './net.js';

const $ = (id) => document.getElementById(id);
const el = {
  lobby: $('lobby'), game: $('game-container'), board: $('board'), boardWrapper: $('board-wrapper'),
  score: [$('score-p1'), $('score-p2')], card: [$('card-p1'), $('card-p2')], name: [$('name-p1'), $('name-p2')],
  turn: $('turn-indicator'), overlay: $('overlay'), winnerText: $('winner-text'), winnerScore: $('winner-score'),
  status: $('status-msg'), roomDisplay: $('room-code-display'), roomValue: $('room-code-value'),
  badge: $('connection-badge'), youAre: $('you-are'), disconnected: $('disconnected-banner'),
  undo: $('btn-undo'), restart: $('btn-restart'), createRoom: $('btn-create-room'), joinRoom: $('btn-join-room'),
  joinInput: $('join-code-input'), gridSize: $('grid-size'), difficulty: $('difficulty'), firstPlayer: $('first-player'),
};

const AI_DELAY_MS = 350; // so the human can follow the computer's moves

const app = {
  game: null,
  mode: 'local',        // 'local' | 'ai' | 'online'
  me: 0,                // my player number in 'ai' / 'online' modes
  difficulty: 'medium',
  history: [],          // undo records from makeMove()
  lastMove: -1,
  aiTimer: null,
  session: null,
  roomCode: '',
};

// ------------------------------------------------------------------ turns --

function isHumanTurn() {
  if (!app.game || isGameOver(app.game)) return false;
  return app.mode === 'local' || app.game.current === app.me;
}

function play(id, { fromNetwork = false } = {}) {
  const g = app.game;
  if (!isLegal(g, id)) return false;
  const rec = makeMove(g, id);
  app.history.push(rec);
  app.lastMove = id;
  if (app.mode === 'online' && !fromNetwork) {
    const { type, row, col } = lineCoords(g.n, id);
    app.session?.send({ type: 'move', lineType: type, row, col });
  }
  render();
  if (isGameOver(g)) setTimeout(showWinner, 500);
  else scheduleAi();
  return true;
}

function scheduleAi() {
  if (app.mode !== 'ai' || isGameOver(app.game) || app.game.current === app.me) return;
  clearTimeout(app.aiTimer);
  app.aiTimer = setTimeout(() => {
    const started = performance.now();
    const move = chooseMove(app.game, app.difficulty);
    const elapsed = performance.now() - started;
    app.aiTimer = null;
    console.debug(`[ai:${app.difficulty}] line ${move} in ${elapsed.toFixed(1)} ms`);
    play(move);
  }, AI_DELAY_MS);
}

function undo() {
  if (app.mode === 'online' || !app.history.length) return;
  clearTimeout(app.aiTimer);
  app.aiTimer = null;
  // vs computer: rewind past the computer's replies back to the human's last move.
  do {
    undoMove(app.game, app.history.pop());
  } while (app.mode === 'ai' && app.history.length && app.game.current !== app.me);
  app.lastMove = app.history.at(-1)?.line ?? -1;
  closeOverlay();
  render();
  scheduleAi(); // if we rewound to the very start and the computer moves first
}

// ------------------------------------------------------------------ render --

/** Pick a dot spacing that fits the viewport (responsive board). */
function computeGap(n) {
  const wrapperPadding = window.innerWidth <= 600 ? 36 : 64;
  const available = Math.min(window.innerWidth - 32, 640) - wrapperPadding;
  return Math.max(36, Math.min(72, Math.floor(available / (n - 1))));
}

function render() {
  const g = app.game;
  const { n, b } = g.topo;
  const gap = computeGap(n);
  const dotR = gap < 50 ? 6 : 8;
  const clickable = isHumanTurn();
  const frag = document.createDocumentFragment();

  el.board.style.width = `${b * gap}px`;
  el.board.style.height = `${b * gap}px`;
  el.board.style.setProperty('--dot-size', `${dotR * 2}px`);
  el.board.style.setProperty('--line-thickness', gap < 50 ? '6px' : '8px');

  for (let r = 0; r < b; r++) {
    for (let c = 0; c < b; c++) {
      const owner = g.boxes[r * b + c];
      const box = document.createElement('div');
      box.className = 'box';
      Object.assign(box.style, { left: `${c * gap + 2}px`, top: `${r * gap + 2}px`, width: `${gap - 4}px`, height: `${gap - 4}px` });
      if (owner) {
        box.classList.add('claimed', `p${owner}`);
        box.textContent = playerShortName(owner);
      }
      frag.appendChild(box);
    }
  }

  for (let id = 0; id < g.lines.length; id++) {
    const { type, row, col } = lineCoords(n, id);
    const line = document.createElement('div');
    line.className = `line line-${type}`;
    if (type === 'h') Object.assign(line.style, { left: `${col * gap + dotR}px`, top: `${row * gap}px`, width: `${gap - 2 * dotR}px` });
    else Object.assign(line.style, { left: `${col * gap}px`, top: `${row * gap + dotR}px`, height: `${gap - 2 * dotR}px` });

    const owner = g.lines[id];
    if (owner) {
      line.classList.add('placed', `p${owner}`);
      if (id === app.lastMove) line.classList.add('last');
    } else if (clickable) {
      line.dataset.line = id;
      line.tabIndex = 0;
      line.setAttribute('role', 'button');
      line.setAttribute('aria-label', `${type === 'h' ? 'Horizontal' : 'Vertical'} line, row ${row + 1}, column ${col + 1}`);
    } else {
      line.classList.add('disabled');
    }
    frag.appendChild(line);
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const dot = document.createElement('div');
      dot.className = 'dot';
      Object.assign(dot.style, { left: `${c * gap}px`, top: `${r * gap}px` });
      frag.appendChild(dot);
    }
  }

  el.board.replaceChildren(frag);
  updateHud();
}

function playerShortName(p) {
  if (app.mode === 'ai') return p === app.me ? 'You' : 'AI';
  return `P${p}`;
}

function playerName(p) {
  if (app.mode === 'ai') return p === app.me ? 'You' : `Computer (${app.difficulty})`;
  if (app.mode === 'online') return p === app.me ? 'You' : 'Opponent';
  return `Player ${p}`;
}

function updateHud() {
  const g = app.game;
  for (const p of [1, 2]) {
    el.score[p - 1].textContent = g.scores[p - 1];
    el.card[p - 1].classList.toggle('active', g.current === p);
    el.name[p - 1].textContent = playerName(p);
  }
  el.turn.className = `turn-indicator p${g.current}-turn`;
  if (app.mode === 'local') el.turn.textContent = `🎯 Player ${g.current}'s Turn`;
  else if (g.current === app.me) el.turn.textContent = '🎯 Your Turn!';
  else el.turn.textContent = app.mode === 'ai' ? '🤖 Computer is thinking...' : "⏳ Opponent's Turn...";
  el.undo.disabled = app.mode === 'online' || app.history.length === 0;
}

function showWinner() {
  const g = app.game;
  const w = winner(g);
  let text;
  if (w === 0) text = "🤝 It's a Draw!";
  else if (app.mode === 'local') text = `🏆 Player ${w} Wins!`;
  else text = w === app.me ? '🏆 You Win!' : app.mode === 'ai' ? '🤖 Computer Wins!' : '😔 You Lose!';
  el.winnerText.className = `winner-text ${w === 0 ? 'draw' : `p${w}-win`}`;
  el.winnerText.textContent = text;
  el.winnerScore.textContent = `Final Score: ${g.scores[0]} – ${g.scores[1]}`;
  $('btn-play-again').hidden = app.mode === 'online';
  el.overlay.classList.add('show');
  spawnConfetti();
}

function closeOverlay() { el.overlay.classList.remove('show'); }

function spawnConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#f472b6', '#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#fb923c'];
  for (let i = 0; i < 80; i++) {
    const c = document.createElement('div');
    c.className = 'confetti-piece';
    const size = `${Math.random() * 8 + 6}px`;
    Object.assign(c.style, {
      left: `${Math.random() * 100}vw`, background: colors[i % colors.length],
      animationDuration: `${Math.random() * 2 + 2}s`, animationDelay: `${Math.random() * 1.5}s`,
      width: size, height: size, borderRadius: Math.random() > 0.5 ? '50%' : '2px',
    });
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 5000);
  }
}

// ------------------------------------------------------------ game modes --

function startGame(mode, n, { me = 0 } = {}) {
  clearTimeout(app.aiTimer);
  Object.assign(app, { mode, me, game: createGame(n), history: [], lastMove: -1 });
  el.lobby.style.display = 'none';
  el.game.classList.add('show');
  el.badge.textContent = { local: 'Local', ai: 'vs Computer', online: 'Online' }[mode];
  el.badge.className = `connection-badge ${mode === 'online' ? 'online' : 'local'}`;
  el.youAre.hidden = mode !== 'online';
  if (mode === 'online') {
    el.youAre.textContent = me === 1 ? '🩷 You are Player 1' : '💙 You are Player 2';
    el.youAre.className = `you-are you-p${me}`;
  }
  el.undo.hidden = mode === 'online';
  el.restart.hidden = mode === 'online';
  closeOverlay();
  render();
  scheduleAi();
}

const selectedSize = () => parseInt(el.gridSize.value, 10);

function startAiGame() {
  app.difficulty = el.difficulty.value;
  startGame('ai', selectedSize(), { me: parseInt(el.firstPlayer.value, 10) });
}

function restart() {
  if (app.mode === 'online') return;
  startGame(app.mode, app.game.n, { me: app.me });
}

function leaveGame() {
  clearTimeout(app.aiTimer);
  app.session?.close();
  app.session = null;
  el.game.classList.remove('show');
  el.lobby.style.display = '';
  el.disconnected.classList.remove('show');
  closeOverlay();
  clearStatus();
  el.roomDisplay.classList.remove('show');
  setLobbyBusy(false);
}

// ---------------------------------------------------------------- online --

function setStatus(msg, type) { el.status.textContent = msg; el.status.className = `status-msg show ${type}`; }
function clearStatus() { el.status.className = 'status-msg'; }
function setLobbyBusy(busy) { el.createRoom.disabled = busy; el.joinRoom.disabled = busy; }

function onlineCallbacks() {
  return {
    onMessage(msg) {
      if (msg.type === 'config') startGame('online', msg.gridSize, { me: 2 });
      else if (msg.type === 'move' && app.mode === 'online' && app.game.current !== app.me) {
        try { play(lineId(app.game.n, msg.lineType, msg.row, msg.col), { fromNetwork: true }); } catch { /* ignore bad coords */ }
      }
    },
    onClose() { el.disconnected.classList.add('show'); },
    onError(text) { setStatus(`❌ ${text}`, 'error'); setLobbyBusy(false); },
  };
}

function createRoom() {
  const n = selectedSize();
  app.roomCode = generateRoomCode();
  setLobbyBusy(true);
  setStatus('⏳ Setting up room...', 'waiting');
  try {
    app.session = new OnlineSession({
      ...onlineCallbacks(),
      onOpen(code) {
        el.roomValue.textContent = code;
        el.roomDisplay.classList.add('show');
        setStatus('✅ Room created! Waiting for opponent...', 'waiting');
      },
      onReady() { startGame('online', n, { me: 1 }); },
    });
    app.session.host(app.roomCode, n);
  } catch (e) {
    setStatus(`❌ ${e.message}`, 'error');
    setLobbyBusy(false);
  }
}

function joinRoom() {
  const code = el.joinInput.value.trim().toUpperCase();
  if (code.length < 3) { setStatus('❌ Enter a valid room code', 'error'); return; }
  app.roomCode = code;
  setLobbyBusy(true);
  setStatus('⏳ Connecting...', 'waiting');
  try {
    app.session = new OnlineSession({ ...onlineCallbacks(), onOpen() { setStatus('✅ Connected!', 'connected'); } });
    app.session.join(code);
  } catch (e) {
    setStatus(`❌ ${e.message}`, 'error');
    setLobbyBusy(false);
  }
}

function copyRoomCode() {
  navigator.clipboard?.writeText(app.roomCode).then(() => {
    const btn = $('copy-btn');
    btn.textContent = '✅ Copied!';
    setTimeout(() => { btn.textContent = '📋 Copy Code'; }, 2000);
  });
}

// ---------------------------------------------------------------- events --

// One delegated listener for every line on the board (mouse, touch, keyboard).
el.board.addEventListener('click', (e) => {
  const target = e.target.closest('[data-line]');
  if (target && isHumanTurn()) play(Number(target.dataset.line));
});
el.board.addEventListener('keydown', (e) => {
  const target = e.target.closest('[data-line]');
  if (target && (e.key === 'Enter' || e.key === ' ') && isHumanTurn()) {
    e.preventDefault();
    play(Number(target.dataset.line));
  }
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => app.game && el.game.classList.contains('show') && render(), 100);
});

$('btn-ai').addEventListener('click', startAiGame);
$('btn-local').addEventListener('click', () => startGame('local', selectedSize()));
el.createRoom.addEventListener('click', createRoom);
el.joinRoom.addEventListener('click', joinRoom);
el.joinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
$('copy-btn').addEventListener('click', copyRoomCode);
$('btn-leave').addEventListener('click', leaveGame);
el.undo.addEventListener('click', undo);
el.restart.addEventListener('click', restart);
$('btn-play-again').addEventListener('click', restart);
$('btn-back').addEventListener('click', leaveGame);

// Handy for debugging and for the screenshot script.
window.__dotsAndBoxes = { app, play, startGame };
