'use strict';

const IDS = Object.freeze({
  branch: '10000000-0000-4000-8000-000000000001',
  menuCategory: '20000000-0000-4000-8000-000000000001',
  dealCategory: '20000000-0000-4000-8000-000000000002',
  drinkCategory: '20000000-0000-4000-8000-000000000003',
  product: '30000000-0000-4000-8000-000000000001',
  ogCrunchProduct: '31000000-0000-4000-8000-000000000001',
  injectorProduct: '31000000-0000-4000-8000-000000000002',
  nashvilleFireProduct: '31000000-0000-4000-8000-000000000003',
  ogCrunchVariant: '41000000-0000-4000-8000-000000000001',
  injectorVariant: '41000000-0000-4000-8000-000000000002',
  nashvilleFireVariant: '41000000-0000-4000-8000-000000000003',
  drinkProduct: '30000000-0000-4000-8000-000000000002',
  variant: '40000000-0000-4000-8000-000000000001',
  drinkVariant: '40000000-0000-4000-8000-000000000002',
  modifierGroup: '50000000-0000-4000-8000-000000000001',
  modifier: '60000000-0000-4000-8000-000000000001',
  assignment: '70000000-0000-4000-8000-000000000001',
  priceRule: '80000000-0000-4000-8000-000000000001',
  drink: '90000000-0000-4000-8000-000000000001',
  dealCollection: 'a0000000-0000-4000-8000-000000000001',
  deal: 'b0000000-0000-4000-8000-000000000001',
  dealVariant: 'c0000000-0000-4000-8000-000000000001',
  componentGroup: 'd0000000-0000-4000-8000-000000000001',
  drinkComponentGroup: 'd0000000-0000-4000-8000-000000000002',
  componentOption: 'e0000000-0000-4000-8000-000000000001',
  drinkComponentOption: 'e0000000-0000-4000-8000-000000000002',
  dealVariantOption: 'f0000000-0000-4000-8000-000000000001',
  drinkDealVariantOption: 'f0000000-0000-4000-8000-000000000002',
  schedule: '11000000-0000-4000-8000-000000000001',
  window: '12000000-0000-4000-8000-000000000001',
  dealSchedule: '13000000-0000-4000-8000-000000000001',
  productSchedule: '17000000-0000-4000-8000-000000000001'
});

