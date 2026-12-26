/* ============================================================
   EventEase Pro - customer dashboard (bookings, QR payment, queries, chat)
   ============================================================ */

let BOOKINGS = [];
let QUERIES = [];
let PAYMENT_SETTINGS = { qrImageUrl: "", upiId: "", payeeName: "", note: "" };
let activeBooking = null;
let currentTab = "details";
let chatTimer = null;
let pendingScreenshot = { dataUrl: "", name: "" };

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  renderNav();
  if (!Auth.isLoggedIn()) { location.href = "login.html"; return; }
  if (Auth.isAdmin()) { location.href = "admin.html"; return; }

  const u = Auth.user;
  document.getElementById("greeting").textContent = "Welcome, " + u.name;

  document.getElementById("dmChatSend").onclick = sendMessage;
  document.getElementById("dmChatInput").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeModal();
  });

  await loadDashboardData();
});

async function loadDashboardData() {
  const alertEl = document.getElementById("dashAlert");
  try {
    const [bList, qList, payCfg] = await Promise.all([
      api("/api/bookings", { auth: true }),
      api("/api/queries", { auth: true }),
      api("/api/settings/payment")
    ]);
    BOOKINGS = bList || [];
    QUERIES = qList || [];
    PAYMENT_SETTINGS = payCfg || PAYMENT_SETTINGS;
    renderList();
    renderMyQueries();
  } catch (e) {
    showAlert(alertEl, e.message);
  }
}

function renderList() {
  const box = document.getElementById("bookingList");
  if (!BOOKINGS.length) {
    box.innerHTML = `<div class="empty-state">
      <div class="big">&#128197;</div>
      <h3>No bookings yet</h3>
      <p>Plan your first event in Mumbai, Thane, or Palghar and it will show up here.</p>
      <a href="booking.html" class="btn" style="margin-top:16px">Book an Event &rarr;</a>
    </div>`;
    return;
  }
  box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:20px">` +
    BOOKINGS.map(b => {
      const pStatus = b.paymentStatus || "Awaiting Confirmation";
      const needsPayment = (b.status === "Confirmed" || b.status === "Completed") &&
        (pStatus === "Payment Due" || pStatus === "Rejected");
      return `
      <div class="card" style="display:flex;flex-direction:column;justify-content:space-between">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <h3 style="font-size:1.12rem">${esc(b.customEventName ? b.customEventName + " (" + b.eventName + ")" : b.eventName)}</h3>
            <span class="status status-${esc(b.status)}">${esc(b.status)}</span>
          </div>
          <div style="margin:6px 0 8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span class="status-badge ${statusBadgeClass(pStatus)}">Payment: ${esc(pStatus)}</span>
            ${b.district ? `<span class="pill">${esc(b.district)}</span>` : ""}
          </div>
          <p class="hint" style="margin:4px 0 10px">Booking ID: <b>${esc(b.id)}</b> &bull; ${esc(b.createdAt || "")}</p>
          <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:5px">
            <span>&#128205; <b>Location:</b> ${esc(b.location)}</span>
            <span>&#128197; <b>Date:</b> ${esc(b.date)} &bull; ${esc(b.startTime)}-${esc(b.endTime)} (${b.hours} hrs)</span>
            <span>&#128101; <b>Guests:</b> ${b.guests} guests</span>
          </div>
        </div>
        <div style="margin-top:16px;padding-top:12px;border-top:1px dashed var(--line)">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span class="hint">Total Amount</span>
            <b style="font-size:1.2rem;color:var(--primary)">${inr(b.total)}</b>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-sm" onclick="openBooking('${esc(b.id)}', 'details')">${needsPayment ? "&#128179; Pay Now / Details" : "&#128203; View Details"}</button>
            <button class="btn btn-sm btn-gold" onclick="openBooking('${esc(b.id)}', 'chat')">&#128172; Chat</button>
            <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; PDF</button>
          </div>
        </div>
      </div>`;
    }).join("") + `</div>`;
}

