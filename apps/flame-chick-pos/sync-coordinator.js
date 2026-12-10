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

  return Object.freeze({ createSyncCoordinator, paymentIntentAcknowledged, canClearSyncQueue, classifySyncFailure });
});
