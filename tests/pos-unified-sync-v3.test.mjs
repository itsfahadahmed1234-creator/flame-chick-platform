import test from 'node:test';
import assert from 'node:assert/strict';
import sync from '../apps/flame-chick-pos/sync-v3.js';
import contract from '../apps/flame-chick-website/js/catalog-v3.js';
import dealView from '../apps/flame-chick-website/js/catalog-v3-deal-view.js';
import fixture from './fixtures/catalog-v3-fixture.cjs';

const { IDS, createSnapshot, createCategoryBurgerSnapshot } = fixture;
const ORDER = '99000000-0000-4000-8000-000000000001';
const PAYMENT = 'aa000000-0000-4000-8000-000000000001';
function snapshot() {
  const value = createSnapshot();
  value.databaseNow = '2026-11-24T08:00:00.000Z';
  return value;
}
function baseOrder(overrides={}) {
  const s = snapshot();
  return {
    localOrderId: 'LOCAL-LEGACY-001',
    syncOrderId: ORDER,
    localRevision: 1,
    fulfillmentType: 'Takeaway',
    customerName: 'QA Counter',
    phone: '03000000000',
    items: [{itemId:IDS.variant,variantId:IDS.variant,productId:IDS.product,quantity:1,modifiers:[]}],
    subtotal: 550,
    catalogPublicationId: s.publicationId,
    catalogVersion: s.publicationNumber,
    ...overrides
  };
}

test('preserves legacy local receipt key while assigning a separate stable UUID sync identity',()=>{
  const order=sync.ensureIdentity({localOrderId:'LOCAL-OLD-1'},()=>ORDER);
  assert.equal(order.localOrderId,'LOCAL-OLD-1');
  assert.equal(order.syncOrderId,ORDER);
  assert.equal(order.localRevision,1);
  assert.equal(sync.ensureIdentity(order,()=>{throw Error('must not replace stable UUID')}).syncOrderId,ORDER);
});
test('increments revisions monotonically after edits without changing cloud identity',()=>{
  const old={syncOrderId:ORDER,localRevision:8};
  const next=sync.ensureIdentity({syncOrderId:ORDER,localRevision:sync.nextRevision(old,old)},()=>{throw Error('unexpected UUID')});
  assert.equal(next.syncOrderId,ORDER);
  assert.equal(next.localRevision,9);
});
test('maps Delivery, Takeaway and Dine-in to canonical API fulfillment codes',()=>{
  assert.equal(sync.normalizeFulfillment('Delivery'),'delivery');
  assert.equal(sync.normalizeFulfillment('Takeaway'),'pickup');
  assert.equal(sync.normalizeFulfillment('Dine-in'),'dine_in');
  assert.throws(()=>sync.normalizeFulfillment('WhatsApp'));
});
test('builds a product payload using only V3 IDs and selected modifier group IDs',()=>{
  const s=snapshot();
  const order=baseOrder({items:[{
    itemId:IDS.variant,variantId:IDS.variant,productId:IDS.product,quantity:2,
    modifiers:[{groupId:IDS.modifierGroup,modifierId:IDS.modifier}]
  }]});
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView});
  assert.equal(payload.action,'sync_pos_order');
  assert.equal(payload.local_order_id,ORDER);
  assert.equal(payload.local_revision,1);
  assert.equal(payload.fulfillment_type,'pickup');
  assert.equal(payload.publication_id,s.publicationId);
  assert.deepEqual(payload.items[0],{
    kind:'product',product_id:IDS.product,product_variant_id:IDS.variant,quantity:2,notes:'',
    modifiers:[{modifier_group_id:IDS.modifierGroup,modifier_ids:[IDS.modifier]}]
  });
  assert.equal(Object.hasOwn(payload,'subtotal'),false);
});
test('builds exact V3 deal variant and fixed component selections',()=>{
  const s=snapshot();
  const order=baseOrder({items:[{dealId:IDS.deal,dealVariantId:IDS.dealVariant,quantity:1,componentGroups:[]}]});
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView});
  assert.equal(payload.items[0].kind,'deal');
  assert.equal(payload.items[0].deal_id,IDS.deal);
  assert.equal(payload.items[0].deal_variant_id,IDS.dealVariant);
  assert.deepEqual(payload.items[0].component_groups.map(g=>g.component_group_id),[IDS.componentGroup,IDS.drinkComponentGroup]);
  assert.deepEqual(payload.items[0].component_groups.map(g=>g.components[0].component_option_id),[IDS.componentOption,IDS.drinkComponentOption]);
});
test('allows a valid out-of-hours deal override only for authorised POS staff roles',()=>{
  const s=snapshot();
  s.scheduleSets[0].windows=s.scheduleSets[0].windows.map(window=>({
    ...window,localStart:'10:00:00',localEnd:'11:00:00',isAllDay:false
  }));
  const order=baseOrder({items:[{
    dealId:IDS.deal,dealVariantId:IDS.dealVariant,quantity:1,componentGroups:[]
  }]});
  assert.throws(
    ()=>sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView,staffRole:'rider'}),
    error=>error.code==='POS_DEAL_UNAVAILABLE'
  );
  assert.throws(
    ()=>sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView}),
    error=>error.code==='POS_DEAL_UNAVAILABLE'
  );
  for(const staffRole of ['admin','owner','manager','cashier']){
    const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView,staffRole});
    assert.equal(payload.items[0].kind,'deal');
    assert.equal(payload.items[0].deal_id,IDS.deal);
    // The browser only carries IDs/choices; the authenticated Order API
    // generates the override audit snapshot after rechecking the role/time.
    assert.equal(Object.hasOwn(payload.items[0],'posScheduleOverride'),false);
  }
  const unavailable=snapshot();
  unavailable.scheduleSets[0].windows=unavailable.scheduleSets[0].windows.map(window=>({
    ...window,localStart:'10:00:00',localEnd:'11:00:00',isAllDay:false
  }));
  unavailable.branchDealAvailability.push({branchId:IDS.branch,dealId:IDS.deal,isAvailable:false});
  assert.throws(
    ()=>sync.buildSyncPayload(order,unavailable,IDS.branch,{contract,dealView,staffRole:'cashier'}),
    error=>error.code==='POS_DEAL_UNAVAILABLE'
  );
});

