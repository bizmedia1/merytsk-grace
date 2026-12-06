
(function () {
"use strict";

/* Merrytask Dashboard JS A — hosted-file version.
   Waits for #merrytask-dashboard if Carrd inserts the embed later. */

if (window.MerrytaskDashboardCoreV1 && window.MerrytaskDashboardCoreV1.__initialized) return;

const C = window.MerrytaskDashboardCoreV1 =
  window.MerrytaskDashboardCoreV1 || {};

C.__initialized = true;
C.THEME_KEY = "merrytask_app_theme_v1";
C.ACCOUNT_KEY = "merrytask_demo_account_v1";
C.TOKEN_KEY = "merrytask_session_token_v1";
C.REWARD_AMOUNT = 800;
C.BALANCE_API = "https://merytsk-grace.vercel.app/api/balances";
C.root = null;
C.claiming = false;
C.syncing = false;
C.balanceSyncReady = false;
C.balanceSyncPromise = null;
C.activationState = "unknown";
C.activationVerified = false;
C.OTHER_PAGE_ROUTES = ["#earn", "#withdraw", "#loan", "#refer", "#profile", "#me", "#raffle", "#raffle-rewards", "#notifications", "#profile-details", "#security", "#payout-account"];

C.getAccount = function () {
  try {
    const x = JSON.parse(localStorage.getItem(C.ACCOUNT_KEY) || "{}");
    return x && typeof x === "object" ? x : {};
  } catch (_) {
    return {};
  }
};

C.getEmail = function () {
  return String(C.getAccount().email || "").trim().toLowerCase();
};

C.getAccountKey = function () {
  const e = C.getEmail();
  return e ? e.replace(/[^a-z0-9]/g, "_") : "guest";
};

C.getActivationKey = function () {
  const e = C.getEmail();
  return e ? "merrytask_activation_v1_" + e.replace(/[^a-z0-9]/g, "_") : "";
};

C.getBackendActivation = function (u) {
  if (!u || typeof u !== "object") return "unknown";
  const s = String(u.status || "").toLowerCase();

  if (u.activated === true || s === "active" || s === "activated") {
    return "active";
  }

  if (u.activated === false || ["pending", "inactive", "not_activated", "unactivated"].includes(s)) {
    return "inactive";
  }

  return "unknown";
};

C.initializeActivationState = function () {
  const state = C.getBackendActivation(C.getAccount());

  if (state !== "unknown") {
    C.activationState = state;
    C.activationVerified = true;
    return;
  }

  const key = C.getActivationKey();
  if (!key) return;

  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");

    if (saved && (
      saved.active === true ||
      saved.activated === true ||
      saved.status === "active" ||
      saved.status === "activated"
    )) {
      C.activationState = "active";
      C.activationVerified = true;
    }
  } catch (_) {}
};

C.isActivated = function () {
  if (C.activationState === "active") return true;
  if (C.activationState === "inactive") return false;

  const a = C.getAccount();

  return a.activated === true ||
    a.status === "active" ||
    a.status === "activated";
};

C.saveActivation = function (user) {
  const state = C.getBackendActivation(user);
  if (state === "unknown") return false;

  const old = C.getAccount();

  const updated = {
    ...old,
    ...user,
    email: String(user.email || old.email || "").trim().toLowerCase()
  };

  updated.activated = state === "active";
  updated.status = state === "active"
    ? "active"
    : (user.status || "pending");

  try {
    localStorage.setItem(C.ACCOUNT_KEY, JSON.stringify(updated));

    C.activationState = state;
    C.activationVerified = true;

    const key = C.getActivationKey();

    if (key) {
      localStorage.setItem(key, JSON.stringify({
        active: state === "active",
        activated: state === "active",
        status: updated.status,
        packageId: updated.packageId || "",
        activationAmount: Number(updated.activationAmount) || 0,
        activatedAt: updated.activatedAt || null
      }));
    }

    window.dispatchEvent(new CustomEvent("merrytask:account-updated", {
      detail: { account: updated }
    }));

    return true;
  } catch (e) {
    console.warn("Merrytask activation save failed:", e);
    return false;
  }
};

C.getStorage = function () {
  const k = C.getAccountKey();

  return {
    balance: "merrytask_general_balance_v1_" + k,
    raffle: "merrytask_raffle_balance_v1_" + k,
    earnings: "merrytask_earn_balance_v1_" + k,
    loginDays: "merrytask_login_days_v1_" + k,
    claims: "merrytask_daily_claims_v1_" + k,
    pending: "merrytask_balance_pending_v1_" + k
  };
};

C.readNumber = function (k) {
  const n = Number(localStorage.getItem(k));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

C.readArray = function (k) {
  try {
    const x = JSON.parse(localStorage.getItem(k) || "[]");
    return Array.isArray(x) ? x : [];
  } catch (_) {
    return [];
  }
};

C.saveNumber = function (k, v) {
  localStorage.setItem(k, String(v));
};

C.money = function (v) {
  return "₦" + Number(v).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

C.nigeriaDate = function () {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const x = {};
  p.forEach(q => {
    x[q.type] = q.value;
  });

  return x.year + "-" + x.month + "-" + x.day;
};

C.getToken = function () {
  try {
    const raw = localStorage.getItem(C.TOKEN_KEY);
    if (!raw) return "";

    const x = JSON.parse(raw);
    return typeof x === "string" ? x : "";
  } catch (_) {
    return "";
  }
};

C.getPendingEvents = function () {
  return C.readArray(C.getStorage().pending);
};

C.savePendingEvents = function (events) {
  localStorage.setItem(C.getStorage().pending, JSON.stringify(events));
};

C.queueBalanceEvent = function (event) {
  if (!C.getEmail() || !event || !event.id) return false;

  const events = C.getPendingEvents();
  const id = String(event.id);

  if (events.some(x => String(x.id) === id)) return false;

  events.push({
    id,
    dashboardDelta: Number(event.dashboardDelta) || 0,
    earningsDelta: Number(event.earningsDelta) || 0,
    raffleDelta: Number(event.raffleDelta) || 0,
    referralDelta: Number(event.referralDelta) || 0
  });

  C.savePendingEvents(events);
  return true;
};

C.getBalancePayload = function (r) {
  if (!r || typeof r !== "object") return null;

  if (r.balance && typeof r.balance === "object") return r.balance;
  if (r.balances && typeof r.balances === "object") return r.balances;

  if (
    r.dashboardBalance !== undefined ||
    r.earningsBalance !== undefined ||
    r.raffleBalance !== undefined ||
    r.referralEarnings !== undefined
  ) {
    return r;
  }

  return null;
};

C.applyRemoteBalance = function (b) {
  if (!b || typeof b !== "object") return;

  const k = C.getStorage();
  const pending = C.getPendingEvents();

  let dashboard = Number(b.dashboardBalance) || 0;
  let raffle = Number(b.raffleBalance) || 0;
  let earnings = Number(b.earningsBalance) || 0;

  pending.forEach(e => {
    dashboard += Number(e.dashboardDelta) || 0;
    raffle += Number(e.raffleDelta) || 0;
    earnings += Number(e.earningsDelta) || 0;
  });

  C.saveNumber(k.balance, Math.max(0, dashboard));
  C.saveNumber(k.raffle, Math.max(0, raffle));
  C.saveNumber(k.earnings, Math.max(0, earnings));

  C.updateBalanceDisplay();

  window.dispatchEvent(new CustomEvent("merrytask:balances-updated", {
    detail: { balance: b }
  }));
};

C.syncBalances = async function () {
  if (C.syncing) return false;

  const token = C.getToken();
  if (!token || !C.getEmail()) return false;

  const events = C.getPendingEvents();
  if (!events.length) return true;

  C.syncing = true;

  try {
    const response = await fetch(C.BALANCE_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify({ events })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result || result.success !== true) {
      throw new Error(result.message || "Balance sync failed");
    }

    const sent = new Set(events.map(x => String(x.id)));

    C.savePendingEvents(
      C.getPendingEvents().filter(x => !sent.has(String(x.id)))
    );

    const balance = C.getBalancePayload(result);
    if (balance) C.applyRemoteBalance(balance);

    window.dispatchEvent(new CustomEvent("merrytask:balance-sync-success", {
      detail: { count: events.length }
    }));

    return true;
  } catch (e) {
    console.warn("Merrytask balance sync pending:", e);
    return false;
  } finally {
    C.syncing = false;
  }
};

C.fetchBalances = async function () {
  const token = C.getToken();
  if (!token || !C.getEmail()) return false;

  try {
    const response = await fetch(C.BALANCE_API, {
      method: "GET",
      headers: {
        "Authorization": "Bearer " + token
      },
      cache: "no-store"
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result || result.success !== true) {
      throw new Error(result.message || "Could not retrieve balances");
    }

    if (result.user) {
      const state = C.getBackendActivation(result.user);
      if (state !== "unknown") C.saveActivation(result.user);
    }

    const balance = C.getBalancePayload(result);
    if (balance) C.applyRemoteBalance(balance);

    window.dispatchEvent(new CustomEvent("merrytask:balance-fetch-success", {
      detail: { balance: balance || {} }
    }));

    C.refreshActivationGate();
    C.syncDashboardRoute();

    return true;
  } catch (e) {
    console.warn("Merrytask balance retrieval failed:", e);
    return false;
  }
};

C.initializeBalanceSync = async function () {
  if (!C.getEmail() || !C.getToken()) return false;
  if (C.balanceSyncPromise) return C.balanceSyncPromise;
  if (C.balanceSyncReady) return true;

  C.balanceSyncPromise = (async function () {
    try {
      C.refreshActivationGate();

      const fetched = await C.fetchBalances();

      if (!fetched) {
        C.refreshActivationGate();
        C.syncDashboardRoute();
        return false;
      }

      await C.syncBalances();

      if (C.getPendingEvents().length === 0) {
        await C.fetchBalances();
      }

      C.balanceSyncReady = true;
      C.refreshActivationGate();
      C.syncDashboardRoute();
      C.updateBalanceDisplay();
      C.initializeDailyLogin();

      return true;
    } finally {
      C.balanceSyncPromise = null;
    }
  })();

  return C.balanceSyncPromise;
};

C.normalizeHash = function (v) {
  return String(v || "").trim().toLowerCase().replace(/\/+$/, "");
};

C.refreshActivationGate = function () {
  const root = C.root;
  if (!root) return false;

  const activation = document.getElementById("merrytask-activation");
  const main = root.querySelector(".ld-main");
  const header = root.querySelector(".ld-header");
  const footer = document.getElementById("liora-footer-mount");

  const active = C.activationState === "active";
  const inactive = C.activationState === "inactive";

  if (activation) {
    activation.hidden = !inactive;
    activation.setAttribute("aria-hidden", inactive ? "false" : "true");
    activation.style.setProperty(
      "display",
      inactive ? "block" : "none",
      "important"
    );
  }

  if (main) {
    main.hidden = !active;
    main.style.setProperty(
      "display",
      active ? "block" : "none",
      "important"
    );
  }

  if (header) header.hidden = false;
  if (footer) footer.hidden = false;

  root.hidden = false;
  root.removeAttribute("aria-hidden");

  document.documentElement.classList.toggle(
    "merrytask-account-locked",
    inactive
  );

  document.body.classList.toggle(
    "merrytask-account-locked",
    inactive
  );

  return active;
};

C.syncDashboardRoute = function (event) {
  const root = C.root;
  if (!root) return;

  let hash = C.normalizeHash(window.location.hash);

  if (event && event.detail && event.detail.hash) {
    hash = C.normalizeHash(event.detail.hash);
  }

  C.refreshActivationGate();

  if (C.activationState !== "active") {
    root.hidden = false;
    root.removeAttribute("aria-hidden");
    return;
  }

  const hide = C.OTHER_PAGE_ROUTES.includes(hash);
  root.hidden = hide;

  if (hide) root.setAttribute("aria-hidden", "true");
  else root.removeAttribute("aria-hidden");
};

C.applyTheme = function (theme) {
  const selected = theme === "dark" ? "dark" : "light";

  if (C.root) {
    C.root.classList.toggle("ld-dark", selected === "dark");
  }

  [document.documentElement, document.body].forEach(el => {
    el.setAttribute("data-merrytask-theme", selected);
    el.setAttribute("data-liora-theme", selected);
  });

  localStorage.setItem(C.THEME_KEY, selected);

  window.dispatchEvent(new CustomEvent("liora:theme-changed", {
    detail: { theme: selected }
  }));

  window.dispatchEvent(new CustomEvent("merrytask:theme-changed", {
    detail: { theme: selected }
  }));
};

C.initializeTheme = function () {
  C.applyTheme(
    localStorage.getItem(C.THEME_KEY) === "dark" ? "dark" : "light"
  );
};

C.initializeDailyLogin = function () {
  if (!C.getEmail() || !C.isActivated()) return;

  const key = C.getStorage().loginDays;
  const today = C.nigeriaDate();
  const days = C.readArray(key);

  if (!days.includes(today)) {
    days.push(today);
    localStorage.setItem(key, JSON.stringify(days));
  }

  C.updateDailyDisplay();
};

C.updateDailyDisplay = function () {
  if (!C.root) return;

  const storage = C.getStorage();
  const days = C.readArray(storage.loginDays);
  const counter = C.root.querySelector("#ld-checkin-days");
  const button = C.root.querySelector("#ld-checkin-claim");
  const status = C.root.querySelector("#ld-checkin-status");

  if (counter) {
    counter.textContent = String(days.length).padStart(2, "0");
  }

  if (!button) return;

  if (!C.getEmail() || !C.isActivated()) {
    button.disabled = true;
    button.textContent = "CLAIM";
    if (status) status.textContent = "";
    return;
  }

  const claimed = C.readArray(storage.claims).includes(C.nigeriaDate());

  button.disabled = claimed;
  button.textContent = claimed ? "CLAIMED" : "CLAIM";

  if (status) {
    status.textContent = claimed
      ? "Today's ₦800 reward has already been claimed."
      : "";
  }
};

C.updateBalanceDisplay = function () {
  if (!C.root) return;

  const storage = C.getStorage();
  const balance = C.root.querySelector("#ld-general-balance");
  const raffle = C.root.querySelector("#ld-raffle-balance");

  if (balance) {
    balance.textContent = C.money(C.readNumber(storage.balance));
  }

  if (raffle) {
    raffle.textContent = C.money(C.readNumber(storage.raffle));
  }

  C.updateDailyDisplay();
};

C.claimDailyReward = function () {
  if (C.claiming || !C.getEmail() || !C.isActivated()) return;

  const storage = C.getStorage();
  const today = C.nigeriaDate();
  const claims = C.readArray(storage.claims);

  if (claims.includes(today)) {
    C.updateDailyDisplay();
    return;
  }

  const button = C.root && C.root.querySelector("#ld-checkin-claim");
  const status = C.root && C.root.querySelector("#ld-checkin-status");

  if (!button) return;

  C.claiming = true;
  button.disabled = true;
  button.textContent = "PROCESSING...";

  if (status) status.textContent = "Processing your reward...";

  setTimeout(function () {
    const latest = C.getStorage();
    const latestClaims = C.readArray(latest.claims);

    if (latestClaims.includes(today) || !C.isActivated()) {
      C.claiming = false;
      C.updateDailyDisplay();
      return;
    }

    const newBalance = C.readNumber(latest.balance) + C.REWARD_AMOUNT;

    C.saveNumber(latest.balance, newBalance);
    latestClaims.push(today);

    localStorage.setItem(latest.claims, JSON.stringify(latestClaims));

    C.queueBalanceEvent({
      id: "daily-checkin_" + C.getAccountKey() + "_" + today,
      dashboardDelta: C.REWARD_AMOUNT
    });

    C.claiming = false;
    C.updateBalanceDisplay();

    if (status) {
      status.textContent = "₦800 has been added to your wallet!";
    }

    const detail = {
      amount: C.REWARD_AMOUNT,
      balance: newBalance,
      date: today,
      source: "daily-checkin"
    };

    window.dispatchEvent(new CustomEvent("liora:daily-reward-earned", {
      detail
    }));

    window.dispatchEvent(new CustomEvent("merrytask:daily-reward-earned", {
      detail
    }));

    C.syncBalances();
  }, 2000);
};

C.attachRoot = function (root) {
  if (!root || C.root === root) return;

  C.root = root;
  C.initializeTheme();
  C.refreshActivationGate();
  C.syncDashboardRoute();
  C.updateBalanceDisplay();

  if (C.getEmail() && C.getToken()) {
    C.initializeBalanceSync();
  }
};

C.start = function () {
  const found = document.getElementById("merrytask-dashboard");

  if (found) C.attachRoot(found);
  if (C.observer) return;

  C.observer = new MutationObserver(function () {
    const el = document.getElementById("merrytask-dashboard");
    if (el && el !== C.root) C.attachRoot(el);
  });

  C.observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
};

C.initializeActivationState();
C.initializeTheme();

[
  "hashchange",
  "popstate",
  "pageshow",
  "merrytask:navigate",
  "liora:navigate",
  "merrytask:dashboard-open",
  "merrytask:account-created",
  "merrytask:login-success",
  "merrytask:activation-approved",
  "merrytask:account-activated"
].forEach(function (name) {
  window.addEventListener(name, function (event) {
    const restore = [
      "merrytask:dashboard-open",
      "merrytask:login-success",
      "merrytask:activation-approved",
      "merrytask:account-activated"
    ].includes(name);

    if (restore) {
      C.balanceSyncReady = false;

      const account = event && event.detail && event.detail.account
        ? event.detail.account
        : C.getAccount();

      const state = C.getBackendActivation(account);

      if (state !== "unknown") {
        C.activationState = state;
        C.activationVerified = true;
      }
    }

    C.syncDashboardRoute(event);

    if (restore) C.initializeBalanceSync();
  });
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", C.start, { once: true });
} else {
  C.start();
}

})();
