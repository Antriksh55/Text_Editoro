/**
 * Phase 7: Load & Chaos Tests
 * All multi-client tests assert texts.forEach(t => expect(t).toBe(first))
 * — proving identical convergence, not just "something was applied".
 */

jest.mock('../db/documents', () => ({
  getDocument: jest.fn().mockResolvedValue(null),
  createDocument: jest.fn().mockResolvedValue({ id: 'test', title: 'Test', content_snapshot: null }),
  saveSnapshot: jest.fn().mockResolvedValue(undefined),
  saveVersionedSnapshot: jest.fn().mockResolvedValue(undefined),
  getUserDocumentRole: jest.fn().mockResolvedValue('owner'),
}));
jest.mock('../db/pool', () => ({ pool: {} }));

const Y = require('yjs');
const syncProtocol = require('y-protocols/sync');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const { docManager, MSG_SYNC } = require('../yjs/DocManager');

class LoadClient {
  constructor(id) {
    this.id = id;
    this.ydoc = new Y.Doc();
    this.inbox = [];
  }
  get conn() {
    return { id: this.id, userId: null, send: (d) => this.inbox.push(d) };
  }
  drain() {
    for (const msg of this.inbox) {
      try {
        const dec = decoding.createDecoder(msg);
        const t = decoding.readVarUint(dec);
        if (t === MSG_SYNC) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_SYNC);
          syncProtocol.readSyncMessage(dec, enc, this.ydoc, null);
        }
      } catch { /* ignore */ }
    }
    this.inbox = [];
  }
  insert(pos, text) {
    let upd = new Uint8Array();
    this.ydoc.once('update', (u) => { upd = u; });
    this.ydoc.getText('content').insert(pos, text);
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    encoding.writeVarUint(enc, 2);
    encoding.writeVarUint8Array(enc, upd);
    return encoding.toUint8Array(enc);
  }
  text() { return this.ydoc.getText('content').toString(); }
}

function drainAll(clients, rounds = 5) {
  for (let r = 0; r < rounds; r++) clients.forEach(c => c.drain());
}

describe('Phase 7: Chaos & load tests', () => {

  test('10 concurrent clients — all converge to IDENTICAL state', async () => {
    const docId = 'load-10-' + Date.now();
    const clients = [];
    for (let i = 0; i < 10; i++) {
      const c = new LoadClient(`lc-${i}-${Date.now()}-${Math.random()}`);
      await docManager.addClient(docId, c.conn);
      c.drain();
      clients.push(c);
    }

    const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];
    for (let i = 0; i < 40; i++) {
      const ci = Math.floor(Math.random() * 10);
      const w  = words[Math.floor(Math.random() * words.length)];
      const l  = clients[ci].text().length;
      const p  = Math.floor(Math.random() * (l + 1));
      const msg = clients[ci].insert(p, w + ' ');
      docManager.handleMessage(docId, clients[ci].id, msg);
    }

    drainAll(clients);

    const texts = clients.map(c => c.text());
    console.log(`[chaos] 10-client doc length: ${texts[0].length}`);

    // All 10 clients must have IDENTICAL content
    const first = texts[0];
    expect(first.length).toBeGreaterThan(0);
    texts.forEach(t => expect(t).toBe(first));

    for (const c of clients) await docManager.removeClient(docId, c.id);
  }, 15_000);

  test('duplicate message delivery is idempotent — no double-apply', async () => {
    const docId = 'dup-test-' + Date.now();
    const c1 = new LoadClient('dup-c1-' + Date.now());
    const c2 = new LoadClient('dup-c2-' + Date.now());
    await docManager.addClient(docId, c1.conn);
    await docManager.addClient(docId, c2.conn);
    c1.drain(); c2.drain();

    const msg = c1.insert(0, 'hello ');
    // Deliver the exact same update twice
    docManager.handleMessage(docId, c1.id, msg);
    docManager.handleMessage(docId, c1.id, msg);

    drainAll([c1, c2]);

    // Both clients must agree and must NOT have "hello hello"
    const t1 = c1.text().trim();
    const t2 = c2.text().trim();
    expect(t1).toBe('hello');
    expect(t2).toBe('hello');
    // Identical
    expect(t1).toBe(t2);

    await docManager.removeClient(docId, c1.id);
    await docManager.removeClient(docId, c2.id);
  });

  test('random message reordering — all clients converge to IDENTICAL state', async () => {
    const docId = 'reorder-' + Date.now();
    const clients = [];
    for (let i = 0; i < 4; i++) {
      const c = new LoadClient(`rc-${i}-${Date.now()}-${Math.random()}`);
      await docManager.addClient(docId, c.conn);
      c.drain();
      clients.push(c);
    }

    const messages = [];
    for (let i = 0; i < 12; i++) {
      const ci = Math.floor(Math.random() * 4);
      const l  = clients[ci].text().length;
      const p  = Math.floor(Math.random() * (l + 1));
      messages.push({ id: clients[ci].id, msg: clients[ci].insert(p, `w${i} `) });
    }
    // Shuffle
    for (let i = messages.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [messages[i], messages[j]] = [messages[j], messages[i]];
    }
    for (const { id, msg } of messages) {
      docManager.handleMessage(docId, id, msg);
    }

    drainAll(clients);

    const texts = clients.map(c => c.text());
    console.log(`[chaos] reorder test doc length: ${texts[0].length}`);

    // All 4 clients must have IDENTICAL content
    const first = texts[0];
    expect(first.length).toBeGreaterThan(0);
    texts.forEach(t => expect(t).toBe(first));

    for (const c of clients) await docManager.removeClient(docId, c.id);
  });
});