function createSnapshot() {
  const id = IDS;
  return {
    schemaVersion: 3,
    publishedAt: '2026-11-22T10:00:00.000Z',
    restaurantId: '14000000-0000-4000-8000-000000000001',
    restaurantSlug: 'flame-chick',
    settings: {
      restaurant_name: 'Flame Chick',
      currency_code: 'PKR',
      timezone: 'Asia/Karachi'
    },
    branches: [{
      branchId: id.branch, branchCode: 'main', name: 'Main Branch',
      address: null, phone: null, timezone: 'Asia/Karachi',
      websiteOrderingEnabled: true, websiteDeliveryEnabled: true, websitePickupEnabled: true
    }],
    categories: [
      { categoryId: id.menuCategory, legacyId: null, categoryKind: 'menu', nameEn: 'Burgers', nameUr: null, sortOrder: 1, categoryFolderKey: null, imageCurrentPath: null, imagePreviousPath: null },
      { categoryId: id.dealCategory, legacyId: null, categoryKind: 'deal', nameEn: 'Deals', nameUr: null, sortOrder: 2, categoryFolderKey: null, imageCurrentPath: null, imagePreviousPath: null },
      { categoryId: id.drinkCategory, legacyId: null, categoryKind: 'menu', nameEn: 'Drinks', nameUr: null, sortOrder: 3, categoryFolderKey: null, imageCurrentPath: null, imagePreviousPath: null }
    ],
    subcategories: [],
    products: [
      {
        productId: id.product, productKind: 'BURGER', categoryId: id.menuCategory, subcategoryId: null,
        legacyId: null, nameEn: 'Classic Burger', nameUr: null,
        descriptionEn: null, descriptionUr: null, imageFolderKey: null, imageGroupId: null,
        imagePublished: false, imageExtension: null, imageCurrentPath: null,
        imagePreviousPath: null, imagePreviousExtension: null, featured: false,
        sortOrder: 1, available: true
      },
      {
        productId: id.drinkProduct, productKind: 'DRINK', categoryId: id.drinkCategory, subcategoryId: null,
        legacyId: null, nameEn: 'Cola', nameUr: null,
        descriptionEn: null, descriptionUr: null, imageFolderKey: null, imageGroupId: null,
        imagePublished: false, imageExtension: null, imageCurrentPath: null,
        imagePreviousPath: null, imagePreviousExtension: null, featured: false,
        sortOrder: 1, available: true
      }
    ],
    productVariants: [
      {
        variantId: id.variant, productId: id.product, legacyId: null,
        sizeKey: 'REGULAR', sizeLabel: 'Regular', variantKind: 'standard',
        price: 550, packQuantity: null, packUnit: null, standaloneSellable: true,
        sortOrder: 1, available: true
      },
      {
        variantId: id.drinkVariant, productId: id.drinkProduct, legacyId: null,
        sizeKey: '500ML', sizeLabel: '500 ml', variantKind: 'standard',
        price: 150, packQuantity: null, packUnit: null, standaloneSellable: true,
        sortOrder: 1, available: true
      }
    ],
    modifierGroups: [{
      modifierGroupId: id.modifierGroup, legacyId: null, nameEn: 'Cheese',
      nameUr: null, standaloneOnly: false, selectionMode: 'ONE_OPTIONAL',
      minSelect: 0, maxSelect: 1, sortOrder: 1
    }],
    modifiers: [{
      modifierId: id.modifier, modifierGroupId: id.modifierGroup, legacyId: null,
      nameEn: 'Extra Cheese', nameUr: null, priceMode: 'BY_SIZE',
      fixedPrice: null, sortOrder: 1
    }],
    modifierGroupAssignments: [{
      assignmentId: id.assignment, modifierGroupId: id.modifierGroup,
      productId: id.product, sortOrder: 1
    }],
    modifierPriceRules: [{
      modifierPriceRuleId: id.priceRule, modifierId: id.modifier,
      modifierGroupId: id.modifierGroup, productId: id.product,
      productVariantId: id.variant, price: 80
    }],
    drinkOptions: [{
      drinkOptionId: id.drink, productVariantId: id.drinkVariant, legacyId: null,
      displayName: 'Cola 500 ml', displayNameUr: null, volumeKey: '500ML',
      volumeMl: 500, sortOrder: 1
    }],
    dealCollections: [{
      dealCollectionId: id.dealCollection, categoryId: id.dealCategory,
      scheduleSetId: id.schedule, nameEn: 'Meal Deals', nameUr: null, sortOrder: 1
    }],
    deals: [{
      dealId: id.deal, dealCollectionId: id.dealCollection, legacyId: null,
      title: 'Burger Meal', titleUr: null, descriptionEn: null, descriptionUr: null,
      legacyBundlePrice: null, imageCurrentPath: null, imagePreviousPath: null,
      featured: false, sortOrder: 1, available: true
    }],
    dealVariants: [{
      dealVariantId: id.dealVariant, dealId: id.deal, variantKey: 'REGULAR',
      labelEn: 'Regular', labelUr: null, pricingMode: 'FIXED_BUNDLE',
      basePrice: 750, sortOrder: 1
    }],
    dealComponentGroups: [
      {
        componentGroupId: id.componentGroup, dealId: id.deal,
        nameEn: 'Choose your burger', nameUr: null, minUnits: 1, maxUnits: 1,
        allowRepeatOption: false, maxUnitsPerOption: null, sortOrder: 1
      },
      {
        componentGroupId: id.drinkComponentGroup, dealId: id.deal,
        nameEn: 'Choose your drink', nameUr: null, minUnits: 1, maxUnits: 1,
        allowRepeatOption: false, maxUnitsPerOption: null, sortOrder: 2
      }
    ],
    dealComponentOptions: [
      {
        componentOptionId: id.componentOption, dealId: id.deal,
        componentGroupId: id.componentGroup, productId: id.product,
        productVariantId: id.variant, sortOrder: 1
      },
      {
        componentOptionId: id.drinkComponentOption, dealId: id.deal,
        componentGroupId: id.drinkComponentGroup, productId: id.drinkProduct,
        productVariantId: id.drinkVariant, sortOrder: 1
      }
    ],
    dealVariantComponentOptions: [
      {
        dealVariantComponentOptionId: id.dealVariantOption, dealId: id.deal,
        dealVariantId: id.dealVariant, componentOptionId: id.componentOption,
        pricingTreatment: 'INCLUDED', unitSurcharge: 0,
        maxQuantityPerDeal: 1, sortOrder: 1
      },
      {
        dealVariantComponentOptionId: id.drinkDealVariantOption, dealId: id.deal,
        dealVariantId: id.dealVariant, componentOptionId: id.drinkComponentOption,
        pricingTreatment: 'INCLUDED', unitSurcharge: 0,
        maxQuantityPerDeal: 1, sortOrder: 1
      }
    ],
    scheduleSets: [{
      scheduleSetId: id.schedule, name: 'Always', timezone: 'Asia/Karachi',
      windows: Array.from({ length: 7 }, (_, index) => ({
        windowId: '12000000-0000-4000-8000-00000000000' + String(index + 1),
        windowKind: 'WEEKLY', weekdayIso: index + 1,
        localStart: null, localEnd: null, isAllDay: true,
        startsAt: null, endsAt: null, effectiveFrom: null, effectiveTo: null
      }))
    }],
    dealScheduleAssignments: [{
      assignmentId: id.dealSchedule, dealId: id.deal, branchId: null,
      scheduleSetId: id.schedule
    }],
    productScheduleAssignments: [],
    branchProductAvailability: [],
    branchVariantAvailability: [],
    branchDealAvailability: [],
    deliveryAreas: [],
    promotions: [],
    versionId: 'sha256:' + 'a'.repeat(64),
    publicationId: '15000000-0000-4000-8000-000000000001',
    publicationNumber: 1,
    draftRevision: 1,
    pricingEngineVersion: '1',
    snapshotSha256: 'a'.repeat(64)
  };
}


