/**
 * Peer-to-peer online play over WebRTC using PeerJS (loaded from a CDN as
 * the global `Peer`). The free PeerJS cloud broker is only used to exchange
 * connection offers; moves then flow directly between the two browsers.
 *
 * Messages:
 *   { type: 'config', gridSize }      host -> guest when the guest connects
 *   { type: 'move', lineType, row, col }
 */

const PEER_PREFIX = 'dotsboxes-';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I look-alikes

export function generateRoomCode(rng = Math.random, length = 5) {
  let code = '';
  for (let i = 0; i < length; i++) code += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  return code;
}

/** Light validation of untrusted messages coming from the other peer. */
export function parseMessage(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.type === 'config' && Number.isInteger(data.gridSize)) return { type: 'config', gridSize: data.gridSize };
  if (data.type === 'move' && (data.lineType === 'h' || data.lineType === 'v')
      && Number.isInteger(data.row) && Number.isInteger(data.col)) {
    return { type: 'move', lineType: data.lineType, row: data.row, col: data.col };
  }
  return null;
}

function requirePeer() {
  if (typeof window === 'undefined' || typeof window.Peer !== 'function') {
    throw new Error('PeerJS failed to load (offline?). Local and vs-computer modes still work.');
  }
  return window.Peer;
}

/**
 * Wraps one PeerJS session. Callbacks:
 *   onOpen(roomCode)  room is registered (host) / connected (guest)
 *   onReady()         data channel is open both ways
 *   onMessage(msg)    validated message from the opponent
 *   onClose()         opponent left
 *   onError(text)
 */
export class OnlineSession {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peer = null;
    this.conn = null;
  }

  host(roomCode, gridSize) {
    const Peer = requirePeer();
    this.peer = new Peer(PEER_PREFIX + roomCode.toLowerCase());
    this.peer.on('open', () => this.cb.onOpen?.(roomCode));
    this.peer.on('connection', (conn) => {
      if (this.conn) { conn.close(); return; } // room already full
      this.conn = conn;
      this.#wire();
      conn.on('open', () => {
        conn.send({ type: 'config', gridSize });
        this.cb.onReady?.();
      });
    });
    this.peer.on('error', (err) => this.cb.onError?.(
      err.type === 'unavailable-id' ? 'Room code taken, try again' : `Connection error: ${err.type}`,
    ));
  }

  join(roomCode) {
    const Peer = requirePeer();
    this.peer = new Peer();
    this.peer.on('open', () => {
      this.conn = this.peer.connect(PEER_PREFIX + roomCode.toLowerCase(), { reliable: true });
      this.#wire();
      this.conn.on('open', () => this.cb.onOpen?.(roomCode));
    });
    this.peer.on('error', (err) => this.cb.onError?.(
      err.type === 'peer-unavailable' ? 'Room not found. Check the code.' : `Connection error: ${err.type}`,
    ));
  }

  #wire() {
    this.conn.on('data', (data) => {
      const msg = parseMessage(data);
      if (msg) this.cb.onMessage?.(msg);
    });
    this.conn.on('close', () => this.cb.onClose?.());
    this.conn.on('error', (err) => this.cb.onError?.(`Could not connect: ${err}`));
  }

  send(msg) { this.conn?.open && this.conn.send(msg); }

  close() {
    this.conn?.close();
    this.peer?.destroy();
    this.conn = null;
    this.peer = null;
  }
}
