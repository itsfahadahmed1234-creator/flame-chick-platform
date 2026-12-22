/* Flame Chick POS unified V3 order-sync contract.
 * Pure client adapter: never sends browser-computed prices or totals as authority.
 * The Order API prices product/variant/modifier/deal selections from the immutable
 * published V3 catalog and derives the staff actor + branch from the Auth session.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosSyncV3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const POS_SCHEDULE_OVERRIDE_ROLES = new Set(['admin', 'owner', 'cashier', 'manager']);
  const FULFILMENT = Object.freeze({
    delivery: 'delivery', pickup: 'pickup', takeaway: 'pickup',
    dinein: 'dine_in', 'dine-in': 'dine_in', dine_in: 'dine_in'
  });

  function fail(message, code) {
    const error = new Error(message);
    error.code = code || 'POS_SYNC_INVALID';
    return error;
  }
  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function uuidFrom(cryptoSource) {
    const source = cryptoSource || (typeof crypto !== 'undefined' ? crypto : null);
    if (!source || typeof source.randomUUID !== 'function') {
      throw fail('This device cannot generate a secure POS sync identity. Update the browser before syncing.', 'POS_UUID_UNAVAILABLE');
    }
    return source.randomUUID();
  }
  function ensureIdentity(order, uuidFactory) {
    if (!isRecord(order)) throw fail('A local POS order is required.');
    const next = { ...order };
    if (!UUID_RE.test(String(next.syncOrderId || ''))) {
      next.syncOrderId = typeof uuidFactory === 'function' ? uuidFactory() : uuidFrom();
    }
    if (!UUID_RE.test(String(next.syncOrderId))) throw fail('The local POS sync identity is not a valid UUID.', 'POS_UUID_INVALID');
    const revision = Number(next.localRevision);
    next.localRevision = Number.isSafeInteger(revision) && revision >= 1 ? revision : 1;
    return next;
  }
  function nextRevision(order, previous) {
    const current = Number(order && order.localRevision) || 0;
    const prior = Number(previous && previous.localRevision) || 0;
    return Math.max(current, prior) + 1;
  }
  function normalizeFulfillment(value) {
    const key = String(value || '').trim().toLowerCase();
    const mapped = FULFILMENT[key];
    if (!mapped) throw fail('Choose Delivery, Takeaway or Dine-in before saving this POS order.', 'POS_FULFILLMENT_INVALID');
    return mapped;
  }
  function findBy(rows, key, value) {
    return (Array.isArray(rows) ? rows : []).find(row => String(row && row[key]) === String(value)) || null;
  }
  function productLine(line, snapshot, contract, dealView) {
    const quantity = Math.trunc(Number(line.quantity) || 1);
    if (quantity < 1 || quantity > 99) throw fail('An item has an invalid quantity.', 'POS_ITEM_QUANTITY_INVALID');
    const variantId = String(line.variantId || line.itemId || '').trim();
    const variant = findBy(snapshot.productVariants, 'variantId', variantId);
    const productId = String(line.productId || variant && variant.productId || '').trim();
    const product = findBy(snapshot.products, 'productId', productId);
    if (!UUID_RE.test(productId) || !UUID_RE.test(variantId) || !product || !variant ||
        String(variant.productId) !== productId || variant.standaloneSellable !== true) {
      throw fail('An item in this order is not a valid standalone product/size in the saved V3 menu. Re-add the item from the current menu.', 'POS_ITEM_CATALOG_MISMATCH');
    }
    const groups = dealView.buildProductModifierGroups(snapshot, productId, variantId, contract);
    if (!Array.isArray(groups)) throw fail('The V3 modifier groups could not be loaded.', 'POS_MODIFIER_CATALOG_INVALID');
    const selected = new Map();
    for (const row of Array.isArray(line.modifiers) ? line.modifiers : []) {
      const groupId = String(row.groupId || row.modifierGroupId || row.modifier_group_id || '');
      const modifierId = String(row.modifierId || row.modifier_id || '');
      if (!groupId || !modifierId) throw fail('An extra on an item is incomplete. Remove and reselect it.', 'POS_MODIFIER_SELECTION_INVALID');
      if (!selected.has(groupId)) selected.set(groupId, []);
      selected.get(groupId).push(modifierId);
    }
    const modifiers = groups.map(group => ({
      modifier_group_id: group.id,
      modifier_ids: selected.get(group.id) || []
    }));
    for (const groupId of selected.keys()) {
      if (!groups.some(group => String(group.id) === groupId)) {
        throw fail('An extra belongs to a different product or size. Remove and reselect it.', 'POS_MODIFIER_GROUP_MISMATCH');
      }
    }
    return {
      kind: 'product',
      product_id: productId,
      product_variant_id: variantId,
      quantity,
      notes: String(line.note || line.notes || '').trim().slice(0, 500),
      modifiers
    };
  }
  function dealLine(line, dealViewModel, staffPosRole) {
    const quantity = Math.trunc(Number(line.quantity) || 1);
    const dealId = String(line.dealId || line.itemId || '').trim();
    const deal = (dealViewModel.collections || []).flatMap(collection => collection.deals || []).find(row => String(row.id) === dealId);
    const role = String(staffPosRole || '').trim().toLowerCase();
    // This is a client-side gate only. The Order API independently resolves the
    // authenticated staff role and revalidates the schedule against database time.
    const canOverrideOutsideSchedule = !!deal &&
      POS_SCHEDULE_OVERRIDE_ROLES.has(role) &&
      deal.branchAvailable === true &&
      deal.scheduleValid === true &&
      deal.scheduleAvailable === false &&
      ['branch', 'global', 'collection'].includes(String(deal.scheduleSource || '')) &&
      UUID_RE.test(String(deal.scheduleSetId || ''));
    if (!UUID_RE.test(dealId) || !deal || (deal.available !== true && !canOverrideOutsideSchedule)) {
      throw fail('This deal is not available in the saved V3 publication. Refresh the menu before syncing.', 'POS_DEAL_UNAVAILABLE');
    }
    const variantId = String(line.dealVariantId || (deal.variants && deal.variants.length === 1 ? deal.variants[0].id : '') || '').trim();
    const variant = findBy(deal.variants, 'id', variantId);
    if (!UUID_RE.test(variantId) || !variant || variant.branchSatisfiable !== true) {
      throw fail('Choose a valid option for this deal before syncing.', 'POS_DEAL_VARIANT_INVALID');
    }
    if (quantity < 1 || quantity > 99) throw fail('A deal has an invalid quantity.', 'POS_ITEM_QUANTITY_INVALID');

    const savedGroups = Array.isArray(line.componentGroups) ? line.componentGroups : [];
    const component_groups = variant.groups.map(group => {
      const saved = savedGroups.find(row => String(row.componentGroupId || row.component_group_id || row.groupId || '') === String(group.id));
      let selected = saved && Array.isArray(saved.components) ? saved.components : [];
      if (!saved && group.categoryDriven !== true && group.options.length === 1 && Number(group.minUnits) > 0) {
        // Fixed components are unambiguous in V3; repeat the exact published
        // option to satisfy the group's required unit count.
        const option = group.options[0];
        selected = Array.from({ length: Number(group.minUnits) }, () => ({
          componentOptionId: option.id,
          productId: option.productId,
          productVariantId: option.productVariantId,
          quantity: 1,
          modifiers: []
        }));
      }
      const components = [];
      for (const item of selected) {
        const optionId = String(item.componentOptionId || item.component_option_id || '');
        const option = findBy(group.options, 'id', optionId);
        const productId = String(item.productId || item.product_id || '');
        const productVariantId = String(item.productVariantId || item.product_variant_id || '');
        const itemQuantity = Math.trunc(Number(item.quantity) || 1);
        if (!option || option.productId !== productId || option.productVariantId !== productVariantId ||
            !UUID_RE.test(optionId) || !UUID_RE.test(productId) || !UUID_RE.test(productVariantId) ||
            itemQuantity < 1 || itemQuantity > 20) {
          throw fail('A deal component no longer matches the published V3 option. Review the deal selection.', 'POS_DEAL_COMPONENT_INVALID');
        }
        const optionModifiers = Array.isArray(item.modifiers) ? item.modifiers : [];
        for (let i = 0; i < itemQuantity; i++) {
          components.push({
            component_option_id: optionId,
            product_id: productId,
            product_variant_id: productVariantId,
            modifiers: option.modifierGroups.map(modifierGroup => {
              const match = optionModifiers.find(row => String(row.modifierGroupId || row.modifier_group_id) === String(modifierGroup.id));
              const ids = match && Array.isArray(match.modifierIds || match.modifier_ids)
                ? (match.modifierIds || match.modifier_ids) : [];
              return { modifier_group_id: modifierGroup.id, modifier_ids: ids.map(String) };
            })
          });
        }
      }
      const counts = new Map();
      components.forEach(component => counts.set(component.component_option_id, (counts.get(component.component_option_id) || 0) + 1));
      const units = components.length;
      if (units < Number(group.minUnits || 0) || units > Number(group.maxUnits || 0)) {
        throw fail('Complete every required deal component choice before synchronizing.', 'POS_DEAL_COMPONENT_SELECTION_INCOMPLETE');
      }
      for (const [optionId, count] of counts.entries()) {
        const option = findBy(group.options, 'id', optionId);
        if (!option || count > Number(option.maxQuantity || group.maxUnits || 1) ||
            (group.allowRepeatOption !== true && count > 1)) {
          throw fail('A deal component exceeds its published repeat limit.', 'POS_DEAL_COMPONENT_REPEAT_LIMIT');
        }
      }
      return { component_group_id: group.id, components };
    });
    const unknownGroups = savedGroups.filter(row => !variant.groups.some(group =>
      String(group.id) === String(row.componentGroupId || row.component_group_id || row.groupId || '')));
    if (unknownGroups.length) throw fail('This deal contains a component group that is not in the selected V3 deal option.', 'POS_DEAL_GROUP_MISMATCH');
    return { kind: 'deal', deal_id: dealId, deal_variant_id: variantId, quantity, component_groups };
  }
  function buildSyncPayload(order, snapshot, branchId, dependencies) {
    dependencies = dependencies || {};
    const contract = dependencies.contract;
    const dealView = dependencies.dealView;
    if (!isRecord(snapshot) || snapshot.schemaVersion !== 3 ||
        !contract || typeof contract.validateSnapshot !== 'function' ||
        !dealView || typeof dealView.buildDealViewModel !== 'function') {
      throw fail('A verified published V3 catalog is required before a POS order can sync.', 'POS_CATALOG_UNAVAILABLE');
    }
    const checked = contract.validateSnapshot(snapshot);
    if (!checked || checked.ok !== true) throw fail('The saved V3 catalog failed validation.', 'POS_CATALOG_INVALID');
    const branch = findBy(snapshot.branches, 'branchId', branchId);
    if (!branch) throw fail('Your signed-in staff branch is not present in this saved V3 menu.', 'POS_BRANCH_CATALOG_MISMATCH');
    const identity = ensureIdentity(order, dependencies.uuidFactory);
    if (!identity.catalogPublicationId || String(identity.catalogPublicationId) !== String(snapshot.publicationId) ||
        (identity.catalogVersion !== undefined && Number(identity.catalogVersion) !== Number(snapshot.publicationNumber))) {
      throw fail('This order was saved against a different or older menu publication. Refresh the menu and review the items before syncing.', 'POS_CATALOG_STALE');
    }
    const fulfillment_type = normalizeFulfillment(identity.fulfillmentType);
    const isLocalFirstDineInV2 =
      fulfillment_type === 'dine_in' && Number(identity.dineInLifecycleVersion) === 2;
    const catalogLeaseToken = isLocalFirstDineInV2
      ? String(identity.catalogLeaseToken || '').trim()
      : '';
    if (isLocalFirstDineInV2 && (!catalogLeaseToken || catalogLeaseToken.length > 4096)) {
      throw fail(
        'The server-issued catalog authorization for this offline Dine-in check is unavailable. Keep the check queued until an authorized online refresh or Manager review.',
        'POS_DINEIN_CATALOG_LEASE_MISSING'
      );
    }
    const customerName = String(identity.customerName || '').trim();
    const customerPhone = String(identity.phone || '').trim();
    if (!customerName || customerName.length > 160 ||
        (customerPhone && (customerPhone.length < 3 || customerPhone.length > 32)) ||
        (fulfillment_type === 'delivery' && customerPhone.length < 3)) {
      throw fail('Enter a valid customer name and phone number. Delivery requires a phone number.', 'POS_CUSTOMER_INVALID');
    }
    const localLines = Array.isArray(identity.items) ? identity.items : [];
    if (!localLines.length || localLines.length > 40) throw fail('A POS order must contain between 1 and 40 items.', 'POS_ORDER_ITEMS_INVALID');
    const dealModel = dealView.buildDealViewModel(snapshot, {
      branchId,
      fulfilmentType: fulfillment_type,
      databaseNow: snapshot.databaseNow,
      staffPos: true
    }, contract);
    if (!dealModel || dealModel.ok !== true) throw fail('The V3 deal catalogue could not be validated for this order.', 'POS_DEAL_CATALOG_INVALID');
    const staffPosRole = String(dependencies.staffRole || '').trim().toLowerCase();
    const items = localLines.map(line => line && line.dealId
      ? dealLine(line, dealModel, staffPosRole)
      : productLine(line || {}, snapshot, contract, dealView));
    let delivery = null;
    if (fulfillment_type === 'delivery') {
      const address = String(identity.address || '').trim();
      if (address.length < 5 || address.length > 1000) throw fail('Enter a complete delivery address.', 'POS_DELIVERY_ADDRESS_INVALID');
      const areaChoice = String(identity.area || '').trim();
      const configuredFeeSnapshot = identity.deliveryAreaFeeSnapshot !== undefined && identity.deliveryAreaFeeSnapshot !== null
        ? identity.deliveryAreaFeeSnapshot
        : (identity.deliveryFeeWaived === true ? identity.deliveryFeeBeforeWaiver : identity.deliveryFee);
      const deliveryFeeSnapshot = Number(configuredFeeSnapshot);
      if (!Number.isFinite(deliveryFeeSnapshot) || deliveryFeeSnapshot < 0 ||
          Math.round(deliveryFeeSnapshot * 100) !== deliveryFeeSnapshot * 100) {
        throw fail('The saved Delivery area-fee snapshot is missing or invalid. Reopen the receipt and ask a Manager to review it before syncing.', 'POS_DELIVERY_FEE_SNAPSHOT_INVALID');
      }
      const manualRaw=identity.manualDeliveryCharge;
      const hasManualOverride=manualRaw!==undefined&&manualRaw!==null&&manualRaw!=='';
      const manualFee=hasManualOverride?Number(manualRaw):null;
      if(hasManualOverride&&(!Number.isFinite(manualFee)||manualFee<0||manualFee>9999999999.99||
          Math.round(manualFee*100)!==manualFee*100||identity.deliveryFeeWaived===true||
          Number(identity.deliveryFee)!==manualFee)){
        throw fail('The saved manual delivery charge is invalid or conflicts with Free Delivery. Reopen the receipt and confirm the final amount.', 'POS_DELIVERY_MANUAL_OVERRIDE_INVALID');
      }
      const notListed = areaChoice.toLowerCase() === 'not listed' || areaChoice.toLowerCase() === 'not listed / other';
      if (notListed) {
        const locality = String(identity.deliveryLocality || identity.otherLocality || '').trim();
        if (!locality || locality.length > 120) throw fail('Enter the locality for a Not Listed delivery before saving it.', 'POS_DELIVERY_LOCALITY_REQUIRED');
        delivery = {
          selection_type: 'not_listed', area_id: null, other_locality: locality, address, instructions: '',
          free_delivery: identity.deliveryFeeWaived === true, fee_snapshot: deliveryFeeSnapshot,
          ...(hasManualOverride?{manual_fee_override:manualFee}:{})
        };
      } else {
        const areaId = String(identity.deliveryAreaId || identity.areaId || '').trim();
        if (!UUID_RE.test(areaId)) {
          throw fail('Choose an active listed delivery area loaded from your Production branch settings.', 'POS_DELIVERY_AREA_REQUIRED');
        }
        delivery = {
          selection_type: 'listed_area',
          area_id: areaId,
          other_locality: null,
          address,
          instructions: String(identity.deliveryInstructions || '').trim(),
          free_delivery: identity.deliveryFeeWaived === true,
          fee_snapshot: deliveryFeeSnapshot,
          ...(hasManualOverride?{manual_fee_override:manualFee}:{})
        };
      }
    }
    const kitchenTiming = fulfillment_type === 'dine_in' ? 'now' : null;
    const proposedPaymentMethod = fulfillment_type === 'delivery'
      ? String(identity.proposedPaymentMethod || identity.paymentMethod || 'COD').trim().toLowerCase()
      : null;
    if (proposedPaymentMethod !== null && !['cod', 'cash', 'card', 'online'].includes(proposedPaymentMethod)) {
      throw fail('Choose COD, Cash, Card or Online as the customer\'s preferred Delivery payment method.', 'POS_DELIVERY_PAYMENT_PREFERENCE_INVALID');
    }
    const posCreatedAtText = fulfillment_type === 'dine_in' && !isLocalFirstDineInV2
      ? String(identity.createdAt || '').trim()
      : '';
    const posCreatedAtMs = posCreatedAtText ? Date.parse(posCreatedAtText) : NaN;
    if (posCreatedAtText && !Number.isFinite(posCreatedAtMs)) {
      throw fail('The saved POS order creation time is invalid.', 'POS_CREATED_AT_INVALID');
    }
    const payload = {
      action: 'sync_pos_order',
      local_order_id: identity.syncOrderId,
      local_revision: identity.localRevision,
      ...(posCreatedAtText ? { pos_created_at: new Date(posCreatedAtMs).toISOString() } : {}),
      ...(isLocalFirstDineInV2 ? {
        dine_in_lifecycle_version: 2,
        catalog_lease_token: catalogLeaseToken
      } : {}),
      publication_id: snapshot.publicationId,
      version_id: snapshot.versionId,
      fulfillment_type,
      customer: { name: customerName, phone: customerPhone || null },
      notes: String(identity.notes || '').trim(),
      ...(proposedPaymentMethod ? { proposed_payment_method: proposedPaymentMethod } : {}),
      items
    };
    if (isRecord(identity.pendingPayment)) {
      if (fulfillment_type === 'delivery') {
        throw fail('Delivery payment must be collected by the Cashier after the Rider marks the order Delivered.', 'POS_PAYMENT_FULFILLMENT_INVALID');
      }
      const payment = identity.pendingPayment;
      const requestId = String(payment.requestId || payment.request_id || '');
      const amount = Number(payment.amount);
      const method = String(payment.method || payment.payment_method || '').toLowerCase();
      if (!UUID_RE.test(requestId) || !Number.isFinite(amount) || amount <= 0 ||
          !['cash','card','bank','wallet','other'].includes(method)) {
        throw fail('The saved payment collection request is invalid. Reopen the receipt and choose the payment method again.', 'POS_PAYMENT_REQUEST_INVALID');
      }
      payload.payment = { request_id: requestId, amount, payment_method: method };
    }
    if (delivery) payload.delivery = delivery;
    if (fulfillment_type === 'dine_in') {
      payload.table_reference = String(identity.tableId || identity.tableReference || '').trim() || null;
      payload.table_label_snapshot = String(identity.tableNumber || identity.tableLabel || '').trim() || null;
      payload.kitchen_timing = kitchenTiming;
    }
    return payload;
  }
  function stableJson(value) {
    if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
    if (isRecord(value)) return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
    return JSON.stringify(value) ?? "null";
  }
  function syncPayloadContentSignature(payload) {
    if (!isRecord(payload)) throw fail("A POS sync payload is required for content comparison.");
    const content={...payload};
    delete content.action; delete content.local_order_id; delete content.local_revision; delete content.payment;
    return stableJson(content);
  }
  function orderContentSignature(order,snapshot,branchId,dependencies) {
    return syncPayloadContentSignature(buildSyncPayload(order,snapshot,branchId,dependencies));
  }
  // The current Order API select projection omits line_kind. The database
  // CHECK constraint enforces mutually exclusive product/deal FK shapes; infer
  // only from a complete valid shape and reject any supplied type that disagrees.
  // Never guess a kind from a title, price, snapshot label or client-supplied value.
  function remoteOrderLineKind(line) {
    if (!isRecord(line)) return null;
    const explicit = String(line.line_kind || '').trim().toLowerCase();
    const productId = String(line.product_id || '').trim();
    const variantId = String(line.product_variant_id || '').trim();
    const dealId = String(line.deal_id || '').trim();
    const productShape = UUID_RE.test(productId) && UUID_RE.test(variantId) && !dealId;
    const dealShape = UUID_RE.test(dealId) && !productId && !variantId;
    if (explicit === 'product') return productShape ? 'product' : null;
    if (explicit === 'deal') return dealShape ? 'deal' : null;
    if (explicit) return null;
    if (productShape) return 'product';
    if (dealShape) return 'deal';
    return null;
  }

  function serverOrderMatchesSyncPayload(order,payload,serverOrder) {
    if (!isRecord(order)||!isRecord(payload)||!isRecord(serverOrder)) return false;
    const raw=isRecord(serverOrder.raw)?serverOrder.raw:serverOrder;
    const fulfillment=String(raw.fulfillment_type||serverOrder.fulfillmentType||"").toLowerCase();
    const table=String(raw.table_reference||serverOrder.TableID||"").trim();
    const tableLabel=String(raw.table_label_snapshot||serverOrder.TableNumber||"").trim();
    const name=String(raw.customer_name??serverOrder.customerName??"").trim();
    const phone=String(raw.customer_phone??serverOrder.phone??"").trim();
    const notes=String(raw.notes??serverOrder.notes??"").trim();
    const localFreeDelivery=payload.delivery?.free_delivery===true;
    const remoteFreeDelivery=raw.delivery_fee_waived===true;
    const localManualFee=payload.delivery?.manual_fee_override??null;
    const remoteManualFee=raw.delivery_fee_manual_override??null;
    if(localManualFee===null?remoteManualFee!==null:Number(remoteManualFee)!==Number(localManualFee))return false;
    if(payload.fulfillment_type==='delivery'){
      const remoteConfiguredFee=raw.delivery_fee_configured_area_snapshot;
      if(!Number.isFinite(Number(remoteConfiguredFee))||Number(remoteConfiguredFee)!==Number(payload.delivery?.fee_snapshot))return false;
      if(Number(raw.delivery_fee)!==Number(order.deliveryFee))return false;
      if(localFreeDelivery!==remoteFreeDelivery||(localFreeDelivery&&Number(raw.delivery_fee_before_waiver)!==Number(order.deliveryFeeBeforeWaiver)))return false;
    }
    if(fulfillment!==payload.fulfillment_type||table!==String(payload.table_reference||"").trim()||
       tableLabel!==String(payload.table_label_snapshot||"").trim()||name!==String(payload.customer?.name||"").trim()||
       phone!==String(payload.customer?.phone||"").trim()||notes!==String(payload.notes||"").trim()||
       String(raw.proposed_payment_method||"")!==String(payload.proposed_payment_method||"")||
       Number(serverOrder.total??raw.total)!==Number(order.total)) return false;
    const remoteItems=Array.isArray(raw.order_items)?raw.order_items:null;
    if(!remoteItems||remoteItems.length!==payload.items.length)return false;
    for(let i=0;i<payload.items.length;i++){
      const local=payload.items[i],remote=remoteItems[i];
      if(Number(local.quantity)!==Number(remote.quantity)||
         String(local.notes||"").trim()!==String(remote.item_notes||"").trim())return false;
      const remoteKind = remoteOrderLineKind(remote);
      if(local.kind==="product"&&remoteKind==="product"){
        const localModifiers=[];
        for(const group of (Array.isArray(local.modifiers)?local.modifiers:[]))
          for(const id of (Array.isArray(group.modifier_ids)?group.modifier_ids:[]))
            localModifiers.push(String(group.modifier_group_id)+":"+String(id));
        const remoteModifiers=[];
        for(const modifier of (Array.isArray(remote.order_item_modifiers)?remote.order_item_modifiers:[])){
          if(modifier.order_item_component_id||!modifier.modifier_group_id||!modifier.modifier_id)continue;
          for(let n=0;n<Math.max(1,Number(modifier.quantity)||1);n++)
            remoteModifiers.push(String(modifier.modifier_group_id)+":"+String(modifier.modifier_id));
        }
        localModifiers.sort();remoteModifiers.sort();
        if(String(local.product_id||"")!==String(remote.product_id||"")||
           String(local.product_variant_id||"")!==String(remote.product_variant_id||"")||
           stableJson(localModifiers)!==stableJson(remoteModifiers))return false;
        continue;
      }
      if(local.kind!=="deal"||remoteKind!=="deal"||
         String(local.deal_id||"")!==String(remote.deal_id||""))return false;
      const itemSnapshot=isRecord(remote.item_snapshot)?remote.item_snapshot:{};
      if(String(itemSnapshot.dealVariantId||"")!==String(local.deal_variant_id||""))return false;
      const localComponents=[];
      for(const group of (Array.isArray(local.component_groups)?local.component_groups:[])){
        const groupId=String(group.component_group_id||"");
        for(const component of (Array.isArray(group.components)?group.components:[])){
          const modifiers=[];
          for(const modifierGroup of (Array.isArray(component.modifiers)?component.modifiers:[]))
            for(const modifierId of (Array.isArray(modifierGroup.modifier_ids)?modifierGroup.modifier_ids:[]))
              modifiers.push(String(modifierGroup.modifier_group_id||"")+":"+String(modifierId));
          modifiers.sort();
          localComponents.push({
            groupId,
            optionId:String(component.component_option_id||""),
            productId:String(component.product_id||""),
            variantId:String(component.product_variant_id||""),
            modifiers
          });
        }
      }
      const remoteComponents=[];
      for(const component of (Array.isArray(remote.order_item_components)?remote.order_item_components:[])){
        const quantity=Math.max(1,Math.trunc(Number(component.quantity)||1));
        const snapshot=isRecord(component.component_snapshot)?component.component_snapshot:{};
        const modifiers=[];
        for(const modifier of (Array.isArray(component.order_item_modifiers)?component.order_item_modifiers:[])){
          if(!modifier.modifier_group_id||!modifier.modifier_id)continue;
          for(let n=0;n<Math.max(1,Number(modifier.quantity)||1);n++)
            modifiers.push(String(modifier.modifier_group_id)+":"+String(modifier.modifier_id));
        }
        modifiers.sort();
        for(let n=0;n<quantity;n++)remoteComponents.push({
          groupId:String(component.deal_component_id||""),
          optionId:String(snapshot.componentOptionId||""),
          productId:String(component.selected_product_id||""),
          variantId:String(component.selected_variant_id||""),
          modifiers
        });
      }
      const canonical=rows=>rows.map(row=>stableJson(row)).sort();
      if(stableJson(canonical(localComponents))!==stableJson(canonical(remoteComponents)))return false;
    }
    return true;
  }
  function acknowledgementMatches(request, response) {
    return !!response && response.ok === true &&
      String(response.local_order_id || '') === String(request.local_order_id || '') &&
      Number(response.local_revision) === Number(request.local_revision) &&
      typeof response.order_id === 'string' && UUID_RE.test(response.order_id);
  }
  function isRecoverableHttpStatus(status) {
    const value = Number(status);
    return !Number.isFinite(value) || value === 0 || value === 408 || value === 425 || value === 429 || value >= 500;
  }

  return Object.freeze({
    UUID_RE, ensureIdentity, nextRevision, normalizeFulfillment,
    buildSyncPayload, syncPayloadContentSignature, orderContentSignature,
    serverOrderMatchesSyncPayload, remoteOrderLineKind, acknowledgementMatches, isRecoverableHttpStatus
  });
});
