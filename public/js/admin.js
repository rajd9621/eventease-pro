/* ============================================================
   EventEase Pro - admin dashboard (bookings + view + chat)
   ============================================================ */

let BOOKINGS = [];
let activeBooking = null;
let currentTab = "details";
let chatTimer = null;
const STATUSES = ["Pending", "Confirmed", "Completed", "Cancelled"];

document.addEventListener("DOMContentLoaded", () => {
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

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeModal();
  });

  loadAll();
});

async function loadAll() {
  const alertEl = document.getElementById("adminAlert");
  try {
    const [stats, bookings, events, services] = await Promise.all([
      api("/api/admin/stats", { auth: true }),
      api("/api/bookings", { auth: true }),
      api("/api/events"),
      api("/api/services")
    ]);
    renderStats(stats);
    BOOKINGS = bookings;
    renderBookings();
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
    <div class="stat-card"><div class="num">${inr(s.revenue)}</div><div class="lbl">Total Value</div></div>
    <div class="stat-card"><div class="num">${s.users}</div><div class="lbl">Users</div></div>
    <div class="stat-card"><div class="num">${s.events}</div><div class="lbl">Event Types</div></div>`;
}

function renderBookings() {
  const body = document.getElementById("bookingsBody");
  if (!BOOKINGS.length) {
    body.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="big">&#128203;</div><p>No bookings yet.</p></div></td></tr>`;
    return;
  }
  body.innerHTML = BOOKINGS.map(b => `
    <tr>
      <td><b>${esc(b.id)}</b><br/><span class="hint">${esc(b.createdAt || "")}</span></td>
      <td><b>${esc(b.name)}</b><br/><span class="hint">${esc(b.phone)}<br/>${esc(b.email)}</span></td>
      <td>${esc(b.customEventName ? b.customEventName + " (" + b.eventName + ")" : b.eventName)}<br/><span class="hint">${esc(b.date)} &bull; ${esc(b.startTime)}-${esc(b.endTime)}</span></td>
      <td>${b.guests}</td>
      <td><b>${inr(b.total)}</b></td>
      <td>
        <select class="svc-select" style="padding:6px 10px;border-radius:10px;border:1.5px solid var(--line)"
                onchange="changeStatus('${esc(b.id)}', this.value)">
          ${STATUSES.map(s => `<option ${s === b.status ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </td>
      <td style="white-space:nowrap">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-sm" onclick="openBookingModal('${esc(b.id)}', 'details')">&#128203; View</button>
          <button class="btn btn-sm btn-gold" onclick="openBookingModal('${esc(b.id)}', 'chat')">&#128172; Chat</button>
          <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; PDF</button>
        </div>
      </td>
    </tr>`).join("");
}

async function changeStatus(id, status) {
  try {
    await api("/api/bookings/" + encodeURIComponent(id) + "/status", { method: "POST", body: { status }, auth: true });
    const b = BOOKINGS.find(x => x.id === id);
    if (b) b.status = status;
    const stats = await api("/api/admin/stats", { auth: true });
    renderStats(stats);
    renderBookings();
    if (activeBooking && activeBooking.id === id) {
      activeBooking.status = status;
      renderBookingDetails(activeBooking);
      loadMessages(false);
    }
  } catch (e) {
    alert(e.message);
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

// Backward compatibility if called as openChat
function openChat(id) {
  openBookingModal(id, "chat");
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
        <b style="font-size:0.9rem;color:var(--primary)">${esc(menuName)}</b>
        ${coursesHtml}
      </div>`;
    }).join("");
  } else {
    return Object.entries(menu).map(([courseName, dishes]) => {
      const list = Array.isArray(dishes) ? dishes.join(", ") : String(dishes || "");
      return `<div style="font-size:0.86rem;margin-top:4px"><b>${esc(courseName)}:</b> ${esc(list || "None")}</div>`;
    }).join("");
  }
}

