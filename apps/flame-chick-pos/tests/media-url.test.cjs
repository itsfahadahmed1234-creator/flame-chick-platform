'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const media = require('../media-url.js');

const base = 'https://adkrxfnawdiljhjaavnj.supabase.co/storage/v1/object/public/flame-chick-media/';

test('resolves published product image paths from the current catalog', () => {
  assert.equal(
    media.getPublicUrl('products/516bcc41-2709-458a-8346-5b52a165e690/9922a59f-8532-4472-b99f-433e0da3b817.webp'),
    base + 'products/516bcc41-2709-458a-8346-5b52a165e690/9922a59f-8532-4472-b99f-433e0da3b817.webp'
  );
});

test('resolves Admin-uploaded timestamped product, category, and deal paths', () => {
  assert.equal(
    media.getPublicUrl('products/516bcc41-2709-458a-8346-5b52a165e690/1764942000000-7b7a.webp'),
    base + 'products/516bcc41-2709-458a-8346-5b52a165e690/1764942000000-7b7a.webp'
  );
  assert.equal(
    media.getPublicUrl('categories/516bcc41-2709-458a-8346-5b52a165e690/category-image.png'),
    base + 'categories/516bcc41-2709-458a-8346-5b52a165e690/category-image.png'
  );
  assert.equal(
    media.getPublicUrl('deals/516bcc41-2709-458a-8346-5b52a165e690/deal-image.jpg'),
    base + 'deals/516bcc41-2709-458a-8346-5b52a165e690/deal-image.jpg'
  );
});

test('resolves legacy images paths and encodes individual path segments', () => {
  assert.equal(
    media.getPublicUrl('images/menu folder/family meal.webp'),
    base + 'images/menu%20folder/family%20meal.webp'
  );
});

test('preserves valid external HTTPS image URLs', () => {
  assert.equal(
    media.getPublicUrl('https://cdn.example.com/flame-chick/product.webp?version=2'),
    'https://cdn.example.com/flame-chick/product.webp?version=2'
  );
});

test('supports explicit Storage base and bucket configuration', () => {
  assert.equal(
    media.getPublicUrl('products/item.png', {
      supabaseUrl: 'https://project.example/',
      bucket: 'other-media'
    }),
    'https://project.example/storage/v1/object/public/other-media/products/item.png'
  );
});

test('rejects missing, unsafe, unsupported, and malformed paths', () => {
  for (const value of [
    '', null, undefined, 'javascript:alert(1)', 'http://cdn.example.com/image.png',
    '../products/item.png', 'products/../item.png', 'products//item.png',
    'private/item.png', 'products/item.gif', 'products/item.svg',
    'products/item.png?download=true', 'https://user:pass@cdn.example.com/image.png'
  ]) {
    assert.equal(media.getPublicUrl(value), '', String(value));
  }
});

test('rejects an invalid base URL or bucket name', () => {
  assert.equal(media.getPublicUrl('products/item.png', { supabaseUrl: 'http://project.example' }), '');
  assert.equal(media.getPublicUrl('products/item.png', { bucket: 'bad/bucket' }), '');
});
