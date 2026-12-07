import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync("apps/flame-chick-rider/index.html", "utf8");
const helperStart = html.indexOf("async function parseResponse");
const helperEnd = html.indexOf("async function getRiderProfile", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "Rider session helpers must exist");
const sessionHelpers = html.slice(helperStart, helperEnd);

function loadSessionHelpers(fetchImpl) {
  return vm.runInNewContext(
    sessionHelpers + "; ({ parseResponse, isInvalidSavedSessionError, refreshSessionIfNeeded })",
    {
      AUTH_URL: "https://example.invalid/auth/v1",
      PUBLISHABLE_KEY: "test-publishable-key",
      Date,
      fetch: fetchImpl
    }
  );
}

test("an unexpired saved Auth session is reused without a redundant network check", async () => {
  let requests = 0;
  const helpers = loadSessionHelpers(async () => {
    requests += 1;
    throw new Error("The network should not be needed for a still-valid token.");
  });
  const saved = {
    access_token: "valid-access-token",
    refresh_token: "valid-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + 300
  };

  const restored = await helpers.refreshSessionIfNeeded(saved);
  assert.equal(restored, saved);
  assert.equal(requests, 0);
});

test("a temporary Auth API failure does not classify the saved session as invalid", async () => {
  const helpers = loadSessionHelpers(async () => ({
    ok: false,
    status: 503,
    json: async () => ({ message: "Auth service temporarily unavailable" })
  }));
  const expired = {
    access_token: "expired-access-token",
    refresh_token: "saved-refresh-token",
    expires_at: 1
  };

  await assert.rejects(
    helpers.refreshSessionIfNeeded(expired),
    error => {
      assert.equal(error.status, 503);
      assert.equal(helpers.isInvalidSavedSessionError(error), false);
      return true;
    }
  );
});

test("a definitively rejected refresh token is still classified as invalid", async () => {
  const helpers = loadSessionHelpers(async () => ({
    ok: false,
    status: 400,
    json: async () => ({ message: "Invalid Refresh Token: Refresh Token Not Found" })
  }));
  const expired = {
    access_token: "expired-access-token",
    refresh_token: "revoked-refresh-token",
    expires_at: 1
  };

  await assert.rejects(
    helpers.refreshSessionIfNeeded(expired),
    error => {
      assert.equal(error.status, 400);
      assert.equal(helpers.isInvalidSavedSessionError(error), true);
      return true;
    }
  );
});

test("startup preserves a saved session after transient activation or refresh failures", () => {
  const start = html.indexOf("let savedSession=null;");
  const end = html.indexOf("})();", start);
  assert.ok(start >= 0 && end > start, "Saved-session startup flow must exist");
  const startup = html.slice(start, end);

  assert.match(startup, /if\(isInvalidSavedSessionError\(error\)\)/);
  assert.match(startup, /saveSession\(savedSession\)/);
  assert.match(startup, /retrySavedSessionBtn/);
  assert.match(startup, /saved sign-in has been kept/i);
});

test("a newly issued session is retained when network verification fails after login", () => {
  const start = html.indexOf(" $('loginForm').addEventListener('submit'");
  const actualStart = start >= 0 ? start : html.indexOf("$('loginForm').addEventListener('submit'");
  const end = html.indexOf("$('retrySavedSessionBtn').addEventListener", actualStart);
  assert.ok(actualStart >= 0 && end > actualStart, "Rider login handler must exist");
  const handler = html.slice(actualStart, end);

  assert.match(handler, /retrySavedSessionBtn/);
  assert.match(handler, /isInvalidSavedSessionError/);
  assert.doesNotMatch(handler, /catch\(err\)\{saveSession\(null\)/);
});

test("Rider reconciles the session, presence and jobs when the mobile page resumes", () => {
  assert.match(html, /function resumeRiderApp\(\)/);
  assert.match(html, /window\.addEventListener\('pageshow',\(\)=>resumeRiderApp\(\)\)/);
  assert.match(html, /window\.addEventListener\('focus',\(\)=>resumeRiderApp\(\)\)/);
  assert.match(html, /document\.visibilityState==='visible'\)resumeRiderApp\(\)/);
  assert.match(html, /startRiderSync\(\);\s*syncRiderState\(false\)/);
});

test("Rider exposes an explicit browser Web Push control without prompting on startup", () => {
  assert.match(html, /id="riderPushToggleBtn"/);
  assert.match(html, /id="riderPushStatus"/);
  assert.match(html, /function loadRiderPushSettings\(\)/);
  assert.match(html, /function toggleRiderPush\(\)/);
  const start = html.indexOf("async function toggleRiderPush()");
  const end = html.indexOf("$('refreshBtn').addEventListener", start);
  assert.ok(start >= 0 && end > start, "The notification action must be user initiated");
  const action = html.slice(start, end);
  assert.match(action, /Notification\.requestPermission\(\)/);
  assert.ok(action.indexOf("Notification.requestPermission()") < action.indexOf("const permission=await permissionPromise"),
    "Permission must be requested before awaiting work so it remains inside the user gesture");
  assert.match(action, /pushManager\.subscribe/);
  assert.match(action, /push_subscribe/);
  assert.match(action, /push_unsubscribe/);
  assert.match(html, /riderPushNeedsHomeScreen/);
});



test("Rider page's inline browser scripts parse", () => {
  const scripts = html.split("<script").slice(1);
  assert.ok(scripts.length > 0, "Rider page must contain its application script");
  for (const [index, chunk] of scripts.entries()) {
    const tagEnd = chunk.indexOf(">");
    const close = chunk.indexOf("</script>", tagEnd + 1);
    if (tagEnd < 0 || close < 0 || chunk.slice(0, tagEnd).toLowerCase().includes("src=")) continue;
    const code = chunk.slice(tagEnd + 1, close).trim();
    if (code) new vm.Script(code, { filename: "rider-inline-" + index + ".js" });
  }
});


test("Rider delivery sync uses the supported authenticated rider view", () => {
  const start = html.indexOf("async function syncRiderState");
  const end = html.indexOf("function stopRiderPresence", start);
  assert.ok(start >= 0 && end > start, "Rider delivery sync handler must exist");
  const sync = html.slice(start, end);
  assert.match(sync, /deliveryRequest\\('GET',\\{view:'rider'\\}\\)/);
  assert.doesNotMatch(sync, /action:'sync'/);
});
