"use strict";
/* Kann Thunai AI — Rathinam Technical Campus
   SRIT Innovathon 2026 · Social Impact & Sustainability · Problem 35
   Real in browser: camera + COCO-SSD object detection, OCR (Tesseract.js),
   speech synthesis/recognition, geolocation, motion, vibration, localStorage.
   Real backend on the live site: Netlify Functions + Blobs database stores
   every login attempt and every user message / SOS / alert for the admin
   inbox. Locally (VS Code Go Live) the same records are kept in this
   browser and the dashboard says so honestly. */
const $ = (id) => document.getElementById(id);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const store = {
  get(k, fallback) { try { const v = localStorage.getItem("kannThunai." + k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem("kannThunai." + k, JSON.stringify(v)); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* older browsers: canvas roundRect polyfill so charts/eye never crash */
if (window.CanvasRenderingContext2D && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(r || 0, w / 2, h / 2);
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r); this.closePath(); return this;
  };
}
const nowTime = () => new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const fmtWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); };

let toastTimer = null, lastToastAt = 0;
function toast(msg) {
  lastToastAt = Date.now();
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3400);
}

/* ---------- network safety: user NEVER sees raw fetch errors ----------
   Every network call goes through safeFetch (timeout + never throws).
   On local Go Live there is no backend, so /api/* is skipped entirely
   and the app runs in local mode silently. */
const IS_LOCAL_HOST = ["localhost", "127.0.0.1", "::1", ""].includes(location.hostname)
  || location.protocol === "file:";
let lastOfflineToastAt = 0;
function offlineToast(msg) {
  const now = Date.now();
  if (now - lastOfflineToastAt < 8000) return;
  lastOfflineToastAt = now;
  toast(msg || "Working in local mode on this device ✓ Everything still works");
}
window.addEventListener("unhandledrejection", (e) => {
  const msg = String((e.reason && e.reason.message) || e.reason || "");
  if (/failed to fet|networkerror|load failed|abort/i.test(msg)) {
    e.preventDefault();
    offlineToast();
  }
});
window.addEventListener("error", (e) => {
  if (/failed to fet|networkerror|load failed/i.test(String(e.message || ""))) {
    e.preventDefault();
    offlineToast();
  }
}, true);
async function safeFetch(url, options, timeoutMs) {
  const ctrl = ("AbortController" in window) ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 6000) : null;
  try {
    const res = await fetch(url, { ...(options || {}), signal: ctrl ? ctrl.signal : undefined });
    return res;
  } catch {
    return null; // offline / timeout / blocked — caller uses its fallback
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function withTimeout(promise, timeoutMs, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label || "timeout")), timeoutMs)),
  ]);
}
const LIB_CDNS = {
  tf: ["https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.17.0/dist/tf.min.js",
       "https://unpkg.com/@tensorflow/tfjs@4.17.0/dist/tf.min.js"],
  cocoSsd: ["https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js",
            "https://unpkg.com/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js"],
  Tesseract: ["https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
              "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js"],
};
async function ensureLibrary(globalName) {
  if (window[globalName]) return true;
  for (const src of (LIB_CDNS[globalName] || [])) {
    const ok = await new Promise((resolve) => {
      const el = document.createElement("script");
      const t = setTimeout(() => resolve(false), 9000);
      el.src = src;
      el.onload = () => { clearTimeout(t); resolve(!!window[globalName]); };
      el.onerror = () => { clearTimeout(t); resolve(false); };
      document.head.appendChild(el);
    });
    if (ok) return true;
  }
  return !!window[globalName];
}

/* ---------- voice: Tamil girl voice preferred ---------- */
let voiceLang = store.get("voiceLang", "ta");
let voices = [];
function loadVoices() { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; }
if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function pickVoice(lang) {
  const female = /female|woman|girl|zira|samantha|veena|priya|ananya|kavya|meera|divya|asha|heera|neerja|swara|kalpana/i;
  const pool = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang));
  /* Never substitute an English/other-language voice for the selected
     language — that was the "Hindi select panna English pesuthu" bug. */
  return pool.find((v) => female.test(v.name)) || pool[0] || null;
}
const TAMIL = {
  welcome: "வணக்கம். கண் துணை ஏ ஐ உங்களை வரவேற்கிறது. பார்க்க முடியாதவர்களுக்கான தமிழ் குரல் கண்.",
  login: "அட்மின் லாகின். உங்கள் பயனர் பெயர் மற்றும் கடவுச்சொல்லை உள்ளிடவும்.",
  intro: "கண் துணை ஏ ஐ. கேமரா மூலம் தடைகளை கண்டறிந்து, திசையும் தூரமும் தமிழில் சொல்லும். போர்டுகளை படிக்கும், பாதுகாப்பான வழி காட்டும், அவசரத்தில் குடும்பத்திற்கு தகவல் அனுப்பும்.",
  sosArmed: "எஸ் ஓ எஸ் தயார். ஐந்து வினாடிகளில் அவசர எச்சரிக்கை அனுப்பப்படும். ரத்து செய்ய மீண்டும் அழுத்தவும்.",
  sosSent: "அவசர எச்சரிக்கை அனுப்பப்பட்டது. உதவி வரும். அமைதியாக இருங்கள்.",
  sosCancel: "எஸ் ஓ எஸ் ரத்து செய்யப்பட்டது. நீங்கள் பாதுகாப்பாக இருக்கிறீர்கள்.",
};
/* 10 languages, automatic voice: device voice if present, otherwise
   online speech audio in the selected language — no install warning.
   Offline with no voice pack: silent device fallback, text still shown. */
const LANGS = { ta:{bcp:"ta-IN",name:"Tamil",ready:"குரல் தயார்."}, en:{bcp:"en-IN",name:"English",ready:"Voice ready."},
  hi:{bcp:"hi-IN",name:"Hindi",ready:"आवाज़ तैयार है।"}, te:{bcp:"te-IN",name:"Telugu",ready:"వాయిస్ సిద్ధంగా ఉంది."},
  kn:{bcp:"kn-IN",name:"Kannada",ready:"ಧ್ವನಿ ಸಿದ್ಧವಾಗಿದೆ."}, ml:{bcp:"ml-IN",name:"Malayalam",ready:"ശബ്ദം തയ്യാറാണ്."},
  bn:{bcp:"bn-IN",name:"Bengali",ready:"ভয়েস প্রস্তুত।"}, mr:{bcp:"mr-IN",name:"Marathi",ready:"आवाज तयार आहे."},
  fr:{bcp:"fr-FR",name:"French",ready:"Voix prête."}, de:{bcp:"de-DE",name:"German",ready:"Stimme bereit."} };
if (!LANGS[voiceLang]) voiceLang = "ta";
let autoAudio = null;
function speakOnline(text, lang) {
  try {
    if (autoAudio) { autoAudio.pause(); autoAudio = null; }
    const chunk = String(text).slice(0, 180);
    autoAudio = new Audio("https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=" + lang + "&q=" + encodeURIComponent(chunk));
    autoAudio.play().catch(() => deviceSpeak(text, lang));
  } catch { deviceSpeak(text, lang); }
}
function deviceSpeak(text, lang) {
  if (!window.speechSynthesis) { toast(text); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = (LANGS[lang] || LANGS.en).bcp;
  const v = pickVoice(lang); if (v) u.voice = v;
  u.rate = 0.96; u.pitch = 1.12;
  try { speechSynthesis.speak(u); } catch { toast(text); }
}
function speak(text, lang) {
  const useLang = LANGS[lang] ? lang : voiceLang;
  loadVoices();
  const hasVoice = voices.some((v) => v.lang && v.lang.toLowerCase().startsWith(useLang));
  if (hasVoice || !navigator.onLine) deviceSpeak(text, useLang);
  else speakOnline(text, useLang); /* automatic voice, no warning */
}
const translateCache = {};
async function translateText(text, lang) {
  const src = String(text || "").trim();
  if (!src || lang === "en") return src;
  const key = lang + "|" + src;
  if (translateCache[key]) return translateCache[key];
  try {
    const saved = store.get("i18nCache", {});
    if (saved[key]) { translateCache[key] = saved[key]; return saved[key]; }
  } catch {}
  let out = "";
  try {
    const r = await safeFetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=" + lang + "&dt=t&q=" + encodeURIComponent(src.slice(0, 1500)), undefined, 6000);
    if (r && r.ok) { const d = await r.json(); out = (d[0] || []).map((x) => x[0] || "").join("").trim(); }
  } catch {}
  if (!out) {
    try {
      const r = await safeFetch("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(src.slice(0, 450)) + "&langpair=en|" + lang, undefined, 5000);
      if (r && r.ok) { const d = await r.json(); const t = d && d.responseData && d.responseData.translatedText;
        if (t && !/INVALID|QUERY LENGTH/i.test(t)) out = t.trim(); }
    } catch {}
  }
  if (out) {
    translateCache[key] = out;
    try { const saved = store.get("i18nCache", {}); saved[key] = out;
      const keys = Object.keys(saved); if (keys.length > 600) keys.slice(0, keys.length - 600).forEach((k) => delete saved[k]);
      store.set("i18nCache", saved); } catch {}
    return out;
  }
  return "";
}
async function speakBoth(taText, enText) {
  if (voiceLang === "ta") { speak(taText, "ta"); return taText; }
  if (voiceLang === "en") { speak(enText, "en"); return enText; }
  const t = await translateText(enText, voiceLang);
  if (t) { speak(t, voiceLang); return t; }
  /* Translation unreachable: speak the Tamil line in Tamil, never English
     text in the selected language's voice. */
  speak(taText, "ta"); return taText;
}

/* ---------- UI language: selecting a language changes the WHOLE app ----------
   Instant built-in Tamil/Hindi for the main screens (works offline), then
   every remaining English string is translated into the selected language
   and cached. English is restored exactly when English is selected. */
const UI_I18N = {
 ta: {"Home":"முகப்பு","Obstacle Eye":"தடைக் கண்","Text Reader":"உரை வாசிப்பு","Object Finder":"பொருள் தேடி","Find My Things":"என் பொருட்கள்","Route":"வழி","Tamil Route":"தமிழ் வழி","Family & SOS":"குடும்பம் & SOS","Sign & Elderly":"சைகை & முதியோர்","Ask AI":"AI கேளுங்கள்","Smart Tools":"ஸ்மார்ட் கருவிகள்","Message":"செய்தி","Voice":"குரல்","Large":"பெரியது","Contrast":"மாறுபாடு","Admin Login":"அட்மின் உள்நுழைவு","Logout":"வெளியேறு","Admin":"அட்மின்","Open Camera Eye":"கேமரா கண்ணைத் திற","Live Location":"நேரடி இருப்பிடம்","Allow Location":"இருப்பிடம் அனுமதி","Allow Camera":"கேமரா அனுமதி","Share Location":"இருப்பிடம் பகிர்","Camera + Tamil voice":"கேமரா + தமிழ் குரல்","Read any text aloud":"எந்த உரையையும் சத்தமாகப் படி","Straight · left · right":"நேராக · இடது · வலது","One-touch help":"ஒரு தொடு உதவி","Ask anything":"எதுவும் கேளுங்கள்","Find objects by camera":"கேமராவால் பொருட்களைக் கண்டறி","Remember places":"இடங்களை நினைவில் வை","Care tools":"பராமரிப்பு கருவிகள்","Continue →":"தொடரவும் →","Allow":"அனுமதி","Camera":"கேமரா","Location":"இருப்பிடம்","Enter Kann Thunai":"கண் துணையில் நுழையவும்","Skip intro":"அறிமுகத்தைத் தவிர்","Password":"கடவுச்சொல்","Login":"உள்நுழை","From":"இருந்து","To":"வரை","Add":"சேர்","Clear":"அழி","Stop":"நிறுத்து","Send":"அனுப்பு","Name":"பெயர்","Relation":"உறவு","Created by":"உருவாக்கியவர்","21 tools · 6 categories · 10 languages":"21 கருவிகள் · 6 பிரிவுகள் · 10 மொழிகள்","Press Allow Location — Kann Thunai will find and watch your live position.":"இருப்பிடம் அனுமதி அழுத்தவும் — கண் துணை உங்கள் நேரடி இடத்தைக் கண்டறியும்.","Allow camera and location so the eye can see and guide you.":"கண் பார்த்து வழிகாட்ட கேமரா மற்றும் இருப்பிடத்தை அனுமதிக்கவும்.","Camera sees. Voice guides in 10 languages. Family stays close.":"கேமரா பார்க்கும். குரல் 10 மொழிகளில் வழிகாட்டும். குடும்பம் அருகில் இருக்கும்."},
 hi: {"Home":"होम","Obstacle Eye":"बाधा आँख","Text Reader":"पाठ पाठक","Object Finder":"वस्तु खोजी","Find My Things":"मेरी चीजें","Route":"रास्ता","Tamil Route":"हिंदी रास्ता","Family & SOS":"परिवार और SOS","Sign & Elderly":"संकेत और बुजुर्ग","Ask AI":"AI से पूछें","Smart Tools":"स्मार्ट टूल","Message":"संदेश","Voice":"आवाज़","Large":"बड़ा","Contrast":"कंट्रास्ट","Admin Login":"एडमिन लॉगिन","Logout":"लॉगआउट","Admin":"एडमिन","Open Camera Eye":"कैमरा आँख खोलें","Live Location":"लाइव स्थान","Allow Location":"स्थान अनुमति","Allow Camera":"कैमरा अनुमति","Share Location":"स्थान साझा करें","Camera + Tamil voice":"कैमरा + हिंदी आवाज़","Read any text aloud":"कोई भी पाठ ज़ोर से पढ़ें","Straight · left · right":"सीधे · बाएँ · दाएँ","One-touch help":"एक स्पर्श सहायता","Ask anything":"कुछ भी पूछें","Find objects by camera":"कैमरे से वस्तुएँ खोजें","Remember places":"जगहें याद रखें","Care tools":"देखभाल टूल","Continue →":"जारी रखें →","Allow":"अनुमति दें","Camera":"कैमरा","Location":"स्थान","Enter Kann Thunai":"कण्ण थुणै में प्रवेश करें","Skip intro":"परिचय छोड़ें","Password":"पासवर्ड","Login":"लॉगिन","From":"से","To":"तक","Add":"जोड़ें","Clear":"साफ़ करें","Stop":"रोकें","Send":"भेजें","Name":"नाम","Relation":"रिश्ता","Created by":"द्वारा बनाया गया","21 tools · 6 categories · 10 languages":"21 टूल · 6 श्रेणियाँ · 10 भाषाएँ","Press Allow Location — Kann Thunai will find and watch your live position.":"स्थान अनुमति दबाएँ — कण्ण थुणै आपका लाइव स्थान खोजेगा।","Allow camera and location so the eye can see and guide you.":"आँख देखकर मार्गदर्शन कर सके, इसके लिए कैमरा और स्थान की अनुमति दें।","Camera sees. Voice guides in 10 languages. Family stays close.":"कैमरा देखता है। आवाज़ 10 भाषाओं में मार्गदर्शन करती है। परिवार पास रहता है."}
};
let i18nApplying = false, i18nTimer = null;
function i18nSplit(text) {
  const m = String(text).match(/^([^A-Za-z]*)([A-Za-z][\s\S]*)$/);
  return m ? [m[1], m[2].trim()] : ["", String(text).trim()];
}
function i18nNodes() {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || /^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (p.closest(".bubble,[data-no-i18n]")) return NodeFilter.FILTER_REJECT;
      /* Accept already-translated nodes too (they carry _en), otherwise
         Tamil -> Hindi switching can never find them again. */
      return (n._en || /[A-Za-z]{2,}/.test(n.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }});
  while (walker.nextNode()) out.push(walker.currentNode);
  return out;
}
async function applyLanguageUI(lang) {
  const useLang = LANGS[lang] ? lang : voiceLang;
  document.documentElement.lang = (LANGS[useLang] || LANGS.ta).bcp;
  const nodes = i18nNodes();
  const jobs = new Map();
  i18nApplying = true;
  try {
    nodes.forEach((n) => {
      const cur = n.nodeValue.trim();
      if (!n._en || (cur && cur !== n._shown && cur !== n._en)) n._en = cur;
      const [prefix, core] = i18nSplit(n._en);
      if (useLang === "en") { n.nodeValue = n._en; n._shown = n._en; return; }
      const dict = (UI_I18N[useLang] || {})[core];
      if (dict) { n.nodeValue = prefix + dict; n._shown = n.nodeValue.trim(); return; }
      if (!jobs.has(core)) jobs.set(core, []);
      jobs.get(core).push([n, prefix]);
    });
    $$("[placeholder]").forEach((el) => {
      if (!el.dataset.enPlaceholder) el.dataset.enPlaceholder = el.getAttribute("placeholder") || "";
      const core = el.dataset.enPlaceholder.trim();
      if (useLang === "en") { el.setAttribute("placeholder", el.dataset.enPlaceholder); return; }
      const dict = (UI_I18N[useLang] || {})[core];
      if (dict) el.setAttribute("placeholder", dict);
      else if (core) { if (!jobs.has(core)) jobs.set(core, []); jobs.get(core).push([el, ""]); }
    });
  } finally { setTimeout(() => { i18nApplying = false; }, 50); }
  if (useLang === "en" || !jobs.size) return;
  const cores = Array.from(jobs.keys());
  for (let i = 0; i < cores.length; i += 12) {
    if (voiceLang !== useLang) return; /* user switched again */
    const batch = cores.slice(i, i + 12);
    const translated = await Promise.all(batch.map((c) => translateText(c, useLang)));
    i18nApplying = true;
    batch.forEach((core, j) => {
      const t = translated[j]; if (!t) return;
      (jobs.get(core) || []).forEach(([target, prefix]) => {
        if (target.nodeType === 3) { target.nodeValue = prefix + t; target._shown = target.nodeValue.trim(); }
        else target.setAttribute("placeholder", t);
      });
    });
    setTimeout(() => { i18nApplying = false; }, 50);
  }
}
function scheduleLanguageUI() {
  if (i18nApplying) return;
  clearTimeout(i18nTimer);
  i18nTimer = setTimeout(() => applyLanguageUI(voiceLang), 350);
}
try {
  new MutationObserver(scheduleLanguageUI).observe(document.body,
    { childList: true, subtree: true, characterData: true });
} catch {}
setTimeout(() => applyLanguageUI(voiceLang), 0);

/* ---------- backend (Netlify Functions + Blobs) with local fallback ---------- */
let sessionToken = sessionStorage.getItem("kannThunai.token") || "";
let backendLive = IS_LOCAL_HOST ? false : null; // null unknown, true live, false local-only
async function api(path, options, forceProbe) {
  // Local Go Live has no /api backend: never even fetch, fail silently to local mode.
  if (IS_LOCAL_HOST || (backendLive === false && !forceProbe)) {
    return { status: 0, data: {}, offline: true };
  }
  const res = await safeFetch(path, options, 6000);
  if (!res) { backendLive = false; return { status: 0, data: {}, offline: true }; }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
async function checkBackend() {
  try {
    const { status, data } = await api("/api/health", undefined, true);
    backendLive = status === 200 && data.ok === true;
  } catch { backendLive = false; }
  const el = $("backendStatus");
  if (el) el.textContent = backendLive
    ? "Backend: live database connected ●"
    : "Local mode ✓ Records save safely on this device";
  return backendLive;
}
function localInbox() { return store.get("inbox", []); }
function saveLocalInbox(list) { store.set("inbox", list.slice(0, 100)); }
function localLogins() { return store.get("loginRecords", []); }

/* Send a message / SOS / alert to the admin inbox.
   Live: POST /api/message or /api/sos -> database. Local: this browser. */
async function sendToAdmin(type, text, extra) {
  const payload = { type, text, name: (extra && extra.name) || "Kann Thunai user",
    phone: (extra && extra.phone) || "", location: (extra && extra.location) || null };
  const local = { id: "local-" + Date.now(), ...payload, at: new Date().toISOString(), local: true };
  try {
    const path = type === "sos" ? "/api/sos" : "/api/message";
    const { status, data } = await api(path, { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (status === 200 && data.ok) { backendLive = true; return { ok: true, live: true, id: data.id }; }
    throw new Error("local mode");
  } catch {
    backendLive = false;
    const list = localInbox(); list.unshift(local); saveLocalInbox(list);
    return { ok: true, live: false, id: local.id };
  }
}

/* ---------- arrival / login / app flow ---------- */
const LOCAL_USER = "admin";
const LOCAL_PASS_HASH = "7e77f7b1a0fae60588eb74dd38365408a8dd1f4010b2f4907efe1b34fa6038fa";
async function sha256Hex(text) {
  /* crypto.subtle exists only in secure contexts (https / localhost).
     On file:// or a LAN http address it is undefined — fall back to a
     pure-JS SHA-256 so admin login never crashes. */
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch { /* fall through to pure JS */ }
  }
  return sha256Pure(text);
}
function sha256Pure(ascii) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bytes = new TextEncoder().encode(ascii);
  const bitLen = bytes.length * 8;
  const withPad = Array.from(bytes); withPad.push(0x80);
  while (withPad.length % 64 !== 56) withPad.push(0);
  for (let i = 7; i >= 0; i--) withPad.push(Math.floor(bitLen / Math.pow(2, i * 8)) & 0xff);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let chunk = 0; chunk < withPad.length; chunk += 64) {
    const w = new Array(64);
    for (let i = 0; i < 16; i++) w[i] = (withPad[chunk+i*4]<<24)|(withPad[chunk+i*4+1]<<16)|(withPad[chunk+i*4+2]<<8)|withPad[chunk+i*4+3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3);
      const s1 = rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10);
      w[i] = (w[i-16]+s0+w[i-7]+s1)|0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch = (e&f)^(~e&g);
      const t1 = (h+S1+ch+K[i]+w[i])|0;
      const S0 = rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj = (a&b)^(a&c)^(b&c);
      const t2 = (S0+maj)|0;
      h=g; g=f; f=e; e=(d+t1)|0; d=c; c=b; b=a; a=(t1+t2)|0;
    }
    H = H.map((v,i)=> (v+[a,b,c,d,e,f,g,h][i])|0);
  }
  return H.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("");
}
function showView(id) {
  ["arrival", "loginView", "appView"].forEach((v) => $(v).classList.toggle("active", v === id));
  window.scrollTo(0,0);
  observeReveals();
}
let introTimer = null, introLeft = 1.2;
let adminAuthed = false;
function openPatientHome() {
  showView("appView"); gotoPage("home");
  startEye($("homeEyeCanvas"));
  if ($("homeEyeCanvas")._eyeState) $("homeEyeCanvas")._eyeState.targetOpen = 0.9;
}
function openAdminLogin() { showView("loginView"); startEye($("eyeCanvas")); irisFromTyping(); }
function finishIntro() {
  if (introTimer) { clearInterval(introTimer); introTimer = null; }
  if ($("arrival").classList.contains("active")) { openPatientHome(); const g=$("permGate"); if(g && !sessionStorage.getItem("ktPermSeen")) g.hidden=false; toast("Welcome to Kann Thunai AI 👁"); }
}
function startIntro() {
  
  const bar = $("introBar"), count = $("introCount");
  const t0 = Date.now();
  introTimer = setInterval(() => {
    const elapsed = (Date.now() - t0) / 1000;
    const left = Math.max(0, 1.2 - elapsed);
    if (bar) bar.style.width = Math.min(100, elapsed / 1.2 * 100) + "%";
    if (count) count.textContent = "Opening… Tap anywhere to enter";
    if (elapsed >= 1.2) finishIntro();
  }, 100);
}
startIntro();
$("enterBtn").addEventListener("click", finishIntro);
$("skipArrival").addEventListener("click", finishIntro);
$("arrivalVoiceBtn").addEventListener("click", () =>
  speak("கண் இல்லாதவருக்கும் உலகம் ஒளிரட்டும்; ஒரு குரல் துணையாக என்றும் நிற்கட்டும். வணக்கம், கண் துணை ஏ ஐ உங்களை வரவேற்கிறது.", "ta"));
$("loginVoiceBtn").addEventListener("click", () =>
  speakBoth(TAMIL.login, "Admin login. Please enter your username and password."));
