/* ============================================================
   EventEase Pro - shared API + auth helpers
   ============================================================ */

const API = ""; // same origin (Java backend serves this app)

const Auth = {
  get token() { return localStorage.getItem("ee_token"); },
  get user() { try { return JSON.parse(localStorage.getItem("ee_user") || "null"); } catch { return null; } },
  set(token, user) {
    localStorage.setItem("ee_token", token);
    localStorage.setItem("ee_user", JSON.stringify(user));
  },
  clear() { localStorage.removeItem("ee_token"); localStorage.removeItem("ee_user"); },
  isLoggedIn() { return !!this.token; },
  isAdmin() { return this.user && this.user.role === "admin"; },
  logout() { this.clear(); location.href = "index.html"; }
};

let redirecting = false;

/** Core fetch wrapper. Returns parsed JSON, throws on error. */
async function api(path, { method = "GET", body = null, auth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && Auth.token) headers["Authorization"] = "Bearer " + Auth.token;
  const res = await fetch(API + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null
  });
  let data = null;
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || ("Request failed (" + res.status + ")");
    const err = new Error(msg);
    err.status = res.status;
    // an expired or missing token should never fail silently
    if (res.status === 401 && auth && !redirecting) {
      redirecting = true;
      Auth.clear();
      if (!/login\.html$/.test(location.pathname)) {
        alert("Your session has expired. Please log in again.");
        location.href = "login.html";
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

function showAlert(el, msg, type = "error") {
  if (!el) return;
  el.className = "alert alert-" + type + " show";
  el.textContent = msg;
}
function hideAlert(el) { if (el) el.className = "alert"; }

/* ---------- booking PDF download ---------- */
async function downloadBookingPdf(id, filename) {
  try {
    const res = await fetch(API + "/api/bookings/" + encodeURIComponent(id) + "/pdf", {
      headers: { "Authorization": "Bearer " + Auth.token }
    });
    if (!res.ok) { alert("Could not download the PDF summary."); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || ("EventEase-" + id + ".pdf");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    alert("Could not download the PDF summary.");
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