function renderMyQueries() {
  const box = document.getElementById("myQueriesList");
  if (!QUERIES.length) {
    box.innerHTML = `<div class="card"><p class="hint">You haven't sent any venue availability queries yet. You can ask about any location in Mumbai, Thane, or Palghar before booking.</p></div>`;
    return;
  }
  box.innerHTML = QUERIES.map(q => {
    const bookUrl = `booking.html?district=${encodeURIComponent(q.district)}&area=${encodeURIComponent(q.area)}${q.recommendedVenueId ? "&venueId=" + encodeURIComponent(q.recommendedVenueId) : ""}`;
    return `
      <div class="query-item">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b>${esc(q.area)}, ${esc(q.district)}</b>
            <span class="hint" style="margin-left:8px">(${esc(q.id)})</span>
          </div>
          <span class="status-badge ${statusBadgeClass(q.status)}">${esc(q.status)}</span>
        </div>
        <p class="hint" style="margin:6px 0">
          Date: ${esc(q.eventDate)} &bull; ${q.guests} guests
          ${q.suggestedVenue ? ` &bull; Suggested: ${esc(q.suggestedVenue)}` : ""}
        </p>
        ${q.message ? `<p style="font-size:0.88rem;color:#4b4866;margin:4px 0"><b>Your question:</b> ${esc(q.message)}</p>` : ""}
        ${q.adminReply
          ? `<div style="margin-top:8px;padding:10px 12px;background:#f8f5ff;border-radius:10px;font-size:0.88rem">
              <b>Organiser Reply:</b> ${esc(q.adminReply)}
            </div>`
          : `<p class="hint" style="margin-top:6px">Waiting for organiser confirmation...</p>`}
        ${q.status === "Available" ? `<div style="margin-top:10px"><a class="btn btn-sm" href="${esc(bookUrl)}">Book This Area &rarr;</a></div>` : ""}
      </div>`;
  }).join("");
}

async function openBooking(id, tab = "details") {
  activeBooking = BOOKINGS.find(b => b.id === id);
  if (!activeBooking) return;
  pendingScreenshot = { dataUrl: "", name: "" };

  try {
    PAYMENT_SETTINGS = await api("/api/settings/payment");
  } catch { /* keep cached */ }

  const b = activeBooking;
  const title = b.customEventName ? (b.customEventName + " (" + b.eventName + ")") : b.eventName;
  document.getElementById("dmTitle").textContent = title;
  document.getElementById("dmSubtitle").textContent = "Booking ID: " + b.id + " \u2022 Booked on " + (b.createdAt || "N/A");
  document.getElementById("dmChatHeadTitle").textContent = "Organiser (EventEase Team) \u2022 " + title;

  renderBookingDetails(b);

  document.getElementById("detailModal").classList.add("open");
  switchModalTab(tab);

  loadMessages(true);
  if (chatTimer) clearInterval(chatTimer);
  chatTimer = setInterval(() => loadMessages(false), 3500);
}

