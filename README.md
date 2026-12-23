# Dots & Boxes

**The classic pen-and-paper game in the browser. Play a minimax AI, a friend on the same device, or a friend online over WebRTC.**

![JavaScript](https://img.shields.io/badge/JavaScript-ES%20modules-f7df1e?logo=javascript&logoColor=black)
![Tests](https://img.shields.io/badge/tests-vitest%20%E2%9C%93-6e9f18?logo=vitest&logoColor=white)
![Docker](https://img.shields.io/badge/docker-nginx%20static-2496ed?logo=docker&logoColor=white)
![No build step](https://img.shields.io/badge/build-none-lightgrey)

| Lobby | vs Computer (hard) | Mobile, 6×6 local |
|---|---|---|
| ![Lobby](docs/screenshots/lobby.png) | ![vs AI](docs/screenshots/vs-ai-hard.png) | ![Mobile](docs/screenshots/mobile-local.png) |

## Features

- **Three game modes**
  - **vs Computer** with three difficulty levels (see [How the AI works](#how-the-ai-works)); you choose whether to move first.
  - **Local two-player**: hot-seat on one device, with undo and restart.
  - **Online two-player**: peer-to-peer over WebRTC (PeerJS). Create a room, share a 5-character code, play from two devices.
- **Board sizes** from 3×3 to 6×6 dots.
- **Responsive**: the dot spacing is computed from the viewport, so a 6×6 board fits on a 390 px phone. Touch targets get an enlarged invisible hit area.
- **Accessible**: lines are focusable buttons (Tab + Enter/Space), live turn announcements, and animations are disabled under `prefers-reduced-motion`.
- **Pure, tested game engine**: no DOM in `game.js` / `ai.js`; 42 vitest unit tests, including a check that alpha-beta returns the same values as brute-force minimax.
- **No build step**: native ES modules served as static files; a 74 MB nginx image.

## Tech stack

| Layer | Choice |
|---|---|
| UI | HTML, CSS (custom properties, media queries), vanilla JS ES modules |
| Game engine / AI | Plain JavaScript (`src/game.js`, `src/ai.js`) |
| Online play | [PeerJS](https://peerjs.com/) 1.5 (WebRTC data channels, from a CDN) |
| Tests / lint | Vitest 3, ESLint 9 |
| Screenshots | playwright-core driving the system Chrome |
| Serving | nginx (`nginxinc/nginx-unprivileged`) in Docker |

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["main.js<br/>UI controller<br/>(render, events, modes)"]
        Game["game.js<br/>pure rules engine<br/>makeMove / undoMove"]
        AI["ai.js<br/>greedy · safe greedy ·<br/>alpha-beta"]
        Net["net.js<br/>OnlineSession<br/>(PeerJS wrapper)"]
        UI --> Game
        UI --> AI
        AI --> Game
        UI --> Net
    end
    Net <-. "WebRTC data channel<br/>{type:'move', ...}" .-> Peer["Opponent's browser"]
    Net -. "signalling only" .-> Broker["PeerJS cloud broker"]
    Nginx["nginx container<br/>static files + /healthz"] --> Browser
```

### Game loop

```mermaid
flowchart TD
    Start([startGame: mode, size]) --> Render[render board + HUD]
    Render --> Over{movesLeft == 0?}
    Over -- yes --> Winner[show winner overlay]
    Over -- no --> Whose{whose turn?}
    Whose -- "human (local / my turn)" --> Click[click or Enter on a line]
    Whose -- "computer (vs AI)" --> Think["chooseMove(state, difficulty)<br/>after a 350 ms delay"]
    Whose -- "remote (online)" --> Wait[wait for peer 'move' message<br/>validated with parseMessage + isLegal]
    Click --> Play
    Think --> Play
    Wait --> Play
    Play["play(id): makeMove()<br/>draw line, score completed boxes"] --> Box{completed a box?}
    Box -- "yes: same player again" --> Render
    Box -- "no: turn passes" --> Render
    Play -. "online & local move" .-> Send[send move to peer]
```

### Online move sequence

```mermaid
sequenceDiagram
    participant H as Host (Player 1)
    participant B as PeerJS broker
    participant G as Guest (Player 2)
    H->>B: register peer id "dotsboxes-<code>"
    G->>B: connect to "dotsboxes-<code>"
    B-->>H: connection offer (WebRTC signalling)
    H-->>G: data channel open
    H->>G: {type:'config', gridSize}
    Note over H,G: both call startGame('online')
    H->>G: {type:'move', lineType, row, col}
    G->>G: parseMessage → isLegal → makeMove
    G->>H: {type:'move', ...} (when it's P2's turn)
```

## Getting started

### Prerequisites
- Any modern browser. For development: Node 20+ (tested on Node 24). Docker is optional.

### Run locally (no install needed)
ES modules need to be served over HTTP, not opened as `file://`:

```bash
python3 -m http.server 8080      # or: npm run dev
# open http://localhost:8080
```

### Development
```bash
npm ci            # vitest, eslint, playwright-core
npm test          # 42 unit tests
npm run lint
npm run bench     # AI head-to-head benchmark: node scripts/benchmark.js [games] [size]
```

### Run with Docker
```bash
docker compose up --build          # http://localhost:8080
# or
make docker-build && make docker-run
curl localhost:8080/healthz        # -> ok
```
The Dockerfile is multi-stage: stage 1 (`node:24-alpine`) runs lint and tests, so a failing test fails the build; stage 2 copies only `index.html`, `css/`, `src/` into an unprivileged nginx image listening on port 8080.

### Environment variables
It is a static site, so there is no runtime config. The few knobs are for tooling:

| Variable | Used by | Default | Meaning |
|---|---|---|---|
| `PORT` | `docker-compose.yml` | `8080` | Host port to publish |
| `BASE_URL` | `scripts/screenshots.js` | `http://localhost:8080` | Where the game is served |
| `CHROME_PATH` | `scripts/screenshots.js` | system Chrome | Path to a Chrome/Chromium binary |

### Screenshots
```bash
docker compose up -d && BASE_URL=http://localhost:8080 npm run screenshots
```

### CI
A GitHub Actions workflow (lint, test, Docker build + smoke test) is in `ci/github-actions-ci.yml`. It is not in `.github/workflows/` yet because the token used to push lacked the `workflow` scope. To enable it:
```bash
gh auth refresh -s workflow
mkdir -p .github/workflows && git mv ci/github-actions-ci.yml .github/workflows/ci.yml
```

## Project structure

```
dots-and-boxes/
├── index.html              # markup only: lobby, board, overlay
├── css/styles.css          # theme, layout, responsive + reduced-motion rules
├── src/
│   ├── game.js             # rules engine: topology, makeMove/undoMove, scoring
│   ├── ai.js               # easy / medium / hard agents
│   ├── net.js              # PeerJS session + message validation
│   └── main.js             # UI controller and game loop
├── tests/                  # vitest: game, ai, net
├── scripts/
│   ├── benchmark.js        # AI vs AI win rates and move timings
│   └── screenshots.js      # headless Chrome screenshots
├── docs/
│   ├── INTERVIEW_NOTES.md
│   └── screenshots/
├── Dockerfile  nginx.conf  docker-compose.yml  .dockerignore  Makefile
└── ci/github-actions-ci.yml
```

## How it works

### Board model
For an `n × n` grid of dots there are `(n-1)²` boxes and `2n(n-1)` lines (40 lines on 5×5). Each line has a flat integer id, so a move is just a number. `topology(n)` precomputes, once per size, which 4 lines bound each box and which 1–2 boxes each line touches. The state keeps a `sides[box]` counter, so "does this move complete a box?" is `sides[box] === 3` with no scanning.

`makeMove()` mutates the state and returns a small undo record (`{line, player, completed}`); `undoMove()` reverses it exactly. The UI's Undo button and the AI search both use this pair, and a test checks that undoing a full random game restores every intermediate state.

**The extra-turn rule:** if your line completes a box you score it and move again; otherwise the turn passes.

### How the AI works

| Level | Strategy | Idea |
|---|---|---|
| Easy | **Greedy** | If any line completes a box, take it; otherwise play a random line. |
| Medium | **Safe greedy** | Take boxes; otherwise never draw the *3rd* side of a box (that gifts it to the opponent). When every move is unsafe, simulate each one and pick the one that concedes the **fewest** boxes. |
| Hard | **Negamax + alpha-beta** | Game-tree search, described below. |

**Hard mode in detail**

- **Negamax formulation.** The value of a position is *(boxes the player to move will still win) − (boxes the opponent will still win)*. Because of the extra-turn rule, a capturing move adds its boxes and recurses **without** flipping sign (same player moves again); a non-capturing move returns `-value(child)`.
- **Alpha-beta pruning** skips branches that cannot change the decision.
- **Move ordering:** captures first, then safe moves, then sacrifices, plus the transposition-table move first. Good ordering is what makes alpha-beta prune well.
- **Transposition table:** the value depends only on *which* lines are drawn (not who drew them or the past score), so positions reached by different move orders share one entry, keyed by a bitmask of the drawn lines.
- **Iterative deepening under a node budget** (150k nodes by default): search depth 1, 2, 3... and keep the best move from the deepest completed iteration. Response time stays bounded on big boards, and small endgames get solved exactly.
- **Quiescence-style extension:** captures don't use up depth, so the search doesn't stop halfway through a chain of boxes (the horizon effect).
- **Leaf heuristic:** the number of boxes that currently have 3 sides (the player to move can take them).

**Measured results** (`npm run bench`, seeded, first move alternates; Node 24 on a shared 8-core Linux machine, so timings are approximate):

| Board | Pairing | Win | Draw | Loss |
|---|---|---|---|---|
| 4×4 dots, 40 games | medium vs easy | 80% | 0% | 20% |
| | hard vs easy | 100% | 0% | 0% |
| | hard vs medium | 98% | 0% | 3% |
| 5×5 dots, 20 games | medium vs easy | 85% | 10% | 5% |
| | hard vs easy | 100% | 0% | 0% |
| | hard vs medium | 95% | 0% | 5% |

Hard takes a mean of about 29 ms per move (max 195 ms) on 4×4 and about 76 ms (max 326 ms) on 5×5. Easy and medium take well under 1 ms.

## Deployment

It is a static site, so any static host works:
- **GitHub Pages / Netlify / Vercel / Cloudflare Pages**: publish the repo root (no build command).
- **Render / Railway / Fly.io**: deploy the Dockerfile; the container listens on `8080` and exposes `/healthz` for health checks.
- **EC2 / any VM**: `docker compose up -d` behind a reverse proxy with TLS. Online play needs HTTPS in production, because browsers restrict WebRTC on insecure origins (except `localhost`).

## Limitations

- Online play depends on the free PeerJS cloud broker for signalling, and on direct WebRTC connectivity. There is no TURN server, so some strict NATs or corporate networks will fail to connect.
- Online mode has no reconnection or rematch, and no authoritative server. Each peer validates incoming moves (shape plus legality), but a modified client could still refuse to send moves.
- The hard AI searches on the main thread; at the default budget this takes up to about 0.3 s per move on 5×5, and 6×6 boards are searched less deeply.
- The AI does not use Dots & Boxes theory (long-chain rule, nimstring values), so strong human players can beat it in the endgame on large boards.

## Future work

- Move the search into a **Web Worker** and switch to a time-based budget.
- Add **chain-rule / nimstring** endgame knowledge to the evaluation.
- Self-host signalling (PeerJS server or a WebSocket relay) plus a TURN server; add rematch and reconnection.
- Persist stats (wins per difficulty) in `localStorage`.
- Add end-to-end tests with Playwright in CI.

