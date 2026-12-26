import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Store, str } from "./lib/store.js";
import * as Pricing from "./lib/pricing.js";
import * as Ai from "./lib/ai.js";
import { buildBookingPdf } from "./lib/pdf.js";
import { isSmtpConfigured, sendOtpEmail } from "./lib/mailer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const PUBLIC = path.join(__dirname, "public");
const DATA = path.join(__dirname, "data");
const UPLOADS = path.join(DATA, "uploads");
const FIREBASE_CONFIG_PATH = path.join(__dirname, "firebase-applet-config.json");

const ALLOWED_DISTRICTS = new Set(["Mumbai", "Thane", "Palghar"]);
const ADMIN_GOOGLE_EMAIL = "rajdubey8591@gmail.com";
const SESSION_COOKIE = "ee_session";
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

fs.mkdirSync(UPLOADS, { recursive: true });

const events = new Store(path.join(DATA, "events.json"));
const services = new Store(path.join(DATA, "services.json"));
const gallery = new Store(path.join(DATA, "gallery.json"));
const users = new Store(path.join(DATA, "users.json"));
const bookings = new Store(path.join(DATA, "bookings.json"));
const messages = new Store(path.join(DATA, "messages.json"));
const venues = new Store(path.join(DATA, "venues.json"));
const queries = new Store(path.join(DATA, "queries.json"));
const otps = new Store(path.join(DATA, "otps.json"));
const settingsStore = new Store(path.join(DATA, "settings.json"));
const tokensStore = new Store(path.join(DATA, "tokens.json"));

const TOKENS = new Map();
for (const t of tokensStore.all()) {
  const tk = str(t.token);
  if (tk) TOKENS.set(tk, str(t.userId));
}

/* ============================== PASSWORD HASHING ============================== */

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(plain, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(plain, stored) {
  const s = str(stored);
  if (!s.startsWith("scrypt:")) return false;
  const parts = s.split(":");
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashOtp(otp, salt) {
  return crypto.createHash("sha256").update(`${salt}:${otp}`).digest("hex");
}

function migratePasswordsAndEnsureAdmin() {
  let migrated = 0;
  for (const u of users.all()) {
    const pw = str(u.password);
    if (pw && !pw.startsWith("scrypt:")) {
      u.password = hashPassword(pw);
      users.replace(u);
      migrated++;
    }
  }
  if (migrated > 0) console.log(`  Migrated ${migrated} account password(s) to scrypt hashes.`);

  const envAdminPass = (process.env.ADMIN_PASSWORD || "").trim();
  const existingAdmin = users.first("role", "admin");
  if (!existingAdmin && envAdminPass) {
    users.add({
      id: uid(),
      name: "Event Organiser",
      email: "admin@eventease.in",
      phone: "9876543210",
      password: hashPassword(envAdminPass),
      role: "admin",
      verified: true,
      createdAt: now()
    });
    console.log("  Seeded organiser admin account from ADMIN_PASSWORD env.");
  } else if (existingAdmin && envAdminPass) {
    existingAdmin.password = hashPassword(envAdminPass);
    users.replace(existingAdmin);
  }
}

function ensurePaymentSettings() {
  if (!settingsStore.findById("payment")) {
    settingsStore.add({
      id: "payment",
      qrImageUrl: "",
      upiId: "eventease@upi",
      payeeName: "EventEase Pro Organiser",
      note: "Pay only after your booking is confirmed by the organiser. Scan the QR code, complete payment, then attach the payment screenshot and reference ID.",
      updatedAt: now()
    });
  }
}

function migrateExistingBookings() {
  let changed = 0;
  for (const b of bookings.all()) {
    if (!b.paymentStatus) {
      b.paymentStatus =
        b.status === "Confirmed" || b.status === "Completed"
          ? (b.payment && Number(b.payment.advance) > 0 ? "Paid" : "Awaiting Confirmation")
          : "Awaiting Confirmation";
      bookings.replace(b);
      changed++;
    }
  }
  if (changed > 0) console.log(`  Updated ${changed} existing booking(s) with paymentStatus.`);
}

migratePasswordsAndEnsureAdmin();
ensurePaymentSettings();
migrateExistingBookings();
Ai.initAi();

/* ============================== APP SETUP ============================== */

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "10mb" }));

// CSRF protection for cookie-authenticated mutations
app.use("/api", (req, res, next) => {
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  const authHeader = req.headers.authorization || "";
  const cookieToken = getCookie(req, SESSION_COOKIE);
  if (isMutation && cookieToken && !authHeader.startsWith("Bearer ")) {
    const xrw = req.headers["x-requested-with"];
    const origin = req.headers.origin;
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    let originOk = false;
    if (origin && host) {
      try {
        originOk = new URL(origin).host === host;
      } catch {
        originOk = false;
      }
    }
    if (xrw !== "EventEase" && !originOk) {
      return res.status(403).json(err("Request blocked by CSRF check"));
    }
  }
  next();
});

/* ============================== HELPERS ============================== */

function uid() {
  return crypto.randomUUID().slice(0, 8);
}

function now() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dbl(o, fallback = 0) {
  if (typeof o === "number" && Number.isFinite(o)) return o;
  const n = Number(o);
  return o !== "" && o != null && Number.isFinite(n) ? n : fallback;
}

