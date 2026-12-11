/* Flame Chick POS single-flight order synchronization.
 * A payment may be added while an unpaid order sync is already in flight.
 * Concurrent callers must await a follow-up pass before finalization checks
 * Production confirmation.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosSyncCoordinator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  function paymentIntentAcknowledged(requestPayment, pendingPayment, response) {
    const request = requestPayment && typeof requestPayment === 'object' ? requestPayment : null;
    const pending = pendingPayment && typeof pendingPayment === 'object' ? pendingPayment : null;
    if (!request && !pending) return true;
    if (!request) return false;

    if (pending) {
      const requestId = String(request.request_id || '').trim();
      const pendingId = String(pending.requestId || pending.request_id || '').trim();
      const requestMethod = String(request.payment_method || '').trim().toLowerCase();
      const pendingMethod = String(pending.method || pending.payment_method || '').trim().toLowerCase();
      if (!requestId || requestId !== pendingId ||
          Number(request.amount) !== Number(pending.amount) ||
          !requestMethod || requestMethod !== pendingMethod) return false;
    }

    return String(response?.status || '').toLowerCase() === 'completed' &&
      String(response?.payment_status || '').toLowerCase() === 'paid' &&
      Number(response?.balance_due) === 0;
  }

  function canClearSyncQueue(request, latest, response) {
    if (!request || !latest || !response) return false;
    const expectedLocalId = String(request.local_order_id || '');
    const acknowledgedLocalId = String(response.local_order_id || '');
    const localRevision = Number(latest.localRevision || 1);
    const acknowledgedRevision = Number(response.local_revision);
    return !!expectedLocalId && expectedLocalId === acknowledgedLocalId &&
      Number.isSafeInteger(localRevision) && localRevision === acknowledgedRevision &&
      paymentIntentAcknowledged(request.payment, latest.pendingPayment, response);
  }

  // Only errors that are demonstrably safe to retry remain automatic. A valid
  // staff-session rejection and uncertain 5xx acknowledgements keep their
  // original order, append and payment idempotency identifiers; role, catalog,
  // table and revision conflicts are deliberately left for authorised review.
  // A retry is never permission to mint a replacement request ID or mutate the
  // saved append/payment payload.
  function classifySyncFailure(error) {
    const status = Number(error?.status) || 0;
    const code = String(error?.code || '').trim().toUpperCase();
    const staffAuthRejected = [401, 403].includes(status) && code === 'STAFF_AUTH_REQUIRED';
    const retryableAckMismatch = status >= 500 && [
      'POS_SYNC_ACK_MISMATCH',
      'POS_DINE_IN_PAYMENT_ACK_MISMATCH'
    ].includes(code);
    const retryableTransport = error?.networkFailure === true ||
      error?.isNetworkFailure === true ||
      ['TypeError', 'AbortError', 'NetworkError'].includes(String(error?.name || ''));
    const retryable = staffAuthRejected || retryableAckMismatch || retryableTransport ||
      status === 408 || status === 425 || status === 429 || status >= 500;
    const permanent = status >= 400 && status < 500 && !retryable;
    return Object.freeze({ status, code, retryable, permanent });
  }

  function parseRetryTimestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (value <= 0) return 0;
      return value < 1e12 ? value * 1000 : value;
    }
    const raw = String(value ?? '').trim();
    if (!raw) return 0;
    if (/^\\d+(?:\\.\\d+)?$/.test(raw)) {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric) || numeric <= 0) return 0;
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  // One retry policy is shared by the timer and the actual sync pass. A fresh
  // pending row (including zero attempts) is immediately due; an interrupted
  // syncing row becomes due only after its lease-like timeout has elapsed.
  function getPosOrderRetryAt(row, now = Date.now(), staleSyncMs = 180000) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        String(row.orderSource || '').trim().toUpperCase() !== 'POS' ||
        !String(row.localOrderId || '').trim()) return null;
    const state = String(row.syncStatus || '').trim().toLowerCase();
    if (['needs_review', 'synced', 'completed', 'cancelled'].includes(state)) return null;
    if (state && !['pending', 'failed', 'syncing'].includes(state)) return null;
    const currentTime = Number.isFinite(Number(now)) ? Number(now) : Date.now();
    if (state === 'syncing') {
      const attemptAt = parseRetryTimestamp(row.lastSyncAttemptAt);
      if (!attemptAt) return currentTime;
      const staleAfter = Math.max(30000, Number(staleSyncMs) || 180000);
      return Math.max(currentTime, attemptAt + staleAfter);
    }
    const nextAt = parseRetryTimestamp(row.nextSyncAt);
    return nextAt > currentTime ? nextAt : currentTime;
  }

  function nextPosOrderRetryAt(rows, now = Date.now(), staleSyncMs = 180000) {
    const due = (Array.isArray(rows) ? rows : [])
      .map(row => getPosOrderRetryAt(row, now, staleSyncMs))
      .filter(value => Number.isFinite(value));
    return due.length ? Math.min(...due) : null;
  }

  function createSyncCoordinator(runPass) {
    if (typeof runPass !== 'function') throw new TypeError('A POS sync pass callback is required.');
    let running = false;
    let rerunRequested = false;
    let activePromise = null;

    function request() {
      if (running) {
        rerunRequested = true;
        return activePromise;
      }
      running = true;
      activePromise = (async function drain() {
        let result;
        let lastError = null;
        try {
          do {
            rerunRequested = false;
            try {
              result = await runPass();
              lastError = null;
            } catch (error) {
              lastError = error;
              if (!rerunRequested) throw error;
            }
          } while (rerunRequested);
          if (lastError) throw lastError;
          return result;
        } finally {
          running = false;
          rerunRequested = false;
          activePromise = null;
        }
      })();
      return activePromise;
    }

    return Object.freeze({ request, isRunning: () => running });
  }

  return Object.freeze({ createSyncCoordinator, paymentIntentAcknowledged, canClearSyncQueue, classifySyncFailure, getPosOrderRetryAt, nextPosOrderRetryAt });
});