function createCategoryBurgerSnapshot({ quantity = 1, allowRepeat = false, maxPerChoice = null } = {}) {
  const snapshot = createSnapshot();
  const category = snapshot.categories.find(row => row.categoryId === IDS.menuCategory);
  category.nameEn = 'Chicken Burgers';

  const placeholder = snapshot.products.find(row => row.productId === IDS.product);
  placeholder.nameEn = 'Burger';
  const placeholderVariant = snapshot.productVariants.find(row => row.variantId === IDS.variant);
  placeholderVariant.sizeKey = 'INCLUDED';
  placeholderVariant.sizeLabel = 'Included';
  placeholderVariant.price = null;
  placeholderVariant.standaloneSellable = false;

  const products = [
    { productId: IDS.ogCrunchProduct, nameEn: 'OG Crunch', sortOrder: 1, variantId: IDS.ogCrunchVariant, price: 599 },
    { productId: IDS.injectorProduct, nameEn: 'The Injector', sortOrder: 2, variantId: IDS.injectorVariant, price: 649 },
    { productId: IDS.nashvilleFireProduct, nameEn: 'Nashville Fire', sortOrder: 3, variantId: IDS.nashvilleFireVariant, price: 699 }
  ];
  for (const item of products) {
    snapshot.products.push({
      productId: item.productId, productKind: 'BURGER', categoryId: IDS.menuCategory, subcategoryId: null,
      legacyId: null, nameEn: item.nameEn, nameUr: null, descriptionEn: null, descriptionUr: null,
      imageFolderKey: null, imageGroupId: null, imagePublished: false, imageExtension: null,
      imageCurrentPath: null, imagePreviousPath: null, imagePreviousExtension: null,
      featured: false, sortOrder: item.sortOrder, available: true
    });
    snapshot.productVariants.push({
      variantId: item.variantId, productId: item.productId, legacyId: null,
      sizeKey: 'REGULAR', sizeLabel: 'Regular', variantKind: 'standard',
      price: item.price, packQuantity: null, packUnit: null, standaloneSellable: true,
      sortOrder: 1, available: true
    });
  }

  const burgerGroup = snapshot.dealComponentGroups.find(row => row.componentGroupId === IDS.componentGroup);
  burgerGroup.minUnits = quantity;
  burgerGroup.maxUnits = quantity;
  burgerGroup.allowRepeatOption = allowRepeat;
  burgerGroup.maxUnitsPerOption = allowRepeat ? (maxPerChoice ?? quantity) : null;
  const burgerMapping = snapshot.dealVariantComponentOptions.find(row => row.componentOptionId === IDS.componentOption);
  burgerMapping.maxQuantityPerDeal = allowRepeat ? (maxPerChoice ?? quantity) : 1;
  return snapshot;
}

module.exports = { IDS, createSnapshot, createCategoryBurgerSnapshot };