function hoursBetween(start, end) {
  try {
    const [sh, sm] = str(start).split(":").map((x) => parseInt(x, 10));
    const [eh, em] = str(end).split(":").map((x) => parseInt(x, 10));
    if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
    let mins = eh * 60 + em - (sh * 60 + sm);
    if (mins <= 0) mins += 24 * 60;
    return Math.max(1, Math.round(mins / 60));
  } catch {
    return 0;
  }
}

function err(message) {
  return { ok: false, error: message };
}

function isObj(v) {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone || "",
    role: u.role || "citizen",
    verified: Boolean(u.verified)
  };
}

function getCookie(req, name) {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function setSessionCookie(res, token) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${7 * 24 * 3600}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function rememberToken(token, userId) {
  TOKENS.set(token, userId);
  tokensStore.add({ id: token, token, userId, at: now() });
}

function createSession(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  rememberToken(token, str(user.id));
  setSessionCookie(res, token);
  return { user: publicUser(user) };
}

function getAuthenticatedUser(req) {
  const auth = req.headers.authorization;
  let token = null;
  if (auth && auth.startsWith("Bearer ")) token = auth.slice(7).trim();
  if (!token) token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const userId = TOKENS.get(token);
  if (!userId) return null;
  return users.findById(userId) || null;
}

function requireUser(req, res) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json(err("Please log in to continue"));
    return null;
  }
  return user;
}

function addMessage(bookingId, from, sender, text) {
  const msg = {
    id: uid(),
    bookingId,
    from,
    sender,
    text,
    at: now()
  };
  messages.add(msg);
  return msg;
}

function asMenuList(o) {
  if (!Array.isArray(o)) return [];
  return o.filter((e) => e && typeof e === "object" && !Array.isArray(e));
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function saveImageDataUrl(dataUrl, rawName = "image") {
  const s = str(dataUrl);
  const comma = s.indexOf(",");
  const semi = s.indexOf(";");
  if (!s.startsWith("data:") || comma < 0 || semi < 0) {
    throw Object.assign(new Error("Invalid image data"), { status: 400 });
  }
  const meta = s.slice(5, semi).toLowerCase();
  const allowed = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif"
  };
  const ext = allowed[meta];
  if (!ext) {
    throw Object.assign(new Error("Only PNG, JPEG, WEBP, or GIF images are allowed"), { status: 400 });
  }
  const bytes = Buffer.from(s.slice(comma + 1), "base64");
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error("Image must be between 1 byte and 5 MB"), { status: 413 });
  }

  // Basic magic byte verification
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isGif = bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  const isWebp = bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isPng && !isJpg && !isGif && !isWebp) {
    throw Object.assign(new Error("Uploaded file is not a valid image"), { status: 400 });
  }

  const safe = (str(rawName) || "image").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
  let file = `${uid()}_${safe}`;
  if (!file.toLowerCase().endsWith(`.${ext}`)) file += `.${ext}`;
  const base = path.resolve(UPLOADS);
  const dest = path.resolve(base, file);
  if (!dest.startsWith(base + path.sep)) {
    throw Object.assign(new Error("Invalid filename"), { status: 400 });
  }
  fs.writeFileSync(dest, bytes);
  return `/uploads/${file}`;
}

function purgeExpiredOtps() {
  const nowMs = Date.now();
  for (const rec of otps.all()) {
    if (!rec.expiresAt || rec.expiresAt < nowMs) otps.removeById(rec.id);
  }
}

/* ============================== PUBLIC FIREBASE CONFIG ============================== */

app.get("/firebase-applet-config.json", (_req, res) => {
  if (!fs.existsSync(FIREBASE_CONFIG_PATH)) return res.status(404).json(err("Not configured"));
  try {
    const raw = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, "utf8"));
    // Return only browser-safe Firebase web config fields
    res.json({
      projectId: raw.projectId,
      appId: raw.appId,
      apiKey: raw.apiKey,
      authDomain: raw.authDomain,
      firestoreDatabaseId: raw.firestoreDatabaseId,
      storageBucket: raw.storageBucket,
      messagingSenderId: raw.messagingSenderId
    });
  } catch {
    res.status(500).json(err("Could not load Firebase config"));
  }
});

/* ============================== API ROUTES ============================== */

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, message: "EventEase API is running", region: "Mumbai, Thane & Palghar" });
});

/* ------------------------------ OTP AUTH ------------------------------ */

async function issueOtp({ email, purpose, payload }) {
  purgeExpiredOtps();
  const otp = String(crypto.randomInt(100000, 999999));
  const salt = crypto.randomBytes(12).toString("hex");
  const challengeId = crypto.randomBytes(16).toString("hex");

  otps.add({
    id: challengeId,
    email,
    purpose,
    otpHash: hashOtp(otp, salt),
    salt,
    attempts: 0,
    expiresAt: Date.now() + OTP_TTL_MS,
    payload: payload || null,
    createdAt: now()
  });

  let emailResult = { delivered: false };
  if (isSmtpConfigured()) {
    try {
      emailResult = await sendOtpEmail(email, otp, purpose);
    } catch (e) {
      console.error("SMTP send failed:", e.message);
      emailResult = { delivered: false };
    }
  }

  return {
    challengeId,
    delivered: emailResult.delivered,
    ...(emailResult.delivered ? {} : { previewOtp: otp }),
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    message: emailResult.delivered
      ? `A 6-digit OTP has been sent to ${email}.`
      : `Verification code generated for ${email}. (SMTP not configured — use the code shown below.)`
  };
}

