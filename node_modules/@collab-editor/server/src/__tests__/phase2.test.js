/**
 * Phase 2 Tests — Multi-client CRDT convergence.
 * THE critical claim: all clients converge to the IDENTICAL final state.
 * Every multi-client test now asserts texts.forEach(t => expect(t).toBe(first))
 * not just expect(t.length).toBeGreaterThan(0).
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

class SimClient {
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
  getText() { return this.ydoc.getText('content').toString(); }
}

async function buildClients(docId, n) {
  const clients = [];
  for (let i = 0; i < n; i++) {
    const sc = new SimClient(`sim-${i}-${Date.now()}-${Math.random()}`);
    await docManager.addClient(docId, sc.conn);
    sc.drain();
    clients.push(sc);
  }
  return clients;
}

async function cleanup(docId, clients) {
  for (const sc of clients) await docManager.removeClient(docId, sc.id);
}

function drainAll(clients, rounds = 5) {
  for (let r = 0; r < rounds; r++) clients.forEach(c => c.drain());
}

describe('Phase 2: Multi-client CRDT convergence', () => {

  test('3 clients typing concurrently — all converge to IDENTICAL state', async () => {
    const docId = 'conv-3-' + Date.now();
    const clients = await buildClients(docId, 3);

    const ops = [
      [0, 'Alice '], [1, 'Bob '], [2, 'Carol '],
      [0, 'edits '], [1, 'also '], [2, 'too '],
    ];
    for (const [ci, text] of ops) {
      const msg = clients[ci].insert(0, text);
      docManager.handleMessage(docId, clients[ci].id, msg);
    }

    drainAll(clients);

    const texts = clients.map(c => c.getText());
    console.log('3-client convergence texts:', texts);

    // THE real assertion — all clients must have exactly the same content
    const first = texts[0];
    expect(first.length).toBeGreaterThan(0);
    texts.forEach(t => expect(t).toBe(first));

    await cleanup(docId, clients);
  });

  test('5 clients with 20 random ops — all converge to IDENTICAL state', async () => {
    const docId = 'conv-5-' + Date.now();
    const clients = await buildClients(docId, 5);
    const words = ['hello', 'world', 'foo', 'bar', 'baz', 'test'];

    for (let i = 0; i < 20; i++) {
      const ci = Math.floor(Math.random() * 5);
      const word = words[Math.floor(Math.random() * words.length)];
      const len = clients[ci].getText().length;
      const pos = Math.floor(Math.random() * (len + 1));
      const msg = clients[ci].insert(pos, word + ' ');
      docManager.handleMessage(docId, clients[ci].id, msg);
    }

    drainAll(clients);

    const texts = clients.map(c => c.getText());
    console.log('[phase2] 5-client chaos doc length:', texts[0]?.length ?? 0);

    const first = texts[0];
    expect(first.length).toBeGreaterThan(0);
    texts.forEach(t => expect(t).toBe(first));

    await cleanup(docId, clients);
  });

  test('client leaving does not corrupt doc — remaining clients still identical', async () => {
    const docId = 'leave-test-' + Date.now();
    const clients = await buildClients(docId, 3);

    const msg = clients[0].insert(0, 'persistent text ');
    docManager.handleMessage(docId, clients[0].id, msg);
    drainAll(clients);

    // Client 1 leaves
    await docManager.removeClient(docId, clients[1].id);
    expect(docManager.getClientCount(docId)).toBe(2);

    // Remaining 2 clients must have identical content
    const texts = [clients[0].getText(), clients[2].getText()];
    const first = texts[0];
    expect(first.length).toBeGreaterThan(0);
    texts.forEach(t => expect(t).toBe(first));

    await docManager.removeClient(docId, clients[0].id);
    await docManager.removeClient(docId, clients[2].id);
  });
});
