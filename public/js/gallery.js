/* ============================================================
   EventEase Pro - gallery page logic
   ============================================================ */

let ALL = [];
let activeCategory = "All";
let activeTier = "All";

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  renderNav();
  try {
    ALL = await api("/api/gallery");
    buildFilters();
    render();
  } catch (e) {
    document.getElementById("galleryGrid").innerHTML =
      '<div class="empty-state"><div class="big">&#9888;</div><p>Could not load gallery. Please refresh the page.</p></div>';
  }
});

function buildFilters() {
  const cats = ["All", ...new Set(ALL.map(g => g.category))];
  const tiers = ["All", "Silver", "Gold", "Platinum"];
  document.getElementById("categoryFilters").innerHTML = cats.map(c =>
    `<button class="chip ${c === activeCategory ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
  document.getElementById("tierFilters").innerHTML = tiers.map(t =>
    `<button class="chip ${t === activeTier ? 'active' : ''}" data-tier="${esc(t)}">${t === 'All' ? 'All Budgets' : t + ' Budget'}</button>`).join("");

  document.querySelectorAll("#categoryFilters .chip").forEach(b =>
    b.onclick = () => { activeCategory = b.dataset.cat; buildFilters(); render(); });
  document.querySelectorAll("#tierFilters .chip").forEach(b =>
    b.onclick = () => { activeTier = b.dataset.tier; buildFilters(); render(); });
}

function render() {
  const list = ALL.filter(g =>
    (activeCategory === "All" || g.category === activeCategory) &&
    (activeTier === "All" || g.tier === activeTier));

  const grid = document.getElementById("galleryGrid");
  if (!list.length) {
    grid.innerHTML = '<div class="empty-state"><div class="big">&#128269;</div><p>No items match this filter.</p></div>';
    return;
  }
  grid.innerHTML = list.map(g => `
    <div class="gallery-item">
      <span class="badge-tier">${esc(g.tier)}</span>
      <img src="${g.image}" alt="${esc(g.title)}" loading="lazy" />
      <div class="overlay">
        <h4>${esc(g.title)}</h4>
        <div class="meta"><span>${esc(g.category)}</span><span>&bull;</span><span>${inr(g.price)}${g.category === 'Catering' ? ' /plate' : ''}</span></div>
      </div>
    </div>`).join("");
}