function consumeOtp(challengeId, email, purpose, otpInput) {
  purgeExpiredOtps();
  const rec = otps.findById(challengeId);
  if (!rec || rec.purpose !== purpose || str(rec.email) !== str(email).toLowerCase()) {
    return { ok: false, status: 400, error: "OTP session expired or invalid. Please request a new OTP." };
  }
  if (Date.now() > rec.expiresAt) {
    otps.removeById(challengeId);
    return { ok: false, status: 400, error: "OTP has expired. Please request a new OTP." };
  }
  if ((rec.attempts || 0) >= OTP_MAX_ATTEMPTS) {
    otps.removeById(challengeId);
    return { ok: false, status: 429, error: "Too many incorrect attempts. Please request a new OTP." };
  }
  const cleanOtp = str(otpInput).replace(/\s+/g, "");
  const expected = Buffer.from(str(rec.otpHash), "hex");
  const actual = Buffer.from(hashOtp(cleanOtp, str(rec.salt)), "hex");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    rec.attempts = (rec.attempts || 0) + 1;
    otps.replace(rec);
    return { ok: false, status: 401, error: `Invalid OTP code (${OTP_MAX_ATTEMPTS - rec.attempts} attempts left).` };
  }
  otps.removeById(challengeId);
  return { ok: true, rec };
}

app.post("/api/auth/register/send-otp", async (req, res) => {
  try {
    const body = isObj(req.body) ? req.body : {};
    const name = str(body.name).trim();
    const email = str(body.email).toLowerCase().trim();
    const phone = str(body.phone).trim();
    const password = str(body.password);

    if (!name || !email || !password) {
      return res.status(400).json(err("Name, email and password are required"));
    }
    if (!isValidEmail(email)) {
      return res.status(400).json(err("Please enter a valid email address"));
    }
    if (password.length < 6) {
      return res.status(400).json(err("Password must be at least 6 characters"));
    }
    if (users.first("email", email)) {
      return res.status(409).json(err("An account with this email already exists"));
    }

    const result = await issueOtp({
      email,
      purpose: "register",
      payload: {
        name,
        email,
        phone,
        passwordHash: hashPassword(password)
      }
    });
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json(err(e.message));
  }
});

app.post("/api/auth/register/verify-otp", (req, res) => {
  const body = isObj(req.body) ? req.body : {};
  const email = str(body.email).toLowerCase().trim();
  const challengeId = str(body.challengeId).trim();
  const otp = str(body.otp).trim();

  const check = consumeOtp(challengeId, email, "register", otp);
  if (!check.ok) return res.status(check.status).json(err(check.error));

  if (users.first("email", email)) {
    return res.status(409).json(err("An account with this email already exists"));
  }

  const p = check.rec.payload || {};
  const user = {
    id: uid(),
    name: str(p.name),
    email: str(p.email).toLowerCase(),
    phone: str(p.phone),
    password: str(p.passwordHash),
    role: "citizen",
    verified: true,
    createdAt: now()
  };
  users.add(user);

  res.json({ ok: true, ...createSession(res, user) });
});

app.post("/api/auth/login/send-otp", async (req, res) => {
  try {
    const body = isObj(req.body) ? req.body : {};
    const email = str(body.email).toLowerCase().trim();
    const password = str(body.password);

    if (!email || !password) {
      return res.status(400).json(err("Email and password are required"));
    }

    const user = users.first("email", email);
    const envAdminPass = (process.env.ADMIN_PASSWORD || "").trim();
    const validEnvAdmin =
      user && user.role === "admin" && envAdminPass && password === envAdminPass;

    if (!user || (!validEnvAdmin && !verifyPassword(password, user.password))) {
      return res.status(401).json(err("Invalid email or password"));
    }

    const result = await issueOtp({
      email,
      purpose: "login",
      payload: { userId: user.id }
    });
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json(err(e.message));
  }
});

app.post("/api/auth/login/verify-otp", (req, res) => {
  const body = isObj(req.body) ? req.body : {};
  const email = str(body.email).toLowerCase().trim();
  const challengeId = str(body.challengeId).trim();
  const otp = str(body.otp).trim();

  const check = consumeOtp(challengeId, email, "login", otp);
  if (!check.ok) return res.status(check.status).json(err(check.error));

  const user = users.findById(str(check.rec.payload?.userId));
  if (!user) return res.status(404).json(err("User account not found"));

  user.verified = true;
  users.replace(user);
  res.json({ ok: true, ...createSession(res, user) });
});

