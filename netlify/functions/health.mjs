// GET /api/health — Kann Thunai AI backend
import { json } from "../lib/auth.mjs";

export default async () =>
  json({
    ok: true,
    service: "Kann Thunai AI backend",
    endpoints: ["/api/login", "/api/login-records", "/api/message", "/api/messages", "/api/sos"],
    at: new Date().toISOString(),
  });
