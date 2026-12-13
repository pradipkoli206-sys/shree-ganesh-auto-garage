import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkArray,
  computeInitialSyncMerge,
  FIRESTORE_SYNCED_STORES,
  getFirestoreDocId,
  stripUndefinedDeep,
} from './firestoreSyncHelpers';

test('stripUndefinedDeep removes undefined keys recursively while keeping nulls and nested values', () => {
  const input = {
    id: 'bill_1',
    deletedAt: null,
    upiVerified: undefined,
    nested: {
      billId: undefined,
      amount: 500,
      tags: ['a', undefined, 'b'],
    },
  };
  const cleaned = stripUndefinedDeep(input);
  assert.deepEqual(cleaned, {
    id: 'bill_1',
    deletedAt: null,
    nested: {
      amount: 500,
      tags: ['a', 'b'],
    },
  });
  assert.equal('upiVerified' in cleaned, false);
  assert.equal('billId' in cleaned.nested, false);
});

test('getFirestoreDocId uses date for daily_summary and id for all other synced stores', () => {
  assert.equal(getFirestoreDocId('daily_summary', { date: '2026-12-05', openingCash: 500 }), '2026-12-05');
  assert.equal(getFirestoreDocId('bills', { id: 'bill_123', date: '2026-12-05' }), 'bill_123');
  assert.equal(getFirestoreDocId('customers', { id: 'cust_1' }), 'cust_1');
  assert.ok(FIRESTORE_SYNCED_STORES.includes('bills'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('customers'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('vehicles'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('customer_ledger'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('job_cards'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('products'));
  assert.ok(FIRESTORE_SYNCED_STORES.includes('daily_summary'));
});

test('computeInitialSyncMerge preserves local data on empty cloud, pulls new remote docs, and resolves timestamp conflicts without echo loops', () => {
  const localRecords = [
    { id: 'c1', name: 'Local Only Customer', updatedAt: '2026-12-05T10:00:00Z' },
    { id: 'c2', name: 'Identical Customer', updatedAt: '2026-12-05T10:00:00Z' },
    { id: 'c3', name: 'Local Newer Name', updatedAt: '2026-12-05T12:00:00Z' },
    { id: 'c4', name: 'Local Older Name', updatedAt: '2026-12-05T09:00:00Z' },
  ];

  const remoteRecords = [
    { id: 'c2', name: 'Identical Customer', updatedAt: '2026-12-05T10:00:00Z' },
    { id: 'c3', name: 'Remote Older Name', updatedAt: '2026-12-05T11:00:00Z' },
    { id: 'c4', name: 'Remote Newer Name', updatedAt: '2026-12-05T13:00:00Z' },
    { id: 'c5', name: 'Remote Only Customer', updatedAt: '2026-12-05T14:00:00Z' },
  ];

  const { toWriteLocal, toUploadRemote } = computeInitialSyncMerge('customers', localRecords, remoteRecords);

  assert.deepEqual(
    toWriteLocal.map((r) => r.id).sort(),
    ['c4', 'c5']
  );
  assert.deepEqual(
    toUploadRemote.map((r) => r.docId).sort(),
    ['c1', 'c3']
  );
});

test('chunkArray splits large arrays cleanly for Firestore writeBatch limits', () => {
  const chunks = chunkArray([1, 2, 3, 4, 5], 2);
  assert.deepEqual(chunks, [[1, 2], [3, 4], [5]]);
});
