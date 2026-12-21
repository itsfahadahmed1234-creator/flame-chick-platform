import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPosCatalogLeaseToken,
  verifyPosCatalogLeaseToken,
  POS_CATALOG_LEASE_TTL_MS
} from '../supabase/functions/flame-chick-order-api/pos-catalog-lease-token.mjs';

const secret = 'flame-chick-pos-test-service-key-32-bytes-minimum';
const sha = 'a'.repeat(64);
const input = {
  userId: 'aa000000-0000-4000-8000-000000000001',
  restaurantId: 'aa000000-0000-4000-8000-000000000002',
  branchId: 'aa000000-0000-4000-8000-000000000003',
  publicationId: 'aa000000-0000-4000-8000-000000000004',
  publicationNumber: 41,
  versionId: 'sha256:' + sha,
  snapshotSha256: sha,
  publishedAt: '2026-12-19T08:00:00.000Z',
  databaseNow: '2026-12-19T09:00:00.000Z',
  secret
};
const expected = {
  userId: input.userId,
  restaurantId: input.restaurantId,
  branchId: input.branchId,
  publicationId: input.publicationId,
  publicationNumber: input.publicationNumber,
  versionId: input.versionId,
  snapshotSha256: sha,
  publishedAt: input.publishedAt
};

test('catalog lease lifetime is exactly 24 hours', () => {
  assert.equal(POS_CATALOG_LEASE_TTL_MS, 24 * 60 * 60 * 1000);
});

test('issues a lease bound to the exact staff, branch, publication and server time', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  assert.equal(issued.ok, true);
  assert.equal(Date.parse(issued.expiresAt) - Date.parse(issued.issuedAt), POS_CATALOG_LEASE_TTL_MS);
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: '2026-12-19T10:00:00.000Z',
    expected
  });
  assert.equal(checked.ok, true);
  assert.equal(checked.claims.issued_at, input.databaseNow);
  assert.equal(checked.claims.sub, input.userId);
});

test('rejects a modified signature before returning lease claims', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const [payload, signature] = issued.token.split('.');
  const changed = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  const checked = await verifyPosCatalogLeaseToken({
    token: payload + '.' + changed,
    secret,
    databaseNow: '2026-12-19T10:00:00.000Z',
    expected
  });
  assert.equal(checked.ok, false);
  assert.equal(checked.code, 'POS_CATALOG_LEASE_INVALID');
});

test('rejects a lease issued for a different staff user, restaurant or branch', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  for (const changes of [
    { userId: 'aa000000-0000-4000-8000-000000000099' },
    { restaurantId: 'aa000000-0000-4000-8000-000000000099' },
    { branchId: 'aa000000-0000-4000-8000-000000000099' },
    { publicationId: 'aa000000-0000-4000-8000-000000000099' },
    { versionId: 'sha256:' + 'b'.repeat(64) },
    { snapshotSha256: 'b'.repeat(64) }
  ]) {
    const checked = await verifyPosCatalogLeaseToken({
      token: issued.token,
      secret,
      databaseNow: '2026-12-19T10:00:00.000Z',
      expected: { ...expected, ...changes }
    });
    assert.equal(checked.ok, false);
    assert.equal(checked.code, 'POS_CATALOG_LEASE_SCOPE_MISMATCH');
  }
});

test('accepts a lease through the last second of its 24-hour authorization window', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const beforeExpiry = new Date(Date.parse(issued.expiresAt) - 1).toISOString();
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: beforeExpiry,
    expected
  });
  assert.equal(checked.ok, true);
  assert.equal(Date.parse(issued.expiresAt) - Date.parse(issued.issuedAt), 24 * 60 * 60 * 1000);
});

test('rejects the lease at its exact server-side expiry instant', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: issued.expiresAt,
    expected
  });
  assert.equal(checked.ok, false);
  assert.equal(checked.code, 'POS_CATALOG_LEASE_EXPIRED');
});

test('allows another authenticated staff member to use the same-branch lease while preserving its original issuer', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const { userId: _issuerUserId, ...sameBranchScope } = expected;
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: '2026-12-19T10:00:00.000Z',
    expected: sameBranchScope,
    allowExpiredForSync: true
  });
  assert.equal(checked.ok, true);
  assert.equal(checked.claims.sub, input.userId);
});

test('accepts an expired signed lease for a saved-order sync when explicitly allowed', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: new Date(Date.parse(issued.expiresAt) + 60 * 60 * 1000).toISOString(),
    expected,
    allowExpiredForSync: true
  });
  assert.equal(checked.ok, true);
  assert.equal(checked.claims.issued_at, input.databaseNow);
});

test('rejects tokens created after a publication was superseded', async () => {
  const issued = await createPosCatalogLeaseToken(input);
  const checked = await verifyPosCatalogLeaseToken({
    token: issued.token,
    secret,
    databaseNow: '2026-12-19T10:00:00.000Z',
    expected,
    supersededAt: '2026-12-19T08:30:00.000Z'
  });
  assert.equal(checked.ok, false);
  assert.equal(checked.code, 'POS_CATALOG_LEASE_PUBLICATION_WINDOW_INVALID');
});

test('refuses to mint a lease with a browser time before publication or a weak secret', async () => {
  const before = await createPosCatalogLeaseToken({ ...input, databaseNow: '2026-12-19T07:59:59.000Z' });
  assert.equal(before.ok, false);
  assert.equal(before.code, 'POS_CATALOG_LEASE_CLAIMS_INVALID');
  const weak = await createPosCatalogLeaseToken({ ...input, secret: 'too-short' });
  assert.equal(weak.ok, false);
  assert.equal(weak.code, 'POS_CATALOG_LEASE_SIGNING_UNAVAILABLE');
});
