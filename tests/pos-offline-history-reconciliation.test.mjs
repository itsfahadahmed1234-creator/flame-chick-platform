import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createRequire } from "node:module";

const pos = fs.readFileSync(new URL("../apps/flame-chick-pos/index.html", import.meta.url), "utf8");
const api = fs.readFileSync(new URL("../supabase/functions/flame-chick-order-api/index.ts", import.meta.url), "utf8");

function functionSource(source, name) {
  const marker = "function " + name + "(";
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `Missing function ${name}`);
  const parameterStart = source.indexOf("(", start);
  let parameterDepth = 0;
  let parameterQuote = "";
  let parameterEscaped = false;
  let parameterEnd = -1;
  for (let i = parameterStart; i < source.length; i++) {
    const ch = source[i];
    if (parameterQuote) {
      if (parameterEscaped) parameterEscaped = false;
      else if (ch === "\\\\") parameterEscaped = true;
      else if (ch === parameterQuote) parameterQuote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { parameterQuote = ch; continue; }
    if (ch === "(") parameterDepth++;
    else if (ch === ")" && --parameterDepth === 0) { parameterEnd = i; break; }
  }
  assert.notEqual(parameterEnd, -1, `Unclosed parameters for ${name}`);
  const open = source.indexOf("{", parameterEnd);
  assert.notEqual(open, -1, `Missing body for ${name}`);
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unterminated function ${name}`);
}

test("POS server-backed history records carry the stable local sync identity and revision", () => {
  const mapper = functionSource(pos, "flameChickNormalizeOrder");
  assert.match(mapper, /ServerLocalOrderID:row\.local_order_id/);
  assert.match(mapper, /ServerLocalRevision:Number\(row\.local_revision\)\|\|0/);
  assert.match(api, /local_order_id,local_revision,source/);
});

test("history summaries with no nested order_items are explicitly marked incomplete", () => {
  const mapper = functionSource(pos, "flameChickNormalizeOrder");
  assert.match(mapper, /itemsReady:Array\.isArray\(row\.order_items\)/);
  assert.match(pos, /order\.itemsReady===false/);
  assert.match(pos, /board:'all',order_id:order\.serverOrderId/);
  assert.match(pos, /flameChickNormalizeOrder\(raw\)/);
});

test("server order aliases include the POS sync UUID, not only local receipt ID", () => {
  const normalize = functionSource(pos, "normalizeHistoryOrder");
  const merge = functionSource(pos, "mergeHistoryRows");
  assert.match(normalize, /syncOrderId=String\(o\.syncOrderId\?\?o\.SyncOrderID\?\?o\.serverLocalOrderId/);
  assert.match(merge, /addAlias\(syncId,o\)/);
  assert.match(merge, /alias\.get\(sid\)\|\|alias\.get\(syncId\)\|\|alias\.get\(lid\)/);
  assert.match(merge, /addAlias\(merged\.serverLocalOrderId,merged\)/);
});

test("history reconciliation never deletes a pending outbox operation and retains its acknowledgement watermark", () => {
  const state = functionSource(pos, "historySyncState");
  const reconcile = functionSource(pos, "reconcileLocalHistoryOrders");
  assert.match(state, /serverRevision>0&&localRevision>0&&localRevision<=serverRevision/);
  assert.match(reconcile, /if\(localRevision>serverRevision\|\|local\.pendingPayment\)continue/);
  assert.match(reconcile, /Number\(copy\.localRevision\|\|1\)>serverRevision/);
  assert.match(reconcile, /get\(STORES\.queue,local\.localOrderId\)/);
  assert.match(reconcile, /Array\.isArray\(queued\.operations\)&&queued\.operations\.length>0\)continue/);
  assert.match(reconcile, /await persistPosOrderAndQueue\(latest,false\)/);
  assert.doesNotMatch(reconcile, /await del\(STORES\.queue,latest\.localOrderId\)/);
});

test("remote table refresh preserves all local unacknowledged Dine-in commands", () => {
  const openTable = functionSource(pos, "openOrStartTable");
  assert.match(openTable, /existing\.pendingDineInAppend/);
  assert.match(openTable, /existing\.pendingDineInAppends\)&&existing\.pendingDineInAppends\.length>0/);
  assert.match(openTable, /existing\.pendingPayment\|\|existing\.localDineInClosedPendingSync===true/);
  assert.match(openTable, /Number\(existing\.localRevision\|\|0\)>Number\(existing\.serverLocalRevision\|\|0\)/);
  assert.match(openTable, /saved local Dine-in operation or payment waiting for exact Production acknowledgement/);
});

test("local Dine-in table transfer refuses commands that have not been acknowledged", () => {
  const transfer = functionSource(pos, "transferActiveDineCheckToTable");
  assert.match(transfer, /order\.pendingDineInAppend/);
  assert.match(transfer, /order\.pendingDineInAppends\)&&order\.pendingDineInAppends\.length>0/);
  assert.match(transfer, /order\.pendingPayment\|\|order\.localDineInClosedPendingSync===true/);
  assert.match(transfer, /order\.serverOrderId&&Number\(order\.localRevision\|\|0\)>Number\(order\.serverLocalRevision\|\|0\)/);
  assert.match(transfer, /await persistPosOrderAndQueue\(order,true\)/);
});

test("history summary refresh reconciles POS rows without replacing newer local edits", () => {
  const load = functionSource(pos, "loadHistoryTab");
  const loadMore = functionSource(pos, "loadMoreHistory");
  assert.match(load, /await reconcileLocalHistoryOrders\(page\.rows\)/);
  assert.match(loadMore, /await reconcileLocalHistoryOrders\(result\.rows\)/);
  assert.match(pos, /pendingPayment\)continue/);
});


test("published-menu Order API fixture includes the required database productKind field", () => {
  const fixtureRequire = createRequire(import.meta.url);
  const publishedMenuFixture = fixtureRequire("./fixtures/flame-chick-published-menu-v3-fixture.cjs");
  const snapshot = publishedMenuFixture.createPublishedMenuSnapshot();
  assert.ok(snapshot.products.length > 0);
  assert.ok(snapshot.products.every(product => product.productKind === "STANDARD"));
});

test("category-driven burger fixture populates the required productKind on every generated burger row", () => {
  const fixtureRequire = createRequire(import.meta.url);
  const burgerFixture = fixtureRequire("./fixtures/catalog-v3-fixture.cjs");
  const snapshot = burgerFixture.createCategoryBurgerSnapshot({ quantity: 3, allowRepeat: true, maxPerChoice: 3 });
  assert.ok(snapshot.products.length >= 4);
  const drink = snapshot.products.find(product => product.productId === burgerFixture.IDS.drinkProduct);
  assert.equal(drink?.productKind, "DRINK");
  const burgers = snapshot.products.filter(product => product.productId !== burgerFixture.IDS.drinkProduct);
  assert.ok(burgers.length >= 4);
  assert.ok(burgers.every(product => product.productKind === "BURGER"));
});
