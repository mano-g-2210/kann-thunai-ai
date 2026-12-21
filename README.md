# Kann Thunai AI — கண் துணை

**“கண் இல்லாதவருக்கும் உலகம் ஒளிரட்டும்; ஒரு குரல் துணையாக என்றும் நிற்கட்டும்.”**

AI-Powered Accessibility and Navigation Assistant for Persons with Disabilities —
SRIT Innovathon 2026 · Social Impact & Sustainability · Problem 35.
Rathinam Technical Campus.
Created by **TEAM SCORPIO**.

Real-time project flow: 5-second Tamil + English quote opening intro →
patient home directly → separate tool stages. Admin login is separate
(Admin button only) → separate Admin Dashboard. Admin credentials are
never shown in the project or this README. There is no dummy labelling and no
fake dashboard data: counts, inbox, family alerts and login records are live
records from real use.

## Run locally (VS Code)

1. Extract the zip.
2. Open the inner **`kann-thunai-ai`** folder in VS Code.
3. Open `index.html` → click **Go Live**. No terminal, no `npm`.
4. Hard-refresh `Ctrl + Shift + R` if an old design shows.
5. Camera / microphone / GPS need localhost (Go Live) + browser permission.
   Press **Allow Location** and accept the browser popup for live GPS.

Local mode is fully usable: login is verified against a stored hash, and
messages / SOS / family alerts / login records are kept in this browser's
storage. The dashboard labels this honestly as local mode.

## Run live with the real backend (Netlify)

Netlify Functions + Netlify Blobs database:

| Endpoint | What it does |
|---|---|
| `POST /api/login` | Server-side admin check; **every login attempt is stored** |
| `GET /api/login-records` | Admin-only login history (session token required) |
| `POST /api/message` | Stores message / help / feedback / family-alert / location / check-in / medicine / fall |
| `POST /api/sos` | Stores SOS emergency alerts with live location |
| `GET /api/messages` | Admin-only Message Inbox — all messages reach the admin |
| `GET /api/health` | Backend status |

Deploy the folder to Netlify (publish `.`, functions `netlify/functions` —
already set in `netlify.toml`; `@netlify/blobs` is in `package.json`).
Once live, logins, messages, HELP/SOS family alerts and location shares are
stored in the database and appear in the separate Admin Dashboard **Message
Inbox**, **Family Alerts** and **Login Records** panels in real time
(auto-refresh + Refresh buttons). Only the logged-in admin can read them.

Optional hardening — Netlify environment variables:
`ADMIN_USER_ID`, `ADMIN_PASSWORD_HASH` (SHA-256 hex of the password),
`SESSION_SECRET`. The password itself is never stored in code, only its hash.
IP addresses are stored hashed, never raw.

## Separate stages — every tool its own interface

- **Admin Dashboard (separate)** — live counts, multi-colour bento stats and
  charts from real records, Message Inbox, Family Alerts, Login Records,
  alert log, family list, settings, Tamil voice test, live clock, backend
  status, one-tap HELP and live location panel.
- **Obstacle Eye** — live camera with on-device object detection (TensorFlow
  COCO-SSD): obstacle labels, direction (left / ahead / right) and estimated
  distance, spoken in Tamil girl voice with vibration for near obstacles.
  Scene description, bus route information, remembered family list, location.
- **Text Reader** — its own camera capture + real OCR (Tesseract.js, Tamil +
  English) for boards, medicine labels and exam papers; read-aloud, summary,
  copy, send text to admin, location attach.
- **Object Finder** — its own camera search by name with live detection
  guidance; everyday tools analyse the real photo/camera: colour and dress,
  light level, money-note colour family, live crowd count of detected people,
  expiry via OCR, find-my-item.
- **Find My Things** — its own camera, remembered things with real places
  added by the user, tap-to-locate voice, voice add, location.
- **Route** — From/To planner with **Allow Location** live GPS
  (watchPosition, area name, Maps link), OpenStreetMap/OSRM walking route
  when reachable, Tamil step guidance — *neraa ponga* (go straight),
  *idadhu pakkam thirumbunga* (turn left), *valadhu pakkam thirumbunga*
  (turn right) — Next/Back step voice, distance and walking time,
  wheelchair-accessible mode, accessible facilities (ramps, lifts, toilets,
  Braille). If GPS permission is off, clear enable steps are spoken/shown and
  typed From/To routing still works — never a dead end.
