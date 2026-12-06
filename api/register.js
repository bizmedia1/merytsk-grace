"use strict";

const crypto = require("crypto");
const { promisify } = require("util");
const { readJSON, writeJSON } = require("../lib/github-storage");

const scrypt = promisify(crypto.scrypt);

const REGISTRATIONS_FILE = "data/registrations.json";
const USERS_FILE = "data/users.json";

const REGISTRATION_DURATION = 24 * 60 * 60 * 1000;

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed."
    });
  }

  try {
    const body = req.body || {};

    const firstName = String(body.firstName || "").trim();
    const lastName = String(body.lastName || "").trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").trim();
    const country = String(body.country || "").trim();
    const countryCode = String(body.countryCode || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");

    if (!firstName || !lastName || !email || !phone || !username || !password) {
      return res.status(400).json({
        success: false,
        message: "All required fields must be provided."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address."
      });
    }

    if (!/^[a-zA-Z0-9]{1,10}$/.test(username)) {
      return res.status(400).json({
        success: false,
        message: "Username must contain 1 to 10 letters or numbers."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters."
      });
    }

    const [usersResult, registrationsResult] = await Promise.all([
      readJSON(USERS_FILE, { users: [] }),
      readJSON(REGISTRATIONS_FILE, { registrations: [] })
    ]);

    const users = Array.isArray(usersResult.data.users)
      ? usersResult.data.users
      : [];

    const registrations = Array.isArray(registrationsResult.data.registrations)
      ? registrationsResult.data.registrations
      : [];

    const existingUser = users.find(
      user => String(user.email || "").toLowerCase() === email
    );

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists."
      });
    }

    const existingRegistration = registrations.find(
      item =>
        String(item.email || "").toLowerCase() === email &&
        item.status === "pending" &&
        Number(item.expiresAt || 0) > Date.now()
    );

    if (existingRegistration) {
      return res.status(409).json({
        success: false,
        message: "A pending registration already exists for this email."
      });
    }

    const salt = crypto.randomBytes(16);
    const derivedKey = await scrypt(password, salt, 64);

    const passwordHash =
      `scrypt$${salt.toString("hex")}$${derivedKey.toString("hex")}`;

    const registrationId = crypto.randomUUID();
    const registrationToken = crypto.randomBytes(32).toString("hex");

    const registrationTokenHash = crypto
      .createHash("sha256")
      .update(registrationToken)
      .digest("hex");

    const now = Date.now();

    const registration = {
      id: registrationId,
      firstName,
      lastName,
      fullName,
      email,
      phone,
      country,
      countryCode,
      username,
      passwordHash,
      registrationTokenHash,
      status: "pending",
      createdAt: new Date(now).toISOString(),
      expiresAt: now + REGISTRATION_DURATION
    };

    registrations.push(registration);

    await writeJSON(
      REGISTRATIONS_FILE,
      { registrations },
      registrationsResult.sha
    );

    return res.status(201).json({
      success: true,
      message: "Registration details saved successfully.",
      registrationId,
      registrationToken,
      user: {
        firstName,
        lastName,
        fullName,
        email,
        phone,
        country,
        countryCode,
        username
      }
    });

  } catch (error) {
    console.error("Merrytask registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Registration could not be completed. Please try again."
    });
  }
};