// Verify Firebase Google Sign-In ID token via Firebase Identity Toolkit / tokeninfo
app.post("/api/auth/firebase", async (req, res) => {
  try {
    const idToken = str(req.body?.idToken).trim();
    if (!idToken) return res.status(400).json(err("Missing Google ID token"));

    let cfg = null;
    if (fs.existsSync(FIREBASE_CONFIG_PATH)) {
      cfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, "utf8"));
    }
    if (!cfg?.apiKey) return res.status(500).json(err("Firebase Auth not configured"));

    const lookup = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(10000)
      }
    );
    if (!lookup.ok) return res.status(401).json(err("Invalid Google sign-in token"));
    const data = await lookup.json();
    const acct = data?.users?.[0];
    if (!acct?.email || acct.emailVerified !== true) {
      return res.status(401).json(err("Verified Google email is required"));
    }

    const email = str(acct.email).toLowerCase();
    let user = users.first("email", email);
    const shouldBeAdmin = email === ADMIN_GOOGLE_EMAIL;
    if (!user) {
      user = {
        id: uid(),
        name: str(acct.displayName || email.split("@")[0]),
        email,
        phone: str(acct.phoneNumber || ""),
        password: hashPassword(crypto.randomBytes(24).toString("hex")),
        role: shouldBeAdmin ? "admin" : "citizen",
        verified: true,
        firebaseUid: str(acct.localId),
        createdAt: now()
      };
      users.add(user);
    } else {
      user.verified = true;
      user.firebaseUid = str(acct.localId);
      if (shouldBeAdmin && user.role !== "admin") user.role = "admin";
      users.replace(user);
    }

    res.json({ ok: true, ...createSession(res, user) });
  } catch (e) {
    res.status(500).json(err(e.message || "Google sign-in failed"));
  }
});

app.post("/api/logout", (req, res) => {
  const token = getCookie(req, SESSION_COOKIE) || (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7).trim() : null);
  if (token) {
    TOKENS.delete(token);
    tokensStore.removeById(token);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/me", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  res.json(publicUser(user));
});

/* ------------------------------ CATALOG & LOCATIONS ------------------------------ */

app.get("/api/events", (_req, res) => res.json(events.all()));

app.get("/api/events/:id", (req, res) => {
  const e = events.findById(req.params.id);
  if (!e) return res.status(404).json(err("Event not found"));
  res.json(e);
});

app.get("/api/services", (_req, res) => res.json(services.all()));
app.get("/api/gallery", (_req, res) => res.json(gallery.all()));

app.get("/api/locations", (_req, res) => {
  const map = { Mumbai: new Set(), Thane: new Set(), Palghar: new Set() };
  const counts = { Mumbai: 0, Thane: 0, Palghar: 0 };
  for (const v of venues.all()) {
    const d = str(v.district);
    if (!ALLOWED_DISTRICTS.has(d)) continue;
    counts[d]++;
    if (v.area) map[d].add(str(v.area));
  }
  res.json({
    districts: ["Mumbai", "Thane", "Palghar"].map((d) => ({
      name: d,
      venueCount: counts[d],
      areas: Array.from(map[d]).sort()
    }))
  });
});

app.get("/api/venues", (req, res) => {
  const guests = Math.trunc(dbl(req.query.guests, 0));
  const area = str(req.query.area).toLowerCase().trim();
  const districtFilter = str(req.query.district).trim();
  const tierFilter = str(req.query.tier).trim().toLowerCase();

  // Check if user searched outside Mumbai / Thane / Palghar
  const outOfAreaTerms = ["pune", "navi mumbai", "vashi", "panvel", "kharghar", "nerul", "nashik", "delhi", "bangalore", "bengaluru", "hyderabad", "chennai", "kolkata", "goa", "surat", "ahmedabad", "nagpur"];
  const unsupportedArea = Boolean(area && outOfAreaTerms.some((t) => area.includes(t)));

  const out = [];
  for (const v of venues.all()) {
    if (!ALLOWED_DISTRICTS.has(str(v.district))) continue;
    if (districtFilter && ALLOWED_DISTRICTS.has(districtFilter) && str(v.district) !== districtFilter) continue;
    if (tierFilter && tierFilter !== "all" && str(v.tier).toLowerCase() !== tierFilter) continue;
    const cap = Math.trunc(dbl(v.capacity, 0));
    if (guests > 0 && cap < guests) continue;

    const va = str(v.area).toLowerCase();
    const vc = str(v.city).toLowerCase();
    const vd = str(v.district).toLowerCase();
    const vn = str(v.name).toLowerCase();
    const match = Boolean(
      area && (va.includes(area) || vc.includes(area) || vd.includes(area) || vn.includes(area) || area.includes(va))
    );
    out.push({
      ...v,
      areaMatch: match,
      available: true,
      capacityFit: guests > 0 ? cap - guests : cap
    });
  }

  out.sort((a, b) => {
    const am = a.areaMatch ? 0 : 1;
    const bm = b.areaMatch ? 0 : 1;
    if (am !== bm) return am - bm;
    return dbl(a.capacity, 0) - dbl(b.capacity, 0);
  });

  res.json({
    guests,
    area,
    district: districtFilter,
    unsupportedArea,
    regionNotice: unsupportedArea
      ? "EventEase Pro currently serves Mumbai, Thane, and Palghar districts only."
      : "",
    count: out.length,
    venues: out
  });
});

/* ------------------------------ PRE-BOOKING VENUE QUERIES ------------------------------ */

