import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync("apps/flame-chick-pos/index.html", "utf8");
const helperStart = html.indexOf("function flameChickIsInvalidRefreshResponse");
const helperEnd = html.indexOf("async function restoreFlameChickStaffSession", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "POS session lifecycle helpers must exist");
const sessionHelpers = html.slice(helperStart, helperEnd);
const apiStart = html.indexOf("async function flameChickStaffApiFetch");
const apiEnd = html.indexOf("async function flameChickOrderRequest", apiStart);
assert.ok(apiStart >= 0 && apiEnd > apiStart, "POS authenticated API wrapper must exist");
const apiHelper = html.slice(apiStart, apiEnd);

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

function loadHelpers(fetchImpl, initialSession = null) {
  const timers = new Map();
  const listeners = { window: new Map(), document: new Map() };
  const storage = new Map();
  if (initialSession) storage.set("flame_chick_pos_staff_session_v1", JSON.stringify(initialSession));
  let timerId = 0;
  const context = {
    Date,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Promise,
    Error,
    TypeError,
    URLSearchParams,
    FLAME_CHICK_AUTH_URL: "https://example.invalid/auth/v1",
    FLAME_CHICK_PUBLISHABLE_KEY: "test-publishable-key",
    API_URL: "https://example.invalid/order-api",
    FLAME_CHICK_DELIVERY_API: "https://example.invalid/delivery-api",
    FLAME_CHICK_SESSION_REFRESH_EARLY_MS: 120_000,
    FLAME_CHICK_SESSION_REFRESH_RETRY_MS: 30_000,
    FLAME_CHICK_API_GET_TIMEOUT_MS: 15_000,
    FLAME_CHICK_API_WRITE_TIMEOUT_MS: 25_000,
    AbortController,
    flameChickStaffSession: initialSession,
    flameChickStaffProfile: { role: "cashier", branch_id: "branch-test" },
    flameChickRealtimeClient: null,
    flameChickSessionRefreshPromise: null,
    flameChickSessionRefreshTimer: null,
    flameChickSessionResumePromise: null,
    flameChickSessionLifecycleBound: false,
    navigator: { onLine: true },
    document: {
      visibilityState: "visible",
      addEventListener(name, fn) { listeners.document.set(name, fn); }
    },
    window: {
      addEventListener(name, fn) { listeners.window.set(name, fn); }
    },
    console: { warn() {}, debug() {} },
    fetch: fetchImpl,
    setTimeout(fn, delay) {
      const id = ++timerId;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    sessionStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, value); },
      removeItem(key) { storage.delete(key); }
    },
    signOutCount: 0,
    flameChickStaffSignOut() {
      this.signOutCount += 1;
      this.saveFlameChickStaffSession(null);
    },
    showStaffLoginGate() {},
    saveFlameChickStaffSession(session) {
      this.flameChickStaffSession = session;
      if (session) {
        this.sessionStorage.setItem("flame_chick_pos_staff_session_v1", JSON.stringify(session));
        this.flameChickScheduleSessionRefresh(session);
      } else {
        this.sessionStorage.removeItem("flame_chick_pos_staff_session_v1");
        if (this.flameChickSessionRefreshTimer) this.clearTimeout(this.flameChickSessionRefreshTimer);
        this.flameChickSessionRefreshTimer = null;
      }
    },
    flameChickAuthHeaders() {
      return {
        apikey: "test-publishable-key",
        Authorization: "Bearer " + String(this.flameChickStaffSession?.access_token || ""),
        "Content-Type": "application/json"
      };
    },
    async flameChickEnsureFreshStaffSession() {
      return this.flameChickRefreshSessionIfNeeded(this.flameChickStaffSession);
    }
  };
  context.globalThis = context;

  const harness = `
    function saveFlameChickStaffSession(session) {
      flameChickStaffSession = session;
      if (session) {
        sessionStorage.setItem("flame_chick_pos_staff_session_v1", JSON.stringify(session));
        flameChickScheduleSessionRefresh(session);
      } else {
        sessionStorage.removeItem("flame_chick_pos_staff_session_v1");
        if (flameChickSessionRefreshTimer) clearTimeout(flameChickSessionRefreshTimer);
        flameChickSessionRefreshTimer = null;
      }
    }
    function flameChickStaffSignOut() {
      signOutCount += 1;
      saveFlameChickStaffSession(null);
    }
    function flameChickAuthHeaders() {
      return {
        apikey: FLAME_CHICK_PUBLISHABLE_KEY,
        Authorization: "Bearer " + String(flameChickStaffSession?.access_token || ""),
        "Content-Type": "application/json"
      };
    }
    async function flameChickEnsureFreshStaffSession() {
      const session = flameChickStaffSession;
      if (!session?.access_token) throw new Error("Please sign in.");
      try { return await flameChickRefreshSessionIfNeeded(session); }
      catch (error) {
        flameChickHandleSessionRefreshFailure(error);
        if (error?.invalidSession) throw new Error("Your staff session has expired.");
        const expiresAt = Number(flameChickStaffSession?.expires_at || session.expires_at || 0);
        if (expiresAt && expiresAt * 1000 > Date.now() + 5000) return flameChickStaffSession || session;
        throw new Error("The connection is temporarily unavailable.");
      }
    }
  `;
  vm.runInNewContext(harness + sessionHelpers, context, { timeout: 1000 });
  const apiHarness = vm.runInNewContext(apiHelper + "; flameChickStaffApiFetch", context, { timeout: 1000 });
  return {
    context,
    timers,
    listeners,
    storage,
    helpers: vm.runInNewContext(
      "({ flameChickIsInvalidRefreshResponse, flameChickScheduleSessionRefresh, flameChickRefreshSessionIfNeeded, flameChickHandleSessionRefreshFailure, flameChickResumeStaffSession, bindFlameChickStaffSessionLifecycle })",
      context,
      { timeout: 1000 }
    ),
    apiFetch: apiHarness
  };
}

