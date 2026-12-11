"use strict";

const API = "https://api.github.com";

// =================================
// IN-MEMORY CACHE
// =================================

const CACHE_TTL = 30 * 1000;
const cache = new Map();

function getCached(path) {
  const entry = cache.get(path);

  if (!entry) return null;

  if (Date.now() - entry.savedAt > CACHE_TTL) {
    cache.delete(path);
    return null;
  }

  return entry.value;
}

function setCached(path, value) {
  cache.set(path, {
    value,
    savedAt: Date.now()
  });
}

function invalidateCache(path) {
  cache.delete(path);
}

// =================================
// GITHUB CONFIGURATION
// =================================

function config() {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  const token = process.env.GITHUB_TOKEN;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (!owner || !repo || !token) {
    throw new Error(
      "GitHub storage environment variables are missing."
    );
  }

  return { owner, repo, token, branch };
}

// =================================
// GITHUB REQUEST
// =================================

async function request(path, options = {}) {
  const { token } = config();

  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      result.message || `GitHub API error: ${response.status}`
    );

    error.status = response.status;
    throw error;
  }

  return result;
}

// =================================
// FILE PATH
// =================================

function filePath(path) {
  return path
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

// =================================
// READ JSON
// =================================

async function readJSON(path, fallback = {}) {
  const cached = getCached(path);

  if (cached) {
    return {
      data: cached.data,
      sha: cached.sha
    };
  }

  const { owner, repo, branch } = config();

  try {
    const result = await request(
      `/repos/${owner}/${repo}/contents/${filePath(path)}?ref=${encodeURIComponent(branch)}`
    );

    if (result.type !== "file" || !result.content) {
      throw new Error("Invalid GitHub file response.");
    }

    const content = Buffer
      .from(result.content, "base64")
      .toString("utf8");

    const output = {
      data: JSON.parse(content),
      sha: result.sha
    };

    setCached(path, output);

    return output;

  } catch (error) {
    if (error.status === 404) {
      const output = {
        data: fallback,
        sha: null
      };

      setCached(path, output);

      return output;
    }

    throw error;
  }
}

// =================================
// WRITE JSON
// =================================

async function writeJSON(path, data, sha = null) {
  const { owner, repo, branch } = config();

  const content = Buffer
    .from(JSON.stringify(data, null, 2), "utf8")
    .toString("base64");

  const payload = {
    message: `Update ${path}`,
    content,
    branch
  };

  if (sha) {
    payload.sha = sha;
  }

  const result = await request(
    `/repos/${owner}/${repo}/contents/${filePath(path)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload)
    }
  );

  const output = {
    sha: result.content.sha,
    data
  };

  // Prevent stale data after a successful write.
  invalidateCache(path);

  // Store the newly written version.
  setCached(path, output);

  return output;
}

// =================================
// EXPORTS
// =================================

module.exports = {
  readJSON,
  writeJSON
};