app.post("/api/queries", (req, res) => {
  const user = getAuthenticatedUser(req);
  const body = isObj(req.body) ? req.body : {};
  const name = str(body.name || user?.name).trim();
  const email = str(body.email || user?.email).toLowerCase().trim();
  const phone = str(body.phone || user?.phone).trim();
  const district = str(body.district).trim();
  const area = str(body.area).trim();
  const suggestedVenue = str(body.suggestedVenue).trim();
  const eventDate = str(body.eventDate).trim();
  const guests = Math.trunc(dbl(body.guests, 0));
  const message = str(body.message).trim().slice(0, 1000);

  if (!name || !email || !district || !area || !eventDate || guests <= 0) {
    return res.status(400).json(err("Name, email, district, area, event date, and guest count are required."));
  }
  if (!isValidEmail(email)) {
    return res.status(400).json(err("Please enter a valid email address."));
  }
  if (!ALLOWED_DISTRICTS.has(district)) {
    return res.status(400).json(err("Location queries are supported for Mumbai, Thane, and Palghar only."));
  }

  const record = {
    id: `Q${Date.now() % 1000000}${Math.floor(Math.random() * 900 + 100)}`,
    userId: user ? user.id : "guest",
    name,
    email,
    phone,
    district,
    area,
    suggestedVenue,
    eventDate,
    guests,
    message,
    status: "Pending",
    adminReply: "",
    recommendedVenueId: "",
    createdAt: now(),
    updatedAt: now()
  };
  queries.add(record);
  res.json({ ok: true, query: record });
});

app.get("/api/queries", (req, res) => {
  const code = str(req.query.code).trim();
  if (code) {
    const q = queries.findById(code);
    if (!q) return res.status(404).json(err("Query reference not found."));
    return res.json([q]);
  }
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) === "admin") {
    return res.json(queries.all().reverse());
  }
  const mine = queries.all().filter(
    (q) => str(q.userId) === str(user.id) || str(q.email).toLowerCase() === str(user.email).toLowerCase()
  );
  res.json(mine.reverse());
});

app.post("/api/queries/:id/reply", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) !== "admin") return res.status(403).json(err("Admin access required"));

  const q = queries.findById(req.params.id);
  if (!q) return res.status(404).json(err("Query not found"));

  const body = isObj(req.body) ? req.body : {};
  const status = str(body.status);
  if (!["Pending", "Available", "Unavailable"].includes(status)) {
    return res.status(400).json(err("Invalid query status"));
  }
  q.status = status;
  q.adminReply = str(body.adminReply).trim().slice(0, 1000);
  q.recommendedVenueId = str(body.recommendedVenueId).trim();
  q.updatedAt = now();
  queries.replace(q);
  res.json({ ok: true, query: q });
});

/* ------------------------------ UPLOAD ------------------------------ */

app.post("/api/upload", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const url = saveImageDataUrl(req.body?.dataUrl, req.body?.name || "theme");
    res.json({ url });
  } catch (e) {
    res.status(e.status || 400).json(err(e.message));
  }
});

/* ------------------------------ PAYMENT QR SETTINGS ------------------------------ */

app.get("/api/settings/payment", (_req, res) => {
  const s = settingsStore.findById("payment") || {
    id: "payment",
    qrImageUrl: "",
    upiId: "eventease@upi",
    payeeName: "EventEase Pro Organiser",
    note: "Pay only after your booking is confirmed by the organiser.",
    updatedAt: now()
  };
  res.json(s);
});

app.post("/api/admin/settings/payment", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) !== "admin") return res.status(403).json(err("Admin access required"));

  const body = isObj(req.body) ? req.body : {};
  const current = settingsStore.findById("payment") || { id: "payment", qrImageUrl: "" };
  let qrImageUrl = str(current.qrImageUrl);

  if (body.qrDataUrl) {
    try {
      qrImageUrl = saveImageDataUrl(body.qrDataUrl, body.qrName || "payment_qr");
    } catch (e) {
      return res.status(e.status || 400).json(err(e.message));
    }
  } else if (body.clearQr === true) {
    qrImageUrl = "";
  }

  const updated = {
    id: "payment",
    qrImageUrl,
    upiId: str(body.upiId).trim().slice(0, 120),
    payeeName: str(body.payeeName).trim().slice(0, 120) || "EventEase Pro",
    note: str(body.note).trim().slice(0, 400),
    updatedAt: now()
  };
  settingsStore.replace(updated);
  res.json({ ok: true, settings: updated });
});

/* ------------------------------ PRICING ------------------------------ */

app.post("/api/quote", (req, res) => {
  const body = isObj(req.body) ? req.body : {};
  const event = events.findById(str(body.eventId));
  if (!event) return res.status(404).json(err("Event not found"));
  const guests = Math.trunc(dbl(body.guests, 0));
  const hours = Math.trunc(dbl(body.hours, 0));
  const venueArrangement = str(body.venueArrangement) || "arrange";
  const customTheme = body.customTheme === true;
  const selections = isObj(body.selections) ? body.selections : {};
  const cateringMenus = asMenuList(body.cateringMenus);
  const venue = str(body.venueId) ? venues.findById(str(body.venueId)) : null;

  res.json(
    Pricing.calculate(event, services.all(), selections, cateringMenus, venue, guests, hours, venueArrangement, customTheme)
  );
});