test('requires review rather than syncing a stale publication',()=>{
  const s=snapshot();
  assert.throws(()=>sync.buildSyncPayload(baseOrder({catalogVersion:99}),s,IDS.branch,{contract,dealView}),e=>e.code==='POS_CATALOG_STALE');
});
test('adds full payment as a separate idempotent request for Takeaway/Dine-in',()=>{
  const s=snapshot();
  const order=baseOrder({pendingPayment:{requestId:PAYMENT,amount:550,method:'cash'}});
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView});
  assert.deepEqual(payload.payment,{request_id:PAYMENT,amount:550,payment_method:'cash'});
  assert.equal(sync.acknowledgementMatches(payload,{ok:true,local_order_id:ORDER,local_revision:1,order_id:'99000000-0000-4000-8000-000000000002'}),true);
  assert.equal(sync.acknowledgementMatches(payload,{ok:true,local_order_id:ORDER,local_revision:2,order_id:'99000000-0000-4000-8000-000000000002'}),false);
});
test('builds Delivery with a published area ID and never collects payment at Rider delivery time',()=>{
  const s=snapshot();
  const areaId='bb000000-0000-4000-8000-000000000001';
  const order=baseOrder({
    fulfillmentType:'Delivery',area:'Gulshan',deliveryAreaId:areaId,
    address:'House 10, Gulshan, Karachi',deliveryInstructions:'Ring bell',
    deliveryFee:100,deliveryFeeBeforeWaiver:null,total:650
  });
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView});
  assert.equal(payload.fulfillment_type,'delivery');
  assert.deepEqual(payload.delivery,{
    selection_type:'listed_area',area_id:areaId,other_locality:null,
    address:'House 10, Gulshan, Karachi',instructions:'Ring bell',
    free_delivery:false,fee_snapshot:100
  });
  const waivedPayload=sync.buildSyncPayload({...order,deliveryFeeWaived:true,deliveryFeeBeforeWaiver:100,deliveryFee:0,total:550},s,IDS.branch,{contract,dealView});
  assert.equal(waivedPayload.delivery.free_delivery,true);
  assert.equal(waivedPayload.delivery.fee_snapshot,100);
  assert.throws(()=>sync.buildSyncPayload({...order,deliveryFee:undefined,deliveryFeeBeforeWaiver:undefined},s,IDS.branch,{contract,dealView}),e=>e.code==='POS_DELIVERY_FEE_SNAPSHOT_INVALID');
  assert.equal(Object.hasOwn(payload,'payment'),false);
  assert.throws(()=>sync.buildSyncPayload({...order,pendingPayment:{requestId:PAYMENT,amount:550,method:'cash'}},s,IDS.branch,{contract,dealView}),e=>e.code==='POS_PAYMENT_FULFILLMENT_INVALID');
});
test('Manual Delivery Charge replaces the configured fee while blank falls back to the selected area',()=>{
  const s=snapshot();
  const areaId='bb000000-0000-4000-8000-000000000001';
  const base={
    fulfillmentType:'Delivery',area:'Gulshan',deliveryAreaId:areaId,
    address:'House 10, Gulshan, Karachi',deliveryInstructions:'Ring bell',
    deliveryFee:17.5,deliveryAreaFeeSnapshot:100,manualDeliveryCharge:17.5,
    deliveryFeeWaived:false,deliveryFeeBeforeWaiver:null,total:567.5
  };
  const payload=sync.buildSyncPayload(baseOrder(base),s,IDS.branch,{contract,dealView});
  assert.deepEqual(payload.delivery,{
    selection_type:'listed_area',area_id:areaId,other_locality:null,
    address:'House 10, Gulshan, Karachi',instructions:'Ring bell',
    free_delivery:false,fee_snapshot:100,manual_fee_override:17.5
  });
  assert.equal(payload.delivery_fee,undefined);
  assert.equal(Object.hasOwn(payload,'delivery_fee'),false);

  const remote={total:567.5,raw:{
    fulfillment_type:'delivery',table_reference:'',table_label_snapshot:'',
    customer_name:'QA Counter',customer_phone:'03000000000',notes:'',
    proposed_payment_method:'cod',delivery_fee:17.5,
    delivery_fee_manual_override:17.5,delivery_fee_configured_area_snapshot:100,
    order_items:[{line_kind:'product',product_id:IDS.product,product_variant_id:IDS.variant,
      quantity:1,item_notes:null,order_item_modifiers:[]}]
  }};
  assert.equal(sync.serverOrderMatchesSyncPayload(baseOrder(base),payload,remote),true);
  assert.equal(sync.serverOrderMatchesSyncPayload(baseOrder(base),payload,{
    ...remote,raw:{...remote.raw,delivery_fee_manual_override:100}
  }),false);

  const zero={...base,deliveryFee:0,manualDeliveryCharge:0,total:550};
  const zeroPayload=sync.buildSyncPayload(baseOrder(zero),s,IDS.branch,{contract,dealView});
  assert.equal(zeroPayload.delivery.manual_fee_override,0);
  assert.equal(zeroPayload.delivery.free_delivery,false);

  const noManual={...base,deliveryFee:100,deliveryAreaFeeSnapshot:100,manualDeliveryCharge:null,total:650};
  const fallback=sync.buildSyncPayload(baseOrder(noManual),s,IDS.branch,{contract,dealView});
  assert.equal(fallback.delivery.fee_snapshot,100);
  assert.equal(Object.hasOwn(fallback.delivery,'manual_fee_override'),false);

  assert.throws(
    ()=>sync.buildSyncPayload(baseOrder({...base,deliveryFee:20}),s,IDS.branch,{contract,dealView}),
    error=>error.code==='POS_DELIVERY_MANUAL_OVERRIDE_INVALID'
  );
  assert.throws(
    ()=>sync.buildSyncPayload(baseOrder({...base,deliveryFeeWaived:true}),s,IDS.branch,{contract,dealView}),
    error=>error.code==='POS_DELIVERY_MANUAL_OVERRIDE_INVALID'
  );
});

