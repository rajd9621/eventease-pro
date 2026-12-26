/* ============================================================
   EventEase Pro - landing page logic
   ============================================================ */

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  renderNav();
  try {
    const [events, services, gallery] = await Promise.all([
      api("/api/events"), api("/api/services"), api("/api/gallery")
    ]);
    renderEvents(events);
    renderServices(services);
    renderGalleryPreview(gallery.slice(0, 6));
    const se = document.getElementById("statEvents");
    const ss = document.getElementById("statServices");
    if (se) se.textContent = events.length;
    if (ss) ss.textContent = services.length;
  } catch (e) {
    console.error(e);
    const g = document.getElementById("eventGrid");
    if (g) g.innerHTML = '<div class="empty-state"><div class="big">&#9888;</div><p>Could not load event catalogue. Please refresh the page.</p></div>';
  }
});

function renderEvents(events) {
  const grid = document.getElementById("eventGrid");
  grid.innerHTML = events.map(ev => {
    const from = ev.budgetTiers && ev.budgetTiers.length
      ? Math.min(...ev.budgetTiers.map(t => t.price)) : 0;
    return `
      <div class="event-card" onclick="location.href='booking.html?event=${encodeURIComponent(ev.id)}'">
        <div class="thumb" style="background-image:url('${ev.image}')">
          <div class="icon">${ev.icon}</div>
        </div>
        <div class="body">
          <h3>${esc(ev.name)}</h3>
          <p>${esc(ev.tagline)}</p>
          <div class="from">Starting from ${inr(from)}</div>
          <button>Plan ${esc(ev.name)} &rarr;</button>
        </div>
      </div>`;
  }).join("");
}

function renderServices(services) {
  const grid = document.getElementById("serviceGrid");
  grid.innerHTML = services.map(s => {
    const opts = (s.options || []).map(o => {
      const tag = o.perPlate
        ? `<span class="pill ${o.type === 'Veg' ? 'pill-veg' : 'pill-nonveg'}">${esc(o.type)}</span>`
        : `<span class="pill">${esc(o.tier)}</span>`;
      return `<li><span>${esc(o.name)} ${tag}</span><b>${inr(o.price)}${o.perPlate ? ' /plate' : ''}</b></li>`;
    }).join("");
    return `
      <div class="service-card">
        <div class="thumb" style="background-image:url('${s.image}')"></div>
        <div class="body">
          <h3>${s.icon} ${esc(s.name)}</h3>
          <div class="unit">${esc(s.unit || '')}</div>
          <ul>${opts}</ul>
        </div>
      </div>`;
  }).join("");
}

function renderGalleryPreview(items) {
  const grid = document.getElementById("galleryPreview");
  grid.innerHTML = items.map(g => `
    <div class="gallery-item" onclick="location.href='gallery.html'">
      <span class="badge-tier">${esc(g.tier)}</span>
      <img src="${g.image}" alt="${esc(g.title)}" loading="lazy" />
      <div class="overlay">
        <h4>${esc(g.title)}</h4>
        <div class="meta"><span>${esc(g.category)}</span><span>&bull;</span><span>${inr(g.price)}</span></div>
      </div>
    </div>`).join("");
}
