import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("apps/flame-chick-admin/reset-password.js", "utf8");

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}

function createHarness({ hash = "", search = "", fetchHandler }) {
  const nodes = new Map();
  const calls = [];
  const location = { pathname: "/reset-password.html", search, hash };
  const document = {
    title: "Flame Chick | Reset password",
    getElementById(id) {
      if (!nodes.has(id)) {
        const handlers = {};
        nodes.set(id, {
          id, hidden: false, disabled: false, value: "", textContent: "",
          addEventListener(name, callback) { handlers[name] = callback; },
          async dispatch(name, event = {}) {
            if (handlers[name]) await handlers[name]({ preventDefault() {}, ...event });
          }
        });
      }
      return nodes.get(id);
    }
  };
  const window = {
    FLAME_CHICK_CONFIG: {
      supabaseUrl: "https://test-project.supabase.co",
      publishableKey: "sb_publishable_test_only",
    },
    location
  };
  const history = {
    replaceState(_state, _title, url) {
      const parsed = new URL(url, "https://flamechickadmin.pages.dev");
      location.pathname = parsed.pathname;
      location.search = parsed.search;
      location.hash = parsed.hash;
    }
  };
  const fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return fetchHandler(String(url), options, calls.length);
  };
  for (const id of ["loadingState", "resetState", "successState", "resetEmail", "passwordResetForm", "newPassword", "confirmPassword", "passwordResetError", "passwordResetSubmit", "globalError"]) document.getElementById(id);
  vm.runInNewContext(source, {
    window, document, history, fetch, URL, URLSearchParams,
    String, Number, Math, Date, Promise, Error, console
  });
  return { nodes, calls, location };
}

test("recovery link verifies the account and changes only its password", async () => {
  const harness = createHarness({
    hash: "#access_token=reset-access&refresh_token=reset-refresh&type=recovery",
    fetchHandler: async (url, options) => {
      if (url.endsWith("/auth/v1/user") && (!options.method || options.method === "GET")) {
        assert.equal(options.headers.Authorization, "Bearer reset-access");
        return response({ id: "staff-1", email: "owner@example.test", email_confirmed_at: "2026-12-08T00:00:00Z" });
      }
      if (url.endsWith("/auth/v1/user") && options.method === "PUT") {
        assert.equal(options.headers.Authorization, "Bearer reset-access");
        assert.equal(JSON.parse(options.body).password, "Another-Strong-Password-123");
        return response({ id: "staff-1" });
      }
      throw new Error("Unexpected request: " + url);
    }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(harness.nodes.get("resetState").hidden, false);
  assert.equal(harness.nodes.get("resetEmail").textContent, "owner@example.test");
  assert.equal(harness.location.hash, "");
  harness.nodes.get("newPassword").value = "Another-Strong-Password-123";
  harness.nodes.get("confirmPassword").value = "Another-Strong-Password-123";
  await harness.nodes.get("passwordResetForm").dispatch("submit");
  assert.equal(harness.nodes.get("successState").hidden, false);
  assert.equal(harness.nodes.get("newPassword").value, "");
  assert.equal(harness.calls.filter(call => call.options.method === "PUT").length, 1);
  assert.equal(harness.calls.some(call => call.url.includes("/functions/v1/")), false);
});

test("invitation links are rejected by the password-reset-only page", async () => {
  let requests = 0;
  const harness = createHarness({
    hash: "#access_token=invite-access&refresh_token=invite-refresh&type=invite",
    fetchHandler: async () => { requests++; return response({}); }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests, 0);
  assert.match(harness.nodes.get("globalError").textContent, /not a valid password reset link/i);
  assert.equal(harness.nodes.get("resetState").hidden, true);
});

test("password mismatch is rejected before any Auth update", async () => {
  let updates = 0;
  const harness = createHarness({
    hash: "#access_token=reset-access&refresh_token=reset-refresh&type=recovery",
    fetchHandler: async (url, options) => {
      if (url.endsWith("/auth/v1/user") && (!options.method || options.method === "GET")) {
        return response({ id: "staff-2", email: "staff@example.test", email_confirmed_at: "2026-12-08T00:00:00Z" });
      }
      if (url.endsWith("/auth/v1/user") && options.method === "PUT") { updates++; return response({}); }
      throw new Error("Unexpected request: " + url);
    }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  harness.nodes.get("newPassword").value = "Another-Strong-Password-123";
  harness.nodes.get("confirmPassword").value = "Different-Strong-Password-123";
  await harness.nodes.get("passwordResetForm").dispatch("submit");
  assert.match(harness.nodes.get("passwordResetError").textContent, /do not match/i);
  assert.equal(updates, 0);
});

test("expired or missing recovery tokens never reveal the reset form", async () => {
  let requests = 0;
  const harness = createHarness({
    fetchHandler: async () => { requests++; return response({}); }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests, 0);
  assert.match(harness.nodes.get("globalError").textContent, /not a valid password reset link/i);
  assert.equal(harness.nodes.get("resetState").hidden, true);
});