function session(expiresInSeconds = 3600) {
  return {
    access_token: "old-access",
    refresh_token: "old-refresh",
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    user: { id: "user-1", email: "cashier@example.test" }
  };
}

test("POS pre-emptively refreshes an expiring staff session and persists both rotated tokens", async () => {
  const saved = session(30);
  const realtimeAuthUpdates = [];
  const harness = loadHelpers(async () => response(200, {
    access_token: "new-access",
    refresh_token: "new-refresh",
    expires_in: 3600,
    user: saved.user
  }), saved);
  harness.context.flameChickRealtimeClient = {
    realtime: { async setAuth(token) { realtimeAuthUpdates.push(token); } }
  };

  const next = await harness.helpers.flameChickRefreshSessionIfNeeded(saved);
  assert.equal(next.access_token, "new-access");
  assert.equal(next.refresh_token, "new-refresh");
  assert.equal(harness.context.flameChickStaffSession.access_token, "new-access");
  assert.equal(harness.context.flameChickStaffSession.refresh_token, "new-refresh");
  const stored = JSON.parse(harness.storage.get("flame_chick_pos_staff_session_v1"));
  assert.equal(stored.access_token, "new-access");
  assert.equal(stored.refresh_token, "new-refresh");
  assert.deepEqual(realtimeAuthUpdates, ["new-access"], "Realtime must receive the rotated access token");
  assert.equal(harness.timers.size, 1);
});

test("a safely unexpired session is reused without consuming a refresh token", async () => {
  let requests = 0;
  const saved = session(600);
  const harness = loadHelpers(async () => {
    requests += 1;
    throw new Error("Unexpected Auth request");
  }, saved);

  const result = await harness.helpers.flameChickRefreshSessionIfNeeded(saved);
  assert.equal(result, saved);
  assert.equal(requests, 0);
  assert.equal(harness.timers.size, 1, "Reusing a valid session must leave its next refresh scheduled");
});

test("simultaneous refresh callers share one refresh-token exchange", async () => {
  let requests = 0;
  let resolveFetch;
  const saved = session(-10);
  const harness = loadHelpers(() => {
    requests += 1;
    return new Promise(resolve => { resolveFetch = resolve; });
  }, saved);

  const first = harness.helpers.flameChickRefreshSessionIfNeeded(saved, { force: true });
  const second = harness.helpers.flameChickRefreshSessionIfNeeded(saved, { force: true });
  await Promise.resolve();
  assert.equal(requests, 1);
  resolveFetch(response(200, {
    access_token: "rotated-access",
    refresh_token: "rotated-refresh",
    expires_in: 3600
  }));
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.access_token, "rotated-access");
  assert.equal(b.access_token, "rotated-access");
  assert.equal(harness.context.flameChickStaffSession.refresh_token, "rotated-refresh");
  assert.equal(requests, 1);
});

