
"use strict";

const crypto = require("crypto");

const {
  readJSON,
  writeJSON
} = require("../github-storage");

const USERS_FILE = "data/users.json";
const SESSIONS_FILE = "data/sessions.json";
const BALANCES_FILE = "data/balances.json";

const WRITE_ATTEMPTS = 5;
const MAX_BALANCE = 100000000000;

function send(res, status, data) {
  return res.status(status).json(data);
}

function safeArray(value, key) {
  if (Array.isArray(value)) return value;

  return Array.isArray(value && value[key])
    ? value[key]
    : [];
}

function hashToken(token) {
  return crypto.createHash("sha256")
    .update(String(token))
    .digest("hex");
}

function safeCompare(a, b) {
  const first = Buffer.from(String(a || ""));
  const second = Buffer.from(String(b || ""));

  return first.length === second.length &&
    crypto.timingSafeEqual(first, second);
}

function getToken(req) {
  const authorization = String(req.headers.authorization || "");
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function getBody(req) {
  if (req.body && typeof req.body === "object") return req.body;

  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch (_) {
      return {};
    }
  }

  return {};
}

async function authenticate(req) {
  const token = getToken(req);
  if (!token) return null;

  const tokenHash = hashToken(token);

  const [sessionsResult, usersResult] = await Promise.all([
    readJSON(SESSIONS_FILE, []),
    readJSON(USERS_FILE, { users: [] })
  ]);

  const sessions = safeArray(sessionsResult.data);
  const users = safeArray(usersResult.data, "users");
  const now = Date.now();

  const session = sessions.find(item =>
    item &&
    item.active !== false &&
    item.expiresAt &&
    new Date(item.expiresAt).getTime() > now &&
    safeCompare(item.tokenHash, tokenHash)
  );

  if (!session) return null;

  return users.find(item =>
    item &&
    item.id === session.userId &&
    item.status === "active"
  ) || null;
}

function cleanBalance(value) {
  const source = value && typeof value === "object" ? value : {};

  function number(input) {
    const result = Number(input);
    return Number.isFinite(result) && result >= 0 ? result : 0;
  }

  return {
    dashboardBalance: number(source.dashboardBalance),
    earningsBalance: number(source.earningsBalance),
    raffleBalance: number(source.raffleBalance),
    referralEarnings: number(source.referralEarnings),
    updatedAt: source.updatedAt || null
  };
}

function validateSnapshot(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const fields = [
    "dashboardBalance",
    "earningsBalance",
    "raffleBalance",
    "referralEarnings"
  ];

  const snapshot = {};

  for (const field of fields) {
    const amount = value[field];

    if (
      typeof amount !== "number" ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > MAX_BALANCE
    ) {
      return null;
    }

    snapshot[field] = amount;
  }

  return snapshot;
}

function publicUser(user) {
  return {
    id: user.id || "",
    firstName: user.firstName || "",
    lastName: user.lastName || "",
    name: user.name || user.fullName || "",
    fullName: user.fullName || user.name || "",
    email: user.email || "",
    phone: user.phone || "",
    username: user.username || "",
    country: user.country || "",
    countryCode: user.countryCode || "",
    status: user.status || "",
    activated: user.status === "active",
    packageId: user.packageId || "",
    activationAmount: Number(user.activationAmount) || 0,
    activatedAt: user.activatedAt || null,
    referredBy: user.referredBy || ""
  };
}

async function getUserBalance(userId) {
  const result = await readJSON(BALANCES_FILE, {
    users: {},
    processedEvents: [],
    processedClaims: []
  });

  const data = result.data || {};
  const users = data.users && typeof data.users === "object"
    ? data.users
    : {};

  return cleanBalance(users[userId]);
}

async function saveUserBalance(userId, snapshot) {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const result = await readJSON(BALANCES_FILE, {
      users: {},
      processedEvents: [],
      processedClaims: []
    });

    const data = result.data && typeof result.data === "object"
      ? result.data
      : {};

    if (!data.users || typeof data.users !== "object" || Array.isArray(data.users)) {
      data.users = {};
    }

    /* Keep old event history intact, but no longer process event batches. */
    if (!Array.isArray(data.processedEvents)) {
      data.processedEvents = [];
    }

    if (!Array.isArray(data.processedClaims)) {
      data.processedClaims = [];
    }

    const saved = {
      ...snapshot,
      updatedAt: new Date().toISOString()
    };

    data.users[userId] = saved;

    try {
      await writeJSON(BALANCES_FILE, data, result.sha);
      return saved;

    } catch (error) {
      if (error.status !== 409 || attempt === WRITE_ATTEMPTS - 1) {
        throw error;
      }
    }
  }

  const error = new Error("Balance snapshot could not be saved.");
  error.status = 503;
  throw error;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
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
    const user = await authenticate(req);

    if (!user) {
      return send(res, 401, {
        success: false,
        message: "Your session is invalid or expired."
      });
    }

    if (req.method === "GET") {
      const balance = await getUserBalance(user.id);

      return send(res, 200, {
        success: true,
        user: publicUser(user),
        balance
      });
    }

    const body = getBody(req);
    const snapshot = validateSnapshot(body.balance);

    if (!snapshot) {
      return send(res, 400, {
        success: false,
        message: "Invalid balance snapshot."
      });
    }

    const saved = await saveUserBalance(user.id, snapshot);

    return send(res, 200, {
      success: true,
      message: "Balance snapshot saved.",
      user: publicUser(user),
      balance: saved
    });

  } catch (error) {
    console.error("[MERRYTASK BALANCES ERROR]", error);

    return send(res, error.status || 500, {
      success: false,
      message: error.status === 503
        ? error.message
        : "Unable to process balance information."
    });
  }
};