- **Family & SOS** — family members add/edit/remove with name, relation and
  WhatsApp phone, primary member selection; big **HELP one-tap** button and
  floating HELP: touch → location permission → live location shared to family
  via WhatsApp/SMS share intent with Google Maps link → alert saved to backend
  database + admin inbox → bottom toast “Location shared to family”.
  SOS one touch: WhatsApp opens directly to the primary family number with live location (no second button, no side toast), tap-to-call everywhere (family, emergency contacts, Call 108, Call 112) as real `tel:+91<number>` links showing the number — numbers are normalised (spaces, +91, leading 0) and a missing number prompts to add it first instead of a dead link,
  fall alert + phone motion watch, daily check-in.
- **Sign & Elderly** — voice → giant text for deaf users, text → sign-letter
  cards + quick phrases, medicine reminders with **favourite song**: upload
  your own audio or pick Veena Dawn / Temple Bell / Happy Morning / Calm Rain,
  preview, test reminder, song + Tamil voice at reminder time, snooze 5 min,
  Taken confirmation. Life helpers use real saved data.
- **Ask AI** — any question, any way: Tamil, English and Tanglish by voice or
  typing. Study, health guidance, travel, money, daily life, general
  knowledge, science, maths (live calculation), time/date, translation and
  project questions, with a useful structured answer and follow-up for
  everything else, spoken in Tamil girl voice. The zip Ask AI runs on-device;
  the server version uses AI inference.
- **Send Message** — any user message with optional live GPS is stored in the
  database and appears in the admin Message Inbox.

Every action shows a bottom toast confirmation (location shared, message
sent, reminder saved, camera on, route ready, and so on).

Interface: premium ivory silk stage with flowing emerald + gold silk waves,
temple-arch gold pattern, warm cream cards, emerald/gold navigation and
admin dashboard, fine gold dust glitter, giant Baloo Thambi 2 / Fraunces
typography with Tamil display type. Project logo: `images/logo.jpg`
(intro, home, navigation, favicon).

Accessibility: Tamil/English voice toggle (Tamil female voice preferred),
large-text and high-contrast toggles, keyboard shortcuts, ARIA labels,
reduced-motion respect.

## Honest real vs production needs

Real in the browser: camera preview and COCO-SSD object detection with
direction/distance estimation, OCR, speech synthesis and recognition (exact
Tamil girl voice depends on voices installed on the device), live GPS with
watchPosition and area lookup, OpenStreetMap routing, photo colour/light
analysis, live crowd counting, motion sensing, vibration, reminder song
playback, localStorage persistence.

Real on the live site: backend database storage of logins, messages, SOS,
HELP family alerts, location shares, fall, check-in and medicine events, with
admin-only inbox, family alerts and login records.

Family delivery: HELP/SOS opens a WhatsApp/SMS share intent to the saved
family number with the live Maps location and stores the alert for admin.
Automatic SMS/WhatsApp sending without the user pressing Send needs a paid
provider (Twilio/WhatsApp Business API) connected in production.

Production upgrades: trained currency/face/bus-board vision models for exact
recognition, live transit and hospital data feeds, and SMS/push delivery to
family phones. Route steps come from live OpenStreetMap roads when reachable,
with guided accessible steps as fallback so guidance never stops.


## Offline / local mode

Running locally (VS Code Go Live) there is no backend server, so the app never calls `/api/*` there — it runs in local mode, records save in this browser, and the app never shows a raw network error. Route, place search, camera model and OCR each have a timeout and a working on-device fallback (guided Tamil route steps, voice guidance, read-aloud) with a friendly bottom message.

## Update — 21 tools, 6 categories, 10 languages

- **21 tools in 6 categories:** Vision (Obstacle Eye, Object Finder, Family
  Face, Colour Match, Crowd Alert) · Reading (Text Reader, Traffic Signal,
  Currency Identify, Bus Reader, Expiry Checker) · Navigation (Voice Route,
  Indoor Navigation, Find My Things, Smart Glass Mode) · Safety (One-Tap
  SOS, Fall Detection) · Daily Help (Ask AI, Medicine Song Reminder, Sign &
  Elderly, Voice Banking Help) · Admin (Admin Dashboard).
- **10 languages:** Tamil, English, Hindi, Telugu, Kannada, Malayalam,
  Bengali, Marathi, French, German — pick from the header Voice menu.
  Automatic voice: device voice when present, otherwise online speech audio
  in the selected language (needs internet); no voice-pack install warning.
  Answers are translated for the selected language when online.
- **SOS / HELP:** alert is saved for admin first, SMS opens first (works
  without internet), and the WhatsApp button stays ready with the same live
  location. Press Send in SMS/WhatsApp — automatic sending needs a paid
  SMS/WhatsApp Business provider.
- **Smooth:** static cream sun-ray + gold-wave background, heavy
  always-running animation/blur removed. Logo reads **KANN THUNAI**.
- Camera/location permission: Allow Location + Allow Camera on Home; if
  camera is blocked, enable it in browser site settings or use Take Photo.