test("temporary Auth server failure preserves the saved POS login", async () => {
  const saved = session(-10);
  const harness = loadHelpers(async () => response(503, { message: "Auth service unavailable" }), saved);

  await assert.rejects(
    harness.context.flameChickEnsureFreshStaffSession(),
    /temporarily unavailable/
  );
  assert.equal(harness.context.flameChickStaffSession.refresh_token, "old-refresh");
  assert.equal(harness.storage.has("flame_chick_pos_staff_session_v1"), true);
  assert.equal(JSON.parse(harness.storage.get("flame_chick_pos_staff_session_v1")).refresh_token, "old-refresh");
  assert.equal(harness.context.signOutCount, 0);
  assert.equal(harness.timers.size, 1);
});

test("a temporary network failure keeps the session and schedules a retry", async () => {
  const saved = session(-10);
  const harness = loadHelpers(async () => { throw new TypeError("Network unavailable"); }, saved);

  await assert.rejects(
    harness.context.flameChickEnsureFreshStaffSession(),
    /temporarily unavailable/
  );
  assert.equal(harness.context.flameChickStaffSession.refresh_token, "old-refresh");
  assert.equal(harness.context.signOutCount, 0);
  const scheduled = [...harness.timers.values()];
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 30_000);
});

test("definitively rejected refresh tokens are recognized, while temporary errors are not", () => {
  const harness = loadHelpers(async () => { throw new Error("unused"); }, session(-1));
  const invalid = [
    { message: "Invalid Refresh Token: Refresh Token Not Found" },
    { error: "invalid_grant" },
    { message: "refresh_token_expired" },
    { message: "refresh_token_not_found" },
    { message: "refresh_token_already_used" }
  ];
  for (const body of invalid) assert.equal(harness.helpers.flameChickIsInvalidRefreshResponse(400, body), true);
  assert.equal(harness.helpers.flameChickIsInvalidRefreshResponse(503, { message: "Auth service unavailable" }), false);
  assert.equal(harness.helpers.flameChickIsInvalidRefreshResponse(400, { message: "validation failed" }), false);
});

test("only a confirmed invalid refresh token clears the current session", async () => {
  const saved = session(-10);
  const harness = loadHelpers(async () => response(400, {
    message: "Invalid Refresh Token: Refresh Token Not Found"
  }), saved);

  let failure;
  try {
    await harness.helpers.flameChickRefreshSessionIfNeeded(saved, { force: true });
  } catch (error) { failure = error; }
  assert.equal(failure?.invalidSession, true);
  harness.helpers.flameChickHandleSessionRefreshFailure(failure);
  assert.equal(harness.context.flameChickStaffSession, null);
  assert.equal(harness.context.signOutCount, 1);
});

test("session renewal is attempted when a suspended POS tab becomes visible again", async () => {
  const saved = session(-20);
  const harness = loadHelpers(async () => response(200, {
    access_token: "resumed-access",
    refresh_token: "resumed-refresh",
    expires_in: 3600
  }), saved);

  harness.helpers.bindFlameChickStaffSessionLifecycle();
  const resume = harness.listeners.document.get("visibilitychange");
  assert.equal(typeof resume, "function");
  await resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(harness.context.flameChickStaffSession.access_token, "resumed-access");
  assert.equal(harness.context.flameChickStaffSession.refresh_token, "resumed-refresh");
});

test("scheduled recovery re-verifies staff context when startup verification has not completed", () => {
  const start = html.indexOf("function flameChickScheduleSessionRefresh");
  const end = html.indexOf("function flameChickHandleSessionRefreshFailure", start);
  assert.ok(start >= 0 && end > start, "POS session retry scheduler must exist");
  const scheduler = html.slice(start, end);
  assert.match(scheduler, /if\(!flameChickStaffProfile\)\{await restoreFlameChickStaffSession\(\);return;\}/);
});

test("POS registers page-show, focus, visibility and online recovery hooks", () => {
  const harness = loadHelpers(async () => response(200, {}), session(600));
  harness.helpers.bindFlameChickStaffSessionLifecycle();
  for (const name of ["pageshow", "focus", "online"]) assert.equal(typeof harness.listeners.window.get(name), "function");
  assert.equal(typeof harness.listeners.document.get("visibilitychange"), "function");
});

