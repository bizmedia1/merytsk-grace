
"use strict";

const handlers = {
  "register": require("../lib/api-handlers/register"),
  "create-account": require("../lib/api-handlers/create-account"),
  "payment-status": require("../lib/api-handlers/payment-status"),
  "login": require("../lib/api-handlers/login"),

  // Admin handlers
  "admin-overview": require("../lib/api-handlers/admin-overview"),
  "admin-users": require("../lib/api-handlers/admin-users"),
  "admin-affiliates": require("../lib/api-handlers/admin-affiliates"),
  "admin-settings": require("../lib/api-handlers/admin-settings")
};

async function readRawBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    );
  }

  return Buffer.concat(chunks);
}

async function handler(req, res) {
  try {
    const routeValue = req.query?.route;

    const route = Array.isArray(routeValue)
      ? routeValue.join("/")
      : String(routeValue || "").replace(/^\/+|\/+$/g, "");

    const selectedHandler = handlers[route];

    if (!selectedHandler) {
      return res.status(404).json({
        success: false,
        error: "API route not found"
      });
    }

    req.rawBody = await readRawBody(req);

    if (req.rawBody.length) {
      try {
        req.body = JSON.parse(req.rawBody.toString("utf8"));
      } catch {
        return res.status(400).json({
          success: false,
          error: "Invalid JSON body"
        });
      }
    } else {
      req.body = {};
    }

    return await selectedHandler(req, res);

  } catch (error) {
    console.error("[MERRYTASK API ROUTER ERROR]", error);

    return res.status(500).json({
      success: false,
      error: "Internal server error"
    });
  }
}

handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