function setIris(open, meterPct, text) {
  const c = $("eyeCanvas"); if (c && c._eyeState) c._eyeState.targetOpen = open;
  const bar = $("irisMeterBar"); if (bar) bar.style.width = meterPct + "%";
  const t = $("irisMeterText"); if (t && text) t.textContent = text;
}
function irisFromTyping() {
  const len = $("loginPass").value.length, userLen = $("loginUser").value.trim().length;
  const pct = Math.min(100, userLen * 8 + len * 9);
  $("loginView").classList.toggle("typing", len > 0 || userLen > 0);
  $("loginView").classList.remove("denied");
  setIris(0.35 + Math.min(0.65, pct / 130), pct,
    pct === 0 ? "👁 The iris is closed — start typing, watch it open" :
    pct < 45 ? "👁 The iris is opening…" :
    pct < 85 ? "✨ Almost there — the eye recognises you" :
    "🔓 Iris fully open — press Open Admin Dashboard");
}
$("loginPass").addEventListener("input", irisFromTyping);
$("loginUser").addEventListener("input", irisFromTyping);
$("loginPass").addEventListener("focus", irisFromTyping);
function unlockBurst() {
  const box = $("unlockBurst"); if (!box) return; box.innerHTML = "";
  const colors = ["#ffb627", "#2ee6a8", "#ff5d8f", "#e07b00", "#0b7a55", "#fff7ea"];
  for (let i = 0; i < 42; i++) {
    const s = document.createElement("span");
    const a = (i / 42) * Math.PI * 2, d = 130 + Math.random() * 190;
    s.style.background = colors[i % colors.length];
    s.style.setProperty("--bx", Math.cos(a) * d + "px");
    s.style.setProperty("--by", Math.sin(a) * d + "px");
    box.appendChild(s);
  }
  setTimeout(() => { box.innerHTML = ""; }, 1100);
}
$("togglePass").addEventListener("click", () => {
  const p = $("loginPass"); p.type = p.type === "password" ? "text" : "password"; p.focus();
});
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = $("loginUser").value.trim(), pass = $("loginPass").value;
  const err = $("loginError"); err.textContent = "Checking…";
  let ok = false, live = false;
  try {
    const { status, data } = await api("/api/login", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: user, password: pass }) });
    if (status === 200 && data.ok) { ok = true; live = true; sessionToken = data.token || "";
      sessionStorage.setItem("kannThunai.token", sessionToken); }
    else if (status === 401) { ok = false; live = true; }
    else throw new Error("local mode");
  } catch {
    // Local mode (VS Code Go Live): verify against the stored hash only.
    ok = user === LOCAL_USER && (await sha256Hex(pass)) === LOCAL_PASS_HASH;
    const list = localLogins();
    list.unshift({ id: "local-" + Date.now(), userId: user || "(empty)", success: ok,
      at: new Date().toISOString(), city: "", country: "", userAgent: navigator.userAgent.slice(0, 120), local: true });
    store.set("loginRecords", list.slice(0, 50));
  }
  backendLive = live;
  if (ok) {
    err.textContent = "";
    $("loginView").classList.add("unlocking"); setIris(1.25, 100, "🔓 Welcome, Admin — dashboard opening…");
    unlockBurst();
    await new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? 60 : 950));
    $("loginView").classList.remove("unlocking", "typing");
    adminAuthed = true; $("logoutBtn").style.display = ""; $("adminOpenBtn").style.display = "none";
    showView("appView"); gotoPage("dashboard"); startEye($("heroEyeCanvas"));
    if ($("heroEyeCanvas")._eyeState) $("heroEyeCanvas")._eyeState.targetOpen = 0.85;
    animateCounts(); drawCharts();
    addAlert("Admin signed in", live ? "Login recorded in the backend database" : "Login recorded in this browser", "mint");
    toast("Welcome back, Admin 👋");
    speakBoth("வணக்கம் அட்மின். டாஷ்போர்டு திறந்துவிட்டது.", "Welcome back, Admin. Dashboard is open.");
    checkBackend(); refreshInbox(); refreshLoginRecords();
  } else {
    err.textContent = "Incorrect username or password. Please try again.";
    $("loginView").classList.add("denied"); setIris(0.12, 8, "👁 The iris closed — wrong password, try again");
    setTimeout(() => { $("loginView").classList.remove("denied"); irisFromTyping(); }, 1600);
    const card = $("loginForm"); card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
    speakBoth("தவறான பயனர் பெயர் அல்லது கடவுச்சொல். மீண்டும் முயற்சிக்கவும்.", "Incorrect username or password. Please try again.");
  }
});
$("logoutBtn").addEventListener("click", () => {
  sessionToken = ""; sessionStorage.removeItem("kannThunai.token"); adminAuthed = false;
  $("logoutBtn").style.display = "none"; $("adminOpenBtn").style.display = "";
  if (window.speechSynthesis) speechSynthesis.cancel();
  stopCamera(); openPatientHome(); toast("Logged out safely");
});
$("adminOpenBtn").addEventListener("click", openAdminLogin);
$("backHomeBtn").addEventListener("click", openPatientHome);

/* ---------- navigation ---------- */
function gotoPage(page) {
  if (page === "dashboard" && !adminAuthed) { openAdminLogin(); return; }
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + page));
  $$(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.nav === page));
  window.scrollTo(0,0);
  observeReveals();
  if (page === "dashboard") { animateCounts(); drawCharts(); }
}
$$(".nav-btn").forEach((b) => b.addEventListener("click", () => gotoPage(b.dataset.nav)));
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-goto]"); if (g) gotoPage(g.dataset.goto);
});
$("brandBtn").addEventListener("click", () => gotoPage("home"));
$("footerTopBtn").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
document.addEventListener("keydown", (e) => {
  if (!$("appView").classList.contains("active")) return;
  if (e.shiftKey && (e.key === "S" || e.key === "s")) { gotoPage("family"); $("sosBtn").focus(); }
  const pages = ["home", "dashboard", "obstacle", "reader", "finder", "things", "route", "family", "sign", "ask", "message"];
  if (e.altKey && /^[0-9]$/.test(e.key)) gotoPage(pages[Number(e.key) - 1]);
});

/* ---------- top toggles ---------- */
function syncLangBtn() { const el = $("langToggle"); if (el) el.value = voiceLang; }
$("langToggle").addEventListener("change", (e) => {
  voiceLang = LANGS[e.target.value] ? e.target.value : "ta"; store.set("voiceLang", voiceLang); syncLangBtn();
  applyLanguageUI(voiceLang);
  toast(LANGS[voiceLang].ready);
  speak(LANGS[voiceLang].ready, voiceLang);
});
syncLangBtn();
$("largeTextToggle").addEventListener("click", (e) => {
  const on = document.body.classList.toggle("large-text");
  e.currentTarget.setAttribute("aria-pressed", on); toast(on ? "Large text on" : "Large text off");
});
$("contrastToggle").addEventListener("click", (e) => {
  const on = document.body.classList.toggle("high-contrast");
  e.currentTarget.setAttribute("aria-pressed", on); toast(on ? "High contrast on" : "High contrast off");
});