/* ------------------------------ BOOKINGS ------------------------------ */

app.post("/api/bookings", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;

  const body = isObj(req.body) ? req.body : {};
  const event = events.findById(str(body.eventId));
  if (!event) return res.status(400).json(err("Please choose a valid event type"));

  const name = str(body.name).trim();
  const email = str(body.email).toLowerCase().trim();
  const phone = str(body.phone).trim();
  const location = str(body.location).trim();
  const district = str(body.district).trim() || "Mumbai";
  const date = str(body.date).trim();
  const startTime = str(body.startTime).trim();
  const endTime = str(body.endTime).trim();
  const notes = str(body.notes).trim();
  const feedback = str(body.feedback).trim();
  const customEventName = str(body.customEventName).trim();
  const customEventDescription = str(body.customEventDescription).trim();
  const venueArrangement = str(body.venueArrangement) || "home";
  const accepted = body.acceptedTerms === true;

  if (!name || !phone || !email || !location || !date) {
    return res.status(400).json(err("Name, email, phone, location and date are required"));
  }
  if (!ALLOWED_DISTRICTS.has(district)) {
    return res.status(400).json(err("Bookings are accepted for Mumbai, Thane, and Palghar only."));
  }
  if (!accepted) {
    return res.status(400).json(err("You must accept the terms & conditions to book"));
  }
  if (event.custom === true && !customEventName) {
    return res.status(400).json(err("Please tell us what kind of event you want to plan"));
  }

  const guests = Math.trunc(dbl(body.guests, 0));
  if (guests <= 0) {
    return res.status(400).json(err("Please enter the number of guests"));
  }

  let hours = hoursBetween(startTime, endTime);
  if (hours <= 0) hours = Math.trunc(dbl(body.hours, 4));

  const selections = isObj(body.selections) ? body.selections : {};
  const theme = isObj(body.theme) ? body.theme : {};
  const customTheme = theme.custom === true || str(theme.name).toLowerCase().includes("custom");
  const customMenu = isObj(body.customMenu) ? body.customMenu : {};
  const cateringMenus = asMenuList(body.cateringMenus);
  const venue = str(body.venueId) ? venues.findById(str(body.venueId)) : null;

  const breakdown = Pricing.calculate(
    event,
    services.all(),
    selections,
    cateringMenus,
    venue,
    guests,
    hours,
    venueArrangement,
    customTheme
  );

  // Payment is collected AFTER organiser confirmation via the admin QR code
  const booking = {
    id: `BK${Date.now() % 1000000}${Math.floor(Math.random() * 900 + 100)}`,
    userId: user.id,
    name,
    email,
    phone,
    eventId: event.id,
    eventName: event.name,
    customEventName,
    customEventDescription,
    district,
    location,
    venueArrangement,
    date,
    startTime,
    endTime,
    hours,
    guests,
    selections,
    cateringMenus,
    venueId: venue ? venue.id : "",
    venueName: venue ? venue.name : "",
    venueArea: venue ? venue.area : "",
    theme,
    customMenu,
    payment: {
      method: "QR / UPI (Post-Confirmation)",
      reference: "",
      advance: 0,
      suggestedAdvance: breakdown.advance,
      screenshotUrl: "",
      submittedAt: "",
      verifiedAt: "",
      note: ""
    },
    paymentStatus: "Awaiting Confirmation",
    notes,
    feedback,
    acceptedTerms: true,
    termsAccepted: Array.isArray(event.terms) ? event.terms : [],
    breakdown,
    total: breakdown.total,
    status: "Pending",
    createdAt: now()
  };
  bookings.add(booking);

  addMessage(
    str(booking.id),
    "system",
    "Organiser",
    `Booking request received for ${event.name} (${district}). Once confirmed by our organiser, you can scan the QR code in My Bookings and upload your payment screenshot.`
  );

  res.json({ booking });
});

app.get("/api/bookings", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) === "admin") {
    return res.json(bookings.all().reverse());
  }
  res.json(bookings.where("userId", user.id).reverse());
});

app.post("/api/bookings/:id/status", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) !== "admin") return res.status(403).json(err("Admin access required"));

  const id = req.params.id;
  const booking = bookings.findById(id);
  if (!booking) return res.status(404).json(err("Booking not found"));

  const body = isObj(req.body) ? req.body : {};
  const oldStatus = str(booking.status);
  const newStatus = str(body.status);
  if (!["Pending", "Confirmed", "Completed", "Cancelled"].includes(newStatus)) {
    return res.status(400).json(err("Invalid booking status"));
  }

  booking.status = newStatus;
  if (newStatus === "Confirmed" && booking.paymentStatus === "Awaiting Confirmation") {
    booking.paymentStatus = "Payment Due";
  }
  bookings.replace(booking);
  if (newStatus !== oldStatus) {
    const extra = newStatus === "Confirmed"
      ? " You can now scan the organiser's payment QR code and upload your payment screenshot."
      : "";
    addMessage(id, "system", "Organiser", `Booking status updated to: ${newStatus}.${extra}`);
  }
  res.json(booking);
});

