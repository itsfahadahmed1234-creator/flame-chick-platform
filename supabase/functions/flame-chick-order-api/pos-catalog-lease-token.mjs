const encoder = new TextEncoder();
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_RE = /^[0-9a-f]{64}$/;

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("TOKEN_ENCODING_INVALID");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

async function importSigningKey(secret) {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: encoder.encode("flame-chick/pos/catalog-lease/v1"),
    info: encoder.encode("offline-dine-in-catalog-authorization")
  }, material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
}

function isCanonicalIso(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false;
  try { return new Date(Date.parse(value)).toISOString() === value; } catch { return false; }
}

function validateClaims(claims) {
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) return false;
  const keys = [
    "v", "sub", "restaurant_id", "branch_id", "publication_id",
    "publication_number", "version_id", "snapshot_sha256", "published_at",
    "issued_at", "expires_at"
  ];
  if (Object.keys(claims).length !== keys.length || !keys.every(key => Object.hasOwn(claims, key))) return false;
  return claims.v === 1 &&
    typeof claims.sub === "string" && UUID_RE.test(claims.sub) &&
    typeof claims.restaurant_id === "string" && UUID_RE.test(claims.restaurant_id) &&
    typeof claims.branch_id === "string" && UUID_RE.test(claims.branch_id) &&
    typeof claims.publication_id === "string" && UUID_RE.test(claims.publication_id) &&
    Number.isSafeInteger(claims.publication_number) && claims.publication_number > 0 &&
    typeof claims.snapshot_sha256 === "string" && SHA256_RE.test(claims.snapshot_sha256) &&
    claims.version_id === "sha256:" + claims.snapshot_sha256 &&
    isCanonicalIso(claims.published_at) &&
    isCanonicalIso(claims.issued_at) &&
    isCanonicalIso(claims.expires_at);
}

/**
 * Creates a server-authorized lease for one exact published catalog and staff branch.
 * The database timestamp is authoritative; no browser clock value enters this token.
 */
export async function createPosCatalogLeaseToken({
  userId, restaurantId, branchId, publicationId, publicationNumber,
  versionId, snapshotSha256, publishedAt, databaseNow, secret
} = {}) {
  const issuedAtMs = Date.parse(databaseNow);
  const claims = {
    v: 1,
    sub: userId,
    restaurant_id: restaurantId,
    branch_id: branchId,
    publication_id: publicationId,
    publication_number: Number(publicationNumber),
    version_id: versionId,
    snapshot_sha256: snapshotSha256,
    published_at: Number.isFinite(Date.parse(publishedAt)) ? new Date(Date.parse(publishedAt)).toISOString() : "",
    issued_at: Number.isFinite(issuedAtMs) ? new Date(issuedAtMs).toISOString() : "",
    expires_at: Number.isFinite(issuedAtMs) ? new Date(issuedAtMs + TOKEN_TTL_MS).toISOString() : ""
  };
  if (!validateClaims(claims) || issuedAtMs < Date.parse(publishedAt)) {
    return { ok: false, code: "POS_CATALOG_LEASE_CLAIMS_INVALID" };
  }

  let key;
  try { key = await importSigningKey(secret); } catch { key = null; }
  if (!key) return { ok: false, code: "POS_CATALOG_LEASE_SIGNING_UNAVAILABLE" };

  const payload = encoder.encode(JSON.stringify(claims));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, payload));
  return {
    ok: true,
    token: bytesToBase64Url(payload) + "." + bytesToBase64Url(signature),
    issuedAt: claims.issued_at,
    expiresAt: claims.expires_at
  };
}

/**
 * Verifies signature, token lifetime metadata, database time, publication window
 * and exact staff/restaurant/branch/catalog identity before returning trusted claims.
 * @param {{token: string, secret: string, databaseNow: string, expected: {
 *   userId?: string, restaurantId: string, branchId: string, publicationId: string,
 *   publicationNumber: number, versionId: string, snapshotSha256: string, publishedAt: string
 * }, supersededAt?: string | null, allowExpiredForSync?: boolean}} options
 */
