/* Flame Chick POS local-first Dine-in revision and payment queue.
 * Each append is immutable, revision-chained and replayable. Delivery orders do
 * not enter this module's payment/closure path.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosDineInOfflineQueue = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function clone(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }
  function fail(message, code) {
    const error = new Error(message);
    error.code = code || 'POS_DINE_IN_OFFLINE_QUEUE_INVALID';
    return error;
  }
  function isDineIn(order) {
    return String(order?.fulfillmentType || '').trim().toLowerCase() === 'dine-in';
  }
  function snapshotOrder(order, items, localRevision) {
    const snapshot = clone({ ...order, items: clone(items), localRevision });
    delete snapshot.pendingDineInAppend;
    delete snapshot.pendingDineInAppends;
    delete snapshot.lastCommittedDineInAppend;
    delete snapshot.pendingPayment;
    delete snapshot.localDineInClosedPendingSync;
    delete snapshot.localDineInPaymentSyncState;
    delete snapshot.localDineInPaidAmount;
    return snapshot;
  }
  function normalizeAppendQueue(order) {
    if (!order || typeof order !== 'object' || Array.isArray(order)) {
      throw fail('A local Dine-in order is required.');
    }
    let rows = Array.isArray(order.pendingDineInAppends) ? clone(order.pendingDineInAppends) : [];
    if (!rows.length && order.pendingDineInAppend && typeof order.pendingDineInAppend === 'object') {
      const legacy = order.pendingDineInAppend;
      const base = Number(legacy.baseServerRevision);
      const revision = Number(legacy.localRevision || order.localRevision || base + 1);
      rows = [{
        requestId: String(legacy.requestId || ''),
        baseServerRevision: base,
        localRevision: revision,
        items: clone(legacy.items || []),
        fullItems: clone(legacy.fullItems || order.items || []),
        fullOrderSnapshot: snapshotOrder(order, legacy.fullItems || order.items || [], revision),
        createdAt: String(legacy.createdAt || order.updatedAt || '')
      }];
    }
    let previousRevision = null;
    for (const row of rows) {
      const base = Number(row?.baseServerRevision);
      const revision = Number(row?.localRevision);
      if (!UUID_RE.test(String(row?.requestId || '')) ||
          !Number.isSafeInteger(base) || base < 1 ||
          !Number.isSafeInteger(revision) || revision !== base + 1 ||
          !Array.isArray(row.items) || !row.items.length ||
          !Array.isArray(row.fullItems) || !row.fullItems.length ||
          !row.fullOrderSnapshot || typeof row.fullOrderSnapshot !== 'object') {
        throw fail('A saved Dine-in revision is incomplete. Keep its local recovery data and ask a Manager to review it.');
      }
      if (previousRevision !== null && base !== previousRevision) {
        throw fail('The saved Dine-in revisions are out of order. Nothing was discarded; ask a Manager to review synchronization.');
      }
      previousRevision = revision;
    }
    return rows;
  }
  function enqueueAppend(order, input) {
    if (!isDineIn(order) || !order.serverOrderId) {
      throw fail('Only an existing Production Dine-in check can receive an append operation.');
    }
    const queue = normalizeAppendQueue(order);
    const tailRevision = queue.length
      ? Number(queue[queue.length - 1].localRevision)
      : Number(order.serverLocalRevision);
    const base = Number(input?.baseServerRevision ?? tailRevision);
    const revision = Number(input?.localRevision ?? order.localRevision);
    const requestId = String(input?.requestId || '');
    const items = clone(input?.items || []);
    const fullItems = clone(input?.fullItems || []);
    if (!Number.isSafeInteger(tailRevision) || tailRevision < 1 || base !== tailRevision ||
        !Number.isSafeInteger(revision) || revision !== base + 1 ||
        Number(order.localRevision) !== revision ||
        !UUID_RE.test(requestId) || !items.length || !fullItems.length) {
      throw fail('The Dine-in addition is not based on the next safe Production revision. Keep the table open and review it.');
    }
    if (queue.some(row => row.requestId === requestId) ||
        String(order.lastCommittedDineInAppend?.requestId || '') === requestId) {
      throw fail('This Dine-in addition request ID has already been used.');
    }
    const op = {
      requestId,
      baseServerRevision: base,
      localRevision: revision,
      items,
      fullItems,
      fullOrderSnapshot: snapshotOrder(order, fullItems, revision),
      createdAt: String(input.createdAt || order.updatedAt || new Date().toISOString())
    };
    const next = { ...order, pendingDineInAppends: [...queue, op] };
    delete next.pendingDineInAppend;
    return next;
  }
  function acknowledgeAppend(order, requestId, serverLocalRevision) {
    const queue = normalizeAppendQueue(order);
    const first = queue[0];
    if (!first || first.requestId !== String(requestId || '') ||
        Number(first.localRevision) !== Number(serverLocalRevision)) {
      throw fail('Production acknowledged a different Dine-in revision. The local queue was preserved.', 'POS_DINE_IN_APPEND_ACK_MISMATCH');
    }
    const next = {
      ...order,
      serverLocalRevision: Number(serverLocalRevision),
      lastCommittedDineInAppend: clone(first),
      pendingDineInAppends: queue.slice(1)
    };
    delete next.pendingDineInAppend;
    if (!next.pendingDineInAppends.length) delete next.pendingDineInAppends;
    return next;
  }
  function markLocalPaid(order) {
    if (!isDineIn(order)) throw fail('Offline table payment is only available for Dine-in orders.', 'POS_PAYMENT_FULFILLMENT_INVALID');
    const pending = order.pendingPayment;
    const amount = Number(pending?.amount);
    const total = Number(order.total);
    const paidAmount = Number(order.paidAmount || 0);
    const paymentStatus = String(order.paymentStatus || 'unpaid').trim().toLowerCase();
    if (!pending || !UUID_RE.test(String(pending.requestId || '')) ||
        !Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100 ||
        !Number.isFinite(total) || total <= 0 || amount !== total ||
        paidAmount !== 0 || paymentStatus !== 'unpaid' ||
        !String(pending.method || '').trim()) {
      throw fail('A valid locally saved payment request is required before closing this table.', 'POS_DINE_IN_PAYMENT_INTENT_REQUIRED');
    }
    return {
      ...order,
      status: 'Completed',
      paymentStatus: 'Paid',
      paidAmount: amount,
      balanceDue: 0,
      localDineInPaidAmount: amount,
      localDineInPaidAt: String(order.localDineInPaidAt || new Date().toISOString()),
      localDineInClosedPendingSync: true,
      localDineInPaymentSyncState: 'pending',
      checkoutPending: false,
      syncStatus: 'pending',
      lastSyncError: '',
      nextSyncAt: 0
    };
  }
  function acknowledgeLocalPayment(order, response, requestPayment) {
    const pending = order?.pendingPayment;
    const request = requestPayment && typeof requestPayment === 'object' ? requestPayment : null;
    const requestId = String(pending?.requestId || '');
    const expectedMethod = String(pending?.method || '').trim().toLowerCase();
    const requestMethod = String(request?.payment_method || '').trim().toLowerCase();
    const actualMethod = String(response?.payment_method_summary || response?.payment_method || '').trim().toLowerCase();
    const amount = Number(pending?.amount);
    if (!order?.localDineInClosedPendingSync || !pending || !request ||
        !UUID_RE.test(requestId) || String(request.request_id || '') !== requestId ||
        Number(request.amount) !== amount || requestMethod !== expectedMethod ||
        String(response?.status || '').toLowerCase() !== 'completed' ||
        String(response?.payment_status || '').toLowerCase() !== 'paid' ||
        Number(response?.balance_due) !== 0 ||
        Number(response?.paid_amount) !== amount ||
        (actualMethod && expectedMethod !== actualMethod)) {
      return null;
    }
    const next = {
      ...order,
      status: 'Completed',
      paymentStatus: 'Paid',
      paidAmount: amount,
      balanceDue: 0,
      localDineInClosedPendingSync: false,
      localDineInPaymentSyncState: 'confirmed',
      serverPaymentStatus: 'paid',
      serverPaidAmount: Number(response.paid_amount),
      serverBalanceDue: 0
    };
    delete next.pendingPayment;
    delete next.lastCommittedDineInAppend;
    return next;
  }
  function isTemporaryNetworkFailure(error) {
    if (!error) return false;
    if (error.networkFailure === true || error.isNetworkFailure === true) return true;
    const status = Number(error.status || 0);
    if (status === 408 || status === 425 || status === 429 || status >= 500) return true;
    if (['TypeError', 'AbortError', 'NetworkError'].includes(String(error.name || ''))) return true;
    return /failed to fetch|fetch failed|networkerror|load failed|network request failed|connection (?:was )?lost|offline|timed out/i
      .test(String(error.message || ''));
  }

  function isSafeCachedDineInCheck(order) {
    if (!isDineIn(order) || !UUID_RE.test(String(order?.serverOrderId || '')) ||
        !UUID_RE.test(String(order?.syncOrderId || '')) ||
        !Number.isSafeInteger(Number(order?.serverLocalRevision)) ||
        Number(order.serverLocalRevision) < 1 ||
        order.localDineInClosedPendingSync === true ||
        String(order.syncStatus || '').toLowerCase() === 'needs_review') return false;
    const status = String(order.serverStatus || '').trim().toLowerCase();
    const paymentStatus = String(order.serverPaymentStatus || order.paymentStatus || 'unpaid').trim().toLowerCase();
    return ['new','accepted','preparing','ready','served'].includes(status) &&
      paymentStatus === 'unpaid' && Number(order.serverPaidAmount ?? order.paidAmount ?? 0) === 0;
  }

  function hasEarlierLocalClosePending(order, rows) {
    if (!isDineIn(order) || (!order?.tableId && !order?.tableNumber)) return false;
    const id = String(order.localOrderId || '');
    const tableId = String(order.tableId || '');
    const tableName = String(order.tableNumber || '');
    const createdAt = Date.parse(String(order.createdAt || '')) || 0;
    return (Array.isArray(rows) ? rows : []).some(row => {
      if (!row || String(row.localOrderId || '') === id || !isDineIn(row) ||
          row.localDineInClosedPendingSync !== true) return false;
      const sameTable = (tableId && String(row.tableId || '') === tableId) ||
        (tableName && String(row.tableNumber || '') === tableName);
      if (!sameTable) return false;
      const otherCreatedAt = Date.parse(String(row.createdAt || '')) || 0;
      return !createdAt || !otherCreatedAt || otherCreatedAt <= createdAt;
    });
  }

  return Object.freeze({
    normalizeAppendQueue,
    enqueueAppend,
    acknowledgeAppend,
    markLocalPaid,
    acknowledgeLocalPayment,
    isTemporaryNetworkFailure,
    hasEarlierLocalClosePending,
    isSafeCachedDineInCheck
  });
});