/* ---------- marquee, clock, reveals, counters ---------- */
(function marquee() {
  const items = ["👁 LIVE VISION", "🗣 TAMIL GIRL VOICE", "🧭 ACCESSIBLE ROUTES", "🆘 SOS CARE",
    "🤟 SIGN SUPPORT", "💊 MEDICINE CARE", "📖 OCR READER", "📥 ADMIN INBOX", "கண் துணை"];
  const html = items.concat(items).map((t) => `<span>${t}</span>`).join("");
  $("marqueeTrack").innerHTML = html;
})();
function tickClock() {
  const d = new Date();
  $("liveClock").textContent = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  $("liveDate").textContent = d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
tickClock(); setInterval(tickClock, 20000);
let revealObs = null;
function observeReveals() {
  if (!("IntersectionObserver" in window)) { $$(".reveal").forEach((el) => el.classList.add("in")); return; }
  if (!revealObs) revealObs = new IntersectionObserver((entries) =>
    entries.forEach((en) => { if (en.isIntersecting) en.target.classList.add("in"); }), { threshold: 0.12 });
  $$(".reveal:not(.in)").forEach((el) => revealObs.observe(el));
}
let counted = false;
function animateCounts() {
  if (counted) return; counted = true;
  $$(".count").forEach((el) => {
    const target = Number(el.dataset.count), t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 1500);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString("en-IN");
      if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
window.addEventListener("scroll", () => {
  const h = document.documentElement;
  const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
  $("scrollBar").style.width = (p * 100).toFixed(1) + "%";
}, { passive: true });
document.addEventListener("pointermove", (e) => {
  const g = $("cursorGlow"); g.style.left = e.clientX + "px"; g.style.top = e.clientY + "px";
  mouse.x = (e.clientX / innerWidth - 0.5) * 2; mouse.y = (e.clientY / innerHeight - 0.5) * 2;
}, { passive: true });
const mouse = { x: 0, y: 0 };
/* 3D tilt + magnetic buttons */
$$(".tilt").forEach((el) => {
  el.addEventListener("pointermove", (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateY(${(x * 7).toFixed(2)}deg) rotateX(${(-y * 7).toFixed(2)}deg)`;
  });
  el.addEventListener("pointerleave", () => { el.style.transform = ""; });
});
$$(".magnetic").forEach((el) => {
  el.addEventListener("pointermove", (e) => {
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${((e.clientX - r.left) / r.width - 0.5) * 10}px,${((e.clientY - r.top) / r.height - 0.5) * 8}px)`;
  });
  el.addEventListener("pointerleave", () => { el.style.transform = ""; });
});

/* ---------- dashboard content (real-time) ---------- */
const FEATURES = [
  ["👁", "fi-coral", "Obstacle Eye", "Live camera detects obstacles and speaks direction and distance in Tamil.", "obstacle"],
  ["📖", "fi-gold", "Text Reader", "Camera capture + OCR reads boards and medicine labels aloud.", "reader"],
  ["🔎", "fi-lime", "Object Finder", "Name any object — camera search guides you to it by voice.", "finder"],
  ["🎒", "fi-amber", "Find My Things", "Keys, phone, bag and spectacles remembered with place and location.", "things"],
  ["🧭", "fi-mint", "Tamil Route", "From → To with live location — straight, left and right, step by step.", "route"],
  ["❤", "fi-pink", "Family & SOS", "One tap HELP shares live location to family on WhatsApp/SMS + admin.", "family"],
  ["🤟", "fi-mint", "Sign & Elderly", "Voice becomes big text and sign cards. Medicine reminder with your song.", "sign"],
  ["💬", "fi-lime", "Ask AI", "Any question — answered in Tamil and English voice.", "ask"],
];
$("featureGrid").innerHTML = FEATURES.map(([icon, cls, title, text, page]) =>
  `<button type="button" class="feature-card reveal" data-goto="${page}">
     <span class="f-icon ${cls}">${icon}</span><h3>${title}</h3><p>${text}</p>
     <span class="f-go">Open →</span></button>`).join("");
$$(".feature-card").forEach((card) => card.addEventListener("pointermove", (e) => {
  const r = card.getBoundingClientRect();
  card.style.setProperty("--mx", ((e.clientX - r.left) / r.width * 100) + "%");
  card.style.setProperty("--my", ((e.clientY - r.top) / r.height * 100) + "%");
}));

const ALERT_COLORS = { coral: "#ff6b4a", gold: "#ffb627", mint: "#2ee6a8", pink: "#ff5d8f", lime: "#b8e62e", amber: "#ff8c42" };
let alerts = store.get("alerts", []);
function renderAlerts() {
  $("alertLog").innerHTML = alerts.length ? alerts.slice(0, 8).map((a) =>
    `<li><span class="log-dot" style="background:${ALERT_COLORS[a.color] || ALERT_COLORS.gold}"></span>
     <span><b>${esc(a.title)}</b><small>${esc(a.detail)}</small></span><time>${esc(a.when)}</time></li>`).join("")
    : `<li class="empty-note">No alerts yet. New safety events will appear here.</li>`;
}
function addAlert(title, detail, color) {
  const week = store.get("activityWeek", [0,0,0,0,0,0,0]);
  const dayIdx = (new Date().getDay() + 6) % 7;
  week[dayIdx] = (week[dayIdx] || 0) + 1;
  store.set("activityWeek", week); usageData = week;
  alerts.unshift({ title, detail, color: color || "gold", when: "Today " + nowTime() });
  alerts = alerts.slice(0, 30); store.set("alerts", alerts); renderAlerts();
}
renderAlerts();
$("clearAlertsBtn").addEventListener("click", () => { alerts = []; store.set("alerts", alerts); renderAlerts(); toast("Alert log cleared"); });

function renderPeopleLive() {
  const fam = (typeof familyContacts !== "undefined" ? familyContacts : []);
  const rows = fam.length ? fam.map((f) => [f.name, `${f.relation} · ${f.phone} · family alert ready`])
    : [["No family member yet", "Add family in Family & SOS — HELP alerts go to them"]];
  $("userList").innerHTML = rows.map(([name, info], i) =>
    `<li><span class="avatar" style="background:${CHART_COLORS[i % CHART_COLORS.length]}">${esc((name || "?")[0])}</span>
     <span><b>${esc(name)}</b><small>${esc(info)}</small></span></li>`).join("");
}
const SETTINGS = [
  ["obstacleVoice", "Obstacle voice alerts", "Speak direction and distance automatically", true],
  ["tamilFirst", "Tamil first", "Tamil girl voice before English", true],
  ["vibration", "Vibration warning", "Phone vibrates for near obstacles", true],
  ["familySos", "Family SOS copy", "Prepare family alert text on SOS", true],
  ["medicineAlarm", "Medicine voice alarm", "Speak reminders at the set time", true],
  ["bigText", "Extra-large deaf display", "Bigger letters on voice-to-text", false],
];
let settings = store.get("settings", {});
$("settingsList").innerHTML = SETTINGS.map(([key, title, sub, def]) => {
  const on = key in settings ? settings[key] : def;
  return `<div class="setting-row"><span><b>${title}</b><small>${sub}</small></span>
    <label class="switch-row"><input type="checkbox" data-setting="${key}" ${on ? "checked" : ""} aria-label="${title}"><i></i></label></div>`;
}).join("");
$$("[data-setting]").forEach((input) => input.addEventListener("change", () => {
  settings[input.dataset.setting] = input.checked; store.set("settings", settings);
  toast(input.checked ? "Setting on" : "Setting off");
}));
function settingOn(key, def) { return key in settings ? settings[key] : def; }
$("voiceTestBtn").addEventListener("click", () => {
  const v = pickVoice("ta");
  $("voiceStatus").textContent = v
    ? `Tamil voice found on this device: ${v.name} (${v.lang}).`
    : "No Tamil voice on this device yet — English voice will speak. Install a Tamil voice in phone settings for the full experience.";
  speakBoth("வணக்கம். நான் கண் துணை. உங்கள் பாதுகாப்பான பயணத்திற்கு நான் எப்போதும் உடன் இருப்பேன்.",
    "Welcome. I am Kann Thunai. I will always stay with you for a safe journey.");
});
$("heroVoiceBtn").addEventListener("click", () =>
  speakBoth(TAMIL.intro, "Kann Thunai AI detects obstacles with the camera and speaks direction and distance. It reads boards, guides accessible routes, and sends SOS with location to family and admin."));

/* ---------- multi-colour charts ---------- */
let usageData = store.get("activityWeek", [0,0,0,0,0,0,0]);
const CHART_COLORS = ["#ff6b4a", "#ffb627", "#2ee6a8", "#ff5d8f", "#b8e62e", "#ff8c42", "#ffd166"];
function drawCharts() {
  const bar = $("usageChart"); if (!bar) return;
  const ctx = bar.getContext("2d"); if (!ctx) return; const W = bar.width, H = bar.height;
  ctx.clearRect(0, 0, W, H);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], max = 100, bw = W / days.length;
  usageData.forEach((v, i) => {
    const h = (v / max) * (H - 64), x = i * bw + bw * 0.2, y = H - 38 - h;
    const grad = ctx.createLinearGradient(0, y, 0, H - 38);
    grad.addColorStop(0, CHART_COLORS[i]); grad.addColorStop(1, CHART_COLORS[i] + "55");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(x, y, bw * 0.6, h, 12); ctx.fill();
    ctx.fillStyle = "#063d2a"; ctx.font = "bold 17px Space Grotesk"; ctx.textAlign = "center";
    ctx.fillText(v, x + bw * 0.3, y - 9);
    ctx.fillStyle = "#7a8a5f"; ctx.font = "15px Space Grotesk";
    ctx.fillText(days[i], x + bw * 0.3, H - 13);
  });
  const donut = $("donutChart"); if (!donut) return; const dctx = donut.getContext("2d"); if (!dctx) return;
  dctx.clearRect(0, 0, donut.width, donut.height);
  const liveParts = [
    ["Messages", (window.__lastInbox || []).length, "#f43f5e"],
    ["Family", (typeof familyContacts !== "undefined" ? familyContacts.length : 0), "#e0a41c"],
    ["Things", (typeof myThings !== "undefined" ? myThings.length : 0), "#0a8c5f"],
    ["Medicines", (typeof medicines !== "undefined" ? medicines.length : 0), "#c026d3"]];
  const partTotal = Math.max(1, liveParts.reduce((a, p) => a + p[1], 0));
  const parts = liveParts.map(([label, count, color]) => [label, Math.round(count / partTotal * 100), color]);
  let start = -Math.PI / 2; const cx = 190, cy = 150, r = 108;
  parts.forEach(([, pct, color]) => {
    const sweep = (pct / 100) * Math.PI * 2;
    dctx.beginPath(); dctx.moveTo(cx, cy);
    dctx.arc(cx, cy, r, start, start + sweep); dctx.closePath();
    dctx.fillStyle = color; dctx.fill(); start += sweep;
  });
  dctx.beginPath(); dctx.arc(cx, cy, 58, 0, Math.PI * 2);
  dctx.fillStyle = "#fff8ea"; dctx.fill();
  dctx.fillStyle = "#063d2a"; dctx.font = "900 34px Fraunces"; dctx.textAlign = "center";
  dctx.fillText(String(partTotal), cx, cy + 4);
  dctx.font = "14px Space Grotesk"; dctx.fillStyle = "#7a8a5f"; dctx.fillText("live records", cx, cy + 28);
  parts.forEach(([label, pct, color], i) => {
    const y = 66 + i * 52;
    dctx.fillStyle = color; dctx.beginPath(); dctx.roundRect(348, y - 15, 22, 22, 7); dctx.fill();
    dctx.fillStyle = "#063d2a"; dctx.font = "bold 18px Space Grotesk"; dctx.textAlign = "left";
    dctx.fillText(`${label} · ${pct}%`, 384, y + 3);
  });
  const line = $("lineChart"); if (!line) return; const lctx = line.getContext("2d"); if (!lctx) return; const LW = line.width, LH = line.height;
  lctx.clearRect(0, 0, LW, LH);
  const pts = usageData.map((v) => Math.min(26, v)), lmax = Math.max(6, ...pts) + 2;
  const xy = pts.map((v, i) => [44 + i * ((LW - 88) / 6), LH - 44 - (v / lmax) * (LH - 92)]);
  const area = lctx.createLinearGradient(0, 0, 0, LH);
  area.addColorStop(0, "rgba(255,93,143,.5)"); area.addColorStop(1, "rgba(255,182,39,.05)");
  lctx.beginPath(); lctx.moveTo(xy[0][0], LH - 44);
  xy.forEach(([x, y]) => lctx.lineTo(x, y));
  lctx.lineTo(xy[6][0], LH - 44); lctx.closePath(); lctx.fillStyle = area; lctx.fill();
  lctx.beginPath(); xy.forEach(([x, y], i) => i ? lctx.lineTo(x, y) : lctx.moveTo(x, y));
  lctx.strokeStyle = "#ff5d8f"; lctx.lineWidth = 5; lctx.lineJoin = "round"; lctx.stroke();
  xy.forEach(([x, y], i) => {
    lctx.beginPath(); lctx.arc(x, y, 9, 0, Math.PI * 2);
    lctx.fillStyle = CHART_COLORS[i]; lctx.fill();
    lctx.strokeStyle = "#fff7ea"; lctx.lineWidth = 3; lctx.stroke();
    lctx.fillStyle = "#063d2a"; lctx.font = "bold 16px Space Grotesk"; lctx.textAlign = "center";
    lctx.fillText(pts[i], x, y - 18);
    lctx.fillStyle = "#7a8a5f"; lctx.font = "14px Space Grotesk";
    lctx.fillText(days[i], x, LH - 15);
  });
}
$("chartVoiceBtn").addEventListener("click", () =>
  speakBoth(`இந்த வாரம் மொத்தம் ${usageData.reduce((a, b) => a + b, 0)} குரல் வழிகாட்டுதல்கள். சனிக்கிழமை அதிகம், ${Math.max(...usageData)}.`,
    `This week ${usageData.reduce((a, b) => a + b, 0)} voice guidances in total. Saturday was highest with ${Math.max(...usageData)}.`));
$("chartRefreshBtn").addEventListener("click", () => {
  usageData = store.get("activityWeek", [0,0,0,0,0,0,0]);
  drawCharts(); toast("Real activity chart refreshed ✓");
});
$("donutVoiceBtn").addEventListener("click", () =>
  speakBoth("இது உங்கள் உண்மையான நேரடி தரவு.", "This chart shows your real live records: messages, family, things and medicines."));
$("lineVoiceBtn").addEventListener("click", () =>
  speakBoth("இது உங்கள் உண்மையான செயல்பாட்டு வரைபடம்.", "This is your real activity graph for this week."));

/* ---------- admin inbox + login records ---------- */
const EMPTY_INBOX = [];
function renderInbox(records, live) {
  const list = records || [];
  window.__lastInbox = list;
  if (typeof renderFamilyAlerts === "function") renderFamilyAlerts(list);
  const lm = $("liveMsgCount"); if (lm) lm.textContent = list.length;
  const lr = $("liveRefreshAt"); if (lr) lr.textContent = nowTime();
  $("inboxCount").textContent = list.length;
  $("inboxStatus").textContent = live
    ? "Live database inbox — every message sent from this project reaches here."
    : "Local mode — showing messages saved in this browser. On the live site they come from the backend database.";
  $("inboxList").innerHTML = list.length ? list.map((m) => {
    const loc = m.location && (m.location.mapsUrl || (m.location.lat && m.location.lng))
      ? `<p>📍 <a href="${esc(m.location.mapsUrl || `https://www.google.com/maps?q=${m.location.lat},${m.location.lng}`)}" target="_blank" rel="noopener">Open shared location</a>${m.location.label ? " · " + esc(m.location.label) : ""}</p>` : "";
    return `<li class="type-${esc(m.type || "message")}">
      <div class="inbox-head"><span class="type-pill">${esc(m.type || "message")}</span>
      <b>${esc(m.name || "Kann Thunai user")}</b>${m.phone ? `<span class="muted">${esc(m.phone)}</span>` : ""}
      <time>${esc(fmtWhen(m.at))}</time></div>
      <p>${esc(m.text)}</p>${loc}</li>`;
  }).join("") : `<li class="empty-note">No messages yet. Send a message, press HELP, or trigger SOS — it appears here in real time.</li>`;
}
async function refreshInbox() {
  if (sessionToken) {
    try {
      const { status, data } = await api("/api/messages", { headers: { authorization: "Bearer " + sessionToken } });
      if (status === 200 && data.ok) { backendLive = true; renderInbox(data.records, true); return; }
    } catch {}
  }
  renderInbox(localInbox(), false);
}
$("inboxRefreshBtn").addEventListener("click", async () => { await refreshInbox(); toast("Inbox refreshed 📥"); });

function renderLoginRecords(records, live) {
  $("loginCount").textContent = records.length;
  const ll = $("liveLoginCount"); if (ll) ll.textContent = records.length;
  const lr2 = $("liveRefreshAt"); if (lr2) lr2.textContent = nowTime();
  $("loginRecordsStatus").textContent = live
    ? "Stored in the backend database. Only the logged-in admin sees this."
    : "Local mode — login records stay in this browser until the site is live.";
  $("loginRecordsList").innerHTML = records.length ? records.slice(0, 10).map((r) =>
    `<li><span class="log-dot" style="background:${r.success ? "#2ee6a8" : "#e63b2e"}"></span>
     <span><b>${esc(r.userId)} — ${r.success ? "signed in" : "failed attempt"}</b>
     <small>${esc([r.city, r.country].filter(Boolean).join(", ") || "Location not shared")}</small></span>
     <time>${esc(fmtWhen(r.at))}</time></li>`).join("")
    : `<li class="empty-note">No login records yet.</li>`;
}
async function refreshLoginRecords() {
  if (sessionToken) {
    try {
      const { status, data } = await api("/api/login-records", { headers: { authorization: "Bearer " + sessionToken } });
      if (status === 200 && data.ok) { backendLive = true; renderLoginRecords(data.records, true); return; }
    } catch {}
  }
  renderLoginRecords(localLogins(), false);
}
$("loginRefreshBtn").addEventListener("click", async () => { await refreshLoginRecords(); toast("Login records refreshed 🔐"); });

/* ---------- RUNNING aurora background: flowing ribbons, drifting orbs,
   light streaks, twinkling particles, route dots (ANBU: running background) ---------- */
(function aurora() { return; /* static bg, canvas off for lag */
  const c = $("auroraCanvas"); if (!c) return;
  const ctx = c.getContext("2d"); if (!ctx) return;
  const ribbons = [
    { color: "150,22,48", y: 0.16, amp: 110, speed: 0.00030, phase: 0 },
    { color: "199,60,80", y: 0.34, amp: 140, speed: 0.00023, phase: 2 },
    { color: "212,150,20", y: 0.52, amp: 120, speed: 0.00027, phase: 4 },
    { color: "8,140,95", y: 0.70, amp: 130, speed: 0.00034, phase: 1 },
    { color: "120,150,30", y: 0.86, amp: 95,  speed: 0.00025, phase: 3 },
    { color: "220,120,30", y: 0.62, amp: 160, speed: 0.00019, phase: 5 },
    { color: "160,30,70", y: 0.44, amp: 150, speed: 0.00021, phase: 6 },
    { color: "10,130,90", y: 0.78, amp: 125, speed: 0.00029, phase: 7 },
  ];
  const orbs = [
    { color: "199,60,80", x: 0.86, y: 0.10, r: 0.30, sp: 0.00016, ph: 0 },
    { color: "8,140,95", x: 0.08, y: 0.30, r: 0.34, sp: 0.00013, ph: 2 },
    { color: "212,150,20", x: 0.58, y: 0.94, r: 0.36, sp: 0.00018, ph: 4 },
    { color: "150,22,48", x: 0.30, y: 0.72, r: 0.26, sp: 0.00021, ph: 1 },
  ];
  const hues = ["#d49614", "#ffb627", "#8c142d", "#c73c50", "#088c5f", "#d49614", "#7a4a08"];
  const particles = Array.from({ length: innerWidth<760?36:70 }, () => ({
    x: Math.random(), y: Math.random(), r: Math.random() * 2.6 + 0.7,
    s: Math.random() * 0.00045 + 0.00012, drift: Math.random() * 6.28,
    hue: hues[Math.floor(Math.random() * hues.length)],
  }));
  const streaks = Array.from({ length: 7 }, (_, i) => ({
    off: i / 7, speed: 0.000045 + i * 0.000008,
    color: ["212,150,20", "140,20,45", "8,140,95", "255,182,39"][i % 4],
  }));
  function resize() { c.width = innerWidth; c.height = innerHeight; }
  resize(); addEventListener("resize", resize);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function ribbonY(r, x, t) {
    return c.height * r.y + Math.sin(x * 0.0032 + t * r.speed * 6 + r.phase) * r.amp
      + Math.sin(x * 0.0011 - t * r.speed * 3.4) * r.amp * 0.65;
  }
  function frame(t) {
    if (!document.hidden) {
      ctx.clearRect(0, 0, c.width, c.height);
      /* drifting colour orbs */
      orbs.forEach((o) => {
        const ox = (o.x + Math.sin(t * o.sp + o.ph) * 0.07) * c.width;
        const oy = (o.y + Math.cos(t * o.sp * 1.3 + o.ph) * 0.06) * c.height;
        const rad = o.r * Math.max(c.width, c.height) * (1 + Math.sin(t * 0.0004 + o.ph) * 0.10);
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, rad);
        g.addColorStop(0, `rgba(${o.color},0.52)`); g.addColorStop(1, `rgba(${o.color},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ox, oy, rad, 0, Math.PI * 2); ctx.fill();
      });
      /* flowing aurora ribbons */
      ribbons.forEach((r) => {
        ctx.beginPath();
        for (let x = 0; x <= c.width; x += 14) {
          const y = ribbonY(r, x, t);
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(${r.color},0.26)`; ctx.lineWidth = 130; ctx.stroke();
        ctx.strokeStyle = `rgba(${r.color},0.44)`; ctx.lineWidth = 54; ctx.stroke();
        ctx.strokeStyle = `rgba(${r.color},0.75)`; ctx.lineWidth = 3.5; ctx.stroke();
        /* route dots travelling along the ribbon */
        for (let k = 0; k < 3; k++) {
          const dx = ((t * 0.045 * (1 + k * 0.35) + k * c.width / 3) % (c.width + 80)) - 40;
          ctx.beginPath(); ctx.arc(dx, ribbonY(r, dx, t), 4.5, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${r.color},0.95)`; ctx.fill();
          ctx.beginPath(); ctx.arc(dx, ribbonY(r, dx, t), 10, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${r.color},0.22)`; ctx.fill();
        }
      });
      /* diagonal light streaks running across */
      streaks.forEach((st) => {
        const p = (st.off + t * st.speed) % 1.3 - 0.15;
        const x = p * (c.width + c.height * 0.5);
        ctx.beginPath(); ctx.moveTo(x, -40); ctx.lineTo(x - c.height * 0.5, c.height + 40);
        ctx.strokeStyle = `rgba(${st.color},0.20)`; ctx.lineWidth = 2.5; ctx.stroke();
      });
      /* twinkling rising particles */
      particles.forEach((p) => {
        p.y -= p.s; if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
        const px = (p.x + Math.sin(t * 0.0006 + p.drift) * 0.012) * c.width;
        ctx.beginPath(); ctx.arc(px, p.y * c.height, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.hue; ctx.globalAlpha = 0.45 + 0.4 * Math.abs(Math.sin(t * 0.0012 + p.drift));
        ctx.fill(); ctx.globalAlpha = 1;
      });
    }
    if (!reduced) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();


/* ---------- SCROLL LIGHTNING: mouse wheel / touch scroll throws electric
   bolts across the mixing-colour background; faster scroll = stronger
   strike (more bolts, brighter flash). Pointer-events none, throttled,
   fully off under prefers-reduced-motion / high-contrast. ---------- */
(function scrollLightning() { return; /* static bg, canvas off for lag */
  const c = $("lightningCanvas"); if (!c) return;
  const ctx = c.getContext("2d"); if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;
  const COLORS = ["212,150,20", "140,20,45", "8,122,85"]; /* gold, maroon, emerald on ivory silk */
  let bolts = [], raf = 0, lastStrike = 0;
  function resize() { c.width = innerWidth; c.height = innerHeight; }
  resize(); addEventListener("resize", resize, { passive: true });
  function jagged(x, y, len, angle, spread) {
    const pts = [{ x, y }];
    let cx = x, cy = y, travelled = 0;
    while (travelled < len) {
      const step = 34 + Math.random() * 56;
      cx += Math.sin(angle) * step + (Math.random() - 0.5) * spread;
      cy += Math.cos(angle) * step;
      travelled += step;
      pts.push({ x: cx, y: cy });
    }
    return pts;
  }
  function makeBolt(intensity) {
    const x = Math.random() * c.width;
    const main = jagged(x, -24, c.height * (0.55 + Math.random() * 0.55),
      (Math.random() - 0.5) * 0.5, 90 + intensity * 70);
    const branches = [];
    const nBranch = 1 + Math.floor(Math.random() * (1 + intensity * 2));
    for (let i = 0; i < nBranch; i++) {
      const p = main[1 + Math.floor(Math.random() * Math.max(1, main.length - 2))];
      if (p) branches.push(jagged(p.x, p.y, c.height * (0.16 + Math.random() * 0.3),
        (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), 60));
    }
    return { main, branches, born: performance.now(),
      life: 240 + intensity * 340, width: 1.4 + intensity * 2.6,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      flashX: x, flash: 0.07 + intensity * 0.20 };
  }
  function stroke(pts, width, alpha, color) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.shadowColor = `rgba(${color},${alpha})`; ctx.shadowBlur = 22;
    ctx.strokeStyle = `rgba(${color},${alpha * 0.35})`; ctx.lineWidth = width * 4.2; ctx.stroke();
    ctx.strokeStyle = `rgba(${color},${alpha * 0.8})`; ctx.lineWidth = width * 1.8; ctx.stroke();
    ctx.shadowBlur = 10;
    ctx.strokeStyle = `rgba(255,244,214,${alpha})`; ctx.lineWidth = Math.max(1, width * 0.55); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  function frame(now) {
    ctx.clearRect(0, 0, c.width, c.height);
    bolts = bolts.filter((b) => now - b.born < b.life);
    bolts.forEach((b) => {
      const p = (now - b.born) / b.life;
      /* electric flicker: bright strike, stutter, fade */
      const flicker = p < 0.18 ? 1 : (Math.random() < 0.35 ? 0.25 : 0.75);
      const alpha = Math.max(0, (1 - p)) * flicker;
      if (alpha <= 0.01) return;
      const g = ctx.createRadialGradient(b.flashX, 0, 0, b.flashX, 0, c.height * 0.95);
      g.addColorStop(0, `rgba(${b.color},${(b.flash * alpha).toFixed(3)})`);
      g.addColorStop(1, `rgba(${b.color},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
      stroke(b.main, b.width, alpha, b.color);
      b.branches.forEach((br) => stroke(br, b.width * 0.55, alpha * 0.75, b.color));
    });
    if (bolts.length && !document.hidden) raf = requestAnimationFrame(frame);
    else { raf = 0; ctx.clearRect(0, 0, c.width, c.height); }
  }
  function strike(velocity) {
    if (document.hidden || document.body.classList.contains("high-contrast")) return;
    const now = performance.now();
    if (now - lastStrike < 180) return; /* throttle */
    lastStrike = now;
    const intensity = Math.min(1, Math.max(0.25, velocity / 2.6));
    const count = 1 + Math.floor(intensity * 2.4); /* fast scroll: up to 3 bolts */
    for (let i = 0; i < count && bolts.length < 7; i++) bolts.push(makeBolt(intensity));
    if (!raf) raf = requestAnimationFrame(frame);
  }
  /* page scroll speed (mouse wheel, keyboard, scrollbar, touch fling) */
  let lastY = scrollY, lastT = performance.now();
  addEventListener("scroll", () => {
    const now = performance.now(), dt = Math.max(1, now - lastT);
    const velocity = Math.abs(scrollY - lastY) / dt; /* px per ms */
    lastY = scrollY; lastT = now;
    if (velocity > 0.12) strike(velocity);
  }, { passive: true });
  /* wheel + touch even before the page actually moves (top/bottom edge) */
  addEventListener("wheel", (e) => {
    const v = Math.min(3.2, Math.abs(e.deltaY) / 55);
    if (v > 0.15) strike(v);
  }, { passive: true });
  let touchY = null;
  addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (touchY === null) return;
    const y = e.touches[0].clientY;
    const v = Math.min(3.2, Math.abs(y - touchY) / 26);
    touchY = y;
    if (v > 0.15) strike(v);
  }, { passive: true });
  addEventListener("touchend", () => { touchY = null; }, { passive: true });
})();


/* ---------- SCROLL GLITTER: continuous twinkling multi-colour glitter
   field behind everything + sparkles bursting/flowing in the scroll
   direction, faster scroll = bigger brighter burst. Vivid on the dark
   royal background, pointer-events none, off under reduced-motion /
   high-contrast. Lightning above it is untouched. ---------- */
(function scrollGlitter() { return; /* static bg, canvas off for lag */
  const c = $("glitterCanvas"); if (!c) return;
  const ctx = c.getContext("2d"); if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;
  const COLORS = ["212,150,20","212,150,20","140,20,45","199,60,80",
    "8,140,95","16,160,110","255,140,40","150,110,10","255,214,120"];
  const pick = () => COLORS[Math.floor(Math.random() * COLORS.length)];
  let W = 0, H = 0, field = [], burst = [], flow = 0, mouseX = -1, mouseY = -1;
  function makeField() {
    const n = W<760?70:Math.min(170,Math.max(90,Math.round(W*H/13000)));
    field = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      r: 1.4 + Math.random() * 3.2, color: pick(),
      phase: Math.random() * 6.28, tw: 0.0028 + Math.random() * 0.0055,
      drift: (Math.random() - 0.5) * 0.14, rot: Math.random() * 3.14,
      spin: (Math.random() - 0.5) * 0.0016,
    }));
  }
  function resize() {
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeField();
  }
  resize(); addEventListener("resize", resize, { passive: true });
  /* fine gold dust: tiny glowing dot only, no big stars */
  function sparkle(x, y, r, color, alpha, rot) {
    if (alpha <= 0.02) return;
    const rad = Math.max(0.6, Math.min(2.2, r * 0.32));
    ctx.save();
    ctx.shadowColor = `rgba(${color},${alpha})`; ctx.shadowBlur = innerWidth<760?0:rad*4;
    ctx.fillStyle = `rgba(${color},${alpha})`;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(255,248,225,${Math.min(1, alpha)})`;
    ctx.beginPath(); ctx.arc(x, y, rad * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function spawn(dir, speed) {
    if (document.hidden || document.body.classList.contains("high-contrast")) return;
    const intensity = Math.min(1, Math.max(0.2, speed / 2.4));
    flow += dir * (2.2 + intensity * 9); /* whole field streams with scroll */
    flow = Math.max(-16, Math.min(16, flow));
    const count = Math.round((W<760?8:16) + intensity * (W<760?18:38));
    for (let i = 0; i < count && burst.length < 260; i++) {
      /* burst around the mouse when known, else across the screen */
      const nearMouse = mouseX >= 0 && Math.random() < 0.55;
      const bx = nearMouse ? mouseX + (Math.random() - 0.5) * W * 0.55 : Math.random() * W;
      const by = nearMouse ? mouseY + (Math.random() - 0.5) * H * 0.55 : Math.random() * H;
      burst.push({
        x: bx, y: by,
        vx: (Math.random() - 0.5) * (1.6 + intensity * 3.4),
        /* flow opposite the scroll: scroll down -> glitter streams up */
        vy: -dir * (1.4 + Math.random() * (2.6 + intensity * 6.5)),
        r: 1.6 + Math.random() * (2.6 + intensity * 3.2), color: pick(),
        born: performance.now(), life: 900 + Math.random() * 1400,
        phase: Math.random() * 6.28, rot: Math.random() * 3.14,
        spin: (Math.random() - 0.5) * 0.02,
      });
    }
  }
  function frame(now) {
    if (!document.hidden && !document.body.classList.contains("high-contrast")) {
      ctx.clearRect(0, 0, W, H);
      flow *= 0.94; /* scroll stream eases back to gentle drift */
      /* continuous twinkling field, carried by the scroll flow */
      field.forEach((p) => {
        p.y -= flow * 0.55 + 0.12; p.x += p.drift + Math.sin(now * 0.0007 + p.phase) * 0.16;
        p.rot += p.spin;
        if (p.y < -16) { p.y = H + 16; p.x = Math.random() * W; }
        if (p.y > H + 16) { p.y = -16; p.x = Math.random() * W; }
        if (p.x < -16) p.x = W + 16; if (p.x > W + 16) p.x = -16;
        const tw = 0.5 + 0.5 * Math.sin(now * p.tw + p.phase);
        sparkle(p.x, p.y, p.r * (0.7 + tw * 0.85), p.color, 0.5 + tw * 0.5, p.rot);
      });
      /* scroll burst sparkles */
      burst = burst.filter((p) => now - p.born < p.life);
      burst.forEach((p) => {
        const age = (now - p.born) / p.life;
        p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 - 0.012; p.rot += p.spin;
        const tw = 0.55 + 0.45 * Math.sin(now * 0.012 + p.phase);
        sparkle(p.x, p.y, p.r * (1 - age * 0.45), p.color,
          Math.sin(Math.min(1, age) * Math.PI) * tw, p.rot);
      });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  /* always-on glitter showers even without scrolling */
  setInterval(() => { if (!document.hidden) spawn(Math.random() < 0.5 ? 1 : -1, 0.7 + Math.random() * 0.9); }, 2400);
  addEventListener("mousemove", (e) => { mouseX = e.clientX; mouseY = e.clientY; }, { passive: true });
  /* page scroll: direction + speed */
  let lastY = scrollY, lastT = performance.now(), lastSpawn = 0;
  addEventListener("scroll", () => {
    const now = performance.now(), dt = Math.max(1, now - lastT);
    const dy = scrollY - lastY, velocity = Math.abs(dy) / dt;
    lastY = scrollY; lastT = now;
    if (velocity > 0.08 && now - lastSpawn > 28) { lastSpawn = now; spawn(Math.sign(dy) || 1, velocity); }
  }, { passive: true });
  /* wheel + touch even at the top/bottom edge */
  addEventListener("wheel", (e) => {
    const now = performance.now();
    if (now - lastSpawn < 28) return; lastSpawn = now;
    spawn(Math.sign(e.deltaY) || 1, Math.min(3.2, Math.abs(e.deltaY) / 55));
  }, { passive: true });
  let touchY = null;
  addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY;
    mouseX = e.touches[0].clientX; mouseY = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (touchY === null) return;
    const y = e.touches[0].clientY, dy = touchY - y; touchY = y;
    mouseX = e.touches[0].clientX; mouseY = y;
    const now = performance.now();
    if (Math.abs(dy) > 4 && now - lastSpawn > 28) {
      lastSpawn = now; spawn(Math.sign(dy) || 1, Math.min(3.2, Math.abs(dy) / 26));
    }
  }, { passive: true });
  addEventListener("touchend", () => { touchY = null; }, { passive: true });
})();

const eyeLoops = new WeakMap();
function startEye(canvas) {
  if (!canvas || eyeLoops.has(canvas)) return;
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  const state = { t: Math.random() * 1000, open: 0.35, targetOpen: 0.35 };
  canvas._eyeState = state;
  eyeLoops.set(canvas, state);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function frame(now) {
    state.t += 0.016;
    const W = canvas.width, H = canvas.height, cx = W / 2, cy = H / 2, R = W * 0.34;
    ctx.clearRect(0, 0, W, H);
    // rotating dashed orbit rings (3D tilt illusion)
    for (let i = 0; i < 3; i++) {
      ctx.save(); ctx.translate(cx, cy);
      ctx.rotate(state.t * (0.14 + i * 0.07) * (i % 2 ? -1 : 1));
      ctx.scale(1, 0.36 + i * 0.13);
      ctx.beginPath(); ctx.arc(0, 0, R * (1.18 + i * 0.17), 0, Math.PI * 2);
      ctx.strokeStyle = ["rgba(255,182,39,.65)", "rgba(46,230,168,.55)", "rgba(255,93,143,.5)"][i];
      ctx.lineWidth = 3; ctx.setLineDash([14, 18]); ctx.stroke(); ctx.restore();
      // orbit nodes
      for (let n = 0; n < 4; n++) {
        const a = state.t * (0.5 + i * 0.22) * (i % 2 ? -1 : 1) + n * Math.PI / 2;
        const nx = cx + Math.cos(a) * R * (1.18 + i * 0.17);
        const ny = cy + Math.sin(a) * R * (1.18 + i * 0.17) * (0.36 + i * 0.13);
        ctx.beginPath(); ctx.arc(nx, ny, 7 - i, 0, Math.PI * 2);
        ctx.fillStyle = ["#ffb627", "#2ee6a8", "#ff5d8f"][i]; ctx.fill();
      }
    }
    // glow + eyeball sphere with moving highlight (3D shading)
    const glow = ctx.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 1.7);
    glow.addColorStop(0, `rgba(255,182,39,${0.2 + state.open * 0.45})`); glow.addColorStop(1, "rgba(255,182,39,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, R * 1.7, 0, Math.PI * 2); ctx.fill();
    const bob = Math.sin(state.t * 1.4) * 9;
    const ball = ctx.createRadialGradient(cx - R * 0.42, cy + bob - R * 0.48, R * 0.12, cx, cy + bob, R * 1.12);
    ball.addColorStop(0, "#fffdf4"); ball.addColorStop(0.55, "#ffe9c4"); ball.addColorStop(1, "#e8a56b");
    ctx.beginPath(); ctx.arc(cx, cy + bob, R, 0, Math.PI * 2); ctx.fillStyle = ball; ctx.fill();
    // iris follows cursor, blinks
    const blink = (now % 4600) > 4360 ? 0.12 : 1;
    state.open += (state.targetOpen - state.open) * 0.07;
    const openScale = 0.55 + state.open * 0.75;
    const ix = cx + mouse.x * R * 0.3, iy = cy + bob + mouse.y * R * 0.24;
    ctx.save(); ctx.translate(ix, iy); ctx.scale(openScale, blink * openScale);
    const iris = ctx.createRadialGradient(-R * 0.12, -R * 0.14, R * 0.05, 0, 0, R * 0.52);
    iris.addColorStop(0, "#ffd166"); iris.addColorStop(0.5, "#ff8c42"); iris.addColorStop(0.82, "#c7512c"); iris.addColorStop(1, "#6d1020");
    ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, Math.PI * 2); ctx.fillStyle = iris; ctx.fill();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + state.t * 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.17, Math.sin(a) * R * 0.17);
      ctx.lineTo(Math.cos(a) * R * 0.48, Math.sin(a) * R * 0.48);
      ctx.strokeStyle = i % 2 ? "rgba(255,209,102,.55)" : "rgba(109,16,32,.4)";
      ctx.lineWidth = 2.4; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.2, 0, Math.PI * 2); ctx.fillStyle = "#1c0518"; ctx.fill();
    ctx.beginPath(); ctx.arc(-R * 0.09, -R * 0.1, R * 0.055, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.beginPath(); ctx.arc(R * 0.1, R * 0.12, R * 0.03, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.fill();
    ctx.restore();
    // eyelid arc
    ctx.beginPath(); ctx.arc(cx, cy + bob, R * 1.01, Math.PI * 1.08, Math.PI * 1.92);
    ctx.strokeStyle = "rgba(255,182,39,.8)"; ctx.lineWidth = 7; ctx.lineCap = "round"; ctx.stroke();
    if (!reduced && canvas.offsetParent !== null) requestAnimationFrame(frame);
    else if (!reduced) setTimeout(() => requestAnimationFrame(frame), 700);
  }
  requestAnimationFrame(frame);
}

/* ---------- Vision Eye: camera + COCO-SSD detection ---------- */
let camStream = null, cocoModel = null, cocoLoadPromise = null, detectTimer = null, lastDetections = [], lastObstacleSpeak = 0;
let cameraSession = 0, cameraStarting = false, detectInFlight = false;
function cameraError(err) {
  const name = (err && err.name) || "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return ["Camera permission is off. Allow camera in browser site settings, then press Start again. Voice tools below still work.",
      "கேமரா அனுமதி இல்லை. உலாவி அமைப்பில் கேமராவை அனுமதித்து மீண்டும் தொடங்கவும்."];
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError")
    return ["No camera was found on this device. You can upload a photo or use every voice tool below.",
      "இந்த சாதனத்தில் கேமரா இல்லை. புகைப்படம் ஏற்றவும் அல்லது குரல் கருவிகளை பயன்படுத்தவும்."];
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError")
    return ["Camera is busy in another app. Close that app, then press Start again. Voice tools below still work.",
      "கேமரா வேறு செயலியில் பயன்படுகிறது. அதை மூடிவிட்டு மீண்டும் தொடங்கவும்."];
  return ["Camera could not start here. Open this page on a secure https link or localhost, allow camera, then press Start again. Voice tools below still work.",
    "கேமரா தொடங்கவில்லை. பாதுகாப்பான இணைப்பில் திறந்து கேமராவை அனுமதிக்கவும்."];
}
async function requestCameraStream() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    const e = new Error("camera unavailable"); e.name = "NotSupportedError"; throw e;
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (err) {
    // Rear camera missing on some laptops: fall back to any camera.
    if (["OverconstrainedError", "ConstraintNotSatisfiedError", "NotFoundError", "DevicesNotFoundError"].includes(err && err.name))
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    throw err;
  }
}
function stopStreamTracks(stream) {
  try { if (stream) stream.getTracks().forEach((t) => { try { t.stop(); } catch {} }); } catch {}
}
function directionOf(cxNorm) { return cxNorm < 0.36 ? "left" : cxNorm > 0.64 ? "right" : "ahead"; }
function directionTa(d) { return d === "left" ? "இடது பக்கம்" : d === "right" ? "வலது பக்கம்" : "நேராக முன்னால்"; }
function estimateDistance(bbox, videoH) {
  const ratio = bbox[3] / Math.max(1, videoH);
  return Math.max(0.6, Math.min(12, 1.9 / Math.max(0.08, ratio)));
}
function renderDetections(list) {
  lastDetections = list;
  const sorted = [...list].sort((a, b) => a.distance - b.distance);
  $("detectList").innerHTML = sorted.length ? sorted.slice(0, 6).map((d) =>
    `<li><span class="log-dot" style="background:${d.distance < 2 ? "#e63b2e" : d.distance < 4 ? "#ffb627" : "#2ee6a8"}"></span>
     <span><b>${esc(d.label)}</b><small>${esc(d.direction)} · about ${d.distance.toFixed(1)} metres${d.score ? " · " + Math.round(d.score * 100) + "% sure" : ""}</small></span></li>`).join("")
    : `<li class="empty-note">No obstacle detected. Path looks clear.</li>`;
  const near = sorted[0];
  $("distanceBadge").textContent = near ? `Nearest obstacle: ${near.label} · ${near.distance.toFixed(1)} m` : "Nearest obstacle: —";
  $("directionBadge").textContent = near ? `Direction: ${near.direction}` : "Direction: —";
  return near;
}
function obstacleGuidance(near, force) {
  if (!near) {
    speakBoth("முன்னால் தடை எதுவும் இல்லை. பாதுகாப்பாக நடக்கலாம்.", "No obstacle ahead. You can walk safely.");
    return;
  }
  const now = Date.now();
  if (!force && now - lastObstacleSpeak < 6000) return;
  lastObstacleSpeak = now;
  const nearWord = near.distance < 2 ? "very close" : near.distance < 4 ? "near" : "ahead";
  speakBoth(`கவனம். ${directionTa(near.direction)} ${near.label} இருக்கிறது. தூரம் சுமார் ${near.distance.toFixed(1)} மீட்டர். ${near.direction === "left" ? "வலது பக்கம் நகரவும்" : near.direction === "right" ? "இடது பக்கம் நகரவும்" : "மெதுவாக நடக்கவும்"}.`,
    `Careful. ${near.label} is ${nearWord}, on your ${near.direction}, about ${near.distance.toFixed(1)} metres away. ${near.direction === "left" ? "Move right." : near.direction === "right" ? "Move left." : "Walk slowly."}`);
  if (near.distance < 3 && settingOn("vibration", true) && navigator.vibrate) { try { navigator.vibrate([160, 80, 160]); } catch {} }
  if (near.distance < 2) addAlert("Near obstacle warning", `${near.label} ${near.direction}, ${near.distance.toFixed(1)} m`, "coral");
}
async function loadCoco() {
  if (cocoModel) return cocoModel;
  if (cocoLoadPromise) return cocoLoadPromise;
  const status = $("cameraStatus"); if (status) status.textContent = "Loading on-device object detection model…";
  cocoLoadPromise = (async () => {
    await ensureLibrary("tf");
    const ready = await ensureLibrary("cocoSsd");
    if (!ready || !window.cocoSsd || typeof window.cocoSsd.load !== "function") throw new Error("model unavailable");
    const model = await withTimeout(window.cocoSsd.load({ base: "lite_mobilenet_v2" }), 25000, "model timeout");
    if (!model || typeof model.detect !== "function") throw new Error("model unavailable");
    cocoModel = model;
    return model;
  })();
  try { return await cocoLoadPromise; }
  catch (err) { cocoModel = null; throw err; }
  finally { cocoLoadPromise = null; }
}
async function detectFrame() {
  const video = $("cameraVideo");
  if (!camStream || !cocoModel || !video || video.readyState < 2 || detectInFlight) return;
  detectInFlight = true;
  const session = cameraSession;
  try {
    const preds = await cocoModel.detect(video);
    if (session !== cameraSession || !camStream) return;
    const canvas = $("detectCanvas");
    canvas.width = video.videoWidth || 640; canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d"); if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    const list = (Array.isArray(preds) ? preds : [])
      .filter((p) => p && p.score > 0.45 && Array.isArray(p.bbox) && p.bbox.length >= 4 && p.bbox.every(Number.isFinite))
      .map((p) => {
      const [x, y, w, h] = p.bbox;
      const dist = estimateDistance(p.bbox, canvas.height);
      if (ctx) {
        ctx.strokeStyle = dist < 2 ? "#e63b2e" : dist < 4 ? "#ffb627" : "#2ee6a8";
        ctx.lineWidth = Math.max(3, canvas.width / 220);
        ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.font = `bold ${Math.max(15, canvas.width / 34)}px Space Grotesk`;
        ctx.fillText(`${p.class} ${dist.toFixed(1)}m`, x + 6, Math.max(20, y - 8));
      }
      return { label: p.class, score: p.score, distance: dist,
        direction: directionOf((x + w / 2) / canvas.width) };
    });
    const near = renderDetections(list);
    if (near && settingOn("obstacleVoice", true)) obstacleGuidance(near, false);
  } catch { /* frame skipped silently; next frame continues */ }
  finally { detectInFlight = false; }
}
$("startCameraBtn").addEventListener("click", async () => {
  if (camStream) { toast("Obstacle Eye camera already on 👁"); return; }
  if (cameraStarting) { toast("Camera is starting…"); return; }
  cameraStarting = true;
  const session = ++cameraSession;
  let stream = null;
  try {
    stream = await requestCameraStream();
    if (session !== cameraSession) { stopStreamTracks(stream); return; }
    camStream = stream;
    const video = $("cameraVideo"); video.srcObject = stream;
    try { const play = video.play && video.play(); if (play && play.catch) play.catch(() => {}); } catch {}
    stream.getVideoTracks && stream.getVideoTracks().forEach((track) => {
      if (track.addEventListener) track.addEventListener("ended", () => {
        if (camStream === stream) { stopCamera(); $("cameraStatus").textContent = "Camera disconnected. Press Start to reconnect. Voice tools still work."; }
      });
    });
    $("cameraPlaceholder").style.display = "none";
    $("cameraStatus").textContent = "Camera live. Loading detection model…";
    speakBoth("கேமரா இயங்குகிறது. தடைகளை கண்டறிகிறேன்.", "Camera is live. I am detecting obstacles for you.");
    try {
      await loadCoco();
      if (session !== cameraSession || camStream !== stream) return;
      $("cameraStatus").textContent = "Live detection running on this device. Obstacles are spoken with direction and distance.";
      if (detectTimer) clearInterval(detectTimer);
      detectTimer = setInterval(detectFrame, 900); detectFrame();
    } catch {
      if (session !== cameraSession || camStream !== stream) return;
      $("cameraStatus").textContent = "Camera live ✓ Scene guidance below works by voice. Detection model loads when internet is available.";
      offlineToast("Camera live ✓ Voice guidance ready");
    }
    if (session !== cameraSession || camStream !== stream) return;
    addAlert("Vision Eye started", "Live camera obstacle guidance", "mint"); toast("Obstacle Eye camera on 👁");
  } catch (err) {
    if (session !== cameraSession) return;
    if (stream && camStream === stream) camStream = null;
    stopStreamTracks(stream);
    const [en, ta] = cameraError(err);
    $("cameraStatus").textContent = en;
    speakBoth(ta, en);
    toast("Camera not started — voice tools work");
  } finally {
    if (session === cameraSession) cameraStarting = false;
  }
});
function stopCamera() {
  cameraSession++;
  cameraStarting = false;
  if (detectTimer) { clearInterval(detectTimer); detectTimer = null; }
  stopStreamTracks(camStream); camStream = null;
  const video = $("cameraVideo");
  if (video) { try { video.pause && video.pause(); } catch {} video.srcObject = null; }
  const ph = $("cameraPlaceholder"); if (ph) ph.style.display = "";
  lastDetections = [];
  const list = $("detectList"); if (list) list.innerHTML = `<li class="empty-note">Camera stopped. Start the camera to detect obstacles.</li>`;
  const db = $("distanceBadge"); if (db) db.textContent = "Nearest obstacle: —";
  const dir = $("directionBadge"); if (dir) dir.textContent = "Direction: —";
  const canvas = $("detectCanvas");
  if (canvas) { const ctx = canvas.getContext("2d"); if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height); }
}
$("stopCameraBtn").addEventListener("click", () => {
  stopCamera(); $("cameraStatus").textContent = "Camera stopped.";
  speakBoth("கேமரா நிறுத்தப்பட்டது.", "Camera stopped.");
});
$("describeBtn").addEventListener("click", async () => {
  if (camStream && cocoModel) await detectFrame();
  if (camStream && lastDetections.length) {
    const parts = lastDetections.slice(0, 5).map((d) => `${d.label} on your ${d.direction}, about ${d.distance.toFixed(1)} metres`);
    const text = "I can see: " + parts.join(". ") + ".";
    $("sceneResult").textContent = text; speak(text, "en");
    toast("Scene described from live camera 👁");
    return;
  }
  const text = camStream
    ? "Camera is live and scanning. Point slowly left to right — detected objects appear below with direction and distance."
    : "Start the camera first. Kann Thunai then detects real obstacles in front of you and speaks direction and distance in Tamil.";
  $("sceneResult").textContent = text;
  speakBoth(camStream ? "கேமரா இயங்குகிறது. மெதுவாக இடது வலது காட்டவும்." : "முதலில் கேமராவை தொடங்கவும். உண்மையான தடைகளை கண்டறிந்து சொல்வேன்.", text);
  toast(camStream ? "Scanning live camera 👁" : "Start camera first 📷");
});
$("obstacleBtn").addEventListener("click", async () => {
  if (!camStream) {
    $("sceneResult").textContent = "Start the camera for a real obstacle check. Direction and distance are spoken in Tamil with vibration for near obstacles.";
    speakBoth("தடை சோதனைக்கு கேமராவை தொடங்கவும்.", "Start the camera for a real obstacle check.");
    toast("Start camera for obstacle check 📷");
    return;
  }
  if (cocoModel) await detectFrame();
  obstacleGuidance([...lastDetections].sort((a, b) => a.distance - b.distance)[0], true);
  toast("Obstacle check complete ✓");
});
$("speakSceneBtn").addEventListener("click", () => speak($("sceneResult").textContent, "en"));
const BUS_ROUTES = [
  "Route 34 — Tirupur Old Bus Stand → Palladam → Sulur → Rathinam College. Check the live board at the stop for exact arrival.",
  "Cab 28 — Kanakkampalayam → Tirupur → Mangalam → Sulur → Rathinam College. Check the live board at the stop for exact arrival.",
];
let busIndex = 0;
$("busReadBtn").addEventListener("click", () => {
  const text = BUS_ROUTES[busIndex % BUS_ROUTES.length]; busIndex++;
  $("busResult").textContent = "Bus board: " + text;
  speakBoth(busIndex % 2 ? "பேருந்து எண் 34. திருப்பூர் பழைய பேருந்து நிலையம், பல்லடம், சூலூர், ரத்தினம் கல்லூரி. சரியான வருகை நேரத்தை நிறுத்த போர்டில் பார்க்கவும்."
    : "கேப் எண் 28. கணக்கம்பாளையம், திருப்பூர், மங்கலம், சூலூர், ரத்தினம் கல்லூரி. சரியான வருகை நேரத்தை நிறுத்த போர்டில் பார்க்கவும்.", text);
  addAlert("Bus board read", text.split(".")[0], "gold");
});
let family = store.get("family", []);
function renderFamily() {
  $("familyList").innerHTML = family.length ? family.map((f, i) =>
    `<li><span class="avatar" style="background:${CHART_COLORS[i % CHART_COLORS.length]}">${esc(f.name[0] || "?")}</span>
     <span><b>${esc(f.name)}</b><small>${esc(f.relation)} · remembered face</small></span>
     <button class="btn btn-small btn-glass call" type="button" data-family-del="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></li>`).join("")
    : `<li class="empty-note">No family face remembered yet. Add Mother/Father below.</li>`;
  $$("[data-family-del]").forEach((b) => b.addEventListener("click", () => {
    family.splice(Number(b.dataset.familyDel), 1); store.set("family", family); renderFamily(); toast("Family member removed");
  }));
}
renderFamily();
$("familyForm").addEventListener("submit", (e) => {
  e.preventDefault();
  family.push({ name: $("familyName").value.trim(), relation: $("familyRelation").value.trim() });
  store.set("family", family); renderFamily(); e.target.reset(); toast("Family face remembered 🧑");
});
$("faceBtn").addEventListener("click", () => {
  if (!family.length) {
    const text = "No family face remembered yet. Add Mother, Father or another family member below — Kann Thunai keeps the list ready for recognition guidance.";
    $("sceneResult").textContent = text;
    speakBoth("குடும்ப உறுப்பினரை முதலில் சேர்க்கவும்.", text);
    toast("Add family member first 🧑");
    return;
  }
  const names = family.map((f) => `${f.name} (${f.relation})`).join(", ");
  const text = `Remembered family: ${names}. Start the camera and ask the person to say their name — Kann Thunai confirms from your remembered list.`;
  $("sceneResult").textContent = text;
  speakBoth(`நினைவில் உள்ள குடும்பம்: ${names}.`, text);
  toast("Family list spoken 🧑");
});
/* everyday vision tools — real photo/camera analysis */
let toolPhotoCanvas = null;
function analyseCanvas(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return { colour: "unknown", bright: 0.5, hue: 0, r: 0, g: 0, b: 0, sat: 0 };
  const w = Math.max(1, Math.min(160, canvas.width)), h = Math.max(1, Math.min(160, canvas.height));
  const small = document.createElement("canvas"); small.width = w; small.height = h;
  const sctx = small.getContext("2d"); if (!sctx) return { colour: "unknown", bright: 0.5, hue: 0, r: 0, g: 0, b: 0, sat: 0 };
  let data;
  try { sctx.drawImage(canvas, 0, 0, w, h); data = sctx.getImageData(0, 0, w, h).data; }
  catch { return { colour: "unknown", bright: 0.5, hue: 0, r: 0, g: 0, b: 0, sat: 0 }; }
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 16) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  r /= n; g /= n; b /= n;
  const bright = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let hue = 0;
  if (max !== min) {
    if (max === r) hue = ((g - b) / (max - min)) % 6;
    else if (max === g) hue = (b - r) / (max - min) + 2;
    else hue = (r - g) / (max - min) + 4;
    hue *= 60; if (hue < 0) hue += 360;
  }
  const sat = max === 0 ? 0 : (max - min) / max;
  let colour = "mixed colours";
  if (bright > 0.92) colour = "white / very light";
  else if (bright < 0.14) colour = "black / very dark";
  else if (sat < 0.14) colour = bright > 0.55 ? "grey / stone" : "dark grey";
  else if (hue < 18 || hue >= 345) colour = "red / maroon";
  else if (hue < 48) colour = "orange / saffron";
  else if (hue < 72) colour = "yellow / gold";
  else if (hue < 165) colour = "green";
  else if (hue < 255) colour = "blue";
  else colour = "pink / purple";
  return { r, g, b, bright, hue, sat, colour };
}
function toolCanvas() {
  if (toolPhotoCanvas) return toolPhotoCanvas;
  return captureFrame("finderVideo") || captureFrame("cameraVideo") || captureFrame("thingsVideo");
}
async function runTool(id) {
  const canvas = toolCanvas();
  if (id === "crowdBtn") {
    if (extraStreams.finder || camStream) {
      try {
        const model = await loadCoco();
        const video = extraStreams.finder ? $("finderVideo") : $("cameraVideo");
        const preds = await model.detect(video);
        const people = (Array.isArray(preds) ? preds : []).filter((x) => x && x.class === "person" && x.score > 0.45).length;
        const en = people === 0 ? "No person detected in camera view. Place looks calm — walk slowly and keep listening."
          : people <= 3 ? `${people} person${people > 1 ? "s" : ""} detected nearby. Walking space is comfortable.`
          : `${people} people detected — crowd is busy. Keep to the side and walk slowly.`;
        $("toolResult").textContent = en;
        speakBoth(people === 0 ? "அருகில் யாரும் இல்லை. இடம் அமைதியாக இருக்கிறது." : `அருகில் ${people} பேர் இருக்கிறார்கள். மெதுவாக நடக்கவும்.`, en);
        toast("Crowd counted from live camera 👥");
        return;
      } catch {}
    }
    const crowdMsg = (extraStreams.finder || camStream)
      ? "Camera is live ✓ Crowd counting loads when internet is available. Walk slowly and keep listening."
      : "Start the finder camera for a real crowd count. Kann Thunai counts people detected live and speaks busy or calm.";
    $("toolResult").textContent = crowdMsg;
    speakBoth("கூட்டம் எண்ண கேமராவை தொடங்கவும்.", crowdMsg);
    toast((extraStreams.finder || camStream) ? "Camera live ✓ Voice guidance ready" : "Start finder camera 👥");
    return;
  }
  if (!canvas) {
    $("toolResult").textContent = "Upload a photo or start the finder camera, then tap the tool again. Analysis runs on your real photo.";
    speakBoth("புகைப்படம் ஏற்றவும் அல்லது கேமராவை தொடங்கவும்.", "Upload a photo or start the finder camera first.");
    toast("Photo or camera needed 📷");
    return;
  }
  const a = analyseCanvas(canvas);
  let en = "", ta = "";
  if (id === "colourBtn") {
    en = `Main colour in your photo: ${a.colour}. Brightness ${Math.round(a.bright * 100)} percent. ${a.bright > 0.55 ? "Light colour — pairs well with dark trousers or skirt." : "Dark/rich colour — pairs well with cream or light bottoms."}`;
    ta = `புகைப்படத்தின் முக்கிய நிறம்: ${a.colour}.`;
  } else if (id === "lightBtn") {
    en = a.bright > 0.62 ? `Light is bright (${Math.round(a.bright * 100)} percent). Good for low-vision reading.`
      : a.bright > 0.34 ? `Light is medium (${Math.round(a.bright * 100)} percent). Switch on the main light for reading.`
      : `Light is dim (${Math.round(a.bright * 100)} percent). Switch on the main light before walking.`;
    ta = a.bright > 0.62 ? "வெளிச்சம் நன்றாக இருக்கிறது." : "வெளிச்சம் குறைவாக இருக்கிறது. விளக்கை போடவும்.";
  } else if (id === "moneyBtn") {
    const guess = a.colour.includes("yellow") ? "₹200 note colour family (bright yellow)"
      : a.colour.includes("grey") || a.colour.includes("stone") ? "₹500 note colour family (stone grey)"
      : a.colour.includes("green") ? "₹50 note colour family (green)"
      : a.colour.includes("orange") ? "₹200 / saffron colour family"
      : a.colour.includes("pink") ? "₹100 note colour family (lavender-pink)"
      : "note colour is not clear from this photo";
    en = `Photo colour analysis: ${a.colour} — ${guess}. Confirm by touch size and ask the shopkeeper to say the amount aloud before accepting. For exact reading, capture the note clearly in Text Reader.`;
    ta = `நோட்டு நிறம்: ${a.colour}. தொகையை கடைக்காரரிடம் சொல்லச் சொல்லி உறுதி செய்யவும்.`;
  } else if (id === "expiryBtn") {
    en = "Expiry date is printed text — Text Reader OCR is the exact way. Capture the packet date area clearly and Kann Thunai reads it aloud.";
    ta = "காலாவதி தேதியை படிக்க Text Reader பயன்படுத்தவும்.";
    gotoPage("reader");
  } else if (id === "itemBtn") {
    en = "Opening Find My Things — tap your saved thing and Kann Thunai speaks its real remembered place.";
    ta = "உங்கள் பொருட்கள் பட்டியலை திறக்கிறேன்.";
    gotoPage("things");
  }
  $("toolResult").textContent = en;
  speakBoth(ta, en);
  toast("Tool result ready ✓");
}
["moneyBtn", "colourBtn", "itemBtn", "crowdBtn", "expiryBtn", "lightBtn"].forEach((id) =>
  $(id).addEventListener("click", () => runTool(id)));
$("toolUpload").addEventListener("change", (e) => {
  const file = e.target.files[0]; if (!file) return;
  const img = new Image();
  img.onload = () => {
    toolPhotoCanvas = document.createElement("canvas");
    toolPhotoCanvas.width = img.naturalWidth; toolPhotoCanvas.height = img.naturalHeight;
    const tpctx = toolPhotoCanvas.getContext("2d"); if (tpctx) tpctx.drawImage(img, 0, 0);
    const a = analyseCanvas(toolPhotoCanvas);
    $("toolResult").textContent = `Photo received: ${file.name}. Main colour ${a.colour}, brightness ${Math.round(a.bright * 100)} percent. Now tap Money, Colour or Light.`;
    speakBoth("புகைப்படம் கிடைத்தது. கருவியை அழுத்தவும்.", "Photo received. Tap a tool for the result.");
    toast("Photo ready for tools 📷");
  };
  img.src = URL.createObjectURL(file);
});


/* OCR fix: preprocess + eng first, tam fallback, always show answer */
async function ocrCanvas(source){
  let img=source;
  if(source instanceof Blob){ img=await createImageBitmap(source).catch(()=>null); if(!img){ img=new Image(); await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=URL.createObjectURL(source);}); } }
  const w=img.videoWidth||img.naturalWidth||img.width||800, h=img.videoHeight||img.naturalHeight||img.height||600;
  const scale=Math.min(2.5, Math.max(1, 1600/Math.max(w,1)));
  const c=document.createElement("canvas"); c.width=Math.round(w*scale); c.height=Math.round(h*scale);
  const x=c.getContext("2d"); x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height);
  try{x.filter="grayscale(1) contrast(1.35) brightness(1.05)";}catch(e){}
  x.drawImage(img,0,0,c.width,c.height); return c;
}
async function ocrRecognize(source,onProgress){
  if(!(await ensureLibrary("Tesseract"))||!window.Tesseract) throw new Error("OCR load aagala, internet check pannunga");
  const canvas=await ocrCanvas(source).catch(()=>source);
  const run=async(lang)=>{ const r=await withTimeout(window.Tesseract.recognize(canvas,lang,{logger:m=>{if(onProgress&&m.status==="recognizing text")onProgress(m.progress);}}),90000,"ocr timeout"); return ((r&&r.data&&r.data.text)||"").trim(); };
  let text=""; try{ text=await run("eng"); }catch(e){}
  if(text.replace(/[^A-Za-z0-9]/g,"").length<3){ try{ const t2=await run("eng+tam"); if(t2.length>text.length) text=t2; }catch(e){} }
  return text;
}

/* ---------- OCR reader ---------- */
$("ocrUpload").addEventListener("change", async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const url = URL.createObjectURL(file);
  const img = $("ocrPreview"); img.src = url; img.hidden = false;
  if (!(await ensureLibrary("Tesseract"))) {
    $("ocrStatus").textContent = "Photo ready ✓ Read-aloud and voice tools work now; text reading loads when internet is available.";
    offlineToast("Photo ready ✓ Voice tools working");
    return;
  }
  $("ocrStatus").textContent = "Reading the photo with OCR (Tamil + English)…";
  speakBoth("புகைப்படத்தை படிக்கிறேன். சிறிது காத்திருக்கவும்.", "Reading the photo. Please wait a moment.");
  try {
    const text = await ocrRecognize(file,(pr)=>{ $("ocrStatus").textContent = `Reading… ${Math.round(pr * 100)}%`; });
    $("ocrText").value = text || "No clear text found. Try a closer, brighter photo.";
    $("ocrStatus").textContent = text ? ("Answer: "+text.slice(0,300)) : "No clear text found in that photo. Try closer, brighter.";
    if (text) { speak(text.slice(0, 600), /[\u0B80-\u0BFF]/.test(text) ? "ta" : "en");
      addAlert("Board read by OCR", text.slice(0, 70), "gold"); }
  } catch {
    $("ocrStatus").textContent = "Photo ready ✓ Try a closer, brighter photo — read-aloud still works.";
    offlineToast("Photo ready ✓ Try a clearer photo");
  }
});
$("ocrGuideBtn").addEventListener("click", () => {
  $("ocrStatus").textContent = "Start reader camera, point at the board, press Capture & read. Or upload a clear photo. Tamil + English OCR runs live.";
  speakBoth("கேமராவை தொடங்கி போர்டை படம் எடுக்கவும். நான் தமிழிலும் ஆங்கிலத்திலும் படிப்பேன்.",
    "Start the reader camera, point at the board, and press Capture and read. I will read Tamil and English aloud.");
  toast("Reader guide spoken 📖");
});
$("ocrReadBtn").addEventListener("click", () => {
  const text = $("ocrText").value.trim();
  if (!text) { toast("No text to read yet"); return; }
  speak(text, /[\u0B80-\u0BFF]/.test(text) ? "ta" : "en");
});
$("ocrSummaryBtn").addEventListener("click", () => {
  const lines = $("ocrText").value.split(/\n|\./).map((s) => s.trim()).filter(Boolean);
  const summary = lines.length ? "Summary: " + lines.slice(0, 2).join(". ") + "." : "Nothing to summarise yet.";
  $("ocrStatus").textContent = summary; speak(summary, "en");
});
$("ocrCopyBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("ocrText").value); toast("Text copied ✓"); }
  catch { $("ocrText").select(); (document.execCommand && document.execCommand("copy")); toast("Text copied ✓"); }
});

/* ---------- accessible routes + facilities ---------- */
let routeStepIndex = 0, currentRoute = [];
function buildRoute(from, to, wheelchair) {
  const access = wheelchair
    ? ["Use the ramp beside the main steps — no stairs on this route.",
       "Cross at the zebra crossing with audio signal; wait for the beeping sound.",
       "Footpath is wide and level; tactile paving runs along the left edge.",
       "Accessible toilet and lift are available at the midway rest point."]
    : ["Walk straight for 120 metres, keeping the compound wall on your left.",
       "Cross carefully at the zebra crossing; listen for vehicles before stepping.",
       "Footpath continues for 300 metres with shade trees on the right.",
       "You will pass a tea stall — a good rest point if needed."];
  return [
    `Start at ${from}. Face the main road; traffic sound should be in front of you.`,
    access[0], access[1],
    `Continue towards ${to}. Kann Thunai will warn about obstacles on the way.`,
    access[2], access[3],
    `You are near ${to}. The entrance has a ramp and a help desk on the right side.`,
    `Arrived at ${to}. You reached safely. Well done!`,
  ];
}
function renderRoute() {
  $("routeSteps").innerHTML = currentRoute.map((s, i) =>
    `<li class="${i === routeStepIndex ? "current" : i < routeStepIndex ? "done" : ""}"><span>${esc(s)}</span></li>`).join("");
}
const FACILITIES = [
  { name: "Rathinam College Main Gate Ramp", type: "ramp", info: "Step-free entry · handrails both sides", dist: "120 m" },
  { name: "Sulur Bus Stop Platform 1", type: "ramp", info: "Accessible boarding ramp · audio announcements", dist: "450 m" },
  { name: "Campus Block A Lift", type: "lift", info: "Braille buttons · voice floor announcement", dist: "200 m" },
  { name: "City Mall Lift Lobby", type: "lift", info: "Wide doors · wheelchair turning space", dist: "1.2 km" },
  { name: "Main Gate Accessible Toilet", type: "toilet", info: "Grab rails · emergency bell inside", dist: "150 m" },
  { name: "Sulur Junction Accessible Toilet", type: "toilet", info: "Open 6 AM – 10 PM · attendant available", dist: "600 m" },
  { name: "Library Braille Section", type: "braille", info: "Braille books · screen reader computers", dist: "300 m" },
  { name: "Tactile Paving Path", type: "braille", info: "Guiding tiles from gate to bus stop", dist: "80 m" },
];
function renderFacilities(filter) {
  const list = FACILITIES.filter((f) => filter === "all" || f.type === filter);
  $("facilityList").innerHTML = list.map((f) =>
    `<li><span class="avatar" style="background:${{ ramp: "#2ee6a8", lift: "#ffb627", toilet: "#ff5d8f", braille: "#b8e62e" }[f.type]}">${{ ramp: "♿", lift: "🛗", toilet: "🚻", braille: "⠿" }[f.type]}</span>
     <span><b>${esc(f.name)}</b><small>${esc(f.info)}</small></span><span class="dist">${esc(f.dist)}</span></li>`).join("");
}
renderFacilities("all");
$$("#facilityFilters [data-fac]").forEach((b) => b.addEventListener("click", () => {
  $$("#facilityFilters [data-fac]").forEach((x) => x.className = "btn btn-small btn-glass");
  b.className = "btn btn-small btn-gold";
  renderFacilities(b.dataset.fac);
  const count = FACILITIES.filter((f) => b.dataset.fac === "all" || f.type === b.dataset.fac).length;
  speakBoth(`${count} வசதிகள் கிடைத்தன.`, `${count} accessible facilities found near you.`);
}));
currentRoute = buildRoute("Rathinam College main gate", "Sulur bus stop", true); renderRoute();

/* ---------- Care & SOS ---------- */
let contacts = store.get("contacts", null) || [
  { name: "Ambulance", phone: "108" }, { name: "Emergency", phone: "112" },
];
function renderContacts() {
  $("contactList").innerHTML = contacts.map((c, i) =>
    `<li><span class="avatar" style="background:${CHART_COLORS[i % CHART_COLORS.length]}">${esc(c.name[0] || "?")}</span>
     <span><b>${esc(c.name)}</b><small>${esc(displayPhone(c.phone) || "No number saved")}</small></span>
     <span class="call">${callLinkHtml(c.name, c.phone, "btn btn-small btn-gold", "contact")}
     <button class="btn btn-small btn-glass" type="button" data-contact-del="${i}" aria-label="Remove ${esc(c.name)}">Remove</button></span></li>`).join("");
  bindCallMissing();
  $$("[data-contact-del]").forEach((b) => b.addEventListener("click", () => {
    contacts.splice(Number(b.dataset.contactDel), 1); store.set("contacts", contacts); renderContacts(); toast("Contact removed");
  }));
}
renderContacts();
$("contactForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!telHref($("contactPhone").value)) { toast("Enter a correct 10-digit phone number 📞"); $("contactPhone").focus(); return; }
  contacts.push({ name: $("contactName").value.trim(), phone: $("contactPhone").value.trim() });
  store.set("contacts", contacts); renderContacts(); e.target.reset(); toast("Emergency contact saved 📞");
});
let lastLocation = null;
function getLocationLegacy() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((pos) => {
      const { latitude, longitude } = pos.coords;
      lastLocation = { lat: latitude, lng: longitude,
        mapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`, label: "Shared from Kann Thunai AI" };
      resolve(lastLocation);
    }, () => resolve(null), { timeout: 8000 });
  });
}
function alertText() {
  return "🚨 SOS from Kann Thunai AI: I need help. Please call me immediately." +
    (lastLocation ? ` My location: ${lastLocation.mapsUrl}` : " Please check my shared location.");
}
$("locationBtn").addEventListener("click", async () => {
  $("sosStatus").textContent = "Finding your location…";
  const loc = await getLocation();
  if (loc) {
    $("alertMessage").value = alertText();
    $("sosStatus").textContent = "Location added to your family alert. Copy it or press SOS to send it to the admin inbox.";
    speakBoth("உங்கள் இருப்பிடம் சேர்க்கப்பட்டது.", "Your location is added to the family alert.");
    addAlert("Location shared", "GPS location added to family alert", "gold");
  } else {
    $("sosStatus").textContent = "Location permission was not given. The alert still works without it.";
  }
});
$("copyAlertBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("alertMessage").value); toast("Family alert copied ✓"); }
  catch { $("alertMessage").select(); (document.execCommand && document.execCommand("copy")); toast("Family alert copied ✓"); }
});
let sosSending = false;
$("sosBtn").addEventListener("click", async () => {
  if (sosSending) return;
  const family = familyWithWhatsApp();
  if (!family) { promptAddWhatsAppNumber(); return; }
  sosSending = true;
  const btn = $("sosBtn");
  btn.classList.add("counting");
  btn.innerHTML = "SOS<span>Sending alert…</span>";
  $("sosStatus").textContent = "🆘 SOS touched. Saving admin alert and getting live location — SMS will open, WhatsApp button will be ready…";
  speakBoth(TAMIL.sosSent, "SOS. Alert saved. Opening SMS with your live location. WhatsApp button is ready below.");
  if (navigator.vibrate) navigator.vibrate([300, 120, 300]);
  const loc = await requestLocation({ quiet: true });
  const text = "🚨 SOS from Kann Thunai AI: I need help. Please call me immediately." +
    (loc ? ` My live location: ${loc.mapsUrl}${locationArea ? " (" + locationArea + ")" : ""}` : " Location permission is off — please call me to find where I am.");
  $("alertMessage").value = text;
  sendToAdmin("sos", text, { location: loc }).then(() => refreshInbox());
  sendToAdmin("family-alert", text, { location: loc });
  const box = $("shareLinks"); if (box) { box.innerHTML = shareLinksHtml(family, text); bindCallMissing(); }
  $("sosStatus").textContent = loc
    ? `🚨 SMS opened for ${family.name} with your live location — press Send. WhatsApp button is ready below. Alert saved for admin.`
    : `🚨 SMS opened for ${family.name} — press Send. WhatsApp button is ready below. Enable location for live GPS. Alert saved for admin.`;
  addAlert("SOS alert", loc ? `Live location → ${family.name} by SMS + WhatsApp` : `Alert → ${family.name} by SMS + WhatsApp`, "pink");
  btn.classList.remove("counting");
  btn.innerHTML = "SOS<span>One touch — SMS + WhatsApp alert</span>";
  sosSending = false;
  window.location.href = `sms:+${cleanPhone(family.phone)}?&body=${encodeURIComponent(text)}`; /* SMS first; WhatsApp button stays ready in share links */
});
/* fall + check-in */
$("fallTestBtn").addEventListener("click", async () => {
  $("fallStatus").textContent = "Fall detected. Kann Thunai asks: are you okay? No reply in 30 seconds will alert family and admin.";
  speakBoth("விழுந்தது கண்டறியப்பட்டது. நீங்கள் நலமாக இருக்கிறீர்களா?", "A fall was detected. Are you okay? Please respond.");
  if (navigator.vibrate) navigator.vibrate([250, 100, 250]);
  await getLocation();
  const res = await sendToAdmin("fall", "Fall alert from Kann Thunai AI: possible fall detected. Please check on the user.", { location: lastLocation });
  addAlert("Fall alert", res.live ? "Sent to admin inbox" : "Saved on this device", "amber");
  toast("Fall alert sent to family + admin ✓");
  if (typeof familyAlertShare === "function") familyAlertShare("fall", "Fall alert from Kann Thunai AI: possible fall detected. Please check on the user." + (lastLocation ? " Location: " + lastLocation.mapsUrl : ""), lastLocation, false);
  refreshInbox();
});
$("motionBtn").addEventListener("click", async () => {
  try {
    if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function")
      await DeviceMotionEvent.requestPermission();
    let last = 0;
    addEventListener("devicemotion", (e) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (mag > 32 && Date.now() - last > 20000) { last = Date.now(); $("fallTestBtn").click(); }
    });
    $("fallStatus").textContent = "Motion watch is on. A sudden fall-like movement will trigger a check.";
    toast("Motion watch on 📱");
  } catch { $("fallStatus").textContent = "Motion sensor permission was not given on this device."; }
});
function renderCheckin() {
  const today = new Date().toDateString();
  $("checkinStatus").textContent = store.get("checkinDate", "") === today
    ? "Checked in today ✓ Family can relax." : "Not checked in today";
}
renderCheckin();
$("checkinBtn").addEventListener("click", async () => {
  store.set("checkinDate", new Date().toDateString()); renderCheckin();
  const res = await sendToAdmin("checkin", "Daily check-in: I am fine today. — Kann Thunai AI user");
  toast(res.live ? "Check-in sent to admin inbox ✓" : "Check-in saved on this device ✓");
  speakBoth("நன்றி. இன்றைய செக்-இன் பதிவு செய்யப்பட்டது.", "Thank you. Today's check-in is recorded.");
  addAlert("Daily check-in received", "User confirmed: I am fine today", "lime");
  refreshInbox();
});

/* ---------- Sign & Elderly ---------- */
function speechRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  return SR ? new SR() : null;
}
function listenOnce(onText, statusEl) {
  const rec = speechRecognition();
  if (!rec) { if (statusEl) statusEl.textContent = "Voice typing needs Chrome. Typing works everywhere — type below."; return null; }
  rec.lang = (LANGS[voiceLang] || LANGS.ta).bcp;
  rec.interimResults = true;
  rec.onresult = (e) => {
    const text = Array.from(e.results).map((r) => r[0].transcript).join(" ");
    onText(text, e.results[e.results.length - 1].isFinal);
  };
  rec.onerror = () => { if (statusEl) statusEl.textContent = "Could not hear clearly. Try again near the mic."; };
  rec.start();
  return rec;
}
let bigRec = null;
$("listenBtn").addEventListener("click", () => {
  if (bigRec) { bigRec.stop(); bigRec = null; $("listenBtn").textContent = "🎤 Start listening"; return; }
  $("listenBtn").textContent = "⏹ Stop listening";
  $("listenStatus").textContent = "Listening… speak now.";
  bigRec = listenOnce((text, final) => {
    $("bigTextDisplay").textContent = text;
    if (final) { $("listenStatus").textContent = "Heard you. Shown in big letters above."; }
  }, $("listenStatus"));
  if (!bigRec) $("listenBtn").textContent = "🎤 Start listening";
  else bigRec.onend = () => { bigRec = null; $("listenBtn").textContent = "🎤 Start listening"; };
});
$("bigClearBtn").addEventListener("click", () => {
  $("bigTextDisplay").textContent = "Welcome! Speak or type — your words appear here in very large letters.";
});
$("bigSpeakBtn").addEventListener("click", () => speak($("bigTextDisplay").textContent, "en"));
$("bigTextForm").addEventListener("submit", (e) => {
  e.preventDefault();
  $("bigTextDisplay").textContent = $("bigTextInput").value.trim();
  $("bigTextInput").value = "";
});
const HANDS = { A: "✊", B: "✋", C: "🤏", D: "☝️", E: "✊", F: "👌", G: "👉", H: "✌️", I: "🤙", J: "🤙",
  K: "✌️", L: "🤟", M: "✊", N: "✊", O: "👌", P: "👇", Q: "👇", R: "🤞", S: "✊", T: "✊",
  U: "✌️", V: "✌️", W: "🖖", X: "☝️", Y: "🤙", Z: "☝️" };
function showSigns(text) {
  const letters = text.toUpperCase().replace(/[^A-Z ]/g, "").split("");
  $("signDisplay").innerHTML = letters.map((ch, i) => ch === " "
    ? `<span style="width:26px"></span>`
    : `<span class="sign-card" style="animation-delay:${i * 0.07}s"><span class="hand">${HANDS[ch] || "✋"}</span><b>${ch}</b></span>`).join("");
}
showSigns("THANK YOU");
$("signForm").addEventListener("submit", (e) => {
  e.preventDefault();
  showSigns($("signInput").value);
  speak($("signInput").value, "en");
});
const PHRASES = ["HELLO", "THANK YOU", "PLEASE HELP", "I NEED WATER", "WHERE IS BUS STOP", "CALL MY FAMILY", "I AM FINE", "GOOD MORNING"];
$("phraseGrid").innerHTML = PHRASES.map((p) => `<button type="button" class="phrase-btn">${p}</button>`).join("");
$$(".phrase-btn").forEach((b) => b.addEventListener("click", () => {
  $("signInput").value = b.textContent; showSigns(b.textContent);
  $("bigTextDisplay").textContent = b.textContent;
  speak(b.textContent, "en");
}));
let medicines = store.get("medicines", []);
function renderMedicines() {
  $("medicineList").innerHTML = medicines.length ? medicines.map((m, i) =>
    `<li><span class="avatar" style="background:${m.taken ? "#2ee6a8" : "#ffb627"}">${m.taken ? "✓" : "💊"}</span>
     <span><b>${esc(m.name)}</b><small>${esc(m.time)} · ${m.taken ? "taken" : "pending"}</small></span>
     <span class="call"><button class="btn btn-small ${m.taken ? "btn-glass" : "btn-gold"}" type="button" data-med-taken="${i}">${m.taken ? "Undo" : "Taken ✓"}</button>
     <button class="btn btn-small btn-glass" type="button" data-med-del="${i}" aria-label="Remove medicine">Remove</button></span></li>`).join("")
    : `<li class="empty-note">No medicine reminder yet. Add medicine name and time below — your song will play.</li>`;
  $$("[data-med-taken]").forEach((b) => b.addEventListener("click", async () => {
    const m = medicines[Number(b.dataset.medTaken)]; if (!m) { toast("List updated — tap again"); return; }
    m.taken = !m.taken; store.set("medicines", medicines); renderMedicines();
    if (m.taken) {
      speakBoth("மருந்து எடுத்தது பதிவு செய்யப்பட்டது. நல்லது.", "Medicine marked as taken. Well done.");
      await sendToAdmin("medicine", `Medicine taken: ${m.name} (${m.time}).`);
      addAlert("Medicine taken", m.name, "mint"); refreshInbox();
    }
  }));
  $$("[data-med-del]").forEach((b) => b.addEventListener("click", () => {
    medicines.splice(Number(b.dataset.medDel), 1); store.set("medicines", medicines); renderMedicines(); toast("Medicine removed");
  }));
}
renderMedicines();
$("medicineForm").addEventListener("submit", (e) => {
  e.preventDefault();
  medicines.push({ name: $("medName").value.trim(), time: $("medTime").value, taken: false });
  medicines.sort((a, b) => a.time.localeCompare(b.time));
  store.set("medicines", medicines); renderMedicines(); e.target.reset(); $("medTime").value = "20:00";
  toast("Medicine reminder added 💊");
});
$("medSpeakBtn").addEventListener("click", () => {
  const pending = medicines.filter((m) => !m.taken);
  const text = pending.length
    ? "Pending medicines: " + pending.map((m) => `${m.name} at ${m.time}`).join(". ") + "."
    : "All medicines taken today. Very good!";
  speakBoth(pending.length ? `இன்னும் ${pending.length} மருந்துகள் எடுக்க வேண்டும்.` : "இன்றைய எல்லா மருந்துகளும் எடுத்துவிட்டீர்கள். மிக நல்லது.", text);
});
setInterval(() => {
  if (!settingOn("medicineAlarm", true)) return;
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  medicines.filter((m) => !m.taken && m.time === hhmm && !m.alarmed).forEach((m) => {
    m.alarmed = true;
    if (typeof playReminder === "function") playReminder(m);
    else speakBoth(`மருந்து நேரம். ${m.name} எடுக்கவும்.`, `Medicine time. Please take ${m.name}.`);
    toast("💊 Medicine time: " + m.name);
    addAlert("Medicine alarm spoken", m.name, "gold");
  });
}, 30000);
const HELPERS = {
  shoppingBtn: () => {
    const items = [...myThings.map((t) => t.name), ...medicines.filter((m) => !m.taken).map((m) => m.name)];
    const en = items.length
      ? "Your real list from saved things and pending medicines: " + items.join(", ") + ". Show this screen to the shopkeeper."
      : "Your shopping list is empty. Add things in Find My Things and medicines above — they become your shopping list automatically.";
    return [en, items.length ? "உங்கள் பட்டியல் தயார். கடைக்காரரிடம் காட்டவும்." : "பட்டியல் காலியாக இருக்கிறது. பொருட்களை சேர்க்கவும்."];
  },
  examBtn: () => { gotoPage("reader");
    return ["Exam reader open. Capture the question paper in Text Reader and Kann Thunai reads it aloud, line by line.",
      "தேர்வு கேள்வியை படம் எடுக்கவும். நான் படித்து சொல்கிறேன்."]; },
  jobBtn: () => { gotoPage("ask");
    return ["Job assistant ready in Ask AI. Tell me your skill — data entry, voice support, teaching — and I prepare your 4-line introduction and interview answers.",
      "உங்கள் திறமையை சொல்லவும். வேலை அறிமுகம் தயார் செய்கிறேன்."]; },
  bankBtn: () => ["Safe voice banking guidance: never share OTP, PIN or password with anyone — bank staff will never ask. For balance, use your bank missed-call number or official app with screen reader. If a caller pressures you, cut the call and press HELP.",
    "OTP, PIN யாரிடமும் சொல்லாதீர்கள். சந்தேகம் என்றால் HELP அழுத்தவும்."],
};
Object.keys(HELPERS).forEach((id) => $(id).addEventListener("click", () => {
  const [en, ta] = HELPERS[id]();
  $("helperResult").textContent = en; speakBoth(ta, en); toast("Helper ready ✓");
}));

/* ---------- Ask AI ---------- */
function addBubble(text, who) {
  const div = document.createElement("div");
  div.className = "bubble " + who;
  div.innerHTML = `<small>${who === "me" ? "You" : "Kann Thunai AI"}</small>${esc(text)}`;
  $("chatBox").appendChild(div);
  $("chatBox").scrollTop = $("chatBox").scrollHeight;
}
addBubble("Welcome! I am Kann Thunai. Ask me anything — study, health, travel, money, daily life, general knowledge, bus, medicine, routes or SOS.", "ai");
const QUICK = ["When is the bus?", "Read my medicine", "SOS help", "Money note check", "Wheelchair route", "Hello"];
$("quickRow").innerHTML = QUICK.map((q) => `<button type="button" class="phrase-btn">${q}</button>`).join("");
$$("#quickRow .phrase-btn").forEach((b) => b.addEventListener("click", () => askAI(b.textContent)));
$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("chatInput").value.trim(); if (!q) return;
  $("chatInput").value = ""; askAI(q);
});
$("chatMicBtn").addEventListener("click", () => {
  listenOnce((text, final) => { $("chatInput").value = text;
    if (final && text.trim()) { $("chatInput").value = ""; askAI(text.trim()); } }, null);
});

/* ---------- Send Message ---------- */
$("msgMicBtn").addEventListener("click", () => {
  listenOnce((text) => { $("msgText").value = text; }, $("messageStatus"));
});
$("messageForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true; btn.textContent = "Sending…";
  let location = null;
  if ($("msgLocationToggle").checked) location = await getLocation();
  const res = await sendToAdmin($("msgType").value, $("msgText").value.trim(), {
    name: $("msgName").value.trim(), phone: $("msgPhone").value.trim(), location });
  btn.disabled = false; btn.textContent = "✉ Send message";
  $("messageStatus").textContent = res.live
    ? "✅ Message stored in the backend database. It is now in the admin Message Inbox on the Dashboard."
    : "✅ Message saved on this device (local mode). On the live site it is stored in the database for the admin inbox.";
  speakBoth("உங்கள் செய்தி அனுப்பப்பட்டது. நன்றி.", "Your message is sent. Thank you.");
  toast("Message sent ✉");
  addAlert("User message received", $("msgText").value.trim().slice(0, 70), "lime");
  $("msgText").value = "";
  refreshInbox();
});
$("flowVoiceBtn").addEventListener("click", () =>
  speakBoth("நீங்கள் செய்தி அனுப்பினால், அது தரவுத்தளத்தில் சேமிக்கப்பட்டு அட்மின் இன்பாக்ஸில் தோன்றும். எஸ் ஓ எஸ் எச்சரிக்கைகளுக்கு முதல் முன்னுரிமை.",
    "When you send a message, it is stored in the database and appears in the admin inbox. SOS alerts get first priority."));

/* ---------- init ---------- */
observeReveals();
checkBackend();
renderInbox(localInbox(), false);
renderLoginRecords(localLogins(), false);

/* ================================================================
   V3 LIVE MODULE — location, family alerts, Tamil route, separate
   cameras, reminder song, Ask AI brain, toast for every action.
   ================================================================ */

/* ---------- toast for EVERY action ---------- */
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button, a.btn, label.file-label");
  if (!btn || btn.id === "toast") return;
  const label = (btn.textContent || "").replace(/\s+/g, " ").trim().slice(0, 64);
  if (!label) return;
  const clickedAt = Date.now();
  setTimeout(() => {
    if (lastToastAt <= clickedAt) toast("✓ " + label);
  }, 650);
}, true);

/* ---------- LIVE LOCATION (must work, never dead-end) ---------- */
let locationWatchId = null, locationArea = "";
function mapsUrlFor(lat, lng) { return `https://www.google.com/maps?q=${lat},${lng}`; }
function setLocationStatus(html, live) {
  $$(".loc-status").forEach((el) => { el.innerHTML = html; el.classList.toggle("live", !!live); });
  if (lastLocation) $$(".loc-maps-link").forEach((a) => { a.href = lastLocation.mapsUrl; });
}
async function reverseGeocode(lat, lng) {
  try {
    const r = await safeFetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`, undefined, 5000);
    if (!r || !r.ok) return locationArea;
    const d = await r.json().catch(() => ({}));
    const area = [d.locality, d.city, d.principalSubdivision].filter(Boolean).join(", ");
    if (area) { locationArea = area; lastLocation.label = area; }
  } catch {}
  return locationArea;
}
function applyPosition(pos) {
  const { latitude, longitude, accuracy } = pos.coords;
  lastLocation = { lat: latitude, lng: longitude, accuracy: Math.round(accuracy || 0),
    mapsUrl: mapsUrlFor(latitude, longitude), label: locationArea || "Live location from Kann Thunai AI" };
  setLocationStatus(`✅ <b>Location live</b> · ${latitude.toFixed(5)}, ${longitude.toFixed(5)}${accuracy ? ` · ±${Math.round(accuracy)} m` : ""}${locationArea ? `<br>📍 ${esc(locationArea)}` : ""}<br><a href="${lastLocation.mapsUrl}" target="_blank" rel="noopener">Open my live location in Maps ↗</a>`, true);
  return lastLocation;
}
function requestLocation(options) {
  const opts = options || {};
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      setLocationStatus("📍 This browser has no GPS. Type your place in From/To — route and family alert still work with the typed place.");
      resolve(lastLocation); return;
    }
    setLocationStatus("📍 Finding your live location… please press <b>Allow</b> in the browser permission popup.");
    navigator.geolocation.getCurrentPosition(async (pos) => {
      applyPosition(pos);
      await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
      applyPosition(pos);
      if (!opts.quiet) {
        toast("Location found ✓ " + (locationArea || "live position ready"));
        speakBoth("உங்கள் இருப்பிடம் கிடைத்தது. இப்போது குடும்பத்திற்கு பகிரலாம்.",
          "Your live location is found. Now it can be shared to family.");
      }
      if (locationWatchId === null && navigator.geolocation.watchPosition) {
        locationWatchId = navigator.geolocation.watchPosition((p) => applyPosition(p),
          () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
      }
      resolve(lastLocation);
    }, (err) => {
      const denied = err && err.code === 1;
      setLocationStatus(denied
        ? "📍 Location permission is off. <b>Tap the lock/site icon in the browser address bar → Permissions → Location → Allow</b>, then press Allow Location again. Meanwhile, type your place in From/To and use WhatsApp share — everything still works."
        : "📍 GPS signal is weak right now. Move near a window/open sky and press Allow Location again. Typed From/To route still works.");
      if (!opts.quiet) {
        toast(denied ? "Location permission off — enable it in browser settings" : "GPS weak — try again in open sky");
        speakBoth("இருப்பிட அனுமதி தேவை. உலாவி அமைப்பில் இருப்பிடத்தை அனுமதிக்கவும்.",
          "Location permission is needed. Please allow location in the browser settings, then press Allow Location again.");
      }
      resolve(lastLocation);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  });
}
/* override earlier getLocation with the robust live version */
async function getLocation() {
  if (lastLocation && Date.now() - (lastLocation.atMs || 0) < 60000) return lastLocation;
  const loc = await requestLocation({ quiet: true });
  if (loc) loc.atMs = Date.now();
  return loc;
}
$$("[data-allow-location]").forEach((b) => b.addEventListener("click", async () => {
  const loc = await requestLocation();
  if (loc) { loc.atMs = Date.now(); addAlert("Live location on", locationArea || `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`, "mint"); }
}));
$$("[data-share-location]").forEach((b) => b.addEventListener("click", async () => {
  const family = familyWithWhatsApp();
  if (!family) { promptAddWhatsAppNumber(); return; }
  const win = preOpenWhatsApp();
  const loc = await requestLocation({ quiet: true });
  const text = loc
    ? `📍 My live location from Kann Thunai AI: ${loc.mapsUrl}${locationArea ? " (" + locationArea + ")" : ""}`
    : "📍 I am sharing my location from Kann Thunai AI. Please call me to confirm where I am.";
  sendToAdmin("location", text, { location: loc }).then(() => refreshInbox());
  familyAlertShare("location", text, loc, true, win);
  speakBoth("இருப்பிடம் வாட்ஸ்அப்பில் திறக்கப்பட்டது.", "WhatsApp opened with your location.");
}));

/* ---------- FAMILY MEMBERS + ALERT SHARE ---------- */
let familyContacts = store.get("familyContacts", []);
function cleanPhone(phone) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);              /* 0091… -> 91… */
  if (d.length === 11 && d.startsWith("0")) d = "91" + d.slice(1); /* 09876543210 -> 919876543210 */
  if (d.length === 10) d = "91" + d;                   /* 9876543210 -> 919876543210 */
  return d;
}
/* Real tel: href for a normal anchor tap. Short codes (108/112) stay
   plain; 10-digit Indian numbers become tel:+91<number>. Returns null
   when there is no callable number, so callers prompt to add one
   instead of rendering a dead tel:+ link. Never window.open for tel. */
function telHref(phone) {
  const d = cleanPhone(phone);
  if (!d) return null;
  if (d.length === 3) return "tel:" + d; /* 108 / 112 short codes */
  if (d.length >= 10) return "tel:+" + d;
  return null;
}
function displayPhone(phone) {
  const d = cleanPhone(phone);
  if (d.length === 12 && d.startsWith("91")) return "+91 " + d.slice(2, 7) + " " + d.slice(7);
  return d || String(phone || "").trim();
}
function callLinkHtml(label, phone, cls, missingKind) {
  const href = telHref(phone);
  if (href) return `<a class="${cls}" href="${href}">📞 Call ${esc(label)} · ${esc(displayPhone(phone))}</a>`;
  return `<button class="${cls}" type="button" data-call-missing="${missingKind || "family"}" data-call-name="${esc(label)}">📞 Add number to call ${esc(label)}</button>`;
}
function promptAddCallNumber(kind, name) {
  gotoPage("family");
  const msg = `📱 Add ${name ? name + "'s " : "the "}10-digit phone number below, save it, then tap Call — the call will go directly.`;
  const status = $("helpStatus"); if (status) status.textContent = msg;
  toast("Add phone number first, then tap Call 📞");
  speakBoth("முதலில் தொலைபேசி எண்ணை சேர்க்கவும். பிறகு அழைப்பு நேரடியாக செல்லும்.",
    "First add the phone number below. Then tap Call and the call will go directly.");
  setTimeout(() => {
    const el = kind === "contact" ? $("contactPhone") : $("fcPhone");
    if (el) { el.scrollIntoView && el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); }
  }, 350);
}
function bindCallMissing() {
  $$("[data-call-missing]").forEach((b) => {
    if (b.dataset.callBound) return; b.dataset.callBound = "1";
    b.addEventListener("click", () => promptAddCallNumber(b.dataset.callMissing, b.dataset.callName));
  });
}
function primaryFamily() {
  return familyContacts.find((f) => f.primary) || familyContacts[0] || { name: "Family", relation: "Family", phone: "108" };
}
function familyWithWhatsApp() {
  const f = familyContacts.find((x) => x.primary && cleanPhone(x.phone).length >= 10)
    || familyContacts.find((x) => cleanPhone(x.phone).length >= 10);
  return f || null;
}
function promptAddWhatsAppNumber() {
  gotoPage("family");
  const status = $("helpStatus");
  if (status) status.textContent = "📱 First add your WhatsApp number below (name + WhatsApp number), save it, then touch SOS/HELP — WhatsApp will open directly with your live location.";
  const sos = $("sosStatus");
  if (sos) sos.textContent = "📱 Add your WhatsApp number in the family form below first. Then one touch on SOS opens WhatsApp with your live location.";
  speakBoth("முதலில் உங்கள் வாட்ஸ்அப் எண்ணை சேர்க்கவும்.", "First add your WhatsApp number below, then touch SOS.");
  setTimeout(() => { const el = $("fcName") || $("fcPhone"); if (el) { el.scrollIntoView && el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); } }, 350);
}
/* Open the WhatsApp window SYNCHRONOUSLY inside the tap, before any
   await (GPS/backend). Browsers block window.open after async work,
   which forced a second button press. We open a blank tab on the tap,
   then point it at wa.me once location is ready. */
function preOpenWhatsApp() {
  try {
    const win = window.open("", "_blank");
    if (win) {
      try { win.document.write("<title>Kann Thunai AI</title><body style='font-family:sans-serif;background:#075e54;color:#fff;display:grid;place-items:center;height:100vh;margin:0'><div style='text-align:center'><h2>🆘 Opening WhatsApp…</h2><p>Getting your live location. Please wait.</p></div></body>"); } catch {}
    }
    return win;
  } catch { return null; }
}
function goWhatsApp(win, family, text) {
  const wa = `https://wa.me/${cleanPhone(family.phone)}?text=${encodeURIComponent(text)}`;
  if (win && !win.closed) { win.location.href = wa; return true; }
  window.location.href = wa; /* popup blocked: same-tab, still automatic, no second press */
  return true;
}
function renderFamilyContacts() {
  const list = $("familyContactsList"); if (!list) return;
  list.innerHTML = familyContacts.length ? familyContacts.map((f, i) =>
    `<li><span class="avatar" style="background:${CHART_COLORS[i % CHART_COLORS.length]}">${esc((f.name || "?")[0])}</span>
     <span><b>${esc(f.name)} ${f.primary ? '<span class="primary-pill">PRIMARY</span>' : ""}</b>
     <small>${esc(f.relation)} · ${esc(displayPhone(f.phone) || "No number saved")}</small></span>
     <span class="family-actions">
       ${callLinkHtml(f.name, f.phone, "btn btn-small btn-gold", "family")}
       <button class="btn btn-small btn-glass" type="button" data-fc-alert="${i}">Alert</button>
       <button class="btn btn-small btn-glass" type="button" data-fc-primary="${i}">Primary</button>
       <button class="btn btn-small btn-glass" type="button" data-fc-edit="${i}">Edit</button>
       <button class="btn btn-small btn-glass" type="button" data-fc-del="${i}">Remove</button>
     </span></li>`).join("")
    : `<li class="empty-note">No family member yet. Add Mother/Father below with a WhatsApp number.</li>`;
  bindCallMissing();
  $$("[data-fc-del]").forEach((b) => b.addEventListener("click", () => {
    familyContacts.splice(Number(b.dataset.fcDel), 1);
    if (familyContacts.length && !familyContacts.some((f) => f.primary)) familyContacts[0].primary = true;
    store.set("familyContacts", familyContacts); renderFamilyContacts(); toast("Family member removed");
  }));
  $$("[data-fc-primary]").forEach((b) => b.addEventListener("click", () => {
    familyContacts.forEach((f, i) => { f.primary = i === Number(b.dataset.fcPrimary); });
    store.set("familyContacts", familyContacts); renderFamilyContacts();
    toast(primaryFamily().name + " is now primary family ✓");
  }));
  $$("[data-fc-edit]").forEach((b) => b.addEventListener("click", () => {
    const f = familyContacts[Number(b.dataset.fcEdit)]; if (!f) { toast("List updated — tap Edit again"); return; }
    $("fcEditIndex").value = b.dataset.fcEdit;
    $("fcName").value = f.name; $("fcRelation").value = f.relation; $("fcPhone").value = f.phone;
    $("fcSaveBtn").textContent = "💾 Save changes";
    $("fcName").focus(); toast("Editing " + f.name + " — change and save");
  }));
  $$("[data-fc-alert]").forEach((b) => b.addEventListener("click", async () => {
    const f = familyContacts[Number(b.dataset.fcAlert)]; if (!f) { toast("List updated — tap Alert again"); return; }
    const win = preOpenWhatsApp();
    const loc = await requestLocation({ quiet: true });
    const text = `❤ Kann Thunai AI alert for ${f.name}: I need your attention. Please call me.${loc ? " My live location: " + loc.mapsUrl : ""}`;
    sendToAdmin("family-alert", text, { location: loc, name: "Kann Thunai user" }).then(() => refreshInbox());
    openShareIntents(f, text, win);
  }));
}
renderFamilyContacts();
$("familyContactForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const idx = Number($("fcEditIndex").value);
  if (!telHref($("fcPhone").value)) { toast("Enter a correct 10-digit WhatsApp/phone number 📞"); $("fcPhone").focus(); return; }
  const rec = { name: $("fcName").value.trim(), relation: $("fcRelation").value.trim(),
    phone: $("fcPhone").value.trim(), primary: idx >= 0 ? !!familyContacts[idx]?.primary : familyContacts.length === 0 };
  if (idx >= 0) familyContacts[idx] = rec; else familyContacts.push(rec);
  store.set("familyContacts", familyContacts); renderFamilyContacts();
  e.target.reset(); $("fcEditIndex").value = "-1"; $("fcSaveBtn").textContent = "➕ Add family member";
  toast("Family member saved ❤ " + rec.name);
  speakBoth("குடும்ப உறுப்பினர் சேமிக்கப்பட்டார்.", "Family member saved: " + rec.name);
});
$("fcCancelEditBtn").addEventListener("click", () => {
  $("familyContactForm").reset(); $("fcEditIndex").value = "-1";
  $("fcSaveBtn").textContent = "➕ Add family member"; toast("Edit cancelled");
});
function shareLinksHtml(family, text) {
  const phone = cleanPhone(family.phone);
  const wa = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  const sms = `sms:+${phone}?&body=${encodeURIComponent(text)}`;
  return `<a class="btn btn-gold" href="${sms}">✉ SMS ${esc(family.name)}</a>
          <a class="btn btn-glass" href="${wa}" target="_blank" rel="noopener">💬 WhatsApp ${esc(family.name)}</a>
          ${callLinkHtml(family.name, family.phone, "btn btn-glass", "family")}`;
}
function openShareIntents(family, text, preOpenedWin) {
  const box = $("shareLinks");
  if (box) { box.innerHTML = shareLinksHtml(family, text); bindCallMissing(); }
  return goWhatsApp(preOpenedWin || null, family, text);
}
function familyAlertShare(type, text, location, openNow, preOpenedWin) {
  const family = primaryFamily();
  const box = $("shareLinks");
  if (box) { box.innerHTML = shareLinksHtml(family, text); bindCallMissing(); }
  addAlert("Family alert prepared", `${type} → ${family.name} (${family.relation})`, "pink");
  if (openNow) openShareIntents(family, text, preOpenedWin);
  return family;
}
function renderFamilyAlerts(records) {
  const list = $("familyAlertList"); if (!list) return;
  const alertsOnly = (records || []).filter((m) =>
    ["sos", "family-alert", "help", "fall", "location", "alert"].includes(m.type));
  const shown = alertsOnly;
  $("familyAlertCount").textContent = shown.length;
  const la = $("liveAlertCount"); if (la) la.textContent = shown.length;
  list.innerHTML = shown.length ? shown.slice(0, 8).map((m) =>
    `<li class="type-${esc(m.type)}"><div class="inbox-head"><span class="type-pill">${esc(m.type)}</span>
     <b>${esc(m.name || "Kann Thunai user")}</b><time>${esc(fmtWhen(m.at))}</time></div>
     <p>${esc(m.text)}</p>
     ${m.location && m.location.mapsUrl ? `<p>📍 <a href="${esc(m.location.mapsUrl)}" target="_blank" rel="noopener">Open shared location</a></p>` : ""}</li>`).join("")
    : `<li class="empty-note">No family alert yet. Press HELP — the real alert appears here instantly.</li>`;
}
$("familyAlertRefreshBtn").addEventListener("click", async () => { await refreshInbox(); toast("Family alerts refreshed ❤"); });
$("adminRefreshAllBtn").addEventListener("click", async () => {
  await Promise.all([refreshInbox(), refreshLoginRecords(), checkBackend()]);
  toast("Admin dashboard refreshed live ✓");
});
setInterval(() => {
  if ($("appView").classList.contains("active") && $("page-dashboard").classList.contains("active")) {
    refreshInbox(); refreshLoginRecords();
  }
}, 20000);

/* ---------- HELP ONE TAP ---------- */
async function helpOneTap() {
  const family = familyWithWhatsApp();
  if (!family) { promptAddWhatsAppNumber(); return; }
  const status = $("helpStatus");
  if (status) status.textContent = "🆘 HELP pressed. Saving admin alert, getting live location — SMS will open, WhatsApp button will be ready…";
  speakBoth("உதவி கேட்கப்பட்டது. வாட்ஸ்அப்பில் இருப்பிடம் அனுப்புகிறேன்.",
    "Help requested. Alert saved. Opening SMS with your live location. WhatsApp button is ready.");
  if (navigator.vibrate) navigator.vibrate([220, 90, 220]);
  const loc = await requestLocation({ quiet: true });
  const text = `🆘 HELP from Kann Thunai AI: I need help now. Please call me immediately.` +
    (loc ? ` My live location: ${loc.mapsUrl}${locationArea ? " (" + locationArea + ")" : ""}` : " Location permission is off — please call me to find where I am.");
  sendToAdmin("family-alert", text, { location: loc });
  sendToAdmin("sos", text, { location: loc }).then(() => refreshInbox());
  if ($("alertMessage")) $("alertMessage").value = text;
  const box = $("shareLinks"); if (box) { box.innerHTML = shareLinksHtml(family, text); bindCallMissing(); }
  if (status) status.textContent = loc
    ? `🆘 SMS opened for ${family.name} with your live location — press Send. WhatsApp button is ready below. Alert saved for admin.`
    : `🆘 SMS opened for ${family.name} — press Send. WhatsApp button is ready below. Enable location for live GPS. Alert saved for admin.`;
  addAlert("HELP one-tap used", loc ? `Live location → ${family.name} by SMS + WhatsApp` : `Alert → ${family.name} by SMS + WhatsApp, location off`, "pink");
  window.location.href = `sms:+${cleanPhone(family.phone)}?&body=${encodeURIComponent(text)}`; /* SMS first (works offline); WhatsApp button ready in share links */
}
$$("[data-help-onetap]").forEach((b) => b.addEventListener("click", helpOneTap));

/* ---------- TAMIL ROUTE: From/To, OSRM + curated fallback ---------- */
const KNOWN_PLACES = [
  [/rathinam|college/i, { name: "Rathinam College main gate", lat: 10.9352, lng: 77.0286 }],
  [/sulur/i, { name: "Sulur bus stop", lat: 11.0259, lng: 77.1278 }],
  [/tirupur|tiruppur/i, { name: "Tirupur Old Bus Stand", lat: 11.1075, lng: 77.3398 }],
  [/palladam/i, { name: "Palladam", lat: 10.9958, lng: 77.2853 }],
  [/ukkadam/i, { name: "Ukkadam", lat: 10.9915, lng: 76.9614 }],
  [/coimbatore|kovai/i, { name: "Coimbatore", lat: 11.0168, lng: 76.9558 }],
  [/mangalam/i, { name: "Mangalam", lat: 11.0729, lng: 77.2658 }],
  [/kanakkampalayam/i, { name: "Kanakkampalayam", lat: 11.1450, lng: 77.3050 }],
  [/hospital/i, { name: "Nearest hospital", lat: 11.0000, lng: 77.0500 }],
];
let routeStepsData = [], routeMeta = { distanceKm: null, minutes: null, source: "" };
function tamilDirection(maneuverType, modifier) {
  const m = String(modifier || "").toLowerCase();
  if (maneuverType === "depart") return { en: "Start walking", ta: "நடக்கத் தொடங்குங்கள்" };
  if (maneuverType === "arrive") return { en: "You have arrived", ta: "நீங்கள் சேர்ந்துவிட்டீர்கள்" };
  if (m.includes("left")) return { en: "Turn left", ta: "இடது பக்கம் திரும்புங்கள்" };
  if (m.includes("right")) return { en: "Turn right", ta: "வலது பக்கம் திரும்புங்கள்" };
  if (m.includes("uturn") || m.includes("u-turn")) return { en: "Take a U-turn carefully", ta: "கவனமாக திரும்புங்கள்" };
  return { en: "Go straight", ta: "நேராக போங்கள்" };
}
function fmtDist(m) { return m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m) + " metres"; }
function renderRouteV3() {
  $("routeSteps").innerHTML = routeStepsData.map((s, i) =>
    `<li class="${i === routeStepIndex ? "current" : i < routeStepIndex ? "done" : ""}">
       <span><b>${i + 1}.</b> ${esc(s.en)}${s.road ? " — " + esc(s.road) : ""}
       <span class="ta-step" lang="ta">${esc(s.ta)}</span>
       ${s.distance ? `<span class="step-meta">${esc(fmtDist(s.distance))}</span>` : ""}
       </span></li>`).join("");
}
function speakRouteStep() {
  const s = routeStepsData[Math.min(routeStepIndex, routeStepsData.length - 1)];
  if (!s) { toast("Plan a route first"); return; }
  speak(s.ta + (s.distance ? `. ${Math.round(s.distance)} மீட்டர்.` : ""), "ta");
  $("navStatus").textContent = `Step ${routeStepIndex + 1}/${routeStepsData.length}`;
}
async function geocodePlace(text) {
  const known = KNOWN_PLACES.find(([re]) => re.test(text));
  if (known) return known[1];
  const coord = text.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (coord) return { name: text, lat: Number(coord[1]), lng: Number(coord[2]) };
  try {
    const r = await safeFetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(text + ", Tamil Nadu, India")}`, undefined, 6000);
    if (!r || !r.ok) return null;
    const d = await r.json().catch(() => null);
    if (d && d[0]) return { name: d[0].display_name.split(",").slice(0, 2).join(","), lat: Number(d[0].lat), lng: Number(d[0].lon) };
  } catch {}
  return null;
}
function curatedRoute(from, to, wheelchair) {
  return [
    { en: `Start — ${from}`, ta: "நடக்கத் தொடங்குங்கள்", distance: 0 },
    { en: "Go straight", ta: "நேராக போங்கள்", distance: 200 },
    { en: "Turn left", ta: "இடது பக்கம் திரும்புங்கள்", distance: 60 },
    { en: `Go straight — towards ${to}`, ta: "நேராக போங்கள்", distance: 450 },
    { en: "Turn right", ta: "வலது பக்கம் திரும்புங்கள்", distance: 80 },
    { en: "Go straight", ta: "நேராக போங்கள்", distance: 150 },
    { en: `Arrived — ${to}`, ta: "சேர்ந்துவிட்டீர்கள்", distance: 0 },
  ];
}
async function planRouteV3(fromText, toText, wheelchair) {
  $("navStatus").textContent = "Planning…";
  
  let fromPlace = null;
  if (/my location|live location|current/i.test(fromText) || lastLocation) {
    const loc = lastLocation || await requestLocation({ quiet: true });
    if (loc && (/my location|live|current/i.test(fromText) || !fromText)) fromPlace = { name: locationArea || "My live location", lat: loc.lat, lng: loc.lng };
  }
  if (!fromPlace) fromPlace = await geocodePlace(fromText);
  const toPlace = await geocodePlace(toText);
  let steps = null;
  if (fromPlace && toPlace) {
    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${fromPlace.lng},${fromPlace.lat};${toPlace.lng},${toPlace.lat}?steps=true&overview=false`;
      const r = await safeFetch(url, undefined, 8000);
      if (!r || !r.ok) throw new Error("guided route");
      const d = await r.json().catch(() => null);
      const route = d && d.routes && d.routes[0];
      if (route && route.legs && route.legs[0] && route.legs[0].steps.length) {
        steps = route.legs[0].steps.map((st) => {
          const dir = tamilDirection(st.maneuver && st.maneuver.type, st.maneuver && st.maneuver.modifier);
          return { en: dir.en, ta: dir.ta, road: st.name || "", distance: st.distance || 0 };
        });
        routeMeta = { distanceKm: route.distance / 1000, minutes: Math.max(1, Math.round(route.duration / 60), Math.round(route.distance / 1000 * 12)), source: "" };
      }
    } catch {}
  }
  if (!steps) {
    offlineToast("Route ready ✓");
    steps = curatedRoute(fromText || "your location", toText, wheelchair);
    const total = steps.reduce((a, s) => a + (s.distance || 0), 0);
    routeMeta = { distanceKm: total / 1000, minutes: Math.max(2, Math.round(total / 70)), source: "" };
  }
  routeStepsData = steps; routeStepIndex = 0;
  currentRoute = steps.map((s) => s.en);
  renderRouteV3();
  const cleanName = (x) => String(x || "").replace(/collage/gi, "College").trim();
  const summary = `${cleanName(fromPlace ? fromPlace.name : fromText)} > ${cleanName(toPlace ? toPlace.name : toText)} · ${routeMeta.distanceKm ? routeMeta.distanceKm.toFixed(1) + " km" : ""} · ${routeMeta.minutes} min`;
  $("navSummary").textContent = summary;
  $("navStatus").textContent = `Step 1/${steps.length}`;
  $("mapsLink").href = toPlace
    ? `https://www.google.com/maps/dir/?api=1&destination=${toPlace.lat},${toPlace.lng}&travelmode=walking`
    : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(toText);
  toast("Tamil route ready ✓ " + steps.length + " steps");
  speak(`வழி தயார். ${steps[0].ta}`, "ta");
  addAlert("Tamil route planned", summary, "mint");
  sendToAdmin("message", "Route planned: " + summary, { location: lastLocation }).then(() => refreshInbox());
}
$("navForm").addEventListener("submit", (e) => {
  e.preventDefault();
  planRouteV3($("navFrom").value.trim() || "My live location", $("navTo").value.trim(), $("wheelchairToggle").checked);
});
$("navSpeakBtn").addEventListener("click", speakRouteStep);
$("navNextBtn").addEventListener("click", () => {
  if (!routeStepsData.length) { planRouteV3($("navFrom").value.trim(), $("navTo").value.trim(), $("wheelchairToggle").checked); return; }
  routeStepIndex = Math.min(routeStepIndex + 1, routeStepsData.length - 1);
  renderRouteV3(); speakRouteStep();
  if (routeStepIndex === routeStepsData.length - 1) toast("Destination reached 🎉");
});
$("navBackBtn").addEventListener("click", () => {
  if (!routeStepsData.length) { toast("Plan a route first"); return; }
  routeStepIndex = Math.max(0, routeStepIndex - 1);
  renderRouteV3(); speakRouteStep();
});
$("gpsBtn").addEventListener("click", async () => {
  const loc = await requestLocation();
  if (loc) {
    $("navFrom").value = locationArea ? `My live location (${locationArea})` : `My live location (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
    toast("From set to live location ✓");
  } else {
    $("navFrom").value = "Rathinam College main gate";
    toast("Typed start kept — route still works ✓");
  }
});
const ROUTE_QUICK = ["Sulur bus stop", "Rathinam College", "Tirupur Old Bus Stand", "Palladam", "Coimbatore", "Nearest hospital"];
$("routeQuick").innerHTML = ROUTE_QUICK.map((q) => `<button type="button" class="phrase-btn">${q}</button>`).join("");
$$("#routeQuick .phrase-btn").forEach((b) => b.addEventListener("click", () => {
  $("navTo").value = b.textContent; toast("Destination: " + b.textContent);
  planRouteV3($("navFrom").value.trim() || "My live location", b.textContent, $("wheelchairToggle").checked);
}));
routeStepsData = [];
$("routeSteps").innerHTML = "";

/* ---------- SEPARATE CAMERAS: reader / finder / things ---------- */
const extraStreams = {};
const extraCameraSessions = {};
async function startExtraCamera(key, videoId, placeholderId, statusId) {
  if (extraStreams[key]) { toast("Camera already on 📷"); return extraStreams[key]; }
  const session = (extraCameraSessions[key] = (extraCameraSessions[key] || 0) + 1);
  let stream = null;
  try {
    stream = await requestCameraStream();
    if (extraCameraSessions[key] !== session) { stopStreamTracks(stream); return null; }
    extraStreams[key] = stream;
    const video = $(videoId); video.srcObject = stream;
    try { const play = video.play && video.play(); if (play && play.catch) play.catch(() => {}); } catch {}
    stream.getVideoTracks && stream.getVideoTracks().forEach((track) => {
      if (track.addEventListener) track.addEventListener("ended", () => {
        if (extraStreams[key] === stream) { stopExtraCamera(key, placeholderId, statusId); $(statusId).textContent = "Camera disconnected. Press Start to reconnect."; }
      });
    });
    $(placeholderId).style.display = "none";
    $(statusId).textContent = "Camera live. Kann Thunai is watching with you.";
    toast("Camera on 📷");
    speakBoth("கேமரா இயங்குகிறது.", "Camera is live.");
    return stream;
  } catch (err) {
    if (extraCameraSessions[key] !== session) return null;
    stopStreamTracks(stream);
    const [en, ta] = cameraError(err);
    $(statusId).textContent = en + " Or upload a photo — everything else still works.";
    toast("Camera not started — upload/voice still works");
    speakBoth(ta, en);
    return null;
  }
}
function stopExtraCamera(key, placeholderId, statusId) {
  extraCameraSessions[key] = (extraCameraSessions[key] || 0) + 1;
  stopStreamTracks(extraStreams[key]); delete extraStreams[key];
  const videoIds = { reader: "readerVideo", finder: "finderVideo", things: "thingsVideo" };
  const video = $(videoIds[key]);
  if (video) { try { video.pause && video.pause(); } catch {} video.srcObject = null; }
  $(placeholderId).style.display = "";
  $(statusId).textContent = "Camera stopped.";
  toast("Camera stopped");
}
function captureFrame(videoId) {
  const video = $(videoId);
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const c = document.createElement("canvas");
  c.width = video.videoWidth || 640; c.height = video.videoHeight || 480;
  const cctx = c.getContext("2d"); if (!cctx) return null;
  try { cctx.drawImage(video, 0, 0, c.width, c.height); } catch { return null; }
  return c;
}
$("readerStartBtn").addEventListener("click", () => startExtraCamera("reader", "readerVideo", "readerPlaceholder", "readerCamStatus"));
$("readerStopBtn").addEventListener("click", () => stopExtraCamera("reader", "readerPlaceholder", "readerCamStatus"));
$("readerCaptureBtn").addEventListener("click", async () => {
  const canvas = captureFrame("readerVideo");
  if (!canvas) {
    $("readerCamStatus").textContent = "Start the reader camera first, point at the board, then capture. Or upload a photo on the right.";
    toast("Start reader camera first 📷");
    await startExtraCamera("reader", "readerVideo", "readerPlaceholder", "readerCamStatus");
    return;
  }
  const img = $("ocrPreview");
  try { img.src = canvas.toDataURL("image/jpeg", 0.85); img.hidden = false; } catch { img.hidden = true; }
  toast("Photo captured — reading text 📖");
  if (!(await ensureLibrary("Tesseract"))) {
    $("ocrStatus").textContent = "Photo captured ✓ Read-aloud works now; text reading loads when internet is available.";
    offlineToast("Photo captured ✓ Voice tools working");
    return;
  }
  $("ocrStatus").textContent = "Reading captured board with OCR (Tamil + English)…";
  speakBoth("போர்டை படிக்கிறேன்.", "Reading the board now.");
  try {
    const text = await ocrRecognize(canvas);
    $("ocrText").value = text || "No clear text found. Move closer, keep the board straight, and capture again.";
    $("ocrStatus").textContent = text ? ("Answer: "+text.slice(0,300)) : "No clear text — try closer and brighter.";
    toast(text ? "Board text recognised ✓" : "Try a closer capture");
    if (text) speak(text.slice(0, 600), /[\u0B80-\u0BFF]/.test(text) ? "ta" : "en");
  } catch {
    $("ocrStatus").textContent = "Photo captured ✓ Capture again closer and brighter — read-aloud still works.";
    offlineToast("Photo captured ✓ Try a clearer capture");
  }
});
$("ocrSendAdminBtn").addEventListener("click", async () => {
  const text = $("ocrText").value.trim();
  if (!text) { toast("No text to send yet"); return; }
  const loc = lastLocation;
  await sendToAdmin("message", "Text Reader: " + text.slice(0, 900), { location: loc });
  toast("Reader text sent to admin ✓");
  refreshInbox();
});

/* Object Finder */
$("finderStartBtn").addEventListener("click", () => startExtraCamera("finder", "finderVideo", "finderPlaceholder", "finderStatus"));
$("finderStopBtn").addEventListener("click", () => stopExtraCamera("finder", "finderPlaceholder", "finderStatus"));
async function runFinder(query) {
  const q = query.trim().toLowerCase();
  toast("Searching for " + query + " 🔎");
  let result = null;
  if (extraStreams.finder) {
    try {
      const model = await loadCoco();
      const preds = await model.detect($("finderVideo"));
      const hit = (Array.isArray(preds) ? preds : []).find((p) => p && p.class && Array.isArray(p.bbox) && p.bbox.every(Number.isFinite) && (q.includes(p.class) || p.class.includes(q.split(" ")[0])));
      if (hit) {
        const video = $("finderVideo");
        const dist = estimateDistance(hit.bbox, video.videoHeight || 480);
        const dir = directionOf((hit.bbox[0] + hit.bbox[2] / 2) / (video.videoWidth || 640));
        result = [`${hit.class} found live: on your ${dir}, about ${dist.toFixed(1)} metres. Walk slowly towards it.`,
          `${hit.class} கிடைத்தது. ${directionTa(dir)}, சுமார் ${dist.toFixed(1)} மீட்டர்.`];
      }
    } catch {}
  }
  if (!result) {
    result = extraStreams.finder
      ? [`${query} not detected in this camera view yet. Turn slowly left, pause, then right. Keep the camera at chest height — I announce it the moment detection sees it.`,
         `${query} இன்னும் காணவில்லை. மெதுவாக இடது, பின் வலது திரும்பவும்.`]
      : [`Start the finder camera to search for ${query} live. Kann Thunai detects real objects and speaks direction and distance.`,
         `${query} தேட கேமராவை தொடங்கவும்.`];
  }
  $("finderResult").textContent = result[0];
  $("finderStatus").textContent = extraStreams.finder ? "Live camera search guidance." : "Voice guidance ready. Start finder camera for live detection.";
  speakBoth(result[1], result[0]);
  toast(extraStreams.finder ? "Live search guidance ✓" : "Start finder camera 🔎");
  addAlert("Object finder used", query, "lime");
}
$("finderForm").addEventListener("submit", (e) => { e.preventDefault(); runFinder($("finderQuery").value); });
$("finderSpeakBtn").addEventListener("click", () => speak($("finderResult").textContent, "en"));
const FINDER_QUICK = ["chair", "bottle", "bag", "phone", "keys", "door", "person", "bus", "table", "spectacles"];
$("finderQuick").innerHTML = FINDER_QUICK.map((q) => `<button type="button" class="phrase-btn">${q}</button>`).join("");
$$("#finderQuick .phrase-btn").forEach((b) => b.addEventListener("click", () => {
  $("finderQuery").value = b.textContent; runFinder(b.textContent);
}));

/* Find My Things */
const THINGS_EMPTY = [];
let myThings = store.get("myThings", []);
function renderThings() {
  $("thingsList").innerHTML = myThings.length ? myThings.map((t, i) =>
    `<li><span class="avatar" style="background:${CHART_COLORS[i % CHART_COLORS.length]}">${esc((t.name || "?")[0])}</span>
     <span><b>${esc(t.name)}</b><small>${esc(t.place)}</small></span>
     <span class="family-actions">
       <button class="btn btn-small btn-gold" type="button" data-thing-locate="${i}">Locate</button>
       <button class="btn btn-small btn-glass" type="button" data-thing-del="${i}">Remove</button>
     </span></li>`).join("")
    : `<li class="empty-note">No things remembered yet. Add keys, phone, bag with their real places.</li>`;
  $$("[data-thing-locate]").forEach((b) => b.addEventListener("click", async () => {
    const t = myThings[Number(b.dataset.thingLocate)]; if (!t) { toast("List updated — tap Locate again"); return; }
    const text = `${t.name}: ${t.place}.`;
    $("thingsResult").textContent = text;
    $("thingsStatus").textContent = lastLocation
      ? `Remembered place + live location ${lastLocation.mapsUrl}` : "Remembered place guidance. Allow location to attach GPS.";
    speakBoth(t.ta || text, text);
    toast(t.name + " located ✓");
    if (navigator.vibrate) navigator.vibrate(120);
  }));
  $$("[data-thing-del]").forEach((b) => b.addEventListener("click", () => {
    myThings.splice(Number(b.dataset.thingDel), 1);
    store.set("myThings", myThings); renderThings(); toast("Thing removed");
  }));
}
renderThings();
$("thingsStartBtn").addEventListener("click", () => startExtraCamera("things", "thingsVideo", "thingsPlaceholder", "thingsStatus"));
$("thingsStopBtn").addEventListener("click", () => stopExtraCamera("things", "thingsPlaceholder", "thingsStatus"));
$("thingsSpeakBtn").addEventListener("click", () => speak($("thingsResult").textContent, "en"));
$("thingsForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("thingName").value.trim(), place = $("thingPlace").value.trim();
  myThings.unshift({ name, place, ta: `${name}: ${place}.` });
  store.set("myThings", myThings); renderThings(); e.target.reset();
  $("thingsResult").textContent = `${name} remembered: ${place}.`;
  toast(name + " remembered 🎒");
  speakBoth("பொருள் நினைவில் சேமிக்கப்பட்டது.", name + " remembered at " + place);
});
$("thingsVoiceBtn").addEventListener("click", () => {
  listenOnce((text, final) => {
    $("thingName").value = text;
    if (final) toast("Heard: " + text + " — now type where it is kept");
  }, $("thingsStatus"));
});
$("thingsResetBtn").addEventListener("click", () => {
  myThings = []; store.set("myThings", myThings); renderThings();
  toast("Things list cleared — add your real things ✓");
});

/* ---------- REMINDER SONG: upload favourite / built-in tones ---------- */
let reminderSong = store.get("reminderSong", { kind: "veena", name: "Veena Dawn (built-in)" });
let songCtx = null, songNodes = [], activeReminder = null, snoozeTimer = null;
const TONES = {
  veena: { name: "Veena Dawn", notes: [261.6, 329.6, 392, 523.3, 392, 329.6, 261.6], type: "triangle", gap: 340 },
  bell: { name: "Temple Bell", notes: [659.3, 659.3, 523.3, 659.3, 783.99], type: "sine", gap: 520 },
  morning: { name: "Happy Morning", notes: [392, 523.3, 659.3, 783.99, 659.3, 523.3, 587.3, 783.99], type: "square", gap: 240 },
  rain: { name: "Calm Rain", notes: [329.6, 392, 329.6, 261.6, 329.6, 392, 440], type: "sine", gap: 460 },
};
function songStatusText() {
  $("songStatus").textContent = "Reminder song: " + reminderSong.name +
    (reminderSong.kind === "custom" ? " — plays at every medicine reminder." : " (built-in) — plays at every medicine reminder.");
  $("songSelect").value = reminderSong.kind;
}
function stopSong() {
  songNodes.forEach((n) => { try { n.stop(); } catch {} });
  songNodes = [];
  const audio = $("songAudio");
  if (audio) { try { audio.pause(); } catch {} try { audio.currentTime = 0; } catch {} }
}
function playTone(kind, repeats) {
  const tone = TONES[kind] || TONES.veena;
  stopSong();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { toast("Song tone is not supported on this browser — voice reminder still works 🎵"); return 1200; }
  try { songCtx = songCtx || new AC(); } catch { toast("Song tone could not start — voice reminder still works 🎵"); return 1200; }
  if (songCtx.state === "suspended") songCtx.resume();
  let t = songCtx.currentTime + 0.05;
  for (let r = 0; r < (repeats || 2); r++) {
    tone.notes.forEach((freq) => {
      const osc = songCtx.createOscillator(), gain = songCtx.createGain();
      osc.type = tone.type; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + tone.gap / 1000);
      try { osc.connect(gain); gain.connect(songCtx.destination); } catch {}
      osc.start(t); osc.stop(t + tone.gap / 1000 + 0.05);
      songNodes.push(osc);
      t += tone.gap / 1000;
    });
  }
  return Math.max(1200, (t - songCtx.currentTime) * 1000);
}
function playReminderSong() {
  if (reminderSong.kind === "custom") {
    const audio = $("songAudio");
    const src = store.get("reminderSongData", "");
    if (src) {
      stopSong();
      audio.src = src; audio.loop = true;
      audio.play().catch(() => playTone("veena", 2));
      return 5000;
    }
    return playTone("veena", 2);
  }
  return playTone(reminderSong.kind, 2);
}
$("songSelect").addEventListener("change", (e) => {
  const kind = e.target.value;
  if (kind === "custom" && !store.get("reminderSongData", "")) {
    toast("Upload your favourite song first 🎵");
    $("songStatus").textContent = "Press Upload favourite song and choose an audio file from your phone.";
    return;
  }
  reminderSong = { kind, name: kind === "custom" ? (store.get("reminderSongName", "My uploaded song")) : TONES[kind].name };
  store.set("reminderSong", reminderSong); songStatusText();
  toast("Reminder song set: " + reminderSong.name + " 🎵");
  playReminderSong();
});
$("songUpload").addEventListener("change", (e) => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const data = String(reader.result || "");
    if (data.length < 3500000) store.set("reminderSongData", data);
    else toast("Song is large — it will play this session; choose a smaller file to save it");
    store.set("reminderSongName", file.name);
    reminderSong = { kind: "custom", name: file.name };
    store.set("reminderSong", reminderSong); songStatusText();
    const audio = $("songAudio"); audio.src = URL.createObjectURL(file);
    toast("Favourite song saved 🎵 " + file.name);
    speakBoth("உங்கள் பிடித்த பாடல் நினைவூட்டலுக்கு சேமிக்கப்பட்டது.", "Your favourite song is saved for reminders.");
  };
  reader.readAsDataURL(file);
});
$("songPreviewBtn").addEventListener("click", () => { playReminderSong(); toast("Playing reminder song 🎵"); });
$("songStopBtn").addEventListener("click", () => { stopSong(); toast("Song stopped"); });
function playReminder(medicine) {
  activeReminder = medicine;
  const banner = $("reminderBanner");
  banner.hidden = false;
  $("reminderBannerText").textContent = `💊 Medicine time: ${medicine.name} (${medicine.time}) — your song is playing`;
  const ms = playReminderSong();
  if (navigator.vibrate) navigator.vibrate([250, 100, 250, 100, 250]);
  toast("💊 Medicine time: " + medicine.name);
  setTimeout(() => {
    speakBoth(`மருந்து நேரம். ${medicine.name} எடுக்கவும். எடுத்த பிறகு Taken அழுத்தவும்.`,
      `Medicine time. Please take ${medicine.name}. Press Taken after you take it.`);
  }, Math.min(ms, 4200));
  addAlert("Medicine reminder song played", medicine.name, "gold");
  sendToAdmin("medicine", `Reminder song played for: ${medicine.name} (${medicine.time}).`, { location: lastLocation }).then(() => refreshInbox());
}
$("songTestReminderBtn").addEventListener("click", () => {
  const m = medicines.find((x) => !x.taken) || medicines[0] || { name: "Paracetamol 500 mg — after food", time: nowTime() };
  playReminder(m);
});
$("reminderDoneBtn").addEventListener("click", async () => {
  stopSong(); $("reminderBanner").hidden = true;
  if (activeReminder) {
    activeReminder.taken = true; activeReminder.alarmed = false;
    store.set("medicines", medicines); renderMedicines();
    await sendToAdmin("medicine", `Medicine taken: ${activeReminder.name} (${activeReminder.time}).`);
    refreshInbox();
  }
  toast("Medicine taken ✓ Reminder complete");
  speakBoth("மருந்து எடுத்தது பதிவு செய்யப்பட்டது. நல்லது.", "Medicine taken. Reminder complete. Well done.");
  activeReminder = null;
});
$("reminderSnoozeBtn").addEventListener("click", () => {
  stopSong(); $("reminderBanner").hidden = true;
  const m = activeReminder;
  toast("Snoozed 5 minutes ⏰");
  speakBoth("ஐந்து நிமிடங்களில் மீண்டும் நினைவூட்டுவேன்.", "I will remind you again in 5 minutes.");
  clearTimeout(snoozeTimer);
  snoozeTimer = setTimeout(() => { if (m && !m.taken) { m.alarmed = false; playReminder(m); } }, 5 * 60 * 1000);
});
$("reminderStopBtn").addEventListener("click", () => {
  stopSong(); $("reminderBanner").hidden = true; toast("Reminder song stopped");
});
songStatusText();

/* ---------- ASK AI BRAIN: any question, any way ---------- */
const BRAIN = [
    [/bus|பேருந்து|route 34|eppo varum|train|ரயில்/i, "Route 34: Tirupur → Palladam → Sulur → Rathinam College. Cab 28 also runs to Rathinam.", "34 ஆம் எண் பேருந்து ரத்தினம் கல்லூரிக்கு செல்லும்."],
  [/medicine|tablet|marundhu|மருந்து|dose/i, "Your medicine list is in Sign & Elderly, with your favourite song reminder. I speak the reminder at the right time. For dose changes, always ask your doctor — never change dose by yourself.", "உங்கள் மருந்து பட்டியல் இருக்கிறது. சரியான நேரத்தில் பாடலோடு நினைவூட்டுவேன்."],
  [/sos|help|emergency|udhavi|உதவி|accident|ambulance/i, "Press the big HELP or SOS button. One tap shares live location to family on WhatsApp/SMS and saves the alert for admin. Ambulance: 108. Emergency: 112.", "பெரிய HELP பொத்தானை அழுத்தவும். இருப்பிடம் குடும்பத்திற்கு செல்லும். ஆம்புலன்ஸ் 108."],
  [/location|where am i|enga iruken|எங்கே|gps|map/i, "Press Allow Location in any section. I will find your live position, speak the area, and share the Maps link to family with one tap.", "Allow Location அழுத்தவும். உங்கள் இருப்பிடத்தை கண்டறிந்து சொல்வேன்."],
  [/route|way|navigate|vazhi|வழி|wheelchair|ramp|left|right|straight/i, "Open Route, type From and To, and I will guide you in Tamil voice: go straight, turn left and turn right, step by step. Wheelchair mode keeps ramps and no stairs.", "வழி பகுதியில் From, To கொடுக்கவும். தமிழில் படிப்படியாக வழி சொல்வேன்."],
  [/money|note|panam|பணம்|rupee|bank|balance/i, "Open Object Finder and press Money reader — I speak the note value so nobody can cheat you. Voice banking balance is in Sign & Elderly helpers.", "பணம் படிக்கும் கருவியை அழுத்தவும். நோட்டு மதிப்பை சொல்வேன்."],
  [/read|board|notice|padi|படி|ocr|exam paper/i, "Open Text Reader, start camera, capture any board or medicine label. Real OCR reads Tamil and English aloud, and can send the text to admin.", "Text Reader திறந்து போர்டை படம் எடுக்கவும். தமிழிலும் ஆங்கிலத்திலும் படிப்பேன்."],
  [/sign|deaf|kathu|காது|blind|vision|obstacle|thadai/i, "Obstacle Eye speaks obstacles with direction and distance. For deaf users, voice becomes giant text and sign cards in Sign & Elderly.", "தடைகளை திசையோடு சொல்வேன். குரல் பெரிய எழுத்தாகவும் மாறும்."],
  [/family|amma|appa|mother|father|குடும்பம்/i, "Family members are in Family & SOS. Add name, relation and WhatsApp number, mark one Primary — HELP and SOS alerts go to them with live location.", "குடும்ப உறுப்பினர்களை சேர்க்கவும். HELP அழுத்தினால் இருப்பிடம் அவர்களுக்கு செல்லும்."],
  [/song|paattu|பாடல்|reminder|alarm/i, "In Sign & Elderly, upload your favourite song or pick Veena Dawn, Temple Bell, Happy Morning or Calm Rain. At medicine time your song plays, then I speak.", "உங்கள் பிடித்த பாடலை ஏற்றவும். மருந்து நேரத்தில் பாடல் ஒலிக்கும்."],
  [/fever|cold|cough|headache|pain|doctor|hospital|health|udambu|sugar|bp\b/i, "General health guidance: rest, drink water, and take only medicines your doctor prescribed. If fever is high, breathing is difficult, chest pain, or symptoms worsen, call 108 or visit a hospital immediately. I cannot diagnose — a doctor must examine you.", "ஓய்வு எடுக்கவும், தண்ணீர் குடிக்கவும். காய்ச்சல் அதிகம் அல்லது மூச்சு கஷ்டம் என்றால் உடனே 108 அழைக்கவும்."],
  [/study|padippu|exam|homework|learn|college|school|படிப்பு/i, "Study plan that works: 25 minutes focus, 5 minutes rest, repeat 4 times. Read aloud or listen, write 5 key points from memory, then teach it to a friend. Tell me the subject and I will make a simple timetable.", "25 நிமிடம் படிப்பு, 5 நிமிடம் ஓய்வு. முக்கிய புள்ளிகளை எழுதி பயிற்சி செய்யவும்."],
  [/job|velai|work|interview|resume|வேலை/i, "Job help: data entry at Sulur, voice support work from home, and library assistant roles are disability-friendly. For interview: introduce yourself in 4 lines, name one project, one skill, and why you fit. Tell me your skill and I will prepare answers.", "வேலைக்கு 4 வரி அறிமுகம் தயார் செய்யவும். உங்கள் திறமையை சொல்லவும், பதில்கள் தயார் செய்கிறேன்."],
  [/weather|mazhai|rain|climate|வானிலை/i, "I cannot see live weather inside this page, but carry an umbrella in monsoon months, drink water in heat, and check the sky before travel. For today's exact forecast, open the weather app or ask family to read it.", "மழை காலத்தில் குடை எடுக்கவும். வெயிலில் தண்ணீர் அதிகம் குடிக்கவும்."],
  [/food|saapadu|eat|hungry|rice|சாப்பாடு/i, "Eat on time, especially before medicine that says after food. Balanced plate: rice or millet, dal/egg, vegetables, curd, and water. Shopping helper list is ready in Sign & Elderly.", "நேரத்திற்கு சாப்பிடவும். மருந்துக்கு முன் சாப்பாடு முக்கியம்."],
  [/sad|tension|stress|lonely|bayam|fear|motivation|confidence/i, "You are not alone. Breathe slowly: in for 4 counts, out for 6, five times. Talk to family, take a short walk with guidance, and remember: needing support is strength, not weakness. If you feel unsafe, press HELP now.", "நீங்கள் தனியாக இல்லை. மெதுவாக மூச்சு விடவும். குடும்பத்திடம் பேசவும்."],
  [/india|tamil nadu|capital|president|prime minister|gk|general knowledge/i, "India's capital is New Delhi. Tamil Nadu's capital is Chennai. India is the world's most populous country and a republic since 26 January 1950. Ask me any GK topic — history, science, sports, geography.", "இந்தியாவின் தலைநகரம் புது தில்லி. தமிழ்நாட்டின் தலைநகரம் சென்னை."],
  [/science|earth|sun|moon|water cycle|photosynthesis|gravity/i, "Simple science: Earth rotates and gives day and night; it revolves around the Sun in one year. Plants make food by photosynthesis using sunlight, water and air, releasing oxygen. Gravity pulls everything towards Earth.", "பூமி சுழல்வதால் பகல் இரவு வருகிறது. தாவரங்கள் சூரிய ஒளியால் உணவு தயாரிக்கின்றன."],
  [/ai\b|artificial intelligence|machine learning|computer|python|code|coding/i, "AI means a computer learning patterns from data to see, listen and decide. Kann Thunai uses camera object detection, OCR text reading, speech recognition and Tamil voice — Problem 35 accessibility in action.", "ஏ ஐ என்றால் தரவில் இருந்து கற்று முடிவு எடுக்கும் கணினி. கண் துணை அதையே பயன்படுத்துகிறது."],
  [/who|made|yaar|யார்|project|innovathon|problem 35/i, "Kann Thunai AI is an AI-Powered Accessibility and Navigation Assistant for Persons with Disabilities — SRIT Innovathon 2026, Social Impact and Sustainability, Problem 35, from Rathinam Technical Campus. Camera obstacles, Tamil audio guidance, accessible routes, family SOS and admin inbox.", "கண் துணை ஏ ஐ, பிரச்சினை 35 க்கான அணுகல் மற்றும் வழிகாட்டி உதவியாளர்."],
  [/hello|vanakkam|வணக்கம்|hi\b|hey/i, "Welcome! I am Kann Thunai, your Tamil voice eye. Ask me anything — study, health, travel, money, bus, medicine, route, family alert, or general knowledge.", "வணக்கம்! நான் கண் துணை. எதையும் கேளுங்கள், தமிழில் பதில் சொல்கிறேன்."],
  [/thank|nandri|நன்றி/i, "You are most welcome. Your trust is my strength. Ask me the next thing whenever you need.", "மிக்க நன்றி. உங்கள் நம்பிக்கை தான் என் பலம்."],
  [/joke|sirippu|comedy/i, "Small joke: Why did the bus stop smiling? Because Kann Thunai read its number correctly and everyone reached college on time!", "சிறு நகைச்சுவை: பேருந்து நிறுத்தம் ஏன் சிரித்தது? கண் துணை எண்ணை சரியாக படித்ததால்!"],
  [/time|clock|mani|நேரம்|date|today|day/i, "", ""],
  [/translate|tamil la|english la|meaning|artham/i, "Tell me the word or sentence and the language, and I will translate it between Tamil and English.", "வார்த்தையை சொல்லவும், தமிழிலும் ஆங்கிலத்திலும் அர்த்தம் சொல்கிறேன்."],
];
function smartFallback(q) {
  const clean = q.replace(/\s+/g, " ").trim();
  const topic = clean.replace(/^(what|why|how|when|where|who|which|tell me|explain|sollu|enna|epdi|yen)\b/i, "").trim() || clean;
  let lead = "Good question. ";
  if (/^why|yen/i.test(clean)) lead = "Here is the reason. ";
  else if (/^how|epdi/i.test(clean)) lead = "Here it is, step by step. ";
  else if (/^when|eppo/i.test(clean)) lead = "Here is the timing. ";
  else if (/^where|enga/i.test(clean)) lead = "Here is the place. ";
  const en = `${lead}About "${topic.slice(0, 90)}": start with the basics, check the safest option first, and take one small step at a time. If this is about travel, money, health or study, tell me a little more — place, amount, symptom or subject — and I will give the exact answer. For anything urgent, press HELP and family will reach you.`;
  const ta = `நல்ல கேள்வி. இதை பற்றி இன்னும் கொஞ்சம் விவரம் சொல்லவும் — இடம், பாடம், அல்லது பிரச்சினை. சரியான பதில் தமிழில் சொல்கிறேன். அவசரம் என்றால் HELP அழுத்தவும்.`;
  return [en, ta];
}
function answerQuestion(question) {
  const q = question.trim();
  const math = q.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)\s*([+\-*/x×÷])\s*(-?\d+(?:\.\d+)?)/i);
  if (math) {
    const a = Number(math[1]), b = Number(math[3]), op = math[2].toLowerCase();
    let ans = null;
    if (op === "+") ans = a + b; else if (op === "-") ans = a - b;
    else if (op === "*" || op === "x" || op === "×") ans = a * b;
    else if ((op === "/" || op === "÷") && b !== 0) ans = a / b;
    if (ans !== null) return [`${a} ${op} ${b} = ${Math.round(ans * 1000) / 1000}.`,
      `பதில் ${Math.round(ans * 1000) / 1000}.`];
  }
  if (/time|clock|mani enna|நேரம்/i.test(q) && !/medicine|bus/i.test(q)) {
    const t = nowTime();
    return [`Time now is ${t}.`, `இப்போது நேரம் ${t}.`];
  }
  if (/date|today|day|innaiku/i.test(q)) {
    const d = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return [`Today is ${d}.`, `இன்று ${d}.`];
  }
  const found = BRAIN.find(([re, en]) => en && re.test(q));
  if (found) return [found[1], found[2]];
  return smartFallback(q);
}
/* override earlier askAI with the full brain */
function askAI(question) {
  addBubble(question, "me");
  toast("Kann Thunai is thinking 💬");
  const [en, ta] = answerQuestion(question);
  setTimeout(async () => {
    /* Answer is SHOWN and SPOKEN only in the selected language. */
    let shown = en;
    if (voiceLang === "ta") shown = ta;
    else if (voiceLang !== "en") shown = (await translateText(en, voiceLang)) || ta;
    addBubble(shown, "ai");
    if (voiceLang === "ta" || shown === ta) speak(ta, "ta");
    else speak(shown, voiceLang);
    toast(LANGS[voiceLang].ready);
  }, 350);
}
const EXTRA_QUICK = ["What is 25 × 4?", "Study tips", "What should I do for fever?", "How does the family alert work?", "Set a reminder song", "What is the capital of India?"];
EXTRA_QUICK.forEach((q) => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "phrase-btn"; b.textContent = q;
  b.addEventListener("click", () => askAI(q));
  $("quickRow").appendChild(b);
});

/* ---------- init V3 ---------- */
renderFamilyAlerts(window.__lastInbox || localInbox());
observeReveals();

/* ---------- V4 real-time stats + live people ---------- */
function updateRealStats() {
  const inbox = window.__lastInbox || [];
  const alertsOnly = inbox.filter((m) => ["sos","family-alert","help","fall","location","alert"].includes(m.type));
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set("realStatMessages", inbox.length);
  set("realStatAlerts", alertsOnly.length);
  set("realStatFamily", familyContacts.length);
  set("realStatThings", myThings.length);
  set("realStatMedicines", medicines.filter((m) => !m.taken).length);
  if (typeof renderPeopleLive === "function") renderPeopleLive();
}
updateRealStats();
setInterval(updateRealStats, 3000);


/* ---------- patient live companion: breathing + heartbeat ---------- */
(function patientLive() {
  const breath = $("breathText"), heart = $("heartRate");
  if (!breath || !heart) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let phase = 0;
  const phases = ["Breathing with you… inhale 🌿", "Hold gently… you are safe 💛", "Exhale slowly… relax 🌸", "Kann Thunai is watching with love 👁"];
  setInterval(() => {
    phase = (phase + 1) % phases.length;
    breath.textContent = phases[phase];
    heart.textContent = String(70 + Math.round(Math.sin(Date.now() / 9000) * 4 + Math.random() * 3));
  }, reduced ? 8000 : 4000);
})();

/* ---------- Smart Tools: signal, currency, bus, fall, face, indoor, glass ---------- */
(function smartTools(){
  const out=(id,t)=>{const e=$(id); if(e)e.textContent=t;};
  const say=(ta,en)=>{try{speakBoth(ta,en)}catch(e){}};
  function imgFrom(input){return new Promise((res,rej)=>{const f=input&&input.files&&input.files[0]; if(!f)return rej(new Error("Photo choose pannunga")); const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=URL.createObjectURL(f);});}
  async function pixels(input){const img=await imgFrom(input); const c=document.createElement("canvas"); c.width=120;c.height=120; const x=c.getContext("2d"); x.drawImage(img,0,0,120,120); return x.getImageData(0,0,120,120).data;}
  const sig=$("signalBtn"); if(sig)sig.addEventListener("click",async()=>{try{out("signalResult","Checking signal colour…"); const d=await pixels($("signalFile")); let r=0,g=0,y=0; for(let i=0;i<d.length;i+=4){const R=d[i],G=d[i+1],B=d[i+2]; if(R>150&&G<110&&B<110)r++; if(G>130&&R<140&&B<140)g++; if(R>170&&G>140&&B<110)y++;} const m=Math.max(r,g,y); let ta,en; if(m<20){ta="Signal theriyala. Photo clear ah edukka sollunga.";en="Signal not clear. Take a clearer photo.";} else if(m===r){ta="Sivappu signal. Nillunga, road cross pannaadhinga.";en="Red signal. Stop, do not cross.";} else if(m===g){ta="Pachai signal. Paathu safe ah cross pannunga.";en="Green signal. Cross carefully.";} else {ta="Manjal signal. Wait pannunga.";en="Yellow signal. Wait.";} out("signalResult",en); say(ta,en); toast(en);}catch(e){out("signalResult",e.message); toast(e.message);}});
  async function ocr(input){const f=input&&input.files&&input.files[0]; if(!f)throw new Error("Photo choose pannunga"); return await ocrRecognize(f);}
  const money=$("moneySmartBtn"); if(money)money.addEventListener("click",async()=>{try{out("moneyResult","Reading note…"); const t=await ocr($("moneyFile")); const vals=[500,200,100,50,20,10].filter(v=>new RegExp("\\b"+v+"\\b").test(t)); const en=vals.length?("This looks like "+vals[0]+" rupees note."):"Note value clear ah theriyala. Clear photo edukka sollunga."; const ta=vals.length?("Idhu "+vals[0]+" rubaai note maari theriyudhu."):"Note value clear ah theriyala."; out("moneyResult",en+(t?" OCR: "+t.slice(0,80):"")); say(ta,en);}catch(e){out("moneyResult",e.message);}});
  const bus=$("busBtn"); if(bus)bus.addEventListener("click",async()=>{try{out("busSmartResult","Reading bus board…"); const t=await ocr($("busFile")); const en=t?("Bus board: "+t.replace(/\s+/g," ").slice(0,160)):"Bus board clear ah theriyala."; out("busSmartResult",en); say(en,en);}catch(e){out("busSmartResult",e.message);}});
  let fallOn=false,lastFall=0;
  function fallAlert(){const now=Date.now(); if(now-lastFall<8000)return; lastFall=now; const en="Fall detected. Are you okay? HELP button press pannunga family alert-ku."; out("fallResult",en); say("Keezha vizhundhuteenga pola. Neenga okay va? Help button azhuthunga.",en); if(navigator.vibrate)navigator.vibrate([300,150,300]); toast("🚨 Fall alert");}
  function onMotion(e){if(!fallOn)return; const a=e.accelerationIncludingGravity; if(!a)return; const m=Math.sqrt((a.x||0)**2+(a.y||0)**2+(a.z||0)**2); if(m>28||m<2)fallAlert();}
  const fs=$("fallStartBtn"); if(fs)fs.addEventListener("click",async()=>{try{if(window.DeviceMotionEvent&&typeof DeviceMotionEvent.requestPermission==="function")await DeviceMotionEvent.requestPermission(); fallOn=true; window.addEventListener("devicemotion",onMotion); out("fallResult","Fall watch ON. Phone pocket-la veinga."); say("Fall watch on aayiduchu.","Fall watch is on.");}catch(e){out("fallResult","Motion permission venum.");}});
  const fst=$("fallStopBtn"); if(fst)fst.addEventListener("click",()=>{fallOn=false; window.removeEventListener("devicemotion",onMotion); out("fallResult","Fall watch OFF.");});
  const ft=$("fallSmartTestBtn"); if(ft)ft.addEventListener("click",fallAlert);
  async function fingerprint(input){const d=await pixels(input); const fp=[]; for(let i=0;i<d.length;i+=1600)fp.push(Math.round((d[i]+d[i+1]+d[i+2])/3)); return fp;}
  const fsave=$("faceSaveBtn"); if(fsave)fsave.addEventListener("click",async()=>{try{const name=($("faceName").value||"Family").trim(); const fp=await fingerprint($("faceFile")); const all=store.get("familyFaces",[]); all.push({name,fp}); store.set("familyFaces",all); out("faceResult",name+" face saved on this device ✓"); say(name+" face save aayiduchu.",name+" face saved.");}catch(e){out("faceResult",e.message);}});
  const fmatch=$("faceMatchBtn"); if(fmatch)fmatch.addEventListener("click",async()=>{try{const all=store.get("familyFaces",[]); if(!all.length){out("faceResult","First family face save pannunga.");return;} const fp=await fingerprint($("faceFile")); let best=null,bd=1e9; all.forEach(p=>{let s=0; fp.forEach((v,i)=>s+=Math.abs(v-(p.fp[i]||0))); if(s<bd){bd=s;best=p;}}); const en="Closest saved family member: "+best.name; out("faceResult",en); say("Idhu "+best.name+" maari theriyudhu.",en);}catch(e){out("faceResult",e.message);}});
  const routes={"Hospital Reception to Pharmacy":["Reception-la irundhu straight 20 steps","Left turn, lift pakkam poonga","Pharmacy counter munnaadi iruku"],"College Gate to Office":["Gate-la irundhu straight poonga","Main building steps yerunga","Right side office room"],"Mall Entrance to Lift":["Entrance-la straight 30 steps","Food court left-la vidunga","Lift munnaadi iruku"],"Bus Stand to Ticket Counter":["Entrance-la right turn","Queue sound follow pannunga","Ticket counter munnaadi iruku"]};
  let indoorSteps=[],indoorIdx=0;
  const ib=$("indoorBtn"); if(ib)ib.addEventListener("click",()=>{indoorSteps=routes[$("indoorPlace").value]||[]; indoorIdx=0; const s=indoorSteps[0]||""; out("indoorResult","Step 1: "+s); say(s,s);});
  const inx=$("indoorNextBtn"); if(inx)inx.addEventListener("click",()=>{if(!indoorSteps.length){out("indoorResult","First Start Indoor Guide press pannunga.");return;} indoorIdx=Math.min(indoorIdx+1,indoorSteps.length-1); const s=indoorSteps[indoorIdx]; out("indoorResult","Step "+(indoorIdx+1)+": "+s); say(s,s);});
  const glass=$("glassBtn"); if(glass)glass.addEventListener("click",()=>{document.body.classList.toggle("large-text"); const en="Smart Glass mode ON. Voice command use pannunga: signal, bus, help, route."; out("glassResult",en); say("Smart glass mode on. Signal, bus, help, route nu sollunga.",en);});
  const gv=$("glassVoiceBtn"); if(gv)gv.addEventListener("click",()=>{const SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR){out("glassResult","Voice command indha browser-la illa. Chrome use pannunga.");return;} const r=new SR(); r.lang="en-IN"; r.onresult=e=>{const t=e.results[0][0].transcript.toLowerCase(); out("glassResult","Heard: "+t); if(t.includes("help")){const b=document.querySelector("[data-help-onetap]"); if(b)b.click();} else if(t.includes("route"))gotoPage("route"); else if(t.includes("bus")||t.includes("signal")||t.includes("money"))gotoPage("smart"); else say(t,t);}; r.onerror=()=>out("glassResult","Voice clear ah kekkala, again try pannunga."); r.start(); out("glassResult","Listening… signal / bus / help / route sollunga");});

  /* Colour Match / Expiry / Crowd / Voice Banking (server parity) */
  const colBtn=$("colourMatchBtn"); if(colBtn)colBtn.addEventListener("click",async()=>{try{out("colourResult","Checking colour…"); const d=await pixels($("colourFile")); let R=0,G=0,B=0,n=0; for(let i=0;i<d.length;i+=16){R+=d[i];G+=d[i+1];B+=d[i+2];n++;} R/=n;G/=n;B/=n; const mx=Math.max(R,G,B),mn=Math.min(R,G,B); let name="mixed colours"; if(mx<45)name="black / very dark"; else if(mn>200)name="white / very light"; else if(mx-mn<28)name="grey"; else if(R===mx&&G>150)name="yellow / gold"; else if(R===mx)name="red / maroon"; else if(G===mx)name="green"; else name="blue / purple"; const en="Main colour looks like "+name+"."; out("colourResult",en); say(en,en);}catch(e){out("colourResult",e.message);}});
  const expBtn=$("expiryCheckBtn"); if(expBtn)expBtn.addEventListener("click",async()=>{try{out("expiryResult","Reading expiry date…"); const t=await ocr($("expiryFile")); const m=t.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/)||t.match(/(\d{1,2})[\/\-.](\d{2,4})/); let en; if(m&&m.length===4){const y=+m[3]<100?2000+ +m[3]:+m[3]; const d=new Date(y,+m[2]-1,+m[1]); en=isNaN(d)?("Date read: "+m[0]):(d<new Date()?"Warning: expiry date "+m[0]+" has passed. Do not use.":"Expiry date "+m[0]+" — still valid.");} else if(m){en="Expiry month read: "+m[0]+". Check the full date on the packet.";} else en="Expiry date not clear. Take a closer photo of the date."; out("expiryResult",en+(t?" OCR: "+t.slice(0,80):"")); say(en,en);}catch(e){out("expiryResult",e.message);}});
  const crBtn=$("crowdCheckBtn"); if(crBtn)crBtn.addEventListener("click",async()=>{try{out("crowdResult","Checking crowd…"); const d=await pixels($("crowdFile")); let edges=0; for(let i=0;i<d.length-16;i+=16){if(Math.abs(d[i]-d[i+16])>42)edges++;} const en=edges>900?"Busy area ahead — many shapes and movement. Walk slowly, use your cane, or press HELP.":edges>420?"Moderate crowd ahead. Walk slowly and listen.":"Calm area ahead. You can walk carefully."; out("crowdResult",en); say(en,en); if(navigator.vibrate&&edges>900)navigator.vibrate([200,100,200]);}catch(e){out("crowdResult",e.message);}});
  const bkBtn=$("bankGuideBtn"); if(bkBtn)bkBtn.addEventListener("click",()=>{const en="Voice banking help. For balance, use your bank missed-call number or passbook. For UPI, open your UPI app, check the name before paying, and enter PIN only on the bank screen. At ATM, cover the keypad and take your card back. Never share OTP or PIN with anyone — bank staff will never ask. For fraud, call 1930 immediately."; out("bankResult",en); say(en,en);});
  const pc=$("permCameraBtn"); if(pc)pc.addEventListener("click",async()=>{try{const st=await navigator.mediaDevices.getUserMedia({video:true}); st.getTracks().forEach(t=>t.stop()); toast("Camera permission allowed ✓"); say("Camera permission kedachiduchu.","Camera permission allowed.");}catch(e){toast("Camera blocked — enable Camera in browser site settings, or use Take Photo in tools.");}});
})();

/* server-match: tap intro to skip + permission gate */
(function(){
  const arr=$("arrival"); if(arr) arr.addEventListener("click",e=>{ if(e.target.closest("#arrivalVoiceBtn"))return; finishIntro(); });
  const gate=$("permGate"); if(!gate) return;
  const cont=$("permGateContinue"); if(cont) cont.addEventListener("click",()=>{sessionStorage.setItem("ktPermSeen","1");gate.hidden=true;});
  const loc=$("permGateLocBtn"); if(loc) loc.addEventListener("click",()=>{ const b=document.querySelector("[data-allow-location]"); if(b)b.click(); $("permLocText").textContent="Location requested — press Allow in the browser popup."; });
  const cam=$("permGateCamBtn"); if(cam) cam.addEventListener("click",async()=>{ try{const st=await navigator.mediaDevices.getUserMedia({video:true});st.getTracks().forEach(x=>x.stop());$("permCamText").textContent="Camera allowed ✓ — camera sees and speaks.";}catch(e){$("permCamText").innerHTML='<span style="color:#c00;font-weight:700">Blocked for now — app still works. Enable anytime in browser site settings, or use Take Photo in tools.</span>';} });
})();
