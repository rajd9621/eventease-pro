/* ============================================================
   EventEase Pro - admin dashboard (bookings, queries, QR settings, verification)
   ============================================================ */

let BOOKINGS = [];
let QUERIES = [];
let VENUES = [];
let PAYMENT_SETTINGS = { qrImageUrl: "", upiId: "", payeeName: "", note: "", updatedAt: "" };
let pendingQr = { dataUrl: "", name: "", clearQr: false };
let activeBooking = null;
let currentTab = "details";
let chatTimer = null;
const STATUSES = ["Pending", "Confirmed", "Completed", "Cancelled"];

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  renderNav();
  if (!Auth.isLoggedIn()) { location.href = "login.html"; return; }
  if (!Auth.isAdmin()) { location.href = "dashboard.html"; return; }

  document.getElementById("cmChatSend").onclick = sendMessage;
  document.getElementById("cmChatInput").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document.getElementById("qrFileInput").onchange = onQrFileSelected;
  document.getElementById("clearQrBtn").onclick = () => {
    pendingQr = { dataUrl: "", name: "", clearQr: true };
    renderAdminQrPreview("");
    document.getElementById("qrFileInput").value = "";
  };
  document.getElementById("saveQrSettingsBtn").onclick = savePaymentSettings;

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeModal();
  });

  await loadAll();
});

async function loadAll() {
  const alertEl = document.getElementById("adminAlert");
  try {
    const [stats, bookings, events, services, queriesList, payCfg, venueData] = await Promise.all([
      api("/api/admin/stats", { auth: true }),
      api("/api/bookings", { auth: true }),
      api("/api/events"),
      api("/api/services"),
      api("/api/queries", { auth: true }),
      api("/api/settings/payment"),
      api("/api/venues")
    ]);
    renderStats(stats);
    BOOKINGS = bookings || [];
    QUERIES = queriesList || [];
    VENUES = (venueData && venueData.venues) || [];
    PAYMENT_SETTINGS = payCfg || PAYMENT_SETTINGS;
    renderBookings();
    renderQueries();
    renderPaymentSettingsForm();
    renderCatalogue(events, services);
  } catch (e) {
    showAlert(alertEl, e.message);
  }
}

function renderStats(s) {
  document.getElementById("statGrid").innerHTML = `
    <div class="stat-card"><div class="num">${s.totalBookings}</div><div class="lbl">Total Bookings</div></div>
    <div class="stat-card"><div class="num">${s.pending}</div><div class="lbl">Pending</div></div>
    <div class="stat-card"><div class="num">${s.confirmed}</div><div class="lbl">Confirmed</div></div>
    <div class="stat-card"><div class="num">${s.openQueries ?? 0}</div><div class="lbl">Open Queries</div></div>
    <div class="stat-card"><div class="num">${s.pendingPayments ?? 0}</div><div class="lbl">Payments to Verify</div></div>
    <div class="stat-card"><div class="num">${inr(s.revenue)}</div><div class="lbl">Total Value</div></div>`;
}

function renderBookings() {
  const body = document.getElementById("bookingsBody");
  if (!BOOKINGS.length) {
    body.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="big">&#128203;</div><p>No bookings yet.</p></div></td></tr>`;
    return;
  }
  body.innerHTML = BOOKINGS.map(b => {
    const pStatus = b.paymentStatus || "Awaiting Confirmation";
    return `
    <tr>
      <td><b>${esc(b.id)}</b><br/><span class="hint">${esc(b.createdAt || "")}</span></td>
      <td><b>${esc(b.name)}</b><br/><span class="hint">${esc(b.phone)}<br/>${esc(b.email)}</span></td>
      <td>${esc(b.customEventName ? b.customEventName + " (" + b.eventName + ")" : b.eventName)}<br/><span class="hint">${esc(b.district || "Mumbai")} &bull; ${esc(b.date)}</span></td>
      <td>${b.guests}</td>
      <td><b>${inr(b.total)}</b></td>
      <td>
        <select class="svc-select" style="padding:6px 10px;border-radius:10px;border:1.5px solid var(--line);margin-bottom:6px"
                onchange="changeStatus('${esc(b.id)}', this.value)">
          ${STATUSES.map(s => `<option ${s === b.status ? "selected" : ""}>${s}</option>`).join("")}
        </select><br/>
        <span class="status-badge ${statusBadgeClass(pStatus)}">${esc(pStatus)}</span>
      </td>
      <td style="white-space:nowrap">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-sm" onclick="openBookingModal('${esc(b.id)}', 'details')">&#128203; View</button>
          <button class="btn btn-sm btn-gold" onclick="openBookingModal('${esc(b.id)}', 'chat')">&#128172; Chat</button>
          <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; PDF</button>
        </div>
      </td>
    </tr>`;
  }).join("");
}

