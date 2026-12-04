import test from 'node:test';
import assert from 'node:assert/strict';
import contract from '../apps/flame-chick-website/js/catalog-v3.js';
import view from '../apps/flame-chick-website/js/catalog-v3-view.js';
import dealView from '../apps/flame-chick-website/js/catalog-v3-deal-view.js';
import fixture from './fixtures/catalog-v3-fixture.cjs';

const { IDS, createSnapshot } = fixture;
globalThis.FlameChickCatalogV3DealView = dealView;

test('builds menu categories and products only from validated stable IDs', () => {
  const snapshot = createSnapshot();
  const result = view.buildMenuViewModel(snapshot, { fulfilmentType: 'delivery' }, contract);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.schemaVersion, 3);
  assert.equal(result.branchId, IDS.branch);
  assert.deepEqual(result.categories.map(category => category.id), [IDS.menuCategory, IDS.drinkCategory]);
  const burgerCategory = result.categories.find(category => category.id === IDS.menuCategory);
  const drinkCategory = result.categories.find(category => category.id === IDS.drinkCategory);
  assert.ok(burgerCategory);
  assert.ok(drinkCategory);
  assert.equal(burgerCategory.products[0].id, IDS.product);
  assert.equal(burgerCategory.products[0].variants[0].id, IDS.variant);
  assert.equal(burgerCategory.products[0].variants[0].priceMinor, 55000);
  assert.equal(drinkCategory.products[0].id, IDS.drinkProduct);
  assert.equal(drinkCategory.products[0].variants[0].id, IDS.drinkVariant);
});

test('renders drink volume metadata and saved product kind', () => {
  const snapshot = createSnapshot();
  snapshot.products[1].productKind = 'DRINK';
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, true);
  const drink = result.categories.find(category => category.id === IDS.drinkCategory).products[0];
  assert.equal(drink.productKind, 'DRINK');
  assert.equal(drink.variants[0].label, 'Cola 500 ml');
  assert.equal(drink.variants[0].volumeKey, '500ML');
  assert.equal(drink.variants[0].volumeMl, 500);
});

test('hides a product outside its assigned global schedule using trusted database time', () => {
  const snapshot = createSnapshot();
  snapshot.productScheduleAssignments = [{
    assignmentId: '16000000-0000-4000-8000-000000000001',
    productId: IDS.drinkProduct,
    branchId: null,
    scheduleSetId: IDS.schedule
  }];
  snapshot.scheduleSets[0].windows.forEach(window => { window.effectiveFrom = '2027-01-01'; });
  const result = view.buildMenuViewModel(snapshot, {
    databaseNow: '2026-12-01T06:00:00.000Z'
  }, contract);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.categories.map(category => category.id), [IDS.menuCategory]);
});

test('branch product schedule overrides the global schedule', () => {
  const snapshot = createSnapshot();
  const branchScheduleId = '16000000-0000-4000-8000-000000000002';
  snapshot.scheduleSets.push({
    scheduleSetId: branchScheduleId,
    name: 'Branch closed window',
    timezone: 'Asia/Karachi',
    windows: snapshot.scheduleSets[0].windows.map((window, index) => ({
      ...window,
      windowId: '17000000-0000-4000-8000-00000000000' + String(index + 1),
      effectiveFrom: '2027-01-01'
    }))
  });
  snapshot.productScheduleAssignments = [
    {
      assignmentId: '16000000-0000-4000-8000-000000000003',
      productId: IDS.drinkProduct, branchId: null, scheduleSetId: IDS.schedule
    },
    {
      assignmentId: '16000000-0000-4000-8000-000000000004',
      productId: IDS.drinkProduct, branchId: IDS.branch, scheduleSetId: branchScheduleId
    }
  ];
  const result = view.buildMenuViewModel(snapshot, {
    databaseNow: '2026-12-01T06:00:00.000Z'
  }, contract);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.categories.map(category => category.id), [IDS.menuCategory]);
});

test('requires explicit branch choice when multiple branches exist', () => {
  const snapshot = createSnapshot();
  snapshot.branches.push({
    ...snapshot.branches[0],
    branchId: '16000000-0000-4000-8000-000000000001',
    branchCode: 'second',
    name: 'Second Branch'
  });
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BRANCH_SELECTION_REQUIRED');
});

test('rejects invalid fulfilment and marks disabled fulfilment as not orderable', () => {
  const snapshot = createSnapshot();
  assert.equal(view.buildMenuViewModel(snapshot, { fulfilmentType: 'courier' }, contract).code, 'FULFILMENT_INVALID');
  snapshot.branches[0].websiteDeliveryEnabled = false;
  const result = view.buildMenuViewModel(snapshot, { fulfilmentType: 'delivery' }, contract);
  assert.equal(result.ok, true);
  assert.equal(result.orderingEnabled, false);
});

