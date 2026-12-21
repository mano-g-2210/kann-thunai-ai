// POST /api/login — Kann Thunai AI backend
// Checks the admin login on the server and stores EVERY login attempt
// (success + failed) as a record in Netlify Blobs storage.
import { getStore } from "@netlify/blobs";
import { randomUUID } from "node:crypto";
import { checkCredentials, clientMeta, json, makeSessionToken } from "../lib/auth.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  let body = {};
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Invalid request" }, 400);
  }

  const userId = String(body.userId || "").trim().slice(0, 80);
  const password = String(body.password || "");
  const success = checkCredentials(userId, password);

  const record = {
    id: randomUUID(),
    userId: userId || "(empty)",
    success,
    at: new Date().toISOString(),
    ...clientMeta(req, context),
  };

  let stored = false;
  try {
    const store = getStore("kann-thunai-logins");
    await store.setJSON(`logins/${record.at}-${record.id}.json`, record);
    stored = true;
  } catch (err) {
    console.error("Login record storage failed:", err?.message || err);
  }

  if (!success) {
    return json({ ok: false, error: "Wrong User ID or Password. Please try again.", stored }, 401);
  }
  return json({ ok: true, token: makeSessionToken(), stored, at: record.at });
};
