'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { X509Certificate, generateKeyPairSync, verify: verifySignature } = require('node:crypto');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const workerSource = fs.readFileSync(path.join(root, 'worker.mjs'), 'utf8');
const certificateBundle = fs.readFileSync(path.join(root, 'qz/digital-certificate.txt'), 'utf8');
const certificatePem = certificateBundle.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)[0];

test('public asset build includes only the approved POS browser assets', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-cloudflare.mjs')], { cwd: root });
  const files = [];
  const walk = (dir, prefix = '') => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) walk(path.join(dir, entry.name), relative);
    else files.push(relative);
  });
  walk(path.join(root, 'dist'));
  assert.deepEqual(files.sort(), [
    'assets/flame-chick-brand.svg','assets/flame-chick-receipt-mark.svg',
    'catalog-v3-adapter.js','catalog-v3-deal-view.js','catalog-v3.js',
    'index.html','media-url.js','order-outbox-dispatch.js','order-outbox-store.js','order-outbox.js','backup-restore.js',
    'payment-collection.js','qz-printing.js','qz/digital-certificate.txt',
    'sync-coordinator.js','sync-v3.js','dinein-offline-queue.js'
  ].sort());
  assert.equal(files.some((file) => file.startsWith('api/') || file.startsWith('tests/')), false);
});

test('public leaf certificate subject and issuer are the expected Flame Chick QZ certificates', () => {
  const cert = new X509Certificate(certificatePem);
  assert.match(cert.subject, /Flame Chick POS QZ Signing Certificate/);
  assert.match(cert.issuer, /Flame Chick QZ Signing Root CA 2026/);
  assert.equal((certificateBundle.match(/-----BEGIN CERTIFICATE-----/g) || []).length, 1);
});

test('Worker uses the exact POS signing route and current production Supabase backend', () => {
  assert.match(workerSource, /const SIGN_PATH = '\/api\/qz\/sign'/);
  assert.match(workerSource, /const CERTIFICATE_PATH = '\/qz\/digital-certificate\.txt'/);
  assert.match(workerSource, /https:\/\/adkrxfnawdiljhjaavnj\.supabase\.co/);
  assert.match(workerSource, /flame-chick-order-api\?view=staff_context/);
});

test('Worker caches signer keys per isolate and retries failed initialization', () => {
  assert.match(workerSource, /let signerMaterialPromise = null/);
  assert.match(workerSource, /if \(!signerMaterialPromise\)/);
  assert.match(workerSource, /Promise\.all\(\[/);
  assert.match(workerSource, /signerMaterialPromise = null;\s*throw error/);
  assert.match(workerSource, /getSignerMaterial\(env, request\)/);
  assert.match(workerSource, /signerMaterial\.privateKey/);
  assert.match(workerSource, /signerMaterial\.publicKey/);
});

test('Worker preserves all authorized POS roles, branch validation, RSA-SHA512 and certificate verification', () => {
  ['admin', 'owner', 'manager', 'cashier'].forEach((role) => assert.ok(workerSource.includes("'" + role + "'")));
  assert.match(workerSource, /staff\.branch_id/);
  assert.match(workerSource, /RSASSA-PKCS1-v1_5/);
  assert.match(workerSource, /SHA-512/);
  assert.match(workerSource, /crypto\.subtle\.verify/);
  assert.match(workerSource, /X-QZ-Signature-Verified/);
});

test('Worker enforces strict HTTPS origins, no-store, no-sniff, bounded bodies and request throttling', () => {
  assert.match(workerSource, /url\.protocol === 'https:'/);
  assert.match(workerSource, /url\.origin === value/);
  assert.match(workerSource, /!url\.port/);
  assert.match(workerSource, /262144/);
  assert.match(workerSource, /RATE_LIMIT_PER_MINUTE = 90/);
  assert.match(workerSource, /CF-Connecting-IP/);
  assert.match(workerSource, /Cache-Control/);
  assert.match(workerSource, /X-Content-Type-Options/);
});

test('Worker keeps private signer source out of the static asset allowlist', () => {
  const buildSource = fs.readFileSync(path.join(root, 'scripts/build-cloudflare.mjs'), 'utf8');
  assert.match(buildSource, /const PUBLIC_FILES = \[/);
  assert.doesNotMatch(buildSource, /api\/qz\/sign\.js/);
  assert.doesNotMatch(buildSource, /certificate-utils\.js/);
  assert.doesNotMatch(buildSource, /tests\//);
});

test('Wrangler config deploys the isolated Worker and routes only the signer through the Worker first', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'));
  assert.equal(config.name, 'flamechickpos');
  assert.equal(config.assets.binding, 'ASSETS');
  assert.deepEqual(config.assets.run_worker_first, ['/api/qz/sign']);
  assert.equal(config.assets.directory, './dist');
});


test('browser build includes the brand favicon and shared image resolver integration', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/assets\/flame-chick-receipt-mark\.svg">/);
  assert.match(html, /<img class="brand-logo" src="assets\/flame-chick-brand\.svg" alt="Flame Chick">/);
  assert.match(html, /id="navNewOrder" type="button"><img class="pos-tab-mark" src="\/assets\/flame-chick-receipt-mark\.svg"/);
  assert.match(html, /\.top-nav \.nav-btn \.pos-tab-mark/);
  assert.match(html, /<script src="\.\/media-url\.js"><\/script>/);
  assert.match(html, /function refreshCachedMenuInBackground\(\)/);
  assert.match(html, /void refreshCachedMenuInBackground\(\)/);
  assert.match(html, /function posPublicImageUrl\(path\)/);
  assert.match(html, /const src=posPublicImageUrl\(imagePath\)/);
  assert.match(html, /const url=posPublicImageUrl\(product\.imageCurrentPath\)/);
});


test('Dine-in review Version URL is enabled and its exact HTTPS origin is allowed by the QZ signer', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'));
  const reviewOrigin = 'https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev';
  assert.equal(config.name, 'flamechickpos');
  assert.equal(config.preview_urls, true);
  assert.ok(workerSource.includes("'" + reviewOrigin + "'"));
  assert.match(workerSource, /url\.protocol === 'https:'/);
  assert.match(workerSource, /url\.origin === value/);
  assert.match(workerSource, /!url\.port/);
});
