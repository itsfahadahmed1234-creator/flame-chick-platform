import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const adminSource = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const bootstrapStart = adminSource.indexOf("async function bootstrap()");
const bootstrapEnd = adminSource.indexOf("\nasync function loadAll()", bootstrapStart);
const bootstrap = adminSource.slice(bootstrapStart, bootstrapEnd);

test("Admin and Owner bootstrap enables the primary editor and keeps Catalog V3 Draft separate", () => {
  assert.ok(bootstrapStart >= 0 && bootstrapEnd > bootstrapStart);
  assert.match(bootstrap, /!\["admin","owner"\]\.includes\(context\.actor_role\)/);
  assert.match(bootstrap, /const allowed=\["dashboard","staff","catalog-v3","delivery","menu","categories","deals","modifiers"\]\.includes\(button\.dataset\.page\);/);
  assert.match(bootstrap, /nav\("dashboard"\)/);
  assert.match(adminSource, /const primaryCatalogPages=\["menu","categories","deals","modifiers"\]/);
  assert.match(adminSource, /if\(primaryCatalogPages\.includes\(p\)\)openPrimaryCatalog\(p\)/);
  assert.match(adminSource, /if\(p==="catalog-v3"\)openCatalogV3\(\)/);
  assert.match(adminSource, /if\(p==="dashboard"\)loadDashboard\(\)\.catch/);
});

test("orders, promotional website images and website settings remain gated", () => {
  assert.match(bootstrap, /const allowed=\["dashboard","staff","catalog-v3","delivery","menu","categories","deals","modifiers"\]\.includes\(button\.dataset\.page\);/);
  for (const page of ["orders", "media", "settings"]) {
    assert.ok(!["dashboard", "staff", "catalog-v3", "delivery", "menu", "categories", "deals", "modifiers"].includes(page), page + " remains disabled");
  }
});

test("main catalog tabs share the primary page root, not the Catalog V3 Draft root", () => {
  const html = readFileSync("apps/flame-chick-admin/index.html", "utf8");
  assert.match(adminSource, /const pageId=primaryCatalogPages\.includes\(p\)\?"menu":p/);
  assert.match(html, /id="primaryCatalogRoot"/);
  assert.match(html, /id="page-catalog-v3"/);
  assert.match(html, /data-page="catalog-v3"[^>]*>.*Catalog V3 draft/);
  assert.match(html, /nav-label">OVERVIEW/);
  assert.match(html, /nav-label">MENU MANAGEMENT/);
  assert.match(html, /nav-label">OPERATIONS/);
  assert.match(html, /nav-label">TEAM/);
  assert.match(html, /nav-label">ADVANCED/);
  assert.doesNotMatch(html, /data-page="drinks"|data-page="orders"|data-page="media"|data-page="settings"/);
});

test("dashboard reads use the authenticated Staff Admin action", () => {
  const start = adminSource.indexOf("async function loadDashboard()");
  const end = adminSource.indexOf("\nfunction percentChange", start);
  assert.ok(start >= 0 && end > start);
  const route = adminSource.slice(start, end);
  assert.match(route, /staffApi\("POST",null,\{action:"dashboard_summary",payload:body\}\)/);
  assert.doesNotMatch(route, /db\("rpc\//);
});

test("delivery-area editor refreshes only protected delivery configuration after saving", () => {
  const editorStart = adminSource.indexOf("function openEditor(");
  const editorEnd = adminSource.indexOf("\nfunction closeEditor", editorStart);
  const areaStart = adminSource.indexOf("function editArea(id)");
  const areaEnd = adminSource.indexOf("\nasync function saveSettings", areaStart);
  assert.ok(editorStart >= 0 && editorEnd > editorStart);
  assert.ok(areaStart >= 0 && areaEnd > areaStart);
  const editor = adminSource.slice(editorStart, editorEnd);
  const area = adminSource.slice(areaStart, areaEnd);
  assert.match(editor, /refreshAfterSave=loadAll/);
  assert.match(editor, /await refreshAfterSave\(\);/);
  assert.match(area, /deliveryConfigCommand\("area_upsert",payload\)/);
  assert.match(area, /\},loadDeliveryConfig\);/);
  assert.doesNotMatch(area, /loadAll/);
  assert.match(area, /branch_id:S\.branch\.id/);
  assert.match(area, /delivery_fee:Number\(fd\.get\("fee"\)\)/);
});

test("Extras, toppings and sauces tab is enabled only behind the Admin/Owner bootstrap gate", () => {
  const html = readFileSync("apps/flame-chick-admin/index.html", "utf8");
  assert.match(bootstrap, /const allowed=\["dashboard","staff","catalog-v3","delivery","menu","categories","deals","modifiers"\]\.includes\(button\.dataset\.page\);/);
  assert.match(html, /data-page="modifiers"[^>]*>.*Extras, toppings & sauces/);
  assert.match(adminSource, /const primaryCatalogPages=\["menu","categories","deals","modifiers"\]/);
  assert.match(adminSource, /if\(primaryCatalogPages\.includes\(p\)\)openPrimaryCatalog\(p\)/);
  assert.match(adminSource, /const pageId=primaryCatalogPages\.includes\(p\)\?"menu":p/);
});

test("navigation refuses to switch away from an open unsaved catalog editor", () => {
  const navStart = adminSource.indexOf("function nav(p){");
  const navEnd = adminSource.indexOf("\nfunction renderDashboard()", navStart);
  assert.ok(navStart >= 0 && navEnd > navStart);
  const navSource = adminSource.slice(navStart, navEnd);
  assert.match(navSource, /!S\.primaryCatalogWorkspace\.canSwitch\(p\)/);
  assert.ok(navSource.indexOf("canSwitch(p)") < navSource.indexOf('document.querySelectorAll(".nav-item").forEach'));
});
