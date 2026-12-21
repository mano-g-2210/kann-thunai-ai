// GET /api/login-records — Kann Thunai AI backend
// Returns stored login records from Netlify Blobs. Admin session required.
import { getStore } from "@netlify/blobs";
import { bearerToken, isValidSessionToken, json } from "../lib/auth.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
  if (!isValidSessionToken(bearerToken(req)))
    return json({ ok: false, error: "Unauthorized" }, 401);

  try {
    const store = getStore("kann-thunai-logins");
    const { blobs } = await store.list({ prefix: "logins/" });
    const latest = blobs.map((b) => b.key).sort().reverse().slice(0, 50);
    const records = (
      await Promise.all(latest.map((key) => store.get(key, { type: "json" }).catch(() => null)))
    ).filter(Boolean);
    return json({ ok: true, count: blobs.length, records });
  } catch (err) {
    console.error("Login records read failed:", err?.message || err);
    return json({ ok: false, error: "Storage unavailable" }, 500);
  }
};
