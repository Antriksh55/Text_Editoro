/**
 * Phase 1 Tests
 * - Client receives sync messages on connect
 * - Malformed messages don't crash the server
 * - Client count tracked correctly
 */

// Mock db calls so tests don't need a real Postgres
jest.mock('../db/documents', () => ({
  getDocument: jest.fn().mockResolvedValue(null),
  createDocument: jest.fn().mockResolvedValue({ id: 'test', title: 'Test', content_snapshot: null }),
  saveSnapshot: jest.fn().mockResolvedValue(undefined),
  saveVersionedSnapshot: jest.fn().mockResolvedValue(undefined),
  getUserDocumentRole: jest.fn().mockResolvedValue('owner'),
}));

jest.mock('../db/pool', () => ({ pool: {} }));

const { docManager, MSG_SYNC } = require('../yjs/DocManager');
const decoding = require('lib0/decoding');

function makeClient(id) {
  const received = [];
  return {
    client: { id, userId: null, send: (d) => received.push(d) },
    received,
  };
}

describe('Phase 1: DocManager — single client', () => {
  const BASE_DOC = 'phase1-doc-' + Date.now();

  test('client receives sync messages on connect', async () => {
    const { client, received } = makeClient('c1');
    await docManager.addClient(BASE_DOC + '-a', client);

    expect(received.length).toBeGreaterThanOrEqual(2);

    // First message tag should be MSG_SYNC (0)
    const dec = decoding.createDecoder(received[0]);
    expect(decoding.readVarUint(dec)).toBe(MSG_SYNC);

    await docManager.removeClient(BASE_DOC + '-a', 'c1');
  });

  test('malformed binary message does not crash', async () => {
    const { client } = makeClient('c-bad');
    const docId = BASE_DOC + '-bad';
    await docManager.addClient(docId, client);

    expect(() => docManager.handleMessage(docId, 'c-bad', new Uint8Array([255, 255, 255]))).not.toThrow();
    expect(() => docManager.handleMessage(docId, 'c-bad', new Uint8Array([]))).not.toThrow();
    expect(() => docManager.handleMessage(docId, 'c-bad', new Uint8Array([99, 0, 0]))).not.toThrow();

    await docManager.removeClient(docId, 'c-bad');
  });

  test('client count is correct', async () => {
    const docId = BASE_DOC + '-count';
    const { client: c1 } = makeClient('cc1');
    const { client: c2 } = makeClient('cc2');

    await docManager.addClient(docId, c1);
    await docManager.addClient(docId, c2);
    expect(docManager.getClientCount(docId)).toBe(2);

    await docManager.removeClient(docId, 'cc1');
    expect(docManager.getClientCount(docId)).toBe(1);

    await docManager.removeClient(docId, 'cc2');
    expect(docManager.getClientCount(docId)).toBe(0);
  });
});
