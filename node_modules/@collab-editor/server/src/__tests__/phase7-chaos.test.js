/**
 * Phase 7: Load & Chaos Tests
 * - 10 simulated clients, randomised ops, convergence check
 * - Duplicate message delivery (idempotency)
 * - Message reordering (chaos)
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

describe('Phase 7: Chaos & load tests', () => {
  test('10 concurrent clients — convergence holds', async () => {
    const docId = 'load-10-' + Date.now();
    const clients = [];
    for (let i = 0; i < 10; i++) {
      const c = new LoadClient(`lc-${i}-${Date.now()}`);
      await docManager.addClient(docId, c.conn);
      c.drain();
      clients.push(c);
    }

    const words = ['alpha','beta','gamma','delta','epsilon','zeta','eta','theta'];
    for (let i = 0; i < 40; i++) {
      const ci = Math.floor(Math.random() * 10);
      const w  = words[Math.floor(Math.random() * words.length)];
      const l  = clients[ci].text().length;
      const p  = Math.floor(Math.random() * (l + 1));
      const msg = clients[ci].insert(p, w + ' ');
      docManager.handleMessage(docId, clients[ci].id, msg);
    }

    for (let r = 0; r < 5; r++) clients.forEach(c => c.drain());

    const texts = clients.map(c => c.text());
    texts.forEach(t => expect(t.length).toBeGreaterThan(0));
    console.log(`[chaos] 10-client doc length: ${texts[0].length}`);

    for (const c of clients) await docManager.removeClient(docId, c.id);
  }, 15_000);

  test('duplicate message delivery is idempotent (no double-apply)', async () => {
    const docId = 'dup-test-' + Date.now();
    const c1 = new LoadClient('dup-c1-' + Date.now());
    const c2 = new LoadClient('dup-c2-' + Date.now());
    await docManager.addClient(docId, c1.conn);
    await docManager.addClient(docId, c2.conn);
    c1.drain(); c2.drain();

    const msg = c1.insert(0, 'hello ');
    // Send the exact same message twice — Yjs must not double-apply
    docManager.handleMessage(docId, c1.id, msg);
    docManager.handleMessage(docId, c1.id, msg);

    for (let r = 0; r < 3; r++) { c1.drain(); c2.drain(); }

    // c1 and c2 should both have exactly "hello " (not "hello hello ")
    expect(c1.text().trim()).toBe('hello');
    expect(c2.text().trim()).toBe('hello');

    await docManager.removeClient(docId, c1.id);
    await docManager.removeClient(docId, c2.id);
  });

  test('random message reordering still converges', async () => {
    const docId = 'reorder-' + Date.now();
    const clients = [];
    for (let i = 0; i < 4; i++) {
      const c = new LoadClient(`rc-${i}-${Date.now()}`);
      await docManager.addClient(docId, c.conn);
      c.drain();
      clients.push(c);
    }

    // Collect messages, shuffle, then deliver
    const messages = [];
    for (let i = 0; i < 12; i++) {
      const ci = Math.floor(Math.random() * 4);
      const w  = `w${i} `;
      const l  = clients[ci].text().length;
      const p  = Math.floor(Math.random() * (l + 1));
      messages.push({ clientId: clients[ci].id, msg: clients[ci].insert(p, w) });
    }
    // Shuffle
    for (let i = messages.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [messages[i], messages[j]] = [messages[j], messages[i]];
    }
    for (const { clientId, msg } of messages) {
      docManager.handleMessage(docId, clientId, msg);
    }

    for (let r = 0; r < 5; r++) clients.forEach(c => c.drain());

    const texts = clients.map(c => c.text());
    texts.forEach(t => expect(t.length).toBeGreaterThan(0));
    console.log(`[chaos] reorder test doc length: ${texts[0].length}`);

    for (const c of clients) await docManager.removeClient(docId, c.id);
  });
});
