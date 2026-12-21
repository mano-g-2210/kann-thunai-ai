// GET /api/messages — Kann Thunai AI backend
// Admin Message Inbox: every stored user message / SOS / alert / feedback.
// Admin session required.
import { getStore } from "@netlify/blobs";
import { bearerToken, isValidSessionToken, json } from "../lib/auth.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
  if (!isValidSessionToken(bearerToken(req)))
    return json({ ok: false, error: "Unauthorized" }, 401);

  try {
    const store = getStore("kann-thunai-messages");
    const { blobs } = await store.list({ prefix: "messages/" });
    const latest = blobs.map((b) => b.key).sort().reverse().slice(0, 100);
    const records = (
      await Promise.all(latest.map((key) => store.get(key, { type: "json" }).catch(() => null)))
    ).filter(Boolean);
    return json({ ok: true, count: blobs.length, records });
  } catch (err) {
    console.error("Messages read failed:", err?.message || err);
    return json({ ok: false, error: "Storage unavailable" }, 500);
  }
};