test('lost-response retries are safe and acknowledgement must match identity plus revision',()=>{
  const s=snapshot();
  const payload=sync.buildSyncPayload(baseOrder(),s,IDS.branch,{contract,dealView});
  assert.equal(sync.acknowledgementMatches(payload,{ok:true,local_order_id:ORDER,local_revision:1,order_id:'99000000-0000-4000-8000-000000000002'}),true);
  assert.equal(sync.isRecoverableHttpStatus(503),true);
  assert.equal(sync.isRecoverableHttpStatus(409),false);
});


test('POS synchronizes customer-selected Chicken Burgers variants with repeat caps and zero surcharge', () => {
  const s = createCategoryBurgerSnapshot({ quantity: 2, allowRepeat: true });
  s.databaseNow = '2026-11-24T08:00:00.000Z';
  const order = baseOrder({
    catalogPublicationId: s.publicationId,
    catalogVersion: s.publicationNumber,
    items: [{
      dealId: IDS.deal, dealVariantId: IDS.dealVariant, quantity: 1,
      componentGroups: [
        { componentGroupId: IDS.componentGroup, components: [{
          componentOptionId: IDS.injectorVariant, productId: IDS.injectorProduct,
          productVariantId: IDS.injectorVariant, quantity: 2, modifiers: []
        }] }
      ]
    }]
  });
  const payload = sync.buildSyncPayload(order, s, IDS.branch, { contract, dealView });
  const burger = payload.items[0].component_groups.find(group => group.component_group_id === IDS.componentGroup);
  assert.equal(burger.components.length, 2);
  assert.ok(burger.components.every(item =>
    item.component_option_id === IDS.injectorVariant &&
    item.product_id === IDS.injectorProduct &&
    item.product_variant_id === IDS.injectorVariant));
  assert.equal(payload.items[0].component_groups.find(group => group.component_group_id === IDS.drinkComponentGroup).components.length, 1);
});