test('omits unavailable products and variants using branch overlays', () => {
  const snapshot = createSnapshot();
  snapshot.branchProductAvailability.push({
    branchId: IDS.branch,
    productId: IDS.product,
    isAvailable: false
  });
  const productResult = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(productResult.ok, true);
  assert.deepEqual(productResult.categories.map(category => category.id), [IDS.drinkCategory]);
  assert.equal(productResult.categories[0].products[0].id, IDS.drinkProduct);

  const variantSnapshot = createSnapshot();
  variantSnapshot.branchVariantAvailability.push({
    branchId: IDS.branch,
    productId: IDS.product,
    productVariantId: IDS.variant,
    isAvailable: false
  });
  const variantResult = view.buildMenuViewModel(variantSnapshot, {}, contract);
  assert.equal(variantResult.ok, true);
  assert.deepEqual(variantResult.categories.map(category => category.id), [IDS.drinkCategory]);
  assert.equal(variantResult.categories[0].products[0].id, IDS.drinkProduct);
});

test('retains multiple variants without silently selecting one', () => {
  const snapshot = createSnapshot();
  const secondVariantId = '19000000-0000-4000-8000-000000000001';
  snapshot.productVariants.push({
    ...snapshot.productVariants[0],
    variantId: secondVariantId,
    sizeKey: 'LARGE',
    sizeLabel: 'Large',
    price: 750,
    sortOrder: 2
  });
  snapshot.modifierPriceRules.push({
    ...snapshot.modifierPriceRules[0],
    modifierPriceRuleId: '1a000000-0000-4000-8000-000000000001',
    productVariantId: secondVariantId,
    price: 100
  });
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, true);
  assert.equal(result.categories[0].products[0].variants.length, 2);
  assert.deepEqual(result.categories[0].products[0].variants.map(v => v.priceMinor), [55000, 75000]);
});

test('exposes modifier IDs and exact variant price map without calculating a cart total', () => {
  const result = view.buildMenuViewModel(createSnapshot(), {}, contract);
  const group = result.categories[0].products[0].modifierGroups[0];
  assert.equal(group.id, IDS.modifierGroup);
  assert.equal(group.modifiers[0].id, IDS.modifier);
  assert.equal(group.modifiers[0].pricesByVariantId[IDS.variant], 8000);
  assert.equal(Object.hasOwn(result, 'total'), false);
});

test('rejects invalid snapshots and missing validator instead of falling back to legacy data', () => {
  const bad = createSnapshot();
  bad.products[0].nameEn = '<img src=x onerror=alert(1)>';
  const invalid = view.buildMenuViewModel(bad, {}, { validateSnapshot: () => ({ ok: false, code: 'SNAPSHOT_INVALID' }) });
  assert.equal(invalid.ok, false);
  assert.equal(view.buildMenuViewModel(createSnapshot(), {}, {}).code, 'CONTRACT_UNAVAILABLE');
});

test('excludes variants that are not sellable as standalone menu items', () => {
  const snapshot = createSnapshot();
  snapshot.productVariants[0].standaloneSellable = false;
  snapshot.productVariants[0].price = null;
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, true);
  assert.deepEqual(result.categories.map(category => category.id), [IDS.drinkCategory]);
  assert.equal(result.categories[0].products[0].id, IDS.drinkProduct);
});

test('does not imply online ordering when no fulfilment method has been selected', () => {
  const snapshot = createSnapshot();
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, true);
  assert.equal(result.fulfilmentType, null);
  assert.equal(result.orderingEnabled, false);
});

test('formats integer minor units with the publication currency', () => {
  const formatted = view.formatMoney(55000, 'PKR', 'en-PK');
  assert.match(formatted, /550/);
  assert.match(formatted, /PKR|Rs/);
});

test('exposes the published category image path for menu categories only', () => {
  const snapshot = createSnapshot();
  snapshot.categories[0].imageCurrentPath = 'categories/20000000-0000-4000-8000-000000000001/banner.webp';
  snapshot.categories[1].imageCurrentPath = 'categories/20000000-0000-4000-8000-000000000002/deal.webp';
  const result = view.buildMenuViewModel(snapshot, {}, contract);
  assert.equal(result.ok, true, JSON.stringify(result));
  const burgerCategory = result.categories.find(category => category.id === IDS.menuCategory);
  const drinkCategory = result.categories.find(category => category.id === IDS.drinkCategory);
  assert.equal(burgerCategory.imagePath, 'categories/20000000-0000-4000-8000-000000000001/banner.webp');
  assert.equal(drinkCategory.imagePath, null);
  assert.equal(result.categories.some(category => category.id === IDS.dealCategory), false);
});