app.post("/api/bookings/:id/payment", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;

  const id = req.params.id;
  const booking = bookings.findById(id);
  if (!booking) return res.status(404).json(err("Booking not found"));
  if (str(booking.userId) !== str(user.id) && str(user.role) !== "admin") {
    return res.status(403).json(err("Not allowed"));
  }
  if (booking.status !== "Confirmed" && booking.status !== "Completed") {
    return res.status(400).json(err("Payment is enabled only after the organiser confirms your booking."));
  }

  const body = isObj(req.body) ? req.body : {};
  const method = str(body.method).trim() || "UPI QR";
  const reference = str(body.reference).trim().slice(0, 120);
  const advance = Math.max(0, dbl(body.advance, booking.breakdown?.advance || 0));

  if (!reference) {
    return res.status(400).json(err("Please enter your UPI / transaction reference number."));
  }

  let screenshotUrl = str(booking.payment?.screenshotUrl);
  if (body.screenshotDataUrl) {
    try {
      screenshotUrl = saveImageDataUrl(body.screenshotDataUrl, body.screenshotName || `payment_${id}`);
    } catch (e) {
      return res.status(e.status || 400).json(err(e.message));
    }
  }
  if (!screenshotUrl) {
    return res.status(400).json(err("Please attach a screenshot of your payment."));
  }

  booking.payment = {
    ...(isObj(booking.payment) ? booking.payment : {}),
    method,
    reference,
    advance,
    screenshotUrl,
    submittedAt: now(),
    note: ""
  };
  booking.paymentStatus = "Pending Verification";
  bookings.replace(booking);

  addMessage(
    id,
    "system",
    "Organiser",
    `Payment proof submitted (${method}, Ref: ${reference}, Amount: Rs.${Math.round(advance)}). Awaiting organiser verification.`
  );
  res.json({ ok: true, booking });
});

app.post("/api/bookings/:id/payment/verify", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) !== "admin") return res.status(403).json(err("Admin access required"));

  const id = req.params.id;
  const booking = bookings.findById(id);
  if (!booking) return res.status(404).json(err("Booking not found"));

  const status = str(req.body?.paymentStatus);
  if (!["Paid", "Rejected", "Pending Verification"].includes(status)) {
    return res.status(400).json(err("Invalid payment status"));
  }
  const note = str(req.body?.note).trim().slice(0, 400);

  booking.paymentStatus = status;
  booking.payment = {
    ...(isObj(booking.payment) ? booking.payment : {}),
    verifiedAt: now(),
    note
  };
  bookings.replace(booking);

  addMessage(
    id,
    "system",
    "Organiser",
    `Payment status updated to: ${status}${note ? ` — ${note}` : ""}`
  );
  res.json({ ok: true, booking });
});

