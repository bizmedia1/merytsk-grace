
"use strict";

const crypto = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(crypto.scrypt);

const {
  readJSON,
  writeJSON
} = require("../lib/github-storage");

const PAYMENTS_FILE = "data/payments.json";
const USERS_FILE = "data/users.json";

const MOVANTRA_SLUG = "954fa6d364";

const CHECKOUT_URL =
  `https://api.movantrapay.com/v1/checkout/${MOVANTRA_SLUG}/initiate`;

const PACKAGES = {
  creator: 20500,
  master: 15500,
  director: 10500,
  novice: 5500,
  trial: 3500
};

function send(res, status, data) {
  return res.status(status).json(data);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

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

function makeId() {
  return "mt_" + Date.now() + "_" +
    crypto.randomBytes(8).toString("hex");
}

function hashToken(token) {
  return crypto.createHash("sha256")
    .update(String(token))
    .digest("hex");
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scrypt(password, salt, 64);

  return [
    "scrypt",
    salt.toString("hex"),
    derivedKey.toString("hex")
  ].join("$");
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return send(res, 405, {
      success: false,
      message: "Method not allowed."
    });
  }

  try {
    const body = getBody(req);

    const customerName = String(
      body.customer_name || body.fullName || body.name || ""
    ).trim();

    const email = normalizeEmail(
      body.customer_email || body.email
    );

    const phone = normalizePhone(
      body.customer_phone || body.phone
    );

    const password = String(body.password || "");
    const packageId = String(
      body.packageId || body.package_id || ""
    ).trim().toLowerCase();

    const amount = PACKAGES[packageId];
    const amountKobo = amount * 100;

    if (!customerName || !email || !phone || !password || !packageId) {
      return send(res, 400, {
        success: false,
        message: "Please provide all registration details."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return send(res, 400, {
        success: false,
        message: "Please provide a valid email address."
      });
    }

    if (phone.length < 10 || phone.length > 15) {
      return send(res, 400, {
        success: false,
        message: "Please provide a valid phone number."
      });
    }

    if (password.length < 8) {
      return send(res, 400, {
        success: false,
        message: "Password must be at least 8 characters."
      });
    }

    if (!amount) {
      return send(res, 400, {
        success: false,
        message: "Invalid activation package."
      });
    }

    const usersResult = await readJSON(USERS_FILE, []);
    const users = safeArray(usersResult.data);

    const existingUser = users.find(user =>
      normalizeEmail(user.email) === email ||
      normalizePhone(user.phone) === phone
    );

    if (existingUser) {
      return send(res, 409, {
        success: false,
        message: "An account with this email or phone already exists."
      });
    }

    const paymentId = makeId();
    const statusToken = crypto.randomBytes(32).toString("hex");
    const passwordHash = await hashPassword(password);

    const providerResponse = await fetch(CHECKOUT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        customer_name: customerName,
        customer_email: email,
        customer_phone: phone,
        amount_kobo: amountKobo
      })
    });

    const providerResult = await providerResponse
      .json()
      .catch(() => ({}));

    if (!providerResponse.ok || !providerResult.payment) {
      console.error("[MERRYTASK MOVANTRA ERROR]", providerResult);

      return send(res, 502, {
        success: false,
        message: "Unable to generate payment account. Please try again."
      });
    }

    const checkout = providerResult.payment;

    const reference = String(checkout.reference || "").trim();
    const accountNumber = String(checkout.account_number || "").trim();
    const accountName = String(checkout.account_name || "").trim();
    const bankName = String(checkout.bank_name || "").trim();

    const returnedAmount = Number(
      checkout.total_kobo || checkout.amount_kobo
    );

    if (
      !reference ||
      !accountNumber ||
      !accountName ||
      !bankName ||
      returnedAmount !== amountKobo
    ) {
      console.error("[MERRYTASK INVALID CHECKOUT]", checkout);

      return send(res, 502, {
        success: false,
        message: "Payment provider returned invalid payment details."
      });
    }

    const parsedExpiry = checkout.expires_at
      ? new Date(checkout.expires_at)
      : null;

    const expiresAt =
      parsedExpiry && !Number.isNaN(parsedExpiry.getTime())
        ? parsedExpiry.toISOString()
        : new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const paymentsResult = await readJSON(PAYMENTS_FILE, []);
    const payments = safeArray(paymentsResult.data);

    const now = new Date().toISOString();

    for (const payment of payments) {
      if (
        payment.activation === true &&
        payment.status === "pending" &&
        (
          normalizeEmail(payment.email) === email ||
          normalizePhone(payment.phone) === phone
        )
      ) {
        payment.status = "superseded";
        payment.supersededAt = now;
      }
    }

    payments.push({
      id: paymentId,
      reference,
      customerName,
      email,
      phone,
      passwordHash,
      packageId,
      amount,
      amountKobo,
      provider: "movantra",
      method: "checkout",
      accountNumber,
      accountName,
      bankName,
      status: "pending",
      statusTokenHash: hashToken(statusToken),
      activation: true,
      createdAt: now,
      processedAt: null,
      activationExpiresAt: expiresAt
    });

    await writeJSON(
      PAYMENTS_FILE,
      payments,
      paymentsResult.sha
    );

    return send(res, 200, {
      success: true,
      paymentId,
      statusToken,
      reference,
      packageId,
      amount,
      amount_kobo: amountKobo,
      account_number: accountNumber,
      account_name: accountName,
      bank_name: bankName,
      expires_at: expiresAt,
      status_text: "Awaiting payment"
    });

  } catch (error) {
    console.error("[MERRYTASK CREATE ACCOUNT ERROR]", error);

    return send(res, 500, {
      success: false,
      message: "Unable to create account. Please try again."
    });
  }
};
