/* ============================================================
   EventEase Pro - booking page logic
   ============================================================ */

let EVENTS = [], SERVICES = [];
let currentEvent = null;
let cateringSel = {};        // { menuName: plates }
let platesTouched = {};      // { menuName: true } once the user edits it
let menuEditors = {};        // { menuName: { course: [dishes] } }
let themeState = { name: "", custom: false, description: "", imageUrl: "" };
let selectedVenue = null;
let quoteTimer = null;

document.addEventListener("DOMContentLoaded", async () => {
  renderNav();
  try {
    [EVENTS, SERVICES] = await Promise.all([api("/api/events"), api("/api/services")]);
  } catch (e) {
    showAlert(document.getElementById("bookAlert"), "Could not load data. Is the Java server running?");
    return;
  }

  buildEventSelect();
  buildServiceBlocks();
  buildThemeSelect();
  prefillUser();
  wireEvents();

  const evId = new URLSearchParams(location.search).get("event");
  if (evId && EVENTS.some(e => e.id === evId)) document.getElementById("eventSelect").value = evId;
  onEventChange();
  applyAiPlan();
});

/* ---------------- helpers ---------------- */
function guestBandMult() {
  if (!currentEvent || !currentEvent.guestBands) return 1;
  const g = Number(document.getElementById("fGuests").value) || 0;
  for (const b of currentEvent.guestBands) if (g <= b.max) return b.mult;
  return 1;
}
function multFor(id) {
  const m = currentEvent && currentEvent.serviceMultipliers ? currentEvent.serviceMultipliers[id] : 1;
  return (typeof m === "number" && m > 0) ? m : 1;
}
function adjPrice(base, id) {
  return Math.round((base * multFor(id) * guestBandMult()) / 10) * 10;
}

/* ---------------- event ---------------- */
function buildEventSelect() {
  document.getElementById("eventSelect").innerHTML =
    EVENTS.map(e => `<option value="${e.id}">${e.icon} ${esc(e.name)}</option>`).join("");
}

function onEventChange() {
  currentEvent = EVENTS.find(e => e.id === document.getElementById("eventSelect").value);
  if (!currentEvent) return;
  document.getElementById("customEventWrap").style.display = currentEvent.custom ? "block" : "none";

  document.getElementById("eventInfo").innerHTML = `
    <div class="event-info-box">
      <img src="${currentEvent.image}" alt="" />
      <div>
        <p class="hint" style="margin-bottom:8px">${esc(currentEvent.description)}</p>
        <div class="pill-row">
          ${(currentEvent.budgetTiers || []).map(t => `<span class="pill">${esc(t.name)}: ${inr(t.price)}</span>`).join("")}
        </div>
      </div>
    </div>`;

  document.getElementById("termsBox").innerHTML =
    (currentEvent.terms || []).map(t => `<li>${esc(t)}</li>`).join("");

  const p = currentEvent.pricing || {};
  document.getElementById("fGuests").value = Math.max(p.includedGuests || 50, 1);

  rebuildServiceOptions();
  updateTimeNote();
  refreshQuote();
}

