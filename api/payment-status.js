
"use strict";

const crypto = require("crypto");

const {
  readJSON,
  writeJSON
} = require("../lib/github-storage");

const PAYMENTS_FILE = "data/payments.json";
const USERS_FILE = "data/users.json";
const SESSIONS_FILE = "data/sessions.json";

const SESSION_DURATION_DAYS = 30;

const MOVANTRA_STATUS_URL =
  "https://api.movantrapay.com/v1/checkout/status/";

const ALLOWED_AMOUNTS = [
  350000,
  550000,
  1050000,
  1550000,
  2050000
];

function send(res, status, data) {
  return res.status(status).json(data);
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

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function hashToken(token) {
  return crypto.createHash("sha256")
    .update(String(token))
    .digest("hex");
}

function safeCompare(a, b) {
  const first = Buffer.from(String(a || ""));
  const second = Buffer.from(String(b || ""));

  if (first.length !== second.length) return false;

  return crypto.timingSafeEqual(first, second);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function makeUserId() {
  return "mt_user_" + Date.now() + "_" +
    crypto.randomBytes(6).toString("hex");
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");

  const expiresAt = new Date(
    Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  return {
    tokenHash: hashToken(token),
    userId,
    createdAt: new Date().toISOString(),
    expiresAt,
    active: true,
    token
  };
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    status: user.status
  };
}

async function issueSession(user, sessionsResult) {
  const sessions = safeArray(sessionsResult.data);
  const now = Date.now();

  const activeSessions = sessions.filter(session => {
    if (!session || !session.expiresAt) return false;

    return (
      session.active !== false &&
      new Date(session.expiresAt).getTime() > now
    );
  });

  const session = createSession(user.id);

  activeSessions.push({
    tokenHash: session.tokenHash,
    userId: session.userId,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    active: true
  });

  await writeJSON(
    SESSIONS_FILE,
    activeSessions,
    sessionsResult.sha
  );

  return {
    status: true,
    paymentStatus: "approved",
    activated: true,
    token: session.token,
    expiresAt: session.expiresAt,
    user: publicUser(user)
  };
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
      status: false,
      message: "Method not allowed."
    });
  }

  try {
    const body = getBody(req);

    const paymentId = String(body.paymentId || "").trim();
    const statusToken = String(body.statusToken || "").trim();

    if (!paymentId || !statusToken) {
      return send(res, 400, {
        status: false,
        message: "Payment details are required."
      });
    }

    const paymentsResult = await readJSON(PAYMENTS_FILE, []);
    const payments = safeArray(paymentsResult.data);

    const payment = payments.find(item =>
      item &&
      item.id === paymentId &&
      item.provider === "movantra" &&
      item.method === "checkout" &&
      item.activation === true
    );

    if (!payment) {
      return send(res, 404, {
        status: false,
        message: "Payment record not found."
      });
    }

    if (!ALLOWED_AMOUNTS.includes(Number(payment.amountKobo))) {
      return send(res, 400, {
        status: false,
        message: "Invalid activation amount."
      });
    }

    const suppliedTokenHash = hashToken(statusToken);

    if (!safeCompare(
      suppliedTokenHash,
      payment.statusTokenHash
    )) {
      return send(res, 403, {
        status: false,
        message: "Invalid payment verification token."
      });
    }

    if (payment.status === "superseded") {
      return send(res, 200, {
        status: true,
        paymentStatus: "superseded",
        activated: false,
        message: "This payment request has been replaced."
      });
    }

    const usersResult = await readJSON(USERS_FILE, []);
    const users = safeArray(usersResult.data);

    if (payment.status === "approved") {
      const existingUser = users.find(user =>
        user.paymentId === payment.id
      );

      if (!existingUser) {
        return send(res, 500, {
          status: false,
          message: "Activated account record could not be found."
        });
      }

      const sessionsResult = await readJSON(SESSIONS_FILE, []);

      const sessionResult = await issueSession(
        existingUser,
        sessionsResult
      );

      return send(res, 200, sessionResult);
    }

    if (payment.status === "expired") {
      return send(res, 200, {
        status: true,
        paymentStatus: "expired",
        activated: false,
        message: "This payment request has expired."
      });
    }

    if (payment.status !== "pending") {
      return send(res, 200, {
        status: true,
        paymentStatus: payment.status || "unknown",
        activated: false,
        message: "Payment is not awaiting verification."
      });
    }

    if (
      payment.activationExpiresAt &&
      Date.now() >= new Date(payment.activationExpiresAt).getTime()
    ) {
      payment.status = "expired";
      payment.expiredAt = new Date().toISOString();

      await writeJSON(
        PAYMENTS_FILE,
        payments,
        paymentsResult.sha
      );

      return send(res, 200, {
        status: true,
        paymentStatus: "expired",
        activated: false,
        message: "This payment request has expired."
      });
    }

    if (!payment.reference) {
      return send(res, 400, {
        status: false,
        message: "Payment reference is missing."
      });
    }

    const providerResponse = await fetch(
      MOVANTRA_STATUS_URL + encodeURIComponent(payment.reference),
      {
        method: "GET",
        headers: {
          "Accept": "application/json"
        }
      }
    );

    const providerResult = await providerResponse
      .json()
      .catch(() => ({}));

    if (!providerResponse.ok) {
      console.error(
        "[MERRYTASK MOVANTRA STATUS ERROR]",
        providerResult
      );

      return send(res, 502, {
        status: false,
        message: "Unable to verify payment right now."
      });
    }

    const providerState = String(
      providerResult.state || ""
    ).toLowerCase();

    const isPaid = providerResult.paid === true ||
      providerState === "paid";

    if (!isPaid) {
      return send(res, 200, {
        status: true,
        paymentStatus: "pending",
        activated: false,
        message: "Payment has not been confirmed yet."
      });
    }

    const existingUser = users.find(user =>
      normalizeEmail(user.email) === normalizeEmail(payment.email)
    );

    if (existingUser) {
      return send(res, 409, {
        status: false,
        message: "An account with this email already exists."
      });
    }

    const now = new Date().toISOString();

    const user = {
      id: makeUserId(),
      fullName: payment.customerName,
      name: payment.customerName,
      email: payment.email,
      phone: payment.phone,
      passwordHash: payment.passwordHash,
      packageId: payment.packageId,
      activationAmount: payment.amount,
      status: "active",
      paymentId: payment.id,
      createdAt: payment.createdAt || now,
      activatedAt: now
    };

    users.push(user);

    const updatedPayment = {
      ...payment,
      status: "approved",
      processedAt: now,
      passwordHash: undefined
    };

    const updatedPayments = payments.map(item =>
      item.id === payment.id ? updatedPayment : item
    );

    await writeJSON(
      USERS_FILE,
      users,
      usersResult.sha
    );

    await writeJSON(
      PAYMENTS_FILE,
      updatedPayments,
      paymentsResult.sha
    );

    const sessionsResult = await readJSON(SESSIONS_FILE, []);

    const sessionResult = await issueSession(
      user,
      sessionsResult
    );

    return send(res, 200, sessionResult);

  } catch (error) {
    console.error("[MERRYTASK PAYMENT STATUS ERROR]", error);

    return send(res, 500, {
      status: false,
      message: "Unable to verify payment. Please try again."
    });
  }
};
