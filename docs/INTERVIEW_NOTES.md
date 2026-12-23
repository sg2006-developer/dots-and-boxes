# Interview notes: Dots & Boxes

## 30-second pitch
"I built Dots & Boxes as a static web app with three modes: hot-seat, online peer-to-peer over WebRTC, and an AI opponent with three levels. Easy is greedy, medium avoids giving away boxes, and hard is a negamax search with alpha-beta pruning, a transposition table and iterative deepening under a node budget. The rules engine is pure JavaScript with no DOM, so I unit-test it with Vitest, including a test that alpha-beta returns the same values as brute-force minimax. In a seeded benchmark the hard AI wins 100% of games against greedy and 95–98% against safe greedy, at under 100 ms per move on average. It ships as a 74 MB nginx Docker image whose build runs the tests first."

## Architecture walkthrough
1. **`game.js`, the rules engine.** For n×n dots there are 2n(n-1) lines and (n-1)² boxes. Each line has an integer id. `topology(n)` precomputes the line↔box adjacency once per size. The state is typed arrays (`lines`, `boxes`, `sides`) plus scores and the current player. `makeMove` mutates the state and returns an undo record; `undoMove` reverses it.
2. **`ai.js`.** `chooseMove(state, difficulty)` dispatches to `greedyMove`, `safeMove` or `alphaBetaSearch`. The search never leaves the state modified, even when the node budget aborts it mid-search (`try/finally` around every recursive call).
3. **`net.js`.** `OnlineSession` wraps PeerJS. The host registers the peer id `dotsboxes-<code>`, the guest connects, and the host sends `{type:'config'}`. After that, each side sends `{type:'move'}`. Incoming data is treated as untrusted: `parseMessage` whitelists the shape, and the UI checks that it is the opponent's turn and the move `isLegal` before applying it.
4. **`main.js`.** The UI controller and game loop: render, then human/AI/peer move, then `play(id)`, then render again. One delegated click/keydown listener sits on the board. The board is rebuilt with a `DocumentFragment` each move (at most 60 lines, so this is cheap).
5. **Deployment.** Multi-stage Dockerfile: stage 1 runs `npm ci`, lint and tests; stage 2 is `nginx-unprivileged` serving only the static files, with a `/healthz` endpoint and security headers.

## Key design decisions and trade-offs
- **No framework, no bundler.** The app is small, and native ES modules work in every modern browser, so it deploys anywhere as static files. The cost is no TypeScript and no minification.
- **Mutable state + undo records rather than immutable copies.** The search visits about 150k nodes per move; copying the board at every node would allocate millions of objects. Make/unmake is the standard approach in chess engines. The same undo records power the UI's Undo button.
- **Negamax rather than max/min alternation.** With the extra-turn rule, the player doesn't simply alternate with depth. In negamax a capture keeps the sign (`gained + value(child)`) and a normal move flips it (`-value(child)`). This also makes values independent of who drew which line and of past scores, which is what makes the transposition table valid.
- **Node budget rather than fixed depth.** A fixed depth is too slow on 6×6 and too shallow in endgames. Iterative deepening with a budget gives bounded latency and solves endgames exactly. A node count is deterministic, which keeps the tests reproducible; a wall-clock limit would not be.
- **Captures don't consume depth.** This is a form of quiescence search: it stops the search from evaluating a position in the middle of a chain of boxes.
- **P2P instead of a game server.** There are no servers to run, so hosting is free. The cost is no authoritative state, no reconnection, and reliance on the public PeerJS broker. Without TURN, some NATs block connections.

## Likely questions
**Q: What is the time complexity of the search?**
Minimax is O(b^d), where b is the branching factor (number of free lines, up to 60) and d is the depth. With perfect move ordering, alpha-beta reduces this to about O(b^(d/2)). The transposition table further merges transpositions (the same set of lines reached in different orders), which are very common in this game.

**Q: How do you know your alpha-beta is correct?**
A test plays random openings on 3×3 boards, leaves 6–8 lines, and checks that `alphaBetaSearch(...).value` equals a brute-force minimax with no pruning and no table, across 15 positions. Another test checks the state is unchanged after the search, including when the budget aborts it.

**Q: Why isn't greedy good enough?**
Greedy always takes the boxes on offer. Real Dots & Boxes strategy is about chains: sometimes you decline the last two boxes of a chain (a "double-cross") so that your opponent has to open the next long chain. Search finds these sacrifices naturally; greedy can't see them. Safe greedy also avoids drawing third sides, which alone wins 80–85% against greedy in the benchmark.

**Q: How does the transposition table key work?**
The key is a bitmask of drawn lines, packed into base-36 chunks of 30 bits each. Each entry stores depth, value, a bound flag (exact / lower / upper) and the best move. A hit is used only if it was searched at least as deep, and the stored best move is tried first.

**Q: How do you keep the UI responsive while the AI thinks?**
The AI runs after a 350 ms `setTimeout`, so the human sees their own move rendered first, and the node budget caps thinking time (measured max of about 0.3 s on 5×5). The next step would be moving it into a Web Worker.

**Q: How do you stop a cheating peer?**
Messages are schema-validated and legality-checked, and moves are only accepted on the opponent's turn. A modified client could still stall the game. Fixing that properly needs an authoritative server.

**Q: How does the board handle mobile?**
The dot spacing is `clamp(36, (min(viewport, 640) − padding) / (n−1), 72)` px, recomputed on resize. Lines get a transparent `::after` hit area for touch, and hover scaling is disabled on `hover: none` devices.

## Metrics (measured)
- 42 unit tests passing (`npm test`, about 0.6 s).
- AI benchmark (`npm run bench`, seeded, first move alternates):
  - 4×4 dots, 40 games: hard beats easy 100% and medium 98%; medium beats easy 80%.
  - 5×5 dots, 20 games: hard beats easy 100% and medium 95%; medium beats easy 85% (10% draws).
- Hard AI time per move: mean about 29 ms on 4×4 and about 76 ms on 5×5 (max about 0.33 s), on a shared machine.
- Docker image: 73.8 MB.

## What I'd improve next
- Run the search in a Web Worker with a time budget.
- Add chain-counting / nimstring theory to the evaluation for stronger endgames on 6×6.
- Self-hosted signalling plus TURN, rematch and reconnection.
- Add Playwright end-to-end tests in CI (the screenshot script already drives the real UI).
