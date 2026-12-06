
"use strict";

const { readJSON, writeJSON } = require("../github-storage");

const FILE = "data/admin-settings.json";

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

  updatedAt: null
};

const PAYMENT_KEYS = [
  "dynamicPaga",
  "virtualPaga",
  "dynamicPalmpay",
  "movantraCheckout"
];

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
}

function isObject(value) {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function mergeObjects(current, updates) {
  const result = { ...current };

  for (const [key, value] of Object.entries(updates)) {
    if (isObject(value) && isObject(current[key])) {
      result[key] = mergeObjects(current[key], value);
    } else {
      result[key] = value;
    }
  }

  return result;
}

function sendError(res, status, error) {
  return res.status(status).json({
    success: false,
    error
  });
}

module.exports = async (req, res) => {
  setCors(res);

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  try {
    const stored = await readJSON(FILE, DEFAULT_SETTINGS);
    const current = {
      ...DEFAULT_SETTINGS,
      ...(isObject(stored.data) ? stored.data : {})
    };

    if (req.method === "GET") {
      return res.status(200).json({
        success: true,
        settings: current
      });
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST, OPTIONS");
      return sendError(res, 405, "Method not allowed");
    }

    const updates = req.body?.settings;

    if (!isObject(updates)) {
      return sendError(res, 400, "Settings object is required");
    }

    const allowedKeys = [
      "paymentMethods",
      "accountDetails",
      "activationFees",
      "telegramUrl",
      "raffle",
      "referralPayouts",
      "loanSettings"
    ];

    for (const key of Object.keys(updates)) {
      if (!allowedKeys.includes(key)) {
        return sendError(res, 400, `Invalid settings field: ${key}`);
      }
    }

    if (
      updates.paymentMethods !== undefined &&
      !isObject(updates.paymentMethods)
    ) {
      return sendError(res, 400, "Invalid payment methods settings");
    }

    if (updates.paymentMethods) {
      const methods = {
        ...current.paymentMethods,
        ...updates.paymentMethods
      };

      for (const key of Object.keys(updates.paymentMethods)) {
        if (!PAYMENT_KEYS.includes(key)) {
          return sendError(res, 400, `Invalid payment method: ${key}`);
        }

        if (typeof updates.paymentMethods[key] !== "boolean") {
          return sendError(res, 400, "Payment method values must be true or false");
        }
      }

      const enabled = PAYMENT_KEYS.filter(key => methods[key] === true);

      if (enabled.length > 1) {
        return sendError(
          res,
          400,
          "Only one payment method can be enabled at a time"
        );
      }
    }

    if (updates.activationFees !== undefined) {
      if (!isObject(updates.activationFees)) {
        return sendError(res, 400, "Invalid activation fees");
      }

      for (const [key, value] of Object.entries(updates.activationFees)) {
        if (
          !Object.prototype.hasOwnProperty.call(
            DEFAULT_SETTINGS.activationFees,
            key
          ) ||
          !Number.isFinite(Number(value)) ||
          Number(value) <= 0
        ) {
          return sendError(res, 400, `Invalid activation fee: ${key}`);
        }
      }
    }

    if (updates.telegramUrl !== undefined) {
      if (typeof updates.telegramUrl !== "string") {
        return sendError(res, 400, "Telegram URL must be text");
      }

      const url = updates.telegramUrl.trim();

      if (url) {
        try {
          const parsed = new URL(url);

          if (!["http:", "https:"].includes(parsed.protocol)) {
            return sendError(res, 400, "Telegram URL must use HTTP or HTTPS");
          }
        } catch {
          return sendError(res, 400, "Invalid Telegram URL");
        }
      }

      updates.telegramUrl = url;
    }

    if (updates.raffle !== undefined) {
      if (!isObject(updates.raffle)) {
        return sendError(res, 400, "Invalid raffle settings");
      }

      const raffle = {
        ...current.raffle,
        ...updates.raffle
      };

      for (const key of ["min", "max", "winningAmount"]) {
        if (!Number.isFinite(Number(raffle[key]))) {
          return sendError(res, 400, `Invalid raffle ${key}`);
        }
      }

      if (
        raffle.min < 800 ||
        raffle.max > 4800 ||
        raffle.min > raffle.max ||
        raffle.winningAmount < raffle.min ||
        raffle.winningAmount > raffle.max
      ) {
        return sendError(res, 400, "Raffle values must remain within ₦800–₦4,800");
      }
    }

    for (const key of [
      "accountDetails",
      "referralPayouts",
      "loanSettings"
    ]) {
      if (updates[key] !== undefined && !isObject(updates[key])) {
        return sendError(res, 400, `Invalid ${key} settings`);
      }
    }

    const next = mergeObjects(current, updates);
    next.updatedAt = new Date().toISOString();

    const saved = await writeJSON(FILE, next, stored.sha);

    return res.status(200).json({
      success: true,
      message: "Admin settings saved",
      settings: saved.data || next
    });

  } catch (error) {
    console.error("[ADMIN SETTINGS ERROR]", error);

    return res.status(500).json({
      success: false,
      error: "Unable to process admin settings"
    });
  }
};
