/* ============================================================
   EventEase Pro - shared API + HttpOnly cookie session helpers
   ============================================================ */

const API = ""; // same origin

let currentUser = null;
let authInitPromise = null;
let redirecting = false;

const Auth = {
  get user() { return currentUser; },
  setUser(user) { currentUser = user || null; },
  clear() { currentUser = null; },
  isLoggedIn() { return !!currentUser; },
  isAdmin() { return !!(currentUser && currentUser.role === "admin"); },
  async init(force = false) {
    if (authInitPromise && !force) return authInitPromise;
    authInitPromise = (async () => {
      try {
        const res = await fetch(API + "/api/me", {
          credentials: "same-origin",
          headers: { "X-Requested-With": "EventEase" }
        });
        if (res.ok) {
          currentUser = await res.json();
        } else {
          currentUser = null;
        }
      } catch {
        currentUser = null;
      }
      return currentUser;
    })();
    return authInitPromise;
  },
  async logout() {
    try {
      await fetch(API + "/api/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-Requested-With": "EventEase" }
      });
    } catch { /* ignore */ }
    try {
      if (window.EventEaseFirebase && typeof window.EventEaseFirebase.signOut === "function") {
        await window.EventEaseFirebase.signOut();
      }
    } catch { /* ignore */ }
    currentUser = null;
    authInitPromise = null;
    location.href = "index.html";
  }
};

/** Core fetch wrapper using HttpOnly session cookies + CSRF header. */
async function api(path, { method = "GET", body = null, auth = false } = {}) {
  const headers = {
    "X-Requested-With": "EventEase"
  };
  if (body !== null) headers["Content-Type"] = "application/json";

  const res = await fetch(API + path, {
    method,
    credentials: "same-origin",
    headers,
    body: body !== null ? JSON.stringify(body) : null
  });
  let data = null;
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || ("Request failed (" + res.status + ")");
    const err = new Error(msg);
    err.status = res.status;
    if (res.status === 401 && auth && !redirecting) {
      redirecting = true;
      Auth.clear();
      if (!/login\.html$/.test(location.pathname)) {
        toast("Your session has expired. Please log in again.", "error");
        setTimeout(() => { location.href = "login.html"; }, 900);
      }
    }
    throw err;
  }
  return data;
}

/* ---------- formatting ---------- */
function inr(n) {
  if (n === null || n === undefined || isNaN(n)) return "\u20b90";
  return "\u20b9" + Number(n).toLocaleString("en-IN");
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeImgUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("/images/") || s.startsWith("/uploads/") || s.startsWith("images/") || s.startsWith("uploads/")) {
    return s;
  }
  return "";
}

function statusBadgeClass(status) {
  const s = String(status || "");
  if (s.startsWith("Awaiting")) return "status-Awaiting";
  if (s.startsWith("Pending Verification")) return "status-Pending";
  if (s.startsWith("Payment Due")) return "status-Payment";
  return "status-" + s.replace(/[^a-zA-Z0-9_-]/g, "");
}

function showAlert(el, msg, type = "error") {
  if (!el) return;
  el.className = "alert alert-" + type + " show";
  el.textContent = msg;
}
function hideAlert(el) { if (el) el.className = "alert"; }

/* ---------- inline toast (replaces window.alert) ---------- */
let toastTimer = null;
function toast(msg, type = "info") {
  let el = document.getElementById("eeToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "eeToast";
    el.className = "ee-toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = "ee-toast show " + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = "ee-toast"; }, 3800);
}

/* ---------- safe image lightbox (replaces window.open) ---------- */
function openImageModal(src, title = "Image Preview") {
  const safe = safeImgUrl(src);
  if (!safe) return;
  let modal = document.getElementById("eeLightbox");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "eeLightbox";
    modal.className = "ee-lightbox";
    modal.innerHTML = `
      <div class="ee-lightbox-inner" role="dialog" aria-modal="true">
        <div class="ee-lightbox-bar">
          <b id="eeLightboxTitle" style="font-size:0.95rem"></b>
          <button type="button" class="modal-close" id="eeLightboxClose" title="Close">&times;</button>
        </div>
        <img id="eeLightboxImg" src="" alt="" />
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.classList.remove("open"); };
    document.body.appendChild(modal);
    document.getElementById("eeLightboxClose").onclick = () => modal.classList.remove("open");
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("open")) modal.classList.remove("open");
    });
  }
  document.getElementById("eeLightboxTitle").textContent = title;
  document.getElementById("eeLightboxImg").src = safe;
  document.getElementById("eeLightboxImg").alt = title;
  modal.classList.add("open");
}

/* ---------- booking PDF download ---------- */
async function downloadBookingPdf(id, filename) {
  try {
    const res = await fetch(API + "/api/bookings/" + encodeURIComponent(id) + "/pdf", {
      credentials: "same-origin",
      headers: { "X-Requested-With": "EventEase" }
    });
    if (!res.ok) { toast("Could not download the PDF summary.", "error"); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || ("EventEase-" + id + ".pdf");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    toast("Could not download the PDF summary.", "error");
  }
}

/* ---------- nav helpers ---------- */
function renderNav() {
  const slot = document.getElementById("navAuth");
  if (!slot) return;
  if (Auth.isLoggedIn()) {
    const u = Auth.user;
    slot.innerHTML =
      (u.role === "admin"
        ? '<a class="link-user" href="admin.html">Admin Panel</a>'
        : '<a class="link-user" href="dashboard.html">My Bookings</a>') +
      '<button class="btn btn-sm btn-ghost" id="logoutBtn">Logout</button>';
    document.getElementById("logoutBtn").onclick = () => Auth.logout();
  } else {
    slot.innerHTML = '<a class="btn btn-sm btn-ghost" href="login.html">Login</a>' +
      '<a class="btn btn-sm" href="booking.html">Book Now</a>';
  }
  const t = document.getElementById("menuToggle");
  if (t) t.onclick = () => document.querySelector(".navbar nav").classList.toggle("open");
}