/* ---------------- services ---------------- */
function buildServiceBlocks() {
  const wrap = document.getElementById("servicesWrap");
  wrap.innerHTML = SERVICES.filter(s => s.id !== "venue").map(s => {
    if (s.id === "catering") {
      return `<div class="svc-block" data-block="catering">
        <div class="svc-head">
          <h4>${s.icon} ${esc(s.name)} <span class="pill">per plate</span></h4>
          <span class="hint" data-price-hint="catering"></span>
        </div>
        <p class="hint" style="margin-bottom:10px">Tick one or more menus, then set the plates for each. Plates are split across the menus you pick.</p>
        <div class="menu-picker" data-menu-picker="catering"></div>
        <div class="hint" data-plate-note="catering" style="margin-top:8px"></div>
        <div class="svc-extra" data-extra="catering"></div>
      </div>`;
    }
    return `<div class="svc-block" data-block="${s.id}">
      <div class="svc-head">
        <h4><input type="checkbox" class="svc-check" data-svc="${s.id}" /> ${s.icon} ${esc(s.name)} <span class="pill">${esc(s.unit || "")}</span></h4>
        <span class="hint" data-price-hint="${s.id}"></span>
      </div>
      <div class="field">
        <select class="svc-select" data-svc-select="${s.id}" disabled>
          <option value="">-- not selected --</option>
        </select>
      </div>
      <div class="svc-extra" data-extra="${s.id}"></div>
    </div>`;
  }).join("");

  wrap.querySelectorAll(".svc-check").forEach(cb => {
    cb.onchange = () => {
      const id = cb.dataset.svc;
      const sel = wrap.querySelector(`[data-svc-select="${id}"]`);
      sel.disabled = !cb.checked;
      if (!cb.checked) sel.value = "";
      renderIncludes(id);
      if (id === "decoration") updateThemeCard();
      refreshQuote();
    };
  });
  wrap.querySelectorAll(".svc-select").forEach(sel => {
    sel.onchange = () => { renderIncludes(sel.dataset.svcSelect); refreshQuote(); };
  });
}

function rebuildServiceOptions() {
  SERVICES.forEach(s => {
    const sel = document.querySelector(`[data-svc-select="${s.id}"]`);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">-- not selected --</option>` +
      (s.options || []).map(o => {
        const price = adjPrice(o.price, s.id);
        return `<option value="${esc(o.name)}">${esc(o.name)} - ${inr(price)}${o.perPlate ? " / plate" : ""}${o.type ? " (" + esc(o.type) + ")" : ""}</option>`;
      }).join("");
    if (prev) sel.value = prev;
    const hint = document.querySelector(`[data-price-hint="${s.id}"]`);
    if (hint) {
      const m = multFor(s.id), b = guestBandMult();
      let t = [];
      if (m !== 1) t.push("event x" + m);
      if (b !== 1) t.push("guests x" + b);
      hint.textContent = t.length ? "adjusted (" + t.join(", ") + ")" : "";
    }
  });
  renderCatering();
  renderThemePreview();
  SERVICES.forEach(s => { if (s.id !== "catering" && s.id !== "venue") renderIncludes(s.id); });
}

function renderIncludes(serviceId) {
  const svc = SERVICES.find(s => s.id === serviceId);
  const sel = document.querySelector(`[data-svc-select="${serviceId}"]`);
  const box = document.querySelector(`[data-extra="${serviceId}"]`);
  if (!svc || !sel || !box || serviceId === "catering") return;
  const opt = (svc.options || []).find(o => o.name === sel.value);
  const items = opt && opt.menu && opt.menu.Includes;
  box.innerHTML = items ? `<ul class="menu-list">${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>` : "";
}

/* ---------------- catering: multiple menus ---------------- */
function cateringOptions() {
  const svc = SERVICES.find(s => s.id === "catering");
  return (svc && svc.options) || [];
}

function renderCatering() {
  const picker = document.querySelector('[data-menu-picker="catering"]');
  if (!picker) return;
  const guests = Number(document.getElementById("fGuests").value) || 0;

  picker.innerHTML = cateringOptions().map(o => {
    const on = cateringSel[o.name] !== undefined;
    const price = adjPrice(o.price, "catering");
    const pill = o.type === "Veg" ? "pill-veg" : "pill-nonveg";
    return `<div class="menu-row ${on ? "on" : ""}">
      <label class="menu-line">
        <input type="checkbox" class="menu-cb" data-menu="${esc(o.name)}" ${on ? "checked" : ""} />
        <span class="menu-name">${esc(o.name)}</span>
        <span class="pill ${pill}">${esc(o.type || o.tier || "")}</span>
        <span class="menu-price">${inr(price)} / plate</span>
      </label>
      ${on ? `<div class="plates-row">
        <span>Plates</span>
        <input type="number" class="plate-input" data-menu="${esc(o.name)}" min="1" value="${cateringSel[o.name]}" />
      </div>` : ""}
    </div>`;
  }).join("");

  picker.querySelectorAll(".menu-cb").forEach(cb => cb.onchange = () => toggleMenu(cb.dataset.menu));
  picker.querySelectorAll(".plate-input").forEach(inp => inp.oninput = () => {
    const v = Math.max(0, Number(inp.value) || 0);
    cateringSel[inp.dataset.menu] = v;
    platesTouched[inp.dataset.menu] = true;
    updatePlateNote();
    refreshQuote();
  });

  renderMenuEditors();
  updatePlateNote();
}