test('new Dine-in requests always use immediate kitchen timing and omit retired schedule fields', () => {
  const s = snapshot();
  const order = baseOrder({
    fulfillmentType: 'Dine-in',
    phone: '',
    tableId: 'T3',
    tableNumber: 'Table 3',
    kitchenTiming: 'schedule',
    arrivalTime: '2026-12-16T12:00:00.000Z',
    prepareAt: '2026-12-16T11:30:00.000Z'
  });
  const payload = sync.buildSyncPayload(order, s, IDS.branch, { contract, dealView });
  assert.equal(payload.kitchen_timing, 'now');
  assert.equal(Object.hasOwn(payload, 'scheduled_for'), false);
  assert.equal(Object.hasOwn(payload, 'prepare_at'), false);
});

test('content signature ignores local revision/payment request but detects content changes',()=>{
  const s=snapshot(),order=baseOrder({fulfillmentType:'Dine-in',phone:'',tableId:'T3',tableNumber:'Table 3'});
  const first=sync.orderContentSignature(order,s,IDS.branch,{contract,dealView});
  const paymentRetry=sync.orderContentSignature({...order,localRevision:2,pendingPayment:{requestId:PAYMENT,amount:550,method:'cash'}},s,IDS.branch,{contract,dealView});
  const edited=sync.orderContentSignature({...order,items:[{...order.items[0],quantity:2}]},s,IDS.branch,{contract,dealView});
  assert.equal(paymentRetry,first);
  assert.notEqual(edited,first);
});

test('local-first Dine-in V2 sends a server-signed catalog lease, not browser timestamps',()=>{
  const s=snapshot();
  const order=baseOrder({
    fulfillmentType:'Dine-in',
    dineInLifecycleVersion:2,
    dineInBranchId:IDS.branch,
    catalogLeaseToken:'server-signed-catalog-lease-token-for-test',
    createdAt:'2026-11-24T08:01:00.000Z',
    phone:'',
    tableId:'T3',
    tableNumber:'Table 3'
  });
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView,staffRole:'cashier'});
  assert.equal(payload.fulfillment_type,'dine_in');
  assert.equal(payload.dine_in_lifecycle_version,2);
  assert.equal(payload.catalog_lease_token,order.catalogLeaseToken);
  assert.equal(Object.hasOwn(payload,'catalog_database_now'),false);
  assert.equal(Object.hasOwn(payload,'pos_created_at'),false);
  assert.equal(payload.publication_id,s.publicationId);
  assert.equal(payload.table_reference,'T3');
});

test('local-first Dine-in V2 fails closed without its signed catalog lease',()=>{
  const s=snapshot();
  const order=baseOrder({
    fulfillmentType:'Dine-in',
    dineInLifecycleVersion:2,
    dineInBranchId:IDS.branch,
    createdAt:'2026-11-24T08:01:00.000Z',
    phone:'',
    tableId:'T3',
    tableNumber:'Table 3'
  });
  assert.throws(
    ()=>sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView,staffRole:'cashier'}),
    error=>error.code==='POS_DINEIN_CATALOG_LEASE_MISSING'
  );
});

test('server Dine-in comparison detects changed product variant, quantity and total',()=>{
  const s=snapshot(),order=baseOrder({fulfillmentType:'Dine-in',phone:'',tableId:'T3',tableNumber:'Table 3',total:550});
  const payload=sync.buildSyncPayload(order,s,IDS.branch,{contract,dealView});
  const server={total:550,raw:{
    fulfillment_type:'dine_in',table_reference:'T3',table_label_snapshot:'Table 3',
    customer_name:'QA Counter',customer_phone:null,notes:null,total:550,
    order_items:[{line_kind:'product',product_id:IDS.product,product_variant_id:IDS.variant,
      quantity:1,item_notes:null,order_item_modifiers:[]}]
  }};
  assert.equal(sync.serverOrderMatchesSyncPayload(order,payload,server),true);
  assert.equal(sync.serverOrderMatchesSyncPayload(order,{...payload,items:[{...payload.items[0],quantity:2}]},server),false);
  assert.equal(sync.serverOrderMatchesSyncPayload({...order,total:551},payload,server),false);
});
