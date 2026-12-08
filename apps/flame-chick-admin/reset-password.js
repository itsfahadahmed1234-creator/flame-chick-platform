(function () {
  "use strict";
  const C = window.FLAME_CHICK_CONFIG || {};
  const SUPABASE_URL = String(C.supabaseUrl || "").replace(/\/+$/, "");
  const API_KEY = String(C.publishableKey || "");
  const $ = (id) => document.getElementById(id);
  let session = null;
  let currentUser = null;

  function show(id) {
    ["loadingState", "resetState", "successState"].forEach((name) => {
      const node = $(name);
      if (node) node.hidden = name !== id;
    });
  }

  function showError(id, message) {
    const node = $(id);
    if (!node) return;
    node.textContent = String(message || "The password reset could not be completed.");
    node.hidden = false;
  }

  function clearError(id) {
    const node = $(id);
    if (node) {
      node.textContent = "";
      node.hidden = true;
    }
  }

  function cleanRedirectUrl() {
    // Recovery credentials arrive in the URL fragment; remove them before further navigation.
    try {
      history.replaceState(null, document.title, window.location.pathname);
    } catch (_) {
      window.location.hash = "";
      window.location.search = "";
    }
  }

  function readAuthRedirect() {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const get = (name) => hash.get(name) || query.get(name) || "";
    const result = {
      access_token: get("access_token"),
      refresh_token: get("refresh_token"),
      type: get("type"),
      expires_in: get("expires_in"),
      expires_at: get("expires_at"),
      error: get("error"),
      error_code: get("error_code"),
      error_description: get("error_description")
    };
    cleanRedirectUrl();
    return result;
  }

  function normalizeSession(raw) {
    const expiresIn = Math.max(60, Number(raw.expires_in) || 3600);
    const suppliedExpiry = Number(raw.expires_at);
    return {
      access_token: String(raw.access_token || ""),
      refresh_token: String(raw.refresh_token || ""),
      expires_at: suppliedExpiry > 0
        ? (suppliedExpiry < 100000000000 ? suppliedExpiry * 1000 : suppliedExpiry)
        : Date.now() + expiresIn * 1000
    };
  }

  function ensureConfigured() {
    if (!SUPABASE_URL || !API_KEY) {
      throw new Error("Flame Chick authentication is not configured on this page.");
    }
  }

  async function parseResponse(response) {
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = {}; }
    if (!response.ok) {
      const message = data.msg || data.message || data.error_description ||
        (data.error && data.error.message) ||
        "The request could not be completed. Please try again.";
      throw new Error(String(message));
    }
    return data;
  }

  async function authRequest(path, method, body, accessToken) {
    const headers = { apikey: API_KEY, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (accessToken) headers.Authorization = "Bearer " + accessToken;
    const response = await fetch(SUPABASE_URL + "/auth/v1/" + path, {
      method: method || "GET",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
    return parseResponse(response);
  }

  async function refreshSession() {
    if (!session || !session.refresh_token) {
      throw new Error("This reset link has expired. Ask an Admin to generate a new one-time link.");
    }
    session = normalizeSession(await authRequest("token?grant_type=refresh_token", "POST", {
      refresh_token: session.refresh_token
    }));
  }

  async function ensureFreshSession() {
    if (!session || !session.access_token) {
      throw new Error("Open the private password reset link again.");
    }
    if (session.expires_at <= Date.now() + 60000) await refreshSession();
  }

  async function getAuthenticatedUser() {
    await ensureFreshSession();
    try {
      currentUser = await authRequest("user", "GET", undefined, session.access_token);
      return currentUser;
    } catch (error) {
      const message = String(error.message || "").toLowerCase();
      if (message.includes("jwt") || message.includes("token") || message.includes("expired")) {
        await refreshSession();
        currentUser = await authRequest("user", "GET", undefined, session.access_token);
        return currentUser;
      }
      throw error;
    }
  }

  function emailIsConfirmed(user) {
    return !!(user && (user.email_confirmed_at || user.confirmed_at));
  }

  async function submitPassword(event) {
    event.preventDefault();
    clearError("passwordResetError");
    const password = $("newPassword").value;
    const confirm = $("confirmPassword").value;
    if (password.length < 12) {
      showError("passwordResetError", "Use a password with at least 12 characters.");
      return;
    }
    if (password.length > 128) {
      showError("passwordResetError", "The password is too long.");
      return;
    }
    if (password !== confirm) {
      showError("passwordResetError", "The passwords do not match.");
      return;
    }

    const button = $("passwordResetSubmit");
    button.disabled = true;
    button.textContent = "Saving password…";
    try {
      await ensureFreshSession();
      const user = await getAuthenticatedUser();
      if (!emailIsConfirmed(user)) {
        throw new Error("This account's email is not confirmed. Ask an Admin to verify the account before resetting its password.");
      }
      await authRequest("user", "PUT", { password }, session.access_token);
      session = null;
      currentUser = null;
      $("newPassword").value = "";
      $("confirmPassword").value = "";
      show("successState");
    } catch (error) {
      showError("passwordResetError", error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Save new password";
    }
  }

  async function init() {
    try {
      ensureConfigured();
      const auth = readAuthRedirect();
      if (auth.error || auth.error_code) {
        throw new Error(auth.error_description || auth.error_code || auth.error || "The recovery link could not be verified.");
      }
      if (auth.type !== "recovery" || !auth.access_token || !auth.refresh_token) {
        throw new Error("This is not a valid password reset link. Ask an Admin to generate a new one-time recovery link.");
      }
      session = normalizeSession(auth);
      const user = await getAuthenticatedUser();
      if (!emailIsConfirmed(user)) {
        throw new Error("This account's email is not confirmed. Ask an Admin to verify the account before resetting its password.");
      }
      $("resetEmail").textContent = String(user.email || "");
      show("resetState");
    } catch (error) {
      show("loadingState");
      showError("globalError", error.message);
    }
  }

  $("passwordResetForm").addEventListener("submit", submitPassword);
  init();
})();
