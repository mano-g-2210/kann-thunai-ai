// POST /api/message — Kann Thunai AI backend
// Stores every user message / alert / feedback in Netlify Blobs so it
// reaches the admin Message Inbox in the dashboard.
import { getStore } from "@netlify/blobs";
import { randomUUID } from "node:crypto";
import { clientMeta, json } from "../lib/auth.mjs";

const TYPES = ["message", "sos", "alert", "feedback", "help", "checkin", "medicine", "fall", "family-alert", "location"];

export async function storeMessage(req, context, forcedType) {
  let body = {};
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Invalid request" }, 400);
  }

  const type = forcedType || (TYPES.includes(body.type) ? body.type : "message");
  const text = String(body.text || "").trim().slice(0, 2000);
  if (!text) return json({ ok: false, error: "Message text is required" }, 400);

  const location =
    body.location && typeof body.location === "object"
      ? {
          lat: Number(body.location.lat) || null,
          lng: Number(body.location.lng) || null,
          label: String(body.location.label || "").slice(0, 200),
          mapsUrl: String(body.location.mapsUrl || "").slice(0, 300),
        }
      : null;

  const record = {
    id: randomUUID(),
    type,
    name: String(body.name || "Kann Thunai user").trim().slice(0, 80),
    phone: String(body.phone || "").trim().slice(0, 30),
    text,
    location,
    at: new Date().toISOString(),
    ...clientMeta(req, context),
  };

  try {
    const store = getStore("kann-thunai-messages");
    await store.setJSON(`messages/${record.at}-${record.id}.json`, record);
  } catch (err) {
    console.error("Message storage failed:", err?.message || err);
    return json({ ok: false, error: "Storage unavailable" }, 500);
  }

  return json({ ok: true, stored: true, id: record.id, type, at: record.at });
}

export default async (req, context) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  return storeMessage(req, context);
};
