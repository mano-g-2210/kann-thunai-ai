// POST /api/sos — Kann Thunai AI backend
// Stores an SOS emergency alert (with location when shared) in Netlify
// Blobs so it appears at the top of the admin Message Inbox.
import { json } from "../lib/auth.mjs";
import { storeMessage } from "./message.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  return storeMessage(req, context, "sos");
};