function toggleMenu(name) {
  if (cateringSel[name] !== undefined) {
    delete cateringSel[name];
    delete platesTouched[name];
    delete menuEditors[name];
  } else {
    cateringSel[name] = 0;
    const opt = cateringOptions().find(o => o.name === name);
    menuEditors[name] = {};
    if (opt && opt.menu) Object.keys(opt.menu).forEach(c => { menuEditors[name][c] = opt.menu[c].slice(); });
  }
  redistributePlates();
  renderCatering();
  refreshQuote();
}

/**
 * Splits the guest count across the selected menus. Menus the user has edited
 * by hand are left alone; the rest share whatever is left over.
 */
function redistributePlates() {
  const names = Object.keys(cateringSel);
  if (!names.length) return;
  const guests = Number(document.getElementById("fGuests").value) || 0;
  const touchedSum = names.filter(n => platesTouched[n]).reduce((s, n) => s + cateringSel[n], 0);
  const free = names.filter(n => !platesTouched[n]);
  if (!free.length) return;
  const remaining = Math.max(0, guests - touchedSum);
  const each = Math.max(1, Math.floor(remaining / free.length));
  let rem = remaining - each * free.length;
  free.forEach((n, i) => { cateringSel[n] = each + (i === 0 ? Math.max(0, rem) : 0); });
}

function updatePlateNote() {
  const note = document.querySelector('[data-plate-note="catering"]');
  if (!note) return;
  const guests = Number(document.getElementById("fGuests").value) || 0;
  const total = Object.values(cateringSel).reduce((s, v) => s + v, 0);
  const n = Object.keys(cateringSel).length;
  if (!n) { note.textContent = ""; return; }
  const ok = total === guests;
  note.innerHTML = `Total plates: <b>${total}</b> of ${guests} guests` +
    (ok ? ' <span style="color:#15803d">(matches)</span>'
        : ' <span style="color:#b45309">(adjust so it matches your guest count)</span>');
}

function renderMenuEditors() {
  const box = document.querySelector('[data-extra="catering"]');
  if (!box) return;
  const names = Object.keys(cateringSel);
  if (!names.length) { box.innerHTML = ""; return; }

  box.innerHTML = `<div class="menu-editor">
    <div class="menu-editor-head"><b>Customise your menu</b>
      <span class="hint">Add or remove dishes for each selected menu.</span></div>
    ${names.map(name => `
      <div class="menu-editor-group">
        <div class="menu-editor-title">${esc(name)}</div>
        <div class="menu-courses">
          ${Object.keys(menuEditors[name] || {}).map(course => `
            <div class="menu-course" data-m="${esc(name)}" data-c="${esc(course)}">
              <div class="course-title">${esc(course)}</div>
              <div class="dish-chips">
                ${(menuEditors[name][course] || []).map(d => `<span class="dish-chip">${esc(d)}<button class="dish-x" data-m="${esc(name)}" data-c="${esc(course)}" data-d="${esc(d)}">&times;</button></span>`).join("")}
              </div>
              <div class="add-dish-row">
                <input class="dish-input" data-m="${esc(name)}" data-c="${esc(course)}" placeholder="Add a dish" />
                <button class="btn btn-sm add-dish-btn" data-m="${esc(name)}" data-c="${esc(course)}">Add</button>
              </div>
            </div>`).join("")}
        </div>
      </div>`).join("")}
  </div>`;

  box.querySelectorAll(".dish-x").forEach(b => b.onclick = () => {
    const m = b.dataset.m, c = b.dataset.c, d = b.dataset.d;
    menuEditors[m][c] = menuEditors[m][c].filter(x => x !== d);
    renderMenuEditors();
  });
  box.querySelectorAll(".add-dish-btn").forEach(b => b.onclick = () => {
    const m = b.dataset.m, c = b.dataset.c;
    const inp = box.querySelector(`.dish-input[data-m="${CSS.escape(m)}"][data-c="${CSS.escape(c)}"]`);
    const v = inp.value.trim();
    if (!v) return;
    menuEditors[m][c].push(v);
    renderMenuEditors();
  });
}

