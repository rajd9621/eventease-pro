/* ============================================================
   EventEase Pro - AI Event Planner (Mumbai, Thane & Palghar)
   ============================================================ */

let lastPlan = null;

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  renderNav();
  try {
    const s = await api("/api/ai/status");
    const el = document.getElementById("aiStatus");
    if (s.configured) {
      el.className = "ai-status live";
      el.innerHTML = "&#129302; <b>AI Planner is live</b> &mdash; recommendations grounded in Mumbai, Thane &amp; Palghar venues";
    } else {
      el.style.display = "none";
    }
  } catch { /* ignore */ }

  document.querySelectorAll(".ai-eg").forEach(b => b.onclick = () => {
    document.getElementById("aiPrompt").value = b.textContent.trim();
  });
  document.getElementById("aiGenerate").onclick = generate;
});

async function generate() {
  const alertEl = document.getElementById("aiAlert");
  hideAlert(alertEl);
  const prompt = document.getElementById("aiPrompt").value.trim();
  if (!prompt) { showAlert(alertEl, "Please describe the event you want to plan."); return; }

  const btn = document.getElementById("aiGenerate");
  btn.disabled = true;
  btn.textContent = "Thinking...";
  document.getElementById("aiResult").innerHTML =
    '<div class="card"><p class="hint">The planner is preparing your event plan...</p></div>';

  try {
    const plan = await api("/api/ai/plan", {
      method: "POST",
      body: {
        prompt,
        location: document.getElementById("aiLocation").value.trim(),
        guests: Number(document.getElementById("aiGuests").value) || 0,
        budget: document.getElementById("aiBudget").value.trim()
      }
    });
    lastPlan = plan;
    render(plan);
  } catch (e) {
    document.getElementById("aiResult").innerHTML = "";
    showAlert(alertEl, e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = "&#10024; Generate My Plan";
  }
}

function render(p) {
  const box = document.getElementById("aiResult");
  const est = p.estimate || {};
  const sel = p.selections || {};

  const selRows = Object.keys(sel).map(k =>
    `<div class="line"><span class="lbl">${esc(cap(k))}</span><b>${esc(sel[k])}</b></div>`).join("");

  const lines = (est.lines || []).map(l =>
    `<div class="line"><span class="lbl">${esc(l.label)}${l.note ? `<small>${esc(l.note)}</small>` : ""}</span><b>${inr(l.amount)}</b></div>`).join("");

  const steps = (p.plan || []).map(s => `<li>${esc(s)}</li>`).join("");
  const tips = (p.tips || []).map(s => `<li>${esc(s)}</li>`).join("");

  const badge = p.source === "ai"
    ? `<span class="pill" style="background:#dcfce7;color:#15803d">AI Recommendation</span>`
    : `<span class="pill" style="background:#fef3c7;color:#b45309">Built-in Planner</span>`;

  box.innerHTML = `
    <div class="ai-layout">
      <div>
        <div class="card" style="margin-bottom:20px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <h3 style="margin:0">Recommended: ${esc(p.eventName)}</h3>
            ${badge}
          </div>
          ${p.reason ? `<p class="hint" style="margin-top:8px">${esc(p.reason)}</p>` : ""}
          ${p.warning ? `<div class="alert alert-info show" style="margin-top:12px">${esc(p.warning)}</div>` : ""}
          <div class="pill-row" style="margin-top:12px">
            <span class="pill">${p.guests} guests</span>
            <span class="pill">${p.hours} hours</span>
            ${p.district ? `<span class="pill">${esc(p.district)} District</span>` : ""}
            ${p.recommendedVenueName ? `<span class="pill">Venue: ${esc(p.recommendedVenueName)}</span>` : ""}
            ${p.theme ? `<span class="pill">Theme: ${esc(p.theme)}</span>` : ""}
          </div>
          ${p.recommendedArea ? `<p class="hint" style="margin-top:10px">&#128205; Suggested Area: <b>${esc(p.recommendedArea)}</b></p>` : ""}
        </div>

        <div class="card" style="margin-bottom:20px">
          <h3 class="card-title">Services chosen for you</h3>
          ${selRows || '<p class="hint">No services selected.</p>'}
        </div>

        ${steps ? `<div class="card" style="margin-bottom:20px">
          <h3 class="card-title">Your plan</h3>
          <ul class="ai-list">${steps}</ul>
        </div>` : ""}

        ${tips ? `<div class="card">
          <h3 class="card-title">Good to know</h3>
          <ul class="ai-list">${tips}</ul>
        </div>` : ""}
      </div>

      <div class="summary card">
        <h3>Instant Cost Estimate</h3>
        <p class="hint" style="margin-bottom:12px">Calculated by our pricing engine for your event choices.</p>
        ${lines}
        <div class="line" style="margin-top:8px"><span>Subtotal</span><b>${inr(est.subtotal)}</b></div>
        <div class="line"><span>GST (5%)</span><b>${inr(est.gst)}</b></div>
        <div class="total"><span>Total</span><span>${inr(est.total)}</span></div>
        <div class="advance">Suggested advance after confirmation (30%): <b>${inr(est.advance)}</b></div>
        <button class="btn btn-lg" style="margin-top:16px" onclick="applyPlan()">Use This Plan in Booking &rarr;</button>
        <p class="hint" style="margin-top:8px;text-align:center">This fills the booking form with your event, area, and venue.</p>
      </div>
    </div>`;
  window.scrollTo({ top: box.offsetTop - 60, behavior: "smooth" });
}

function applyPlan() {
  if (!lastPlan) return;
  localStorage.setItem("ee_ai_plan", JSON.stringify({
    eventId: lastPlan.eventId,
    guests: lastPlan.guests,
    hours: lastPlan.hours,
    district: lastPlan.district || "Mumbai",
    recommendedVenueId: lastPlan.recommendedVenueId || "",
    recommendedArea: lastPlan.recommendedArea || "",
    selections: lastPlan.selections || {},
    theme: lastPlan.theme || ""
  }));
  location.href = "booking.html?event=" + encodeURIComponent(lastPlan.eventId) + "&fromAi=1";
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