/* ---------------- venue availability queries ---------------- */
function renderQueries() {
  const box = document.getElementById("queriesList");
  if (!QUERIES.length) {
    box.innerHTML = `<div class="card"><p class="hint">No venue availability queries yet.</p></div>`;
    return;
  }
  box.innerHTML = QUERIES.map(q => {
    const districtVenues = VENUES.filter(v => v.district === q.district);
    const venueOpts = `<option value="">-- Optional: recommend a venue --</option>` +
      districtVenues.map(v => `<option value="${esc(v.id)}" ${q.recommendedVenueId === v.id ? "selected" : ""}>${esc(v.name)} (${esc(v.area)}, cap ${v.capacity})</option>`).join("");

    return `
      <div class="card" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
          <div>
            <b>${esc(q.id)} &mdash; ${esc(q.area)}, ${esc(q.district)}</b>
            <span class="hint" style="margin-left:8px">by ${esc(q.name)} (${esc(q.email)}${q.phone ? ", " + esc(q.phone) : ""})</span>
          </div>
          <span class="status-badge ${statusBadgeClass(q.status)}">${esc(q.status)}</span>
        </div>
        <p class="hint" style="margin-bottom:8px">
          Date: <b>${esc(q.eventDate)}</b> &bull; Guests: <b>${q.guests}</b>
          ${q.suggestedVenue ? ` &bull; Suggested Venue: <b>${esc(q.suggestedVenue)}</b>` : ""}
          &bull; Sent: ${esc(q.createdAt || "")}
        </p>
        ${q.message ? `<p style="font-size:0.9rem;color:#3d3556;margin-bottom:10px;padding:8px 12px;background:#faf8ff;border-radius:10px">${esc(q.message)}</p>` : ""}
        <div class="form-grid" style="gap:10px">
          <div class="field">
            <label>Availability Status</label>
            <select id="qStatus_${esc(q.id)}">
              ${["Pending", "Available", "Unavailable"].map(st => `<option ${st === q.status ? "selected" : ""}>${st}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Recommend Venue (${esc(q.district)})</label>
            <select id="qVenue_${esc(q.id)}">${venueOpts}</select>
          </div>
          <div class="field full">
            <label>Reply to Customer / Guest</label>
            <textarea id="qReply_${esc(q.id)}" rows="2" placeholder="Confirm availability, nearby alternatives, or pricing notes...">${esc(q.adminReply || "")}</textarea>
          </div>
        </div>
        <div style="margin-top:10px">
          <button type="button" class="btn btn-sm" onclick="replyToQuery('${esc(q.id)}')">Save Reply</button>
        </div>
      </div>`;
  }).join("");
}

async function replyToQuery(id) {
  const status = document.getElementById(`qStatus_${id}`).value;
  const recommendedVenueId = document.getElementById(`qVenue_${id}`).value;
  const adminReply = document.getElementById(`qReply_${id}`).value.trim();
  try {
    const res = await api(`/api/queries/${encodeURIComponent(id)}/reply`, {
      method: "POST",
      auth: true,
      body: { status, recommendedVenueId, adminReply }
    });
    const idx = QUERIES.findIndex(x => x.id === id);
    if (idx >= 0) QUERIES[idx] = res.query;
    renderQueries();
    const stats = await api("/api/admin/stats", { auth: true });
    renderStats(stats);
    toast("Query reply saved!", "success");
  } catch (e) {
    toast(e.message, "error");
  }
}

/* ---------------- payment QR settings ---------------- */
function renderAdminQrPreview(src) {
  const box = document.getElementById("adminQrPreview");
  const safe = safeImgUrl(src);
  if (safe) {
    box.innerHTML = `<img src="${esc(safe)}" alt="Payment QR" onclick="openImageModal('${esc(safe)}', 'Payment QR Preview')" />`;
  } else if (src && src.startsWith("data:image/")) {
    box.innerHTML = `<img src="${src}" alt="New Payment QR" />`;
  } else {
    box.innerHTML = `<div class="qr-placeholder">No QR uploaded yet.<br/>Upload a PNG/JPG image.</div>`;
  }
}

function renderPaymentSettingsForm() {
  document.getElementById("qrPayeeName").value = PAYMENT_SETTINGS.payeeName || "";
  document.getElementById("qrUpiId").value = PAYMENT_SETTINGS.upiId || "";
  document.getElementById("qrNote").value = PAYMENT_SETTINGS.note || "";
  document.getElementById("qrUpdatedAt").textContent = PAYMENT_SETTINGS.updatedAt ? "Last updated: " + PAYMENT_SETTINGS.updatedAt : "";
  renderAdminQrPreview(PAYMENT_SETTINGS.qrImageUrl || "");
}

function onQrFileSelected(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    showAlert(document.getElementById("qrSettingsAlert"), "QR image must be 5 MB or smaller.");
    e.target.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    pendingQr = { dataUrl: reader.result, name: file.name, clearQr: false };
    renderAdminQrPreview(reader.result);
  };
  reader.readAsDataURL(file);
}

async function savePaymentSettings() {
  const alertEl = document.getElementById("qrSettingsAlert");
  hideAlert(alertEl);
  const btn = document.getElementById("saveQrSettingsBtn");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    const res = await api("/api/admin/settings/payment", {
      method: "POST",
      auth: true,
      body: {
        payeeName: document.getElementById("qrPayeeName").value.trim(),
        upiId: document.getElementById("qrUpiId").value.trim(),
        note: document.getElementById("qrNote").value.trim(),
        qrDataUrl: pendingQr.dataUrl || "",
        qrName: pendingQr.name || "payment_qr",
        clearQr: pendingQr.clearQr
      }
    });
    PAYMENT_SETTINGS = res.settings;
    pendingQr = { dataUrl: "", name: "", clearQr: false };
    document.getElementById("qrFileInput").value = "";
    renderPaymentSettingsForm();
    if (window.EventEaseFirebase && typeof window.EventEaseFirebase.syncPaymentSettings === "function") {
      window.EventEaseFirebase.syncPaymentSettings(PAYMENT_SETTINGS);
    }
    showAlert(alertEl, "Payment QR settings saved! Confirmed customers will now see this QR code.", "success");
    toast("Payment QR updated!", "success");
  } catch (e) {
    showAlert(alertEl, e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Save Payment QR Settings";
  }
}

/* ---------------- booking status & payment verification ---------------- */
async function changeStatus(id, status) {
  try {
    const updated = await api("/api/bookings/" + encodeURIComponent(id) + "/status", { method: "POST", body: { status }, auth: true });
    const idx = BOOKINGS.findIndex(x => x.id === id);
    if (idx >= 0) BOOKINGS[idx] = updated;
    const stats = await api("/api/admin/stats", { auth: true });
    renderStats(stats);
    renderBookings();
    if (activeBooking && activeBooking.id === id) {
      activeBooking = updated;
      renderBookingDetails(activeBooking);
      loadMessages(false);
    }
    toast(`Status updated to ${status}`, "success");
  } catch (e) {
    toast(e.message, "error");
  }
}

async function verifyPayment(id, paymentStatus) {
  const noteEl = document.getElementById("verifyPayNote");
  const note = noteEl ? noteEl.value.trim() : "";
  try {
    const res = await api(`/api/bookings/${encodeURIComponent(id)}/payment/verify`, {
      method: "POST",
      auth: true,
      body: { paymentStatus, note }
    });
    const updated = res.booking;
    const idx = BOOKINGS.findIndex(x => x.id === id);
    if (idx >= 0) BOOKINGS[idx] = updated;
    activeBooking = updated;
    const stats = await api("/api/admin/stats", { auth: true });
    renderStats(stats);
    renderBookings();
    renderBookingDetails(updated);
    loadMessages(false);
    toast(`Payment marked as ${paymentStatus}`, "success");
  } catch (e) {
    toast(e.message, "error");
  }
}

function openBookingModal(id, tab = "details") {
  activeBooking = BOOKINGS.find(b => b.id === id);
  if (!activeBooking) return;
  const b = activeBooking;
  const title = b.customEventName ? (b.customEventName + " (" + b.eventName + ")") : b.eventName;
  document.getElementById("cmTitle").textContent = title;
  document.getElementById("cmSubtitle").textContent = "Booking ID: " + b.id + " \u2022 Booked by " + b.name + " (" + (b.createdAt || "N/A") + ")";
  document.getElementById("cmChatHeadTitle").textContent = "Customer: " + b.name + " (" + b.phone + ") \u2022 " + title;

  renderBookingDetails(b);
  document.getElementById("chatModal").classList.add("open");
  switchModalTab(tab);

  loadMessages(true);
  if (chatTimer) clearInterval(chatTimer);
  chatTimer = setInterval(() => loadMessages(false), 3500);
}

function switchModalTab(tab) {
  currentTab = tab;
  const detailsBtn = document.getElementById("cmTabDetailsBtn");
  const chatBtn = document.getElementById("cmTabChatBtn");
  const detailsContent = document.getElementById("cmTabDetails");
  const chatContent = document.getElementById("cmTabChat");

  if (tab === "chat") {
    detailsBtn.classList.remove("active");
    chatBtn.classList.add("active");
    detailsContent.classList.remove("active");
    chatContent.classList.add("active");
    const input = document.getElementById("cmChatInput");
    setTimeout(() => {
      input.focus();
      const body = document.getElementById("cmChatBody");
      body.scrollTop = body.scrollHeight;
    }, 100);
  } else {
    detailsBtn.classList.add("active");
    chatBtn.classList.remove("active");
    detailsContent.classList.add("active");
    chatContent.classList.remove("active");
  }
}

function formatCustomMenuHtml(menu) {
  if (!menu || typeof menu !== "object" || !Object.keys(menu).length) {
    return '<span class="hint">Standard package menu</span>';
  }
  const firstVal = Object.values(menu)[0];
  const isNested = firstVal && typeof firstVal === "object" && !Array.isArray(firstVal);
  if (isNested) {
    return Object.entries(menu).map(([menuName, courses]) => {
      const coursesHtml = courses && typeof courses === "object"
        ? Object.entries(courses).map(([courseName, dishes]) => {
            const list = Array.isArray(dishes) ? dishes.join(", ") : String(dishes || "");
            return `<div style="margin-left:14px;margin-top:4px;font-size:0.86rem"><b style="color:#555">${esc(courseName)}:</b> ${esc(list || "None")}</div>`;
          }).join("")
        : '<div style="margin-left:14px" class="hint">Standard course dishes</div>';
      return `<div style="margin-top:8px;padding:8px 12px;background:#fdfcfe;border:1px solid var(--line);border-radius:10px">
        <b style="font-size:0.9rem;color:var(--primary)">${esc(menuName)}</b>${coursesHtml}</div>`;
    }).join("");
  }
  return Object.entries(menu).map(([courseName, dishes]) => {
    const list = Array.isArray(dishes) ? dishes.join(", ") : String(dishes || "");
    return `<div style="font-size:0.86rem;margin-top:4px"><b>${esc(courseName)}:</b> ${esc(list || "None")}</div>`;
  }).join("");
}

function renderBookingDetails(b) {
  const arrText = { own: "Customer's own place / venue", home: "Decorate customer's home", arrange: "Organiser arranges venue" }[b.venueArrangement] || b.venueArrangement || "-";
  const theme = b.theme || {};
  const themeName = theme.name || "Standard Theme";
  const themeDesc = theme.description ? `<p class="hint" style="margin:4px 0 0">${esc(theme.description)}</p>` : "";
  const themeSafe = safeImgUrl(theme.imageUrl);
  const themeImg = themeSafe
    ? `<div style="margin-top:8px"><img src="${esc(themeSafe)}" alt="Theme reference" style="max-height:120px;border-radius:10px;border:1px solid var(--line);cursor:pointer" onclick="openImageModal('${esc(themeSafe)}', 'Theme Reference')" /></div>`
    : "";

  const sel = b.selections || {};
  const selBadges = Object.keys(sel).length
    ? Object.entries(sel).map(([k, v]) => `<span class="pill" style="margin:2px 4px 2px 0"><b>${esc(k)}:</b> ${esc(v)}</span>`).join("")
    : '<span class="hint">None</span>';

  const menuHtml = formatCustomMenuHtml(b.customMenu);
  const lines = (b.breakdown && b.breakdown.lines || []).map(l =>
    `<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:0.88rem;border-bottom:1px dashed #eee">
      <div><span>${esc(l.label)}</span>${l.note ? `<br/><span class="hint" style="font-size:0.78rem">${esc(l.note)}</span>` : ""}</div>
      <b style="white-space:nowrap;margin-left:12px">${inr(l.amount)}</b>
    </div>`).join("");

  const p = b.payment || {};
  const pStatus = b.paymentStatus || "Awaiting Confirmation";
  const shotSafe = safeImgUrl(p.screenshotUrl);
  const advancePaid = Number(p.advance) || 0;
  const balanceDue = Math.max(0, (b.total || 0) - advancePaid);

  document.getElementById("cmDetails").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px">

      <div style="display:flex;justify-content:space-between;align-items:center;background:#fcfaff;padding:12px 16px;border-radius:14px;border:1.5px solid var(--line);flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:0.9rem;font-weight:700">Booking Status:</span>
          <select class="svc-select" style="padding:6px 12px;border-radius:10px;border:1.5px solid var(--primary);font-weight:700"
                  onchange="changeStatus('${esc(b.id)}', this.value)">
            ${STATUSES.map(s => `<option ${s === b.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
          <span class="status-badge ${statusBadgeClass(pStatus)}">Payment: ${esc(pStatus)}</span>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-gold btn-sm" onclick="switchModalTab('chat')">&#128172; Open Chat</button>
          <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; Download PDF</button>
        </div>
      </div>

      <!-- PAYMENT VERIFICATION CARD -->
      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid #dfd3fb;background:#fdfcff">
        <div style="font-weight:700;font-size:0.94rem;margin-bottom:8px;color:var(--primary)">&#128179; Payment Proof &amp; Verification</div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">
          ${shotSafe
            ? `<img src="${esc(shotSafe)}" alt="Payment screenshot" style="height:110px;border-radius:10px;border:1.5px solid var(--line);cursor:pointer" onclick="openImageModal('${esc(shotSafe)}', 'Payment Screenshot (${esc(b.id)})')" title="Click to inspect screenshot" />`
            : `<div class="hint" style="padding:14px;border:1px dashed var(--line);border-radius:10px">No screenshot uploaded yet.</div>`}
          <div style="flex:1;min-width:220px;font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:4px">
            <span><b>Method:</b> ${esc(p.method || "N/A")}</span>
            <span><b>Reference No.:</b> ${esc(p.reference || "Not submitted")}</span>
            <span><b>Amount Claimed:</b> ${inr(advancePaid)}</span>
            ${p.submittedAt ? `<span class="hint">Submitted: ${esc(p.submittedAt)}</span>` : ""}
            ${p.verifiedAt ? `<span class="hint">Verified: ${esc(p.verifiedAt)}</span>` : ""}
          </div>
        </div>
        ${shotSafe || p.reference ? `
          <div style="margin-top:12px">
            <div class="field" style="margin-bottom:10px">
              <label>Verification Note (optional)</label>
              <input id="verifyPayNote" placeholder="e.g. Received in bank account / Screenshot unclear" value="${esc(p.note || "")}" />
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-sm" onclick="verifyPayment('${esc(b.id)}', 'Paid')">&#9989; Mark as Paid</button>
              <button type="button" class="btn btn-sm btn-ghost" style="color:#b91c1c" onclick="verifyPayment('${esc(b.id)}', 'Rejected')">&#10060; Reject Proof</button>
            </div>
          </div>` : ""}
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
        <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
          <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#128100; Customer Details</div>
          <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:4px">
            <span><b>Name:</b> ${esc(b.name)}</span>
            <span><b>Phone:</b> <a href="tel:${esc(b.phone)}">${esc(b.phone)}</a></span>
            <span><b>Email:</b> <a href="mailto:${esc(b.email)}">${esc(b.email)}</a></span>
            <span><b>User ID:</b> ${esc(b.userId || "N/A")}</span>
          </div>
        </div>

        <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
          <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#128197; Event &amp; Schedule</div>
          <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:4px">
            <span><b>Date:</b> ${esc(b.date)}</span>
            <span><b>Time:</b> ${esc(b.startTime)} &mdash; ${esc(b.endTime)} (${b.hours} hours)</span>
            <span><b>Guests:</b> ${b.guests} guests</span>
            <span><b>District:</b> ${esc(b.district || "Mumbai")}</span>
            <span><b>Location:</b> ${esc(b.location)}</span>
          </div>
        </div>
      </div>

      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#127963; Venue &amp; Services</div>
        <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:6px">
          <div><b>Venue Arrangement:</b> ${esc(arrText)}</div>
          ${b.venueName ? `<div><b>Chosen Venue:</b> <b>${esc(b.venueName)}</b> ${b.venueArea ? "(" + esc(b.venueArea) + ")" : ""}</div>` : ""}
          <div style="margin-top:4px"><b>Selected Packages:</b><br/><div style="margin-top:6px">${selBadges}</div></div>
        </div>
      </div>

      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#127912; Theme &amp; Catering</div>
        <div style="font-size:0.88rem;color:#4b4866">
          <div><b>Theme:</b> ${esc(themeName)} ${theme.custom ? '<span class="pill">Custom Theme</span>' : ""}</div>
          ${themeDesc}
          ${themeImg}
          <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)">
            <b>Catering Menus:</b>
            ${(b.cateringMenus && b.cateringMenus.length)
              ? `<div style="margin-top:4px">${b.cateringMenus.map(m => `<span class="pill" style="margin-right:6px"><b>${esc(m.name)}</b>: ${esc(m.plates)} plates</span>`).join("")}</div>`
              : '<span class="hint"> None</span>'}
            <div style="margin-top:10px"><b>Customised Menu Items:</b></div>
            ${menuHtml}
          </div>
        </div>
      </div>

      ${b.notes || b.feedback ? `
      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        ${b.notes ? `<div><b>Special Requests:</b> <span style="color:#4b4866">${esc(b.notes)}</span></div>` : ""}
        ${b.feedback ? `<div style="margin-top:${b.notes ? '8px' : '0'}"><b>Customer Feedback:</b> <span style="color:#4b4866">${esc(b.feedback)}</span></div>` : ""}
      </div>` : ""}

      <div class="card" style="padding:16px;box-shadow:none;border:1.5px solid var(--line);background:#faf8fe">
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:var(--primary)">&#128176; Pricing Breakdown</div>
        ${lines}
        <div style="display:flex;justify-content:space-between;margin-top:10px;padding-top:8px;border-top:1px solid var(--line)">
          <span>Subtotal</span><b>${inr(b.breakdown && b.breakdown.subtotal)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;padding:4px 0">
          <span>GST (5%)</span><b>${inr(b.breakdown && b.breakdown.gst)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:1.15rem;margin-top:6px;padding-top:8px;border-top:2px solid var(--primary);color:var(--primary)">
          <b>Total Booking Value</b><b>${inr(b.total)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.9rem;margin-top:6px;color:#15803d">
          <span>Advance Paid / Claimed</span><b>${inr(advancePaid)}</b>
        </div>
        ${balanceDue > 0 ? `
        <div style="display:flex;justify-content:space-between;font-size:0.9rem;margin-top:2px;color:#b91c1c">
          <span>Balance Due from Customer</span><b>${inr(balanceDue)}</b>
        </div>` : ""}
      </div>
    </div>`;
}

function closeModal() {
  document.getElementById("chatModal").classList.remove("open");
  if (chatTimer) { clearInterval(chatTimer); chatTimer = null; }
  activeBooking = null;
}

async function loadMessages(forceScroll = false) {
  if (!activeBooking) return;
  const body = document.getElementById("cmChatBody");
  const badge = document.getElementById("cmChatBadge");
  try {
    const msgs = await api("/api/messages?bookingId=" + encodeURIComponent(activeBooking.id), { auth: true });
    if (badge) {
      badge.textContent = msgs.length;
      badge.style.display = msgs.length > 0 ? "inline-block" : "none";
    }
    if (!msgs.length) {
      body.innerHTML = `<div class="chat-empty"><div class="icon">&#128172;</div><h4>No messages yet</h4><p class="hint">Send a message to coordinate with the customer.</p></div>`;
      return;
    }
    const isAtBottom = body.scrollHeight - body.scrollTop <= body.clientHeight + 60;
    body.innerHTML = msgs.map(m => {
      let roleClass = "system";
      let senderName = m.sender || "Customer";
      if (m.from === "admin") { roleClass = "sent admin"; senderName = "You (Organiser)"; }
      else if (m.from === "user") { roleClass = "received user"; senderName = m.sender || "Customer"; }
      return `<div class="msg ${roleClass}">
        ${m.from !== "system" ? `<span class="who">${esc(senderName)}</span>` : ""}
        <div class="text">${esc(m.text)}</div>
        ${m.at ? `<span class="time">${esc(m.at)}</span>` : ""}
      </div>`;
    }).join("");
    if (forceScroll || isAtBottom) body.scrollTop = body.scrollHeight;
  } catch (e) {
    body.innerHTML = `<div class="msg system">Could not load chat: ${esc(e.message)}</div>`;
  }
}

async function sendMessage() {
  const input = document.getElementById("cmChatInput");
  const text = input.value.trim();
  if (!text || !activeBooking) return;
  input.value = "";
  try {
    await api("/api/messages", { method: "POST", body: { bookingId: activeBooking.id, text }, auth: true });
    await loadMessages(true);
  } catch (e) {
    toast(e.message, "error");
  }
}

function renderCatalogue(events, services) {
  document.getElementById("catalogueWrap").innerHTML = `
    <div class="card">
      <h4 style="margin-bottom:10px">Event Types (${events.length})</h4>
      ${events.map(e => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dashed var(--line);font-size:0.9rem">
        <span>${e.icon} ${esc(e.name)}</span>
        <b>${inr(Math.min(...e.budgetTiers.map(t => t.price)))} +</b></div>`).join("")}
    </div>
    <div class="card">
      <h4 style="margin-bottom:10px">Services (${services.length})</h4>
      ${services.map(s => `<div style="padding:8px 0;border-bottom:1px dashed var(--line);font-size:0.9rem">
        <div style="display:flex;justify-content:space-between"><span>${s.icon} ${esc(s.name)}</span><b>${(s.options || []).length} packages</b></div>
        <span class="hint">${esc(s.unit || "")}</span></div>`).join("")}
    </div>`;
}
