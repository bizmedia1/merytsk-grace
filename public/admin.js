
(function () {
  "use strict";

  if (window.MerrytaskAdminV1) return;
  window.MerrytaskAdminV1 = true;

  const ROOT = document.getElementById("merrytask-admin");
  if (!ROOT) return;

  const API = {
    overview: "/api/admin-overview",
    users: "/api/admin-users",
    affiliates: "/api/admin-affiliates",
    settings: "/api/admin-settings"
  };

  const PAYMENT_KEYS = [
    "dynamicPaga",
    "virtualPaga",
    "dynamicPalmpay",
    "movantraCheckout"
  ];

  const DEFAULT_SETTINGS = {
    paymentMethods: {
      dynamicPaga: false,
      virtualPaga: false,
      dynamicPalmpay: false,
      movantraCheckout: true
    },
    accountDetails: {},
    activationFees: {
      trial: 3500,
      novice: 5500,
      director: 10500,
      master: 15500,
      creator: 20500
    },
    telegramUrl: "",
    raffle: {
      min: 800,
      max: 4800,
      winningAmount: 800
    },
    referralPayouts: {},
    loanSettings: {}
  };

  let settings = structuredClone(DEFAULT_SETTINGS);
  let users = [];
  let affiliates = [];
  let currentPage = "home";
  let searchTimer = null;
  let toastTimer = null;
  let loadingUsers = false;

  const $ = id => document.getElementById(id);

  /* HELPERS */

  async function request(url, options = {}) {
    const response = await fetch(url, {
      cache: "no-store",
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error("The server returned an invalid response");
    }

    if (!response.ok || result.success === false) {
      throw new Error(result.error || "Request failed");
    }

    return result;
  }

  function notify(message, error = false) {
    const toast = $("ma-toast");
    if (!toast) return;

    toast.textContent = message;
    toast.style.background = error ? "#A92E38" : "#20202C";
    toast.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 2800);
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function money(value) {
    return "₦" + Number(value || 0).toLocaleString("en-NG");
  }

  function mergeSettings(base, incoming) {
    const result = { ...base };

    for (const [key, value] of Object.entries(incoming || {})) {
      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        result[key] &&
        typeof result[key] === "object" &&
        !Array.isArray(result[key])
      ) {
        result[key] = mergeSettings(result[key], value);
      } else {
        result[key] = value;
      }
    }

    return result;
  }

  function setButtonLoading(button, loading, originalText) {
    if (!button) return;

    button.disabled = loading;
    button.textContent = loading ? "SAVING..." : originalText;
  }

  /* NAVIGATION */

  function closeDrawer() {
    ROOT.classList.remove("ma-menu-open");
  }

  function openDrawer() {
    ROOT.classList.add("ma-menu-open");
  }

  function navigate(page) {
    const target = $("ma-page-" + page);

    if (!target) return;

    currentPage = page;

    ROOT.querySelectorAll(".ma-page").forEach(section => {
      section.classList.toggle(
        "active",
        section.id === "ma-page-" + page
      );
    });

    ROOT.querySelectorAll("[data-page]").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === page
      );
    });

    const searchWrap = $("ma-search-wrap");

    if (searchWrap) {
      searchWrap.hidden = !["home", "users", "affiliates"].includes(page);
    }

    const search = $("ma-search");

    if (search) {
      search.placeholder = page === "affiliates"
        ? "Search affiliates by username or email"
        : "Search users by username or email";

      search.value = "";
    }

    closeDrawer();

    if (page === "users") loadUsers();
    if (page === "affiliates") loadAffiliates();

    ROOT.scrollTo({ top: 0, behavior: "smooth" });
  }

  $("ma-menu-open")?.addEventListener("click", openDrawer);
  $("ma-menu-close")?.addEventListener("click", closeDrawer);
  $("ma-overlay")?.addEventListener("click", closeDrawer);

  ROOT.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click", () => {
      navigate(button.dataset.page);
    });
  });

  /* THEME */

  const savedTheme = localStorage.getItem("merrytask_admin_theme_v1");

  if (savedTheme === "dark") {
    ROOT.classList.add("ld-dark");
  }

  $("ma-theme-toggle")?.addEventListener("click", () => {
    ROOT.classList.toggle("ld-dark");

    const theme = ROOT.classList.contains("ld-dark")
      ? "dark"
      : "light";

    localStorage.setItem("merrytask_admin_theme_v1", theme);
  });

  /* DASHBOARD OVERVIEW */

  async function loadOverview() {
    try {
      const result = await request(API.overview);
      const stats = result.statistics || {};

      $("ma-total-users").textContent =
        Number(stats.totalUsers || 0).toLocaleString("en-NG");

      $("ma-activated-users").textContent =
        Number(stats.activatedUsers || 0).toLocaleString("en-NG");

      $("ma-referral-activations").textContent =
        Number(stats.activeReferralActivations || 0).toLocaleString("en-NG");

    } catch (error) {
      notify("Unable to load dashboard statistics", true);
      console.error("[ADMIN OVERVIEW]", error);
    }
  }

  /* SETTINGS */

  async function loadSettings() {
    try {
      const result = await request(API.settings);

      settings = mergeSettings(
        structuredClone(DEFAULT_SETTINGS),
        result.settings || {}
      );

      renderSettings();

    } catch (error) {
      notify("Unable to load settings", true);
      console.error("[ADMIN SETTINGS]", error);
    }
  }

  function renderSettings() {
    PAYMENT_KEYS.forEach(key => {
      const input = ROOT.querySelector(
        `[data-payment="${key}"]`
      );

      if (input) {
        input.checked = settings.paymentMethods[key] === true;
      }
    });

    const fees = settings.activationFees || {};

    [
      "trial",
      "novice",
      "director",
      "master",
      "creator"
    ].forEach(key => {
      const input = $("ma-fee-" + key);
      if (input) input.value = fees[key] ?? "";
    });

    $("ma-telegram-url").value = settings.telegramUrl || "";

    const raffle = settings.raffle || DEFAULT_SETTINGS.raffle;

    $("ma-raffle-slider").min = raffle.min;
    $("ma-raffle-slider").max = raffle.max;
    $("ma-raffle-slider").value = raffle.winningAmount;

    updateRaffleDisplay();

    renderAccountDetails();
  }

  async function saveSettings(updates, button, label) {
    setButtonLoading(button, true, label);

    try {
      const result = await request(API.settings, {
        method: "POST",
        body: JSON.stringify({ settings: updates })
      });

      settings = mergeSettings(
        settings,
        result.settings || updates
      );

      renderSettings();
      notify("Settings saved successfully");

      return true;

    } catch (error) {
      notify(error.message || "Unable to save settings", true);
      return false;

    } finally {
      setButtonLoading(button, false, label);
    }
  }

  /* PAYMENT METHODS */

  ROOT.querySelectorAll("[data-payment]").forEach(input => {
    input.addEventListener("change", async () => {
      const selected = input.dataset.payment;
      const wasChecked = input.checked;

      const previous = { ...settings.paymentMethods };

      const next = {};

      PAYMENT_KEYS.forEach(key => {
        next[key] = wasChecked && key === selected;
      });

      renderPaymentMethods(next);

      const saved = await saveSettings(
        { paymentMethods: next },
        null,
        ""
      );

      if (!saved) {
        renderPaymentMethods(previous);
      }
    });
  });

  function renderPaymentMethods(methods) {
    PAYMENT_KEYS.forEach(key => {
      const input = ROOT.querySelector(
        `[data-payment="${key}"]`
      );

      if (input) input.checked = methods[key] === true;
    });
  }

  /* ACCOUNT DETAILS */

  function renderAccountDetails() {
    const method = $("ma-account-method").value;
    const details = settings.accountDetails?.[method] || {};

    $("ma-account-name").value = details.accountName || "";
    $("ma-account-number").value = details.accountNumber || "";
    $("ma-bank-name").value = details.bankName || "";
  }

  $("ma-account-method")?.addEventListener("change", renderAccountDetails);

  $("ma-save-account")?.addEventListener("click", async () => {
    const method = $("ma-account-method").value;

    const accountName = $("ma-account-name").value.trim();
    const accountNumber = $("ma-account-number").value.trim();
    const bankName = $("ma-bank-name").value.trim();

    if (!accountName || !accountNumber || !bankName) {
      notify("Complete all account details", true);
      return;
    }

    const details = {
      ...(settings.accountDetails || {}),
      [method]: {
        accountName,
        accountNumber,
        bankName
      }
    };

    await saveSettings(
      { accountDetails: details },
      $("ma-save-account"),
      "SAVE DETAILS"
    );
  });

  /* ACTIVATION FEES */

  $("ma-save-fees")?.addEventListener("click", async () => {
    const fees = {};

    for (const key of [
      "trial",
      "novice",
      "director",
      "master",
      "creator"
    ]) {
      const value = Number($("ma-fee-" + key).value);

      if (!Number.isFinite(value) || value <= 0) {
        notify("Enter valid activation fees", true);
        return;
      }

      fees[key] = value;
    }

    await saveSettings(
      { activationFees: fees },
      $("ma-save-fees"),
      "SAVE ACTIVATION FEES"
    );
  });

  /* TELEGRAM URL */

  $("ma-save-telegram")?.addEventListener("click", async () => {
    const url = $("ma-telegram-url").value.trim();

    if (url) {
      try {
        const parsed = new URL(url);

        if (!["https:", "http:"].includes(parsed.protocol)) {
          throw new Error();
        }
      } catch {
        notify("Enter a valid Telegram URL", true);
        return;
      }
    }

    await saveSettings(
      { telegramUrl: url },
      $("ma-save-telegram"),
      "SAVE TELEGRAM URL"
    );
  });

  /* RAFFLE */

  function updateRaffleDisplay() {
    const value = Number($("ma-raffle-slider").value);

    $("ma-raffle-display").textContent = money(value);
  }

  $("ma-raffle-slider")?.addEventListener(
    "input",
    updateRaffleDisplay
  );

  $("ma-save-raffle")?.addEventListener("click", async () => {
    const winningAmount = Number($("ma-raffle-slider").value);

    await saveSettings(
      {
        raffle: {
          min: Number(settings.raffle.min ?? 800),
          max: Number(settings.raffle.max ?? 4800),
          winningAmount
        }
      },
      $("ma-save-raffle"),
      "SAVE RAFFLE SETTINGS"
    );
  });

  /* USERS */

  async function loadUsers(search = "") {
    if (loadingUsers) return;

    loadingUsers = true;

    const container = $("ma-users-list");

    if (container) {
      container.innerHTML = '<p class="ma-loading">Loading users...</p>';
    }

    try {
      const url = new URL(API.users, window.location.origin);

      if (search) url.searchParams.set("search", search);

      const result = await request(url.pathname + url.search);

      users = Array.isArray(result.users) ? result.users : [];

      renderUsers(users);

    } catch (error) {
      container.innerHTML =
        '<p class="ma-empty">Unable to load users. Please try again.</p>';

      console.error("[ADMIN USERS]", error);

    } finally {
      loadingUsers = false;
    }
  }

  function renderUsers(list) {
    const container = $("ma-users-list");

    if (!list.length) {
      container.innerHTML =
        '<p class="ma-empty">No activated users found.</p>';
      return;
    }

    container.innerHTML = list.map(user => `
      <article class="ma-user-card">
        <div class="ma-user-info">
          <strong>${escapeHTML(user.username || "No username")}</strong>
          <p>${escapeHTML(user.email || "")}</p>
          <div class="ma-user-meta">
            ${escapeHTML(user.packageId || "Activated account")}
          </div>
        </div>
      </article>
    `).join("");
  }

  /* AFFILIATES */

  async function loadAffiliates(search = "") {
    const container = $("ma-affiliates-list");

    container.innerHTML =
      '<p class="ma-loading">Loading affiliates...</p>';

    try {
      const url = new URL(API.affiliates, window.location.origin);

      if (search) url.searchParams.set("search", search);

      const result = await request(url.pathname + url.search);

      affiliates = Array.isArray(result.affiliates)
        ? result.affiliates
        : [];

      renderAffiliates(affiliates);

    } catch (error) {
      container.innerHTML =
        '<p class="ma-empty">Unable to load affiliates.</p>';

      console.error("[ADMIN AFFILIATES]", error);
    }
  }

  function renderAffiliates(list) {
    const container = $("ma-affiliates-list");

    if (!list.length) {
      container.innerHTML =
        '<p class="ma-empty">No active affiliates found.</p>';
      return;
    }

    container.innerHTML = list.map(user => `
      <article class="ma-affiliate-card">
        <div class="ma-count-pill">
          ${Number(user.referralCount || 0)}
        </div>
        <div class="ma-affiliate-info">
          <strong>${escapeHTML(user.username || "No username")}</strong>
          <p>${escapeHTML(user.email || "")}</p>
          <p>${Number(user.referralCount || 0)} activated referrals</p>
        </div>
      </article>
    `).join("");
  }

  /* SEARCH */

  $("ma-search")?.addEventListener("input", event => {
    clearTimeout(searchTimer);

    const value = event.target.value.trim();

    searchTimer = setTimeout(() => {
      if (currentPage === "users") {
        loadUsers(value);
      } else if (currentPage === "affiliates") {
        loadAffiliates(value);
      } else if (currentPage === "home") {
        navigate("users");

        $("ma-search").value = value;
        loadUsers(value);
      }
    }, 350);
  });

  /* CONTACT DEV */

  $("ma-contact-dev")?.addEventListener("click", () => {
    notify("Contact details have not been configured yet.");
  });

  /* INITIALIZE */

  async function initialize() {
    await Promise.all([
      loadOverview(),
      loadSettings()
    ]);
  }

  initialize();

})();