function switchModalTab(tab) {
  currentTab = tab;
  const detailsBtn = document.getElementById("dmTabDetailsBtn");
  const chatBtn = document.getElementById("dmTabChatBtn");
  const detailsContent = document.getElementById("dmTabDetails");
  const chatContent = document.getElementById("dmTabChat");

  if (tab === "chat") {
    detailsBtn.classList.remove("active");
    chatBtn.classList.add("active");
    detailsContent.classList.remove("active");
    chatContent.classList.add("active");
    const input = document.getElementById("dmChatInput");
    setTimeout(() => {
      input.focus();
      const body = document.getElementById("dmChatBody");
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
        <b style="font-size:0.9rem;color:var(--primary)">${esc(menuName)}</b>
        ${coursesHtml}
      </div>`;
    }).join("");
  }
  return Object.entries(menu).map(([courseName, dishes]) => {
    const list = Array.isArray(dishes) ? dishes.join(", ") : String(dishes || "");
    return `<div style="font-size:0.86rem;margin-top:4px"><b>${esc(courseName)}:</b> ${esc(list || "None")}</div>`;
  }).join("");
}

function buildPaymentSectionHtml(b) {
  const p = b.payment || {};
  const pStatus = b.paymentStatus || "Awaiting Confirmation";
  const suggestedAdv = Number(p.suggestedAdvance) || Number(b.breakdown?.advance) || Math.round((b.total || 0) * 0.3);
  const canPay = (b.status === "Confirmed" || b.status === "Completed") && pStatus !== "Paid";
  const qrUrl = safeImgUrl(PAYMENT_SETTINGS.qrImageUrl);
  const shotUrl = safeImgUrl(p.screenshotUrl);

  if (b.status === "Cancelled") {
    return `<div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
      <div style="font-weight:700;font-size:0.95rem;margin-bottom:6px;color:var(--primary)">&#128179; Payment</div>
      <p class="hint">This booking has been cancelled.</p>
    </div>`;
  }

  if (b.status === "Pending") {
    return `<div class="card" style="padding:14px;box-shadow:none;border:1.5px solid #fde68a;background:#fffbeb">
      <div style="font-weight:700;font-size:0.95rem;margin-bottom:6px;color:#92400e">&#9203; Payment Waiting for Confirmation</div>
      <p style="font-size:0.88rem;color:#78350f">Once the organiser confirms your booking request, the official payment QR code and screenshot upload form will appear right here.</p>
    </div>`;
  }

  return `<div class="card" style="padding:16px;box-shadow:none;border:1.5px solid #dfd3fb;background:#fdfcff">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
      <div style="font-weight:700;font-size:0.95rem;color:var(--primary)">&#128179; Pay via Organiser QR Code</div>
      <span class="status-badge ${statusBadgeClass(pStatus)}">${esc(pStatus)}</span>
    </div>

    ${p.note ? `<div class="alert alert-info show" style="margin-bottom:10px"><b>Organiser Note:</b> ${esc(p.note)}</div>` : ""}

    ${shotUrl ? `
      <div style="margin-bottom:12px;padding:10px 12px;background:#fff;border:1.5px solid var(--line);border-radius:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <img src="${esc(shotUrl)}" alt="Payment screenshot" style="height:76px;border-radius:8px;border:1px solid var(--line);cursor:pointer" onclick="openImageModal('${esc(shotUrl)}', 'Payment Screenshot (${esc(b.id)})')" />
        <div style="font-size:0.86rem;color:#4b4866">
          <div><b>Uploaded Proof:</b> ${esc(p.reference || "Submitted")}</div>
          <div><b>Amount:</b> ${inr(p.advance || 0)} (${esc(p.method || "UPI QR")})</div>
          ${p.submittedAt ? `<div class="hint">Submitted: ${esc(p.submittedAt)}</div>` : ""}
        </div>
      </div>` : ""}

    ${canPay ? `
      <div class="qr-panel">
        <div class="qr-preview">
          ${qrUrl
            ? `<img src="${esc(qrUrl)}" alt="Admin Payment QR" onclick="openImageModal('${esc(qrUrl)}', 'Official Payment QR')" title="Click to enlarge QR code" />`
            : `<div class="qr-placeholder">QR code not uploaded yet by organiser.<br/>Use UPI ID or contact support.</div>`}
          <div style="font-size:0.84rem;font-weight:700;color:var(--ink)">${esc(PAYMENT_SETTINGS.payeeName || "EventEase Pro")}</div>
          <div class="hint" style="word-break:break-all">UPI: <b>${esc(PAYMENT_SETTINGS.upiId || "N/A")}</b></div>
        </div>
        <div>
          ${PAYMENT_SETTINGS.note ? `<p class="hint" style="margin-bottom:10px">${esc(PAYMENT_SETTINGS.note)}</p>` : ""}
          <div id="payFormAlert" class="alert"></div>
          <div class="form-grid" style="gap:10px">
            <div class="field">
              <label>Payment Method</label>
              <select id="payMethod">
                <option value="UPI QR">UPI QR</option>
                <option value="UPI App">UPI App</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
            <div class="field">
              <label>Amount Paid (&#8377;) <span class="req">*</span></label>
              <input id="payAmount" type="number" min="1" value="${esc(p.advance || suggestedAdv)}" />
            </div>
            <div class="field full">
              <label>UPI / Transaction Reference No. <span class="req">*</span></label>
              <input id="payRef" placeholder="e.g. 432198765432" value="${esc(p.reference || "")}" />
            </div>
            <div class="field full">
              <label>Attach Payment Screenshot <span class="req">*</span></label>
              <input id="payScreenshot" type="file" accept="image/*" />
              <span class="hint">PNG, JPG, WEBP, or GIF (max 5 MB).</span>
              <div id="payShotPreview" style="margin-top:8px"></div>
            </div>
          </div>
          <button type="button" class="btn btn-sm" id="submitPaymentBtn" style="margin-top:12px" onclick="submitPayment('${esc(b.id)}')">
            ${pStatus === "Rejected" ? "Re-submit Payment Proof" : "Submit Payment Proof"}
          </button>
        </div>
      </div>` : `<p class="hint">Payment verified! Thank you for booking with EventEase Pro.</p>`}
  </div>`;
}

function wireScreenshotInput() {
  const inp = document.getElementById("payScreenshot");
  if (!inp) return;
  inp.onchange = () => {
    const file = inp.files[0];
    const prev = document.getElementById("payShotPreview");
    if (!file) {
      pendingScreenshot = { dataUrl: "", name: "" };
      if (prev) prev.innerHTML = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showAlert(document.getElementById("payFormAlert"), "Screenshot must be 5 MB or smaller.");
      inp.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingScreenshot = { dataUrl: reader.result, name: file.name };
      if (prev) prev.innerHTML = `<span class="pill" style="background:#dcfce7;color:#166534">Ready: ${esc(file.name)}</span>`;
    };
    reader.readAsDataURL(file);
  };
}

async function submitPayment(bookingId) {
  const alertEl = document.getElementById("payFormAlert");
  hideAlert(alertEl);
  const method = document.getElementById("payMethod").value;
  const advance = Number(document.getElementById("payAmount").value) || 0;
  const reference = document.getElementById("payRef").value.trim();

  if (!reference) { showAlert(alertEl, "Please enter your UPI / transaction reference number."); return; }
  if (advance <= 0) { showAlert(alertEl, "Please enter a valid payment amount."); return; }
  const existingShot = activeBooking?.payment?.screenshotUrl;
  if (!pendingScreenshot.dataUrl && !existingShot) {
    showAlert(alertEl, "Please attach a screenshot of your payment.");
    return;
  }

  const btn = document.getElementById("submitPaymentBtn");
  btn.disabled = true;
  btn.textContent = "Uploading proof...";
  try {
    const res = await api(`/api/bookings/${encodeURIComponent(bookingId)}/payment`, {
      method: "POST",
      auth: true,
      body: {
        method,
        advance,
        reference,
        screenshotDataUrl: pendingScreenshot.dataUrl,
        screenshotName: pendingScreenshot.name
      }
    });
    const updated = res.booking;
    const idx = BOOKINGS.findIndex(x => x.id === bookingId);
    if (idx >= 0) BOOKINGS[idx] = updated;
    activeBooking = updated;
    pendingScreenshot = { dataUrl: "", name: "" };
    renderList();
    renderBookingDetails(updated);
    loadMessages(false);
    toast("Payment proof submitted! Awaiting organiser verification.", "success");
  } catch (e) {
    showAlert(alertEl, e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Submit Payment Proof";
    }
  }
}

function renderBookingDetails(b) {
  const arrText = { own: "Your own place / venue", home: "Decoration at your home", arrange: "Organiser arranges venue" }[b.venueArrangement] || b.venueArrangement || "-";
  const theme = b.theme || {};
  const themeName = theme.name || "Standard Theme";
  const themeDesc = theme.description ? `<p class="hint" style="margin:4px 0 0">${esc(theme.description)}</p>` : "";
  const themeSafe = safeImgUrl(theme.imageUrl);
  const themeImg = themeSafe
    ? `<div style="margin-top:8px"><img src="${esc(themeSafe)}" alt="Theme reference" style="max-height:110px;border-radius:10px;border:1px solid var(--line);cursor:pointer" onclick="openImageModal('${esc(themeSafe)}', 'Theme Reference')" title="Click to enlarge" /></div>`
    : "";

  const sel = b.selections || {};
  const selBadges = Object.keys(sel).length
    ? Object.entries(sel).map(([k, v]) => `<span class="pill" style="margin:2px 4px 2px 0"><b>${esc(k)}:</b> ${esc(v)}</span>`).join("")
    : '<span class="hint">None</span>';

  const menuHtml = formatCustomMenuHtml(b.customMenu);
  const lines = (b.breakdown && b.breakdown.lines || []).map(l =>
    `<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:0.88rem;border-bottom:1px dashed #eee">
      <div>
        <span>${esc(l.label)}</span>
        ${l.note ? `<br/><span class="hint" style="font-size:0.78rem">${esc(l.note)}</span>` : ""}
      </div>
      <b style="white-space:nowrap;margin-left:12px">${inr(l.amount)}</b>
    </div>`).join("");

  const advancePaid = (b.payment && Number(b.payment.advance)) || 0;
  const balanceDue = Math.max(0, (b.total || 0) - advancePaid);

  document.getElementById("dmDetails").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px">

      <div style="display:flex;justify-content:space-between;align-items:center;background:#fcfaff;padding:12px 16px;border-radius:14px;border:1.5px solid var(--line);flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:0.9rem;font-weight:600">Status:</span>
          <span class="status status-${esc(b.status)}">${esc(b.status)}</span>
          <span class="status-badge ${statusBadgeClass(b.paymentStatus || "Awaiting Confirmation")}">Payment: ${esc(b.paymentStatus || "Awaiting Confirmation")}</span>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-gold btn-sm" onclick="switchModalTab('chat')">&#128172; Open Chat</button>
          <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; Download PDF</button>
        </div>
      </div>

      ${buildPaymentSectionHtml(b)}

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
        <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
          <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#128197; Date &amp; Schedule</div>
          <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:4px">
            <span><b>Date:</b> ${esc(b.date)}</span>
            <span><b>Time:</b> ${esc(b.startTime)} &mdash; ${esc(b.endTime)} (${b.hours} hours)</span>
            <span><b>Guests:</b> ${b.guests} guests</span>
            <span><b>District:</b> ${esc(b.district || "Mumbai")}</span>
            <span><b>Location:</b> ${esc(b.location)}</span>
          </div>
        </div>

        <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
          <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#128100; Contact &amp; Payment</div>
          <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:4px">
            <span><b>Name:</b> ${esc(b.name)}</span>
            <span><b>Phone:</b> ${esc(b.phone)}</span>
            <span><b>Email:</b> ${esc(b.email)}</span>
            <span><b>Payment Ref:</b> ${esc((b.payment && b.payment.reference) || "Not submitted yet")}</span>
          </div>
        </div>
      </div>

      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#127963; Venue &amp; Selected Packages</div>
        <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:6px">
          <div><b>Venue Arrangement:</b> ${esc(arrText)}</div>
          ${b.venueName ? `<div><b>Arranged Venue:</b> <b>${esc(b.venueName)}</b> ${b.venueArea ? "(" + esc(b.venueArea) + ")" : ""}</div>` : ""}
          <div style="margin-top:4px"><b>Services Selected:</b><br/><div style="margin-top:6px">${selBadges}</div></div>
        </div>
      </div>

      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#127912; Decoration Theme &amp; Catering</div>
        <div style="font-size:0.88rem;color:#4b4866">
          <div><b>Theme:</b> ${esc(themeName)} ${theme.custom ? '<span class="pill">Custom Theme</span>' : ""}</div>
          ${themeDesc}
          ${themeImg}
          <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)">
            <b>Catering Menus Selected:</b>
            ${(b.cateringMenus && b.cateringMenus.length)
              ? `<div style="margin-top:4px">${b.cateringMenus.map(m => `<span class="pill" style="margin-right:6px"><b>${esc(m.name)}</b>: ${esc(m.plates)} plates</span>`).join("")}</div>`
              : '<span class="hint"> None</span>'}
            <div style="margin-top:10px"><b>Customised Dish Selections:</b></div>
            ${menuHtml}
          </div>
        </div>
      </div>

      ${b.notes || b.feedback ? `
      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        ${b.notes ? `<div><b>Special Requests:</b> <span style="color:#4b4866">${esc(b.notes)}</span></div>` : ""}
        ${b.feedback ? `<div style="margin-top:${b.notes ? '8px' : '0'}"><b>Your Feedback:</b> <span style="color:#4b4866">${esc(b.feedback)}</span></div>` : ""}
      </div>` : ""}

      <div class="card" style="padding:16px;box-shadow:none;border:1.5px solid var(--line);background:#faf8fe">
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:var(--primary)">&#128176; Price Breakdown</div>
        ${lines}
        <div style="display:flex;justify-content:space-between;margin-top:10px;padding-top:8px;border-top:1px solid var(--line)">
          <span>Subtotal</span><b>${inr(b.breakdown && b.breakdown.subtotal)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;padding:4px 0">
          <span>GST (5%)</span><b>${inr(b.breakdown && b.breakdown.gst)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:1.15rem;margin-top:6px;padding-top:8px;border-top:2px solid var(--primary);color:var(--primary)">
          <b>Total Amount</b><b>${inr(b.total)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.9rem;margin-top:6px;color:#15803d">
          <span>Advance Recorded</span><b>${inr(advancePaid)}</b>
        </div>
        ${balanceDue > 0 ? `
        <div style="display:flex;justify-content:space-between;font-size:0.9rem;margin-top:2px;color:#b91c1c">
          <span>Balance Due</span><b>${inr(balanceDue)}</b>
        </div>` : ""}
      </div>
    </div>`;

  wireScreenshotInput();
}

function closeModal() {
  document.getElementById("detailModal").classList.remove("open");
  if (chatTimer) { clearInterval(chatTimer); chatTimer = null; }
  activeBooking = null;
}

async function loadMessages(forceScroll = false) {
  if (!activeBooking) return;
  const body = document.getElementById("dmChatBody");
  const badge = document.getElementById("dmChatBadge");
  try {
    const msgs = await api("/api/messages?bookingId=" + encodeURIComponent(activeBooking.id), { auth: true });
    if (badge) {
      badge.textContent = msgs.length;
      badge.style.display = msgs.length > 0 ? "inline-block" : "none";
    }
    if (!msgs.length) {
      body.innerHTML = `<div class="chat-empty"><div class="icon">&#128172;</div><h4>No messages yet</h4><p class="hint">Ask questions directly to the organiser.</p></div>`;
      return;
    }
    const isAtBottom = body.scrollHeight - body.scrollTop <= body.clientHeight + 60;
    body.innerHTML = msgs.map(m => {
      let roleClass = "system";
      let senderName = m.sender || "Organiser";
      if (m.from === "user") { roleClass = "sent user"; senderName = "You"; }
      else if (m.from === "admin") { roleClass = "received admin"; senderName = m.sender || "Organiser"; }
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
  const input = document.getElementById("dmChatInput");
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