function renderBookingDetails(b) {
  const arrText = { own: "Customer's own place / venue", home: "Decorate customer's home", arrange: "Organiser arranges venue" }[b.venueArrangement] || b.venueArrangement || "-";
  const theme = b.theme || {};
  const themeName = theme.name || "Standard Theme";
  const themeDesc = theme.description ? `<p class="hint" style="margin:4px 0 0">${esc(theme.description)}</p>` : "";
  const themeImg = theme.imageUrl
    ? `<div style="margin-top:8px"><img src="${esc(theme.imageUrl)}" alt="Theme reference" style="max-height:120px;border-radius:10px;border:1px solid var(--line);cursor:pointer" onclick="window.open('${esc(theme.imageUrl)}')" title="Click to open full reference image" /><br/><a href="${esc(theme.imageUrl)}" target="_blank" style="font-size:0.82rem">View full image &rarr;</a></div>`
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

  document.getElementById("cmDetails").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px">

      <!-- Status Bar + Controls -->
      <div style="display:flex;justify-content:space-between;align-items:center;background:#fcfaff;padding:12px 16px;border-radius:14px;border:1.5px solid var(--line);flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:10px">
          <span style="font-size:0.9rem;font-weight:700">Booking Status:</span>
          <select class="svc-select" style="padding:6px 12px;border-radius:10px;border:1.5px solid var(--primary);font-weight:700"
                  onchange="changeStatus('${esc(b.id)}', this.value)">
            ${STATUSES.map(s => `<option ${s === b.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-gold btn-sm" onclick="switchModalTab('chat')">&#128172; Open Chat</button>
          <button class="btn btn-sm btn-ghost" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; Download PDF</button>
        </div>
      </div>

      <!-- Customer & Schedule Grid -->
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
            <span><b>Location:</b> ${esc(b.location)}</span>
          </div>
        </div>
      </div>

      <!-- Venue & Services -->
      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        <div style="font-weight:700;font-size:0.92rem;margin-bottom:8px;color:var(--primary)">&#127963; Venue &amp; Services</div>
        <div style="font-size:0.88rem;color:#4b4866;display:flex;flex-direction:column;gap:6px">
          <div><b>Venue Arrangement:</b> ${esc(arrText)}</div>
          ${b.venueName ? `<div><b>Chosen Venue:</b> <b>${esc(b.venueName)}</b> ${b.venueArea ? "(" + esc(b.venueArea) + ")" : ""}</div>` : ""}
          <div style="margin-top:4px"><b>Selected Packages:</b><br/><div style="margin-top:6px">${selBadges}</div></div>
        </div>
      </div>

      <!-- Theme & Catering -->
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

      <!-- Special Requests & Feedback -->
      ${b.notes || b.feedback ? `
      <div class="card" style="padding:14px;box-shadow:none;border:1.5px solid var(--line)">
        ${b.notes ? `<div><b>Special Requests:</b> <span style="color:#4b4866">${esc(b.notes)}</span></div>` : ""}
        ${b.feedback ? `<div style="margin-top:${b.notes ? '8px' : '0'}"><b>Customer Feedback:</b> <span style="color:#4b4866">${esc(b.feedback)}</span></div>` : ""}
      </div>` : ""}

      <!-- Payment & Price Breakdown -->
      <div class="card" style="padding:16px;box-shadow:none;border:1.5px solid var(--line);background:#faf8fe">
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:var(--primary)">&#128176; Pricing &amp; Payment</div>
        <div style="font-size:0.88rem;color:#4b4866;margin-bottom:10px">
          <b>Payment Method:</b> ${esc((b.payment && b.payment.method) || "N/A")}
          ${b.payment && b.payment.reference ? ` &bull; <b>Reference:</b> ${esc(b.payment.reference)}` : ""}
        </div>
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
          <span>Advance Paid</span><b>${inr(advancePaid)}</b>
        </div>
        ${balanceDue > 0 ? `
        <div style="display:flex;justify-content:space-between;font-size:0.9rem;margin-top:2px;color:#b91c1c">
          <span>Balance Due from Customer</span><b>${inr(balanceDue)}</b>
        </div>` : ""}
      </div>

      <!-- Actions -->
      <div style="display:flex;gap:12px;justify-content:flex-end;flex-wrap:wrap">
        <button class="btn btn-gold" onclick="switchModalTab('chat')">&#128172; Chat with Customer</button>
        <button class="btn" onclick="downloadBookingPdf('${esc(b.id)}')">&#11015; Download Booking PDF</button>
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
      body.innerHTML = `
        <div class="chat-empty">
          <div class="icon">&#128172;</div>
          <h4>No messages yet</h4>
          <p class="hint">Send a message to update or coordinate with the customer.</p>
        </div>`;
      return;
    }

    const isAtBottom = body.scrollHeight - body.scrollTop <= body.clientHeight + 60;

    body.innerHTML = msgs.map(m => {
      let roleClass = "system";
      let senderName = m.sender || "Customer";
      if (m.from === "admin") {
        roleClass = "sent admin";
        senderName = "You (Organiser)";
      } else if (m.from === "user") {
        roleClass = "received user";
        senderName = m.sender || "Customer";
      }

      return `
        <div class="msg ${roleClass}">
          ${m.from !== "system" ? `<span class="who">${esc(senderName)}</span>` : ""}
          <div class="text">${esc(m.text)}</div>
          ${m.at ? `<span class="time">${esc(m.at)}</span>` : ""}
        </div>`;
    }).join("");

    if (forceScroll || isAtBottom) {
      body.scrollTop = body.scrollHeight;
    }
  } catch (e) {
    body.innerHTML = `<div class="msg system">Could not load the chat: ${esc(e.message)}<br/>` +
      `If you restarted the server, please log in again.</div>`;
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
    alert(e.message);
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
