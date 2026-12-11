"use strict";

const {
  readJSON,
  writeJSON
} = require("../github-storage");

const SETTINGS_FILE = "data/admin-settings.json";

const CACHE_TTL = 30 * 1000;

let settingsCache = null;
let settingsCacheTime = 0;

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
  loanSettings: {},

  withdrawalEnabled: true
};

// =================================
// RESPONSE
// =================================

function send(res, status, data) {
  return res.status(status).json(data);
}

// =================================
// REQUEST BODY
// =================================

function getBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }

  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }

  return {};
}

// =================================
// OBJECT MERGING
// =================================

function mergeObjects(current, updates) {
  const result = { ...current };

  for (const [key, value] of Object.entries(updates)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      current[key] &&
      typeof current[key] === "object" &&
      !Array.isArray(current[key])
    ) {
      result[key] = mergeObjects(current[key], value);
    } else {
      result[key] = value;
    }
  }

  return result;
}

// =================================
// SETTINGS CACHE
// =================================

function getCachedSettings() {
  if (
    !settingsCache ||
    Date.now() - settingsCacheTime > CACHE_TTL
  ) {
    return null;
  }

  return settingsCache;
}

function updateSettingsCache(settings) {
  settingsCache = settings;
  settingsCacheTime = Date.now();
}

function clearSettingsCache() {
  settingsCache = null;
  settingsCacheTime = 0;
}

// =================================
// SETTINGS VALIDATION
// =================================

function validateSettings(current, updates) {
  const next = mergeObjects(current, updates);

  if (updates.withdrawalEnabled !== undefined) {
    if (typeof next.withdrawalEnabled !== "boolean") {
      return "Withdrawal setting must be true or false.";
    }
  }

  if (updates.paymentMethods !== undefined) {
    const methods = next.paymentMethods;

    if (
      !methods ||
      typeof methods !== "object" ||
      Array.isArray(methods)
    ) {
      return "Invalid payment methods.";
    }

    const allowed = [
      "dynamicPaga",
      "virtualPaga",
      "dynamicPalmpay",
      "movantraCheckout"
    ];

    for (const key of allowed) {
      if (typeof methods[key] !== "boolean") {
        return "Payment method settings must be true or false.";
      }
    }

    const enabled = allowed.filter(
      key => methods[key] === true
    );

    if (enabled.length > 1) {
      return "Only one payment method can be enabled at a time.";
    }
  }

  if (updates.activationFees !== undefined) {
    const fees = next.activationFees;

    for (const key of [
      "trial",
      "novice",
      "director",
      "master",
      "creator"
    ]) {
      const value = Number(fees[key]);

      if (!Number.isFinite(value) || value <= 0) {
        return "All activation fees must be valid amounts greater than zero.";
      }

      fees[key] = value;
    }
  }

  if (updates.accountDetails !== undefined) {
    if (
      !next.accountDetails ||
      typeof next.accountDetails !== "object" ||
      Array.isArray(next.accountDetails)
    ) {
      return "Invalid account details.";
    }

    for (const value of Object.values(next.accountDetails)) {
      if (
        value !== null &&
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
      ) {
        return "Invalid account detail value.";
      }
    }
  }

  if (updates.telegramUrl !== undefined) {
    const url = String(next.telegramUrl || "").trim();

    if (url) {
      try {
        const parsed = new URL(url);

        if (!["http:", "https:"].includes(parsed.protocol)) {
          return "Telegram URL must use HTTP or HTTPS.";
        }
      } catch {
        return "Please enter a valid Telegram URL.";
      }
    }

    next.telegramUrl = url;
  }

  if (updates.raffle !== undefined) {
    const raffle = next.raffle;

    const min = Number(raffle.min);
    const max = Number(raffle.max);
    const winningAmount = Number(raffle.winningAmount);

    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      !Number.isFinite(winningAmount) ||
      min < 800 ||
      max > 4800 ||
      min > max ||
      winningAmount < min ||
      winningAmount > max
    ) {
      return "Raffle amounts must stay between ₦800 and ₦4,800, with the winning amount inside the selected range.";
    }

    next.raffle = {
      min,
      max,
      winningAmount
    };
  }

  if (
    updates.referralPayouts !== undefined &&
    (
      !next.referralPayouts ||
      typeof next.referralPayouts !== "object" ||
      Array.isArray(next.referralPayouts)
    )
  ) {
    return "Invalid referral payout settings.";
  }

  if (
    updates.loanSettings !== undefined &&
    (
      !next.loanSettings ||
      typeof next.loanSettings !== "object" ||
      Array.isArray(next.loanSettings)
    )
  ) {
    return "Invalid loan settings.";
  }

  return next;
}

// =================================
// MAIN HANDLER
// =================================

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type"
  );

  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (!["GET", "POST"].includes(req.method)) {
    return send(res, 405, {
      success: false,
      message: "Method not allowed."
    });
  }

  try {
    // =================================
    // GET SETTINGS
    // =================================

    if (req.method === "GET") {
      const cached = getCachedSettings();

      if (cached) {
        return send(res, 200, {
          success: true,
          settings: cached
        });
      }

      const result = await readJSON(
        SETTINGS_FILE,
        DEFAULT_SETTINGS
      );

      const current = mergeObjects(
        DEFAULT_SETTINGS,
        result.data || {}
      );

      updateSettingsCache(current);

      return send(res, 200, {
        success: true,
        settings: current
      });
    }

    // =================================
    // UPDATE SETTINGS
    // =================================

    const body = getBody(req);
    const updates = body.settings;

    if (
      !updates ||
      typeof updates !== "object" ||
      Array.isArray(updates)
    ) {
      return send(res, 400, {
        success: false,
        message: "Settings object is required."
      });
    }

    // Always read the latest GitHub version before updating.
    // This preserves the correct file SHA for GitHub writes.

    const result = await readJSON(
      SETTINGS_FILE,
      DEFAULT_SETTINGS
    );

    const current = mergeObjects(
      DEFAULT_SETTINGS,
      result.data || {}
    );

    const updated = validateSettings(current, updates);

    if (typeof updated === "string") {
      return send(res, 400, {
        success: false,
        message: updated
      });
    }

    await writeJSON(
      SETTINGS_FILE,
      updated,
      result.sha
    );

    // Refresh this instance's cache immediately.
    updateSettingsCache(updated);

    return send(res, 200, {
      success: true,
      settings: updated
    });

  } catch (error) {
    console.error(
      "[MERRYTASK ADMIN SETTINGS ERROR]",
      error
    );

    if (error.status === 403 || error.status === 429) {
      return send(res, 503, {
        success: false,
        message: "GitHub API rate limit reached. Please try again shortly."
      });
    }

    return send(res, 500, {
      success: false,
      message: "Unable to process admin settings."
    });
  }
};
