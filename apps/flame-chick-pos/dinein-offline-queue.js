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

  function dineInAppendIdentity(line) {
    const kind = line?.dealId || line?.type === 'deal' ? 'deal' : 'product';
    const note = String(line?.note || line?.notes || '').trim();
    const price = Number(line?.price);
    if (!Number.isFinite(price) || price < 0) throw fail('A saved Dine-in item has an invalid unit price.');
    if (kind === 'product') {
      const productId = String(line?.productId || '');
      const variantId = String(line?.variantId || line?.itemId || '');
      if (!productId || !variantId) throw fail('A saved Dine-in product is missing its published product or size identity.');
      const modifiers = (Array.isArray(line?.modifiers) ? line.modifiers : []).map(row => ({
        groupId: String(row?.groupId || row?.modifierGroupId || ''),
        modifierId: String(row?.modifierId || ''),
        price: Number(row?.price) || 0
      })).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return JSON.stringify({kind,productId,variantId,price,note,modifiers});
    }
    const dealId = String(line?.dealId || line?.itemId || '');
    const dealVariantId = String(line?.dealVariantId || '');
    if (!dealId || !dealVariantId) throw fail('A saved Dine-in deal is missing its published deal identity.');
    const groups = (Array.isArray(line?.componentGroups) ? line.componentGroups : []).map(group => ({
      groupId: String(group?.componentGroupId || group?.component_group_id || group?.groupId || ''),
      components: (Array.isArray(group?.components) ? group.components : []).flatMap(component => {
        const quantity = Math.max(1, Math.trunc(Number(component?.quantity) || 1));
        const modifiers = (Array.isArray(component?.modifiers) ? component.modifiers : []).map(row => ({
          groupId: String(row?.modifierGroupId || row?.modifier_group_id || ''),
          modifierIds: (Array.isArray(row?.modifierIds || row?.modifier_ids)
            ? (row.modifierIds || row.modifier_ids) : []).map(String).sort()
        })).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        return Array.from({length:quantity}, () => ({
          optionId: String(component?.componentOptionId || component?.component_option_id || ''),
          productId: String(component?.productId || component?.product_id || ''),
          variantId: String(component?.productVariantId || component?.product_variant_id || ''),
          modifiers
        }));
      }).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    })).sort((a,b) => a.groupId.localeCompare(b.groupId));
    return JSON.stringify({kind,dealId,dealVariantId,price,note,groups});
  }
  function buildDineInAppendItemsFromRemote(savedRemoteItems, currentItems) {
    const saved = Array.isArray(savedRemoteItems) ? savedRemoteItems : [];
    const current = Array.isArray(currentItems) ? currentItems : [];
    if (!saved.length || !current.length) throw fail('The recovered Production check or current local cart is empty.');
    const groups = new Map();
    const add = (target,line) => {
      const identity = dineInAppendIdentity(line);
      const quantity = Math.trunc(Number(line?.quantity) || 0);
      if (quantity < 1 || quantity > 99) throw fail('A recovered Dine-in item has an invalid quantity.');
      const prior = target.get(identity);
      if (prior) {
        prior.quantity += quantity;
      } else {
        target.set(identity,{identity,quantity,line:clone(line)});
      }
    };
    const savedByIdentity = new Map();
    const currentByIdentity = new Map();
    for (const line of saved) add(savedByIdentity,line);
    for (const line of current) add(currentByIdentity,line);
    const appended = [];
    for (const [identity,remote] of savedByIdentity) {
      const local = currentByIdentity.get(identity);
      if (!local) throw fail('A Production-sent Dine-in item is missing from the local cart. The recovered table was preserved for Manager review.');
      if (local.quantity < remote.quantity) throw fail('An existing Dine-in item quantity was reduced after it reached Production. The local cart was preserved for Manager review.');
      const added = local.quantity - remote.quantity;
      if (added > 0) appended.push({...local.line,quantity:added});
      currentByIdentity.delete(identity);
    }
    for (const local of currentByIdentity.values()) appended.push({...local.line,quantity:local.quantity});
    return appended;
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

  // A Production row may be suppressed only when this terminal has the same
  // non-empty immutable server order ID or POS local UUID. Empty legacy IDs
  // must never compare equal, and unrelated/non-Dine-in local rows cannot hide
  // a Production table.
  function hasLocalDineInMatch(localOrders, remote) {
    const remoteServerId = String(remote?.serverOrderId || remote?.OrderID || remote?.raw?.id || '').trim();
    const remoteLocalId = String(remote?.localOrderId || remote?.serverLocalOrderId ||
      remote?.ServerLocalOrderID || remote?.raw?.local_order_id || '').trim();
    if (!remoteServerId && !remoteLocalId) return false;
    return (Array.isArray(localOrders) ? localOrders : []).some(local => {
      if (!isDineIn(local)) return false;
      const localServerId = String(local?.serverOrderId || '').trim();
      const localLocalId = String(local?.syncOrderId || local?.serverLocalOrderId || '').trim();
      return Boolean(
        (remoteServerId && localServerId && remoteServerId === localServerId) ||
        (remoteLocalId && localLocalId && remoteLocalId === localLocalId)
      );
    });
  }

  // Compare only fields that cannot change through append-only Dine-in recovery.
  // Normalize null/empty and surrounding whitespace, but never return/log PII.
  function normalizeInitialDineInCoreValue(field, value) {
    if (field === 'discount' || field === 'catalogVersion') {
      const number = Number(value ?? 0);
      return Number.isFinite(number) ? number : null;
    }
    const text = String(value ?? '').trim();
    return field === 'catalogPublicationId' ? text.toLowerCase() : text;
  }

  function getInitialDineInCoreChanges(current, baseline) {
    if (!current || typeof current !== 'object' || !baseline || typeof baseline !== 'object') {
      return ['snapshot'];
    }
    const fields = [
      'tableId','tableNumber','customerName','phone','notes','discount',
      'catalogPublicationId','catalogVersion'
    ];
    return fields.filter(field =>
      normalizeInitialDineInCoreValue(field, current[field]) !==
      normalizeInitialDineInCoreValue(field, baseline[field])
    );
  }

  // A local-only check may be moved before its first Production save is confirmed.
  // Rebase only the pending initial-create snapshot's table identity, and only
  // when no other non-additive core field already differs. Keep the same local
  // revision: if the old request actually committed, the server's same-revision
  // request-hash guard rejects a different table payload instead of replacing it.
  function rebaseInitialDineInTable(order, tableId, tableNumber) {
    if (!isDineIn(order) || order.serverOrderId || order.serverLocalOrderId ||
        order.pendingPayment || order.localDineInClosedPendingSync === true ||
        !order.initialDineInSyncSnapshot ||
        typeof order.initialDineInSyncSnapshot !== 'object') return null;
    const changes = getInitialDineInCoreChanges(order, order.initialDineInSyncSnapshot);
    if (changes.some(field => field !== 'tableId' && field !== 'tableNumber')) return null;
    const nextTableId = String(tableId ?? '').trim();
    const nextTableNumber = String(tableNumber ?? '').trim();
    if (!nextTableId || !nextTableNumber) return null;
    const next = clone(order);
    next.tableId = nextTableId;
    next.tableNumber = nextTableNumber;
    next.initialDineInSyncSnapshot = {
      ...clone(order.initialDineInSyncSnapshot),
      tableId: nextTableId,
      tableNumber: nextTableNumber
    };
    return next;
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
    isSafeCachedDineInCheck,
    hasLocalDineInMatch,
    getInitialDineInCoreChanges,
    rebaseInitialDineInTable,
    buildDineInAppendItemsFromRemote
  });
});