app.get("/api/bookings/:id/pdf", async (req, res, next) => {
  try {
    const user = requireUser(req, res);
    if (!user) return;

    const id = req.params.id;
    const booking = bookings.findById(id);
    if (!booking) return res.status(404).json(err("Booking not found"));

    const isAdmin = str(user.role) === "admin";
    if (!isAdmin && str(booking.userId) !== str(user.id)) {
      return res.status(403).json(err("Not allowed"));
    }

    const pdf = await buildBookingPdf(booking, services.all(), UPLOADS);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="EventEase-${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf"`);
    res.send(pdf);
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ MESSAGES ------------------------------ */

app.get("/api/messages", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const bookingId = str(req.query.bookingId);
  if (!bookingId) return res.status(400).json(err("bookingId required"));

  const booking = bookings.findById(bookingId);
  if (!booking) return res.status(404).json(err("Booking not found"));
  if (str(user.role) !== "admin" && str(booking.userId) !== str(user.id)) {
    return res.status(403).json(err("Not allowed"));
  }
  res.json(messages.where("bookingId", bookingId));
});

app.post("/api/messages", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const body = isObj(req.body) ? req.body : {};
  const bookingId = str(body.bookingId);
  const text = str(body.text).trim().slice(0, 2000);
  if (!bookingId || !text) return res.status(400).json(err("bookingId and text required"));

  const booking = bookings.findById(bookingId);
  if (!booking) return res.status(404).json(err("Booking not found"));

  const isAdmin = str(user.role) === "admin";
  if (!isAdmin && str(booking.userId) !== str(user.id)) {
    return res.status(403).json(err("Not allowed"));
  }

  const msg = addMessage(bookingId, isAdmin ? "admin" : "user", str(user.name), text);
  res.json(msg);
});

/* ------------------------------ ADMIN STATS ------------------------------ */

app.get("/api/admin/stats", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (str(user.role) !== "admin") return res.status(403).json(err("Admin access required"));

  let revenue = 0;
  let pending = 0;
  let confirmed = 0;
  for (const b of bookings.all()) {
    revenue += dbl(b.total, 0);
    const s = str(b.status);
    if (s === "Pending") pending++;
    if (s === "Confirmed") confirmed++;
  }
  const openQueries = queries.all().filter((q) => q.status === "Pending").length;
  const pendingPayments = bookings.all().filter((b) => b.paymentStatus === "Pending Verification").length;

  res.json({
    totalBookings: bookings.all().length,
    pending,
    confirmed,
    revenue: Math.round(revenue),
    users: users.all().length,
    events: events.all().length,
    openQueries,
    pendingPayments
  });
});

/* ------------------------------ AI PLANNER ------------------------------ */

app.get("/api/ai/status", (_req, res) => {
  res.json({
    configured: Ai.isConfigured(),
    provider: Ai.isConfigured() ? Ai.providerName() : "",
    model: Ai.isConfigured() ? Ai.modelName() : "",
    regions: ["Mumbai", "Thane", "Palghar"]
  });
});

app.post("/api/ai/plan", async (req, res) => {
  const body = isObj(req.body) ? req.body : {};
  const request = str(body.prompt).trim();
  if (!request) {
    return res.status(400).json(err("Please describe the event you want to plan"));
  }
  const guests = Math.trunc(dbl(body.guests, 0));
  const budget = str(body.budget).trim();
  const locationQuery = str(body.location).trim();

  const evs = events.all();
  const svcs = services.all();
  const vns = venues.all().filter((v) => ALLOWED_DISTRICTS.has(str(v.district)));

  let plan;
  let source;
  let warning = "";

  if (Ai.isConfigured()) {
    try {
      plan = await Ai.generatePlan(request, guests, budget, locationQuery, evs, svcs, vns);
      source = "ai";
    } catch (e) {
      const msg = str(e.message);
      if (/403|PERMISSION_DENIED|API_KEY_INVALID|400/.test(msg)) {
        return res.status(502).json(err("Gemini API key error. Please check your GEMINI_API_KEY in Settings > Secrets."));
      }
      if (/429|RESOURCE_EXHAUSTED/.test(msg)) {
        return res.status(429).json(err("Gemini quota reached. Please try again later or check your API plan in Settings > Secrets."));
      }
      return res.status(502).json(err(`AI planner error: ${msg}`));
    }
  } else {
    plan = Ai.fallbackPlan(request, guests, locationQuery, evs, svcs, vns);
    source = "fallback";
    warning = "";
  }

  let event = events.findById(str(plan.eventId));
  if (!event && evs.length > 0) event = evs[0];
  if (!event) return res.status(500).json(err("No event types are configured"));

  const clean = {};
  if (isObj(plan.selections)) {
    for (const s of svcs) {
      const sid = str(s.id);
      const chosen = plan.selections[sid];
      if (chosen == null) continue;
      const name = str(chosen).toLowerCase();
      if (Array.isArray(s.options)) {
        for (const o of s.options) {
          if (isObj(o) && str(o.name).toLowerCase() === name) {
            clean[sid] = str(o.name);
            break;
          }
        }
      }
    }
  }

  let venue = str(plan.recommendedVenueId) ? venues.findById(str(plan.recommendedVenueId)) : null;
  if (venue && !ALLOWED_DISTRICTS.has(str(venue.district))) venue = null;

  let g = Math.trunc(dbl(plan.guests, guests > 0 ? guests : 100));
  if (g <= 0) g = 100;
  const rules = isObj(event.pricing) ? event.pricing : {};
  let h = Math.trunc(dbl(plan.hours, 4));
  const incH = Math.trunc(dbl(rules.includedHours, 4));
  if (h < incH) h = incH;

  const estimate = Pricing.calculate(
    event,
    svcs,
    clean,
    null,
    venue,
    g,
    h,
    venue ? "arrange" : "home",
    false
  );

  res.json({
    source,
    provider: Ai.isConfigured() ? Ai.providerName() : "",
    model: Ai.isConfigured() ? Ai.modelName() : "",
    warning,
    eventId: event.id,
    eventName: event.name,
    district: venue ? venue.district : (ALLOWED_DISTRICTS.has(plan.district) ? plan.district : "Mumbai"),
    recommendedVenueId: venue ? venue.id : "",
    recommendedVenueName: venue ? venue.name : "",
    recommendedArea: venue ? `${venue.area}, ${venue.district}` : str(plan.recommendedArea || "Mumbai"),
    reason: str(plan.reason),
    guests: g,
    hours: h,
    selections: clean,
    theme: str(plan.theme),
    plan: Array.isArray(plan.plan) ? plan.plan : [],
    tips: Array.isArray(plan.tips) ? plan.tips : [],
    estimate
  });
});

app.use("/api", (req, res) => {
  res.status(404).json(err(`Unknown endpoint: ${req.originalUrl}`));
});

/* ------------------------------ STATIC FILES ------------------------------ */

const noCacheOptions = {
  setHeaders(res) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }
};

app.use("/uploads", express.static(UPLOADS, noCacheOptions));
app.use(express.static(PUBLIC, noCacheOptions));

app.use((errObj, _req, res, _next) => {
  console.error(errObj);
  res.status(500).json(err(`Server error: ${errObj?.message || "Unexpected error"}`));
});

app.listen(PORT, HOST, () => {
  console.log("=====================================================");
  console.log("  EventEase Pro server running");
  console.log(`  Open:  http://localhost:${PORT}`);
  console.log(`  Admin: http://localhost:${PORT}/admin.html`);
  console.log("  Regions: Mumbai, Thane & Palghar");
  console.log("=====================================================");
});