test("authenticated writes are repeated only after the API's explicit pre-write auth rejection", async () => {
  const saved = session(600);
  let apiCalls = 0;
  const fetchImpl = async (url, options) => {
    if (String(url).includes("/token?grant_type=refresh_token")) {
      return response(200, {
        access_token: "renewed-access",
        refresh_token: "renewed-refresh",
        expires_in: 3600
      });
    }
    apiCalls += 1;
    if (apiCalls === 1) return response(401, { error: { code: "STAFF_AUTH_REQUIRED" } });
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer renewed-access");
    return response(200, { ok: true, data: { saved: true } });
  };
  const harness = loadHelpers(fetchImpl, saved);
  const result = await harness.apiFetch("https://example.invalid/order-api", "POST", { action: "status_update" });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(apiCalls, 2);
});

test("unclassified 401 responses are not replayed", async () => {
  const saved = session(600);
  let apiCalls = 0;
  const harness = loadHelpers(async () => {
    apiCalls += 1;
    return response(401, { error: { code: "UNKNOWN_AUTH_FAILURE" } });
  }, saved);
  const result = await harness.apiFetch("https://example.invalid/order-api", "POST", { action: "payment" });
  assert.equal(result.response.status, 401);
  assert.equal(apiCalls, 1);
});

test("POS keeps tab-scoped storage and all four authorized POS roles", () => {
  assert.match(html, /sessionStorage\.getItem\(FLAME_CHICK_SESSION_KEY\)/);
  assert.doesNotMatch(html, /localStorage\.(getItem|setItem)\(FLAME_CHICK_SESSION_KEY/);
  assert.match(html, /new Set\(\['owner','admin','manager','cashier'\]\)/);
});

test("POS inline browser scripts parse after the session changes", () => {
  const scripts = html.split("<script").slice(1);
  assert.ok(scripts.length > 0);
  for (const [index, chunk] of scripts.entries()) {
    const tagEnd = chunk.indexOf(">");
    const close = chunk.indexOf("</script>", tagEnd + 1);
    if (tagEnd < 0 || close < 0 || chunk.slice(0, tagEnd).toLowerCase().includes("src=")) continue;
    const code = chunk.slice(tagEnd + 1, close).trim();
    if (code) new vm.Script(code, { filename: "pos-inline-" + index + ".js" });
  }
});


test("legacy credential query parameters are removed before other POS scripts load", () => {
  const marker = "FLAME_CHICK_POS_CREDENTIAL_URL_GUARD";
  const markerIndex = html.indexOf(marker);
  assert.ok(markerIndex >= 0, "the early POS credential URL guard must exist");
  const scriptStart = html.lastIndexOf("<script>", markerIndex);
  const scriptEnd = html.indexOf("</script>", markerIndex);
  assert.ok(scriptStart >= 0 && scriptEnd > markerIndex, "credential URL guard must be an early inline script");
  const guardSource = html.slice(scriptStart + "<script>".length, scriptEnd);
  const replacements = [];
  const history = {
    state: { route: "existing" },
    replaceState(state, title, url) {
      replacements.push({ state, title, url });
    }
  };
  const window = {
    location: {
      href: "https://pos.example.test/?view=orders&EMAIL=staff%40example.test&password=not-a-real-password&email=duplicate%40example.test#history"
    },
    history
  };

  vm.runInNewContext(guardSource, { URL, Set, Array, window }, { timeout: 1000 });
  assert.equal(replacements.length, 1, "credential-bearing query strings must be removed from the current history entry");
  assert.deepEqual(replacements[0].state, { route: "existing" });
  assert.equal(replacements[0].url, "/?view=orders#history");
});

test("POS staff login form cannot fall back to a credential-bearing GET navigation", () => {
  const formMatch = html.match(/<form\b[^>]*\bid="staffLoginForm"[^>]*>/i);
  assert.ok(formMatch, "staff login form must exist");
  assert.match(formMatch[0], /\bmethod="post"/i, "form method must never default to GET");
  assert.match(formMatch[0], /\bonsubmit="return false;"/i, "native form navigation must remain blocked while the JS handler runs");
  assert.match(html, /id="staffGateEmail" name="email" type="email"/i, "email field remains available to the existing ID-based login handler");
  assert.match(html, /id="staffGatePassword" name="password" type="password"/i, "password field remains available to the existing ID-based login handler");
});