/* ---------------- venue arrangement + finder ---------------- */
function updateVenueVisibility() {
  const arr = document.querySelector('input[name="venueArrangement"]:checked').value;
  document.getElementById("venueCard").style.display = arr === "arrange" ? "" : "none";
  if (arr !== "arrange") { selectedVenue = null; renderVenueResults([]); }
}

async function findVenues() {
  const area = document.getElementById("venueArea").value.trim();
  const guests = Number(document.getElementById("fGuests").value) || 0;
  const box = document.getElementById("venueResults");
  box.innerHTML = '<p class="hint">Looking for venues that can host your guests...</p>';
  try {
    const res = await api(`/api/venues?guests=${guests}&area=${encodeURIComponent(area)}`);
    renderVenueResults(res.venues || []);
  } catch (e) {
    box.innerHTML = `<p class="hint" style="color:#b91c1c">${esc(e.message)}</p>`;
  }
}

function renderVenueResults(list) {
  const box = document.getElementById("venueResults");
  if (!list.length) { box.innerHTML = '<p class="hint">No venues matched. Try a different area or fewer guests.</p>'; return; }
  const guests = Number(document.getElementById("fGuests").value) || 0;
  box.innerHTML = `<div class="venue-grid">` + list.map(v => {
    const price = Math.round((v.basePrice * multFor("venue") * guestBandMult()) / 10) * 10;
    const sel = selectedVenue && selectedVenue.id === v.id;
    return `<div class="venue-card ${sel ? "on" : ""}" data-vid="${esc(v.id)}">
      <div class="venue-thumb" style="background-image:url('${v.image}')">
        <span class="badge-tier">${esc(v.tier)}</span>
      </div>
      <div class="venue-body">
        <h4>${esc(v.name)}</h4>
        <p class="hint">${esc(v.area)}, ${esc(v.city)} &bull; holds ${v.capacity}</p>
        <div class="pill-row" style="margin:6px 0">
          ${v.areaMatch ? '<span class="pill" style="background:#dcfce7;color:#15803d">Near you</span>' : ''}
          <span class="pill">Available</span>
        </div>
        <div class="venue-price">${inr(price)}</div>
        <button class="btn btn-sm ${sel ? 'btn-gold' : ''}">${sel ? "Selected" : "Select this venue"}</button>
      </div>
    </div>`;
  }).join("") + `</div>`;

  box.querySelectorAll(".venue-card").forEach(card => card.querySelector("button").onclick = () => {
    const id = card.dataset.vid;
    selectedVenue = (selectedVenue && selectedVenue.id === id) ? null : list.find(v => v.id === id);
    renderVenueResults(list);
    refreshQuote();
  });
}

/* ---------------- theme ---------------- */
function themeList() {
  const svc = SERVICES.find(s => s.id === "decoration");
  return (svc && svc.themes) || [];
}