export async function verifyPosCatalogLeaseToken({
  token, secret, databaseNow, expected,
  supersededAt = /** @type {string | null} */ (null),
  allowExpiredForSync = false
} = {}) {
  if (typeof token !== "string" || token.length < 20 || token.length > 4096 || token.split(".").length !== 2) {
    return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };
  }
  const nowMs = Date.parse(databaseNow);
  if (!Number.isFinite(nowMs)) return { ok: false, code: "POS_CATALOG_LEASE_CLOCK_INVALID" };

  let key;
  try { key = await importSigningKey(secret); } catch { key = null; }
  if (!key) return { ok: false, code: "POS_CATALOG_LEASE_VERIFY_UNAVAILABLE" };

  const [payloadPart, signaturePart] = token.split(".");
  let payloadBytes, signatureBytes;
  try {
    payloadBytes = base64UrlToBytes(payloadPart);
    signatureBytes = base64UrlToBytes(signaturePart);
  } catch {
    return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };
  }
  if (payloadBytes.length > 2048 || signatureBytes.length !== 32) {
    return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };
  }

  let valid = false;
  try { valid = await crypto.subtle.verify("HMAC", key, signatureBytes, payloadBytes); } catch { valid = false; }
  if (!valid) return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };

  let claims;
  try { claims = JSON.parse(new TextDecoder().decode(payloadBytes)); } catch {
    return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };
  }
  if (!validateClaims(claims)) return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };

  const issuedAtMs = Date.parse(claims.issued_at);
  const expiresAtMs = Date.parse(claims.expires_at);
  if (expiresAtMs - issuedAtMs !== TOKEN_TTL_MS || issuedAtMs > nowMs ||
      issuedAtMs < Date.parse(claims.published_at)) {
    return { ok: false, code: "POS_CATALOG_LEASE_INVALID" };
  }
  if (supersededAt !== null) {
    const supersededAtMs = Date.parse(supersededAt);
    if (!Number.isFinite(supersededAtMs) || issuedAtMs >= supersededAtMs) {
      return { ok: false, code: "POS_CATALOG_LEASE_PUBLICATION_WINDOW_INVALID" };
    }
  }
  // The 24-hour window limits a fresh offline catalog authorization. Once an
  // order has been saved locally, its signed publication proof must remain
  // usable for eventual synchronization; expiry must never force staff to
  // reprice, recreate, or manually review an otherwise valid saved order.
  if (!allowExpiredForSync && nowMs >= expiresAtMs) {
    return { ok: false, code: "POS_CATALOG_LEASE_EXPIRED" };
  }

  // When userId is supplied, bind the lease to that exact staff member.
  // POS synchronization intentionally omits it: the signed subject records
  // who originally authorized the cached catalog, while the Order API has
  // independently authenticated the current cashier and scoped them to the
  // same restaurant and branch. This permits a same-branch staff handoff.
  const same = expected && (expected.userId === undefined || claims.sub === expected.userId) &&
    claims.restaurant_id === expected.restaurantId &&
    claims.branch_id === expected.branchId &&
    claims.publication_id === expected.publicationId &&
    claims.publication_number === Number(expected.publicationNumber) &&
    claims.version_id === expected.versionId &&
    claims.snapshot_sha256 === expected.snapshotSha256 &&
    typeof expected.publishedAt === "string" && Number.isFinite(Date.parse(expected.publishedAt)) &&
    claims.published_at === new Date(Date.parse(expected.publishedAt)).toISOString();
  if (!same) return { ok: false, code: "POS_CATALOG_LEASE_SCOPE_MISMATCH" };

  return { ok: true, claims };
}

export const POS_CATALOG_LEASE_TTL_MS = TOKEN_TTL_MS;