function buildThemeSelect() {
  document.getElementById("themeSelect").innerHTML =
    themeList().map(t => `<option value="${esc(t.name)}">${esc(t.name)}</option>`).join("");
}

function updateThemeCard() {
  const checked = document.querySelector('.svc-check[data-svc="decoration"]');
  const on = checked && checked.checked;
  document.getElementById("themeCard").style.display = on ? "" : "none";
  onThemeChange();
}

function renderThemePreview() {
  const box = document.getElementById("themePreviewBox");
  if (!box) return;
  const t = themeList().find(x => x.name === document.getElementById("themeSelect").value);
  if (!t || !t.image) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="theme-preview">
      <img src="${t.image}" alt="${esc(t.name)}" />
      <p class="hint" style="margin-top:8px">${esc(t.desc || "")}</p>
    </div>`;
}

function onThemeChange() {
  const val = document.getElementById("themeSelect").value;
  const isCustom = val.toLowerCase().includes("custom");
  document.getElementById("customThemeWrap").style.display = isCustom ? "block" : "none";
  themeState.name = val;
  themeState.custom = isCustom;
  renderThemePreview();
  refreshQuote();
}

async function onThemeFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  const prev = document.getElementById("themePreview");
  prev.innerHTML = '<span class="hint">Uploading image...</span>';
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const res = await api("/api/upload", { method: "POST", auth: true, body: { name: file.name, dataUrl: reader.result } });
      themeState.imageUrl = res.url;
      prev.innerHTML = `<img src="${res.url}" alt="theme" style="max-width:220px;border-radius:12px;border:1.5px solid var(--line)" />`;
    } catch (err) {
      prev.innerHTML = `<span class="hint" style="color:#b91c1c">${esc(err.message)}</span>`;
    }
  };
  reader.readAsDataURL(file);
}

/* ---------------- pricing ---------------- */
function currentSelections() {
  const sel = {};
  SERVICES.forEach(s => {
    if (s.id === "venue" || s.id === "catering") return;
    const cb = document.querySelector(`.svc-check[data-svc="${s.id}"]`);
    const dd = document.querySelector(`[data-svc-select="${s.id}"]`);
    if (cb && cb.checked && dd && dd.value) sel[s.id] = dd.value;
  });
  return sel;
}

function currentCateringMenus() {
  return Object.entries(cateringSel).map(([name, plates]) => ({ name, plates }));
}

function hoursBetween(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins <= 0) mins += 1440;
  return Math.max(1, Math.round(mins / 60));
}

function updateTimeNote() {
  const h = hoursBetween(document.getElementById("fStart").value, document.getElementById("fEnd").value);
  const inc = currentEvent && currentEvent.pricing ? currentEvent.pricing.includedHours : 0;
  const extra = Math.max(0, h - inc);
  document.getElementById("timeNote").textContent =
    `Duration: ${h} hour(s). Included: ${inc} hour(s).` +
    (extra > 0 ? ` Extra ${extra} hour(s) will be charged and catering charges rise.` : " No time-extension charge.");
}

function refreshQuote() {
  clearTimeout(quoteTimer);
  quoteTimer = setTimeout(async () => {
    if (!currentEvent) return;
    const arr = document.querySelector('input[name="venueArrangement"]:checked').value;
    const body = {
      eventId: currentEvent.id,
      guests: Number(document.getElementById("fGuests").value) || 0,
      hours: hoursBetween(document.getElementById("fStart").value, document.getElementById("fEnd").value),
      venueArrangement: arr,
      venueId: (arr === "arrange" && selectedVenue) ? selectedVenue.id : "",
      customTheme: themeState.custom,
      selections: currentSelections(),
      cateringMenus: currentCateringMenus()
    };
    try { renderSummary(await api("/api/quote", { method: "POST", body })); } catch (e) { /* ignore */ }
  }, 220);
}

function renderSummary(q) {
  const linesEl = document.getElementById("summaryLines");
  const totEl = document.getElementById("summaryTotals");
  if (!q || !q.lines || !q.lines.length) {
    linesEl.innerHTML = '<p class="empty">Choose an event and services to see the price.</p>';
    totEl.innerHTML = ""; return;
  }
  linesEl.innerHTML = q.lines.map(l => `
    <div class="line">
      <span class="lbl">${esc(l.label)}${l.note ? `<small>${esc(l.note)}</small>` : ""}</span>
      <b>${inr(l.amount)}</b>
    </div>`).join("");
  totEl.innerHTML = `
    <div class="line"><span>Subtotal</span><b>${inr(q.subtotal)}</b></div>
    <div class="line"><span>GST (5%)</span><b>${inr(q.gst)}</b></div>
    <div class="total"><span>Total</span><span>${inr(q.total)}</span></div>
    <div class="advance">Advance to pay now (30%): <b>${inr(q.advance)}</b></div>`;

  const adv = document.getElementById("fPayAdvance");
  if (adv && !adv.dataset.touched) adv.value = q.advance;
  const hint = document.getElementById("advanceHint");
  if (hint) hint.textContent = "Suggested advance: " + inr(q.advance);
}

/* ---------------- wiring ---------------- */
function wireEvents() {
  document.getElementById("eventSelect").onchange = onEventChange;
  ["fStart", "fEnd"].forEach(id => document.getElementById(id).onchange = () => { updateTimeNote(); refreshQuote(); });
  document.getElementById("fGuests").oninput = () => { redistributePlates(); renderCatering(); refreshQuote(); };
  document.getElementById("fLocation").oninput = () => {
    const va = document.getElementById("venueArea");
    if (va && !va.value) va.value = document.getElementById("fLocation").value;
  };

  document.querySelectorAll('input[name="venueArrangement"]').forEach(r => r.onchange = () => {
    updateVenueVisibility(); refreshQuote();
  });
  document.getElementById("findVenues").onclick = findVenues;

  document.getElementById("themeSelect").onchange = onThemeChange;
  document.getElementById("themeDesc").oninput = () => { themeState.description = document.getElementById("themeDesc").value; };
  document.getElementById("themeFile").onchange = onThemeFile;

  const adv = document.getElementById("fPayAdvance");
  adv.oninput = () => { adv.dataset.touched = "1"; };

  document.getElementById("submitBtn").onclick = submitBooking;
}

function prefillUser() {
  const u = Auth.user;
  if (!u) return;
  document.getElementById("fName").value = u.name || "";
  document.getElementById("fEmail").value = u.email || "";
  document.getElementById("fPhone").value = u.phone || "";
}

/* ---------------- AI plan ---------------- */
function applyAiPlan() {
  let plan;
  try { plan = JSON.parse(localStorage.getItem("ee_ai_plan") || "null"); } catch (e) { plan = null; }
  if (!plan) return;
  localStorage.removeItem("ee_ai_plan");

  if (plan.eventId && EVENTS.some(e => e.id === plan.eventId)) {
    document.getElementById("eventSelect").value = plan.eventId;
    onEventChange();
  }
  if (plan.guests) document.getElementById("fGuests").value = plan.guests;

  const sel = plan.selections || {};
  Object.entries(sel).forEach(([sid, opt]) => {
    if (sid === "venue") {
      const r = document.querySelector('input[name="venueArrangement"][value="arrange"]');
      if (r) r.checked = true;
      updateVenueVisibility();
      return;
    }
    if (sid === "catering") {
      const o = cateringOptions().find(x => x.name === opt);
      if (o) { toggleMenu(opt); }
      return;
    }
    const cb = document.querySelector(`.svc-check[data-svc="${sid}"]`);
    const dd = document.querySelector(`[data-svc-select="${sid}"]`);
    if (!cb || !dd) return;
    cb.checked = true; dd.disabled = false;
    if (Array.prototype.some.call(dd.options, o => o.value === opt)) dd.value = opt;
    renderIncludes(sid);
    if (sid === "decoration") updateThemeCard();
  });

  if (plan.theme) {
    const ts = document.getElementById("themeSelect");
    if (Array.prototype.some.call(ts.options, o => o.value === plan.theme)) { ts.value = plan.theme; onThemeChange(); }
  }
  refreshQuote();
  showAlert(document.getElementById("bookAlert"), "Filled in from your AI plan. Please review the details and confirm.", "info");
}

/* ---------------- submit ---------------- */
async function submitBooking() {
  const alertEl = document.getElementById("bookAlert");
  hideAlert(alertEl);

  if (!Auth.isLoggedIn()) {
    showAlert(alertEl, "Please log in first to complete your booking. Redirecting...", "info");
    setTimeout(() => location.href = "login.html", 1200);
    return;
  }
  if (!document.getElementById("fAccept").checked) {
    showAlert(alertEl, "Please accept the Terms & Conditions to continue."); return;
  }
  const arr = document.querySelector('input[name="venueArrangement"]:checked').value;
  if (arr === "arrange" && !selectedVenue) {
    showAlert(alertEl, "Please search and select a venue (or choose 'I have my own place')."); return;
  }
  const customEventName = document.getElementById("customEventName").value.trim();
  if (currentEvent.custom && !customEventName) {
    showAlert(alertEl, "Please tell us what kind of event you want to plan."); return;
  }

  const payload = {
    name: document.getElementById("fName").value.trim(),
    email: document.getElementById("fEmail").value.trim(),
    phone: document.getElementById("fPhone").value.trim(),
    location: document.getElementById("fLocation").value.trim(),
    eventId: currentEvent.id,
    customEventName, customEventDescription: document.getElementById("customEventDescription").value.trim(),
    venueArrangement: arr,
    venueId: (arr === "arrange" && selectedVenue) ? selectedVenue.id : "",
    date: document.getElementById("fDate").value,
    startTime: document.getElementById("fStart").value,
    endTime: document.getElementById("fEnd").value,
    guests: Number(document.getElementById("fGuests").value) || 0,
    selections: currentSelections(),
    cateringMenus: currentCateringMenus(),
    theme: { name: themeState.name, custom: themeState.custom, description: document.getElementById("themeDesc").value.trim(), imageUrl: themeState.imageUrl },
    customMenu: menuEditors,
    notes: document.getElementById("fNotes").value.trim(),
    feedback: document.getElementById("fFeedback").value.trim(),
    acceptedTerms: true,
    payment: {
      method: document.getElementById("fPayMethod").value,
      reference: document.getElementById("fPayRef").value.trim(),
      advance: Number(document.getElementById("fPayAdvance").value) || 0
    }
  };

  if (!payload.name || !payload.phone || !payload.email || !payload.location || !payload.date) {
    showAlert(alertEl, "Please fill in name, email, phone, location and date."); return;
  }

  try {
    const res = await api("/api/bookings", { method: "POST", body: payload, auth: true });
    const b = res.booking;
    document.getElementById("successMsg").textContent = "Your booking request has been sent to the organiser.";
    document.getElementById("successDetails").innerHTML = `
      <div class="line"><span>Booking ID</span><b>${esc(b.id)}</b></div>
      <div class="line"><span>Event</span><b>${esc(b.eventName)}</b></div>
      <div class="line"><span>Date</span><b>${esc(b.date)} (${esc(b.startTime)}-${esc(b.endTime)})</b></div>
      <div class="line"><span>Guests</span><b>${b.guests}</b></div>
      <div class="line" style="font-size:1.1rem"><span>Total</span><b>${inr(b.total)}</b></div>`;
    document.getElementById("successPdfBtn").onclick = () => downloadBookingPdf(b.id);
    document.getElementById("successModal").classList.add("open");
    window.scrollTo(0, 0);
  } catch (err) {
    showAlert(alertEl, err.message);
  }
}
