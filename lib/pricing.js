import { str } from "./store.js";

export const GST_RATE = 0.05;

/**
 * Port of Pricing.java.
 * Preserves exact line labels, notes, rounding, guest band multipliers, and totals.
 */
export function calculate(
  event,
  services,
  selections,
  cateringMenus,
  venue,
  guests,
  hours,
  venueArrangement = "arrange",
  customTheme = false
) {
  const lines = [];
  const rules = event && isObj(event.pricing) ? event.pricing : {};
  const mults = event && isObj(event.serviceMultipliers) ? event.serviceMultipliers : {};

  let subtotal = 0;

  // 1. Base organiser charge
  const basePrice = num(rules.basePrice, 0);
  subtotal += basePrice;
  lines.push(line(`Organiser base charge (${str(event.name)})`, basePrice, ""));

  // 2. Extra guests
  const includedGuests = Math.trunc(num(rules.includedGuests, 0));
  const perGuestCharge = num(rules.perGuestCharge, 0);
  const extraGuests = Math.max(0, guests - includedGuests);
  const extraGuestCost = extraGuests * perGuestCharge;
  if (extraGuestCost > 0) {
    subtotal += extraGuestCost;
    lines.push(line(`Extra guests (${extraGuests} x Rs.${fmt(perGuestCharge)})`, extraGuestCost, ""));
  }

  // 3. Time extension
  const includedHours = Math.trunc(num(rules.includedHours, 0));
  const perExtraHour = num(rules.perExtraHour, 0);
  const extraHours = Math.max(0, hours - includedHours);
  const extensionCost = extraHours * perExtraHour;
  if (extensionCost > 0) {
    subtotal += extensionCost;
    lines.push(line(`Time extension (${extraHours} hr x Rs.${fmt(perExtraHour)})`, extensionCost, ""));
  }

  // 4. Guest band multiplier
  const bandMult = guestBand(event, guests);
  const bandNote = bandMult !== 1.0 ? `[x${fmt(bandMult)} for ${guests} guests]` : "";

  // 5. Catering (one or more menus, each with its own plate count)
  const cateringMult = num(mults.catering, 1.0);
  let totalPlates = 0;
  let cateringDone = false;
  if (Array.isArray(cateringMenus) && cateringMenus.length > 0) {
    for (const cm of cateringMenus) {
      if (!isObj(cm)) continue;
      const name = str(cm.name);
      const plates = Math.trunc(num(cm.plates, 0));
      if (!name || plates <= 0) continue;
      const opt = findCateringOption(services, name);
      if (!opt) continue;
      const price = roundTo10(num(opt.price, 0) * cateringMult);
      const cost = price * plates;
      subtotal += cost;
      totalPlates += plates;
      lines.push(
        line(
          `Catering - ${name}${cateringMult !== 1.0 ? `  [x${fmt(cateringMult)} rate]` : ""}`,
          cost,
          `Rs.${fmt(price)} / plate x ${plates}`
        )
      );
    }
    cateringDone = totalPlates > 0;
  }
  if (!cateringDone && isObj(selections)) {
    const chosen = selections.catering;
    if (chosen != null && str(chosen)) {
      const opt = findCateringOption(services, str(chosen));
      if (opt) {
        const price = roundTo10(num(opt.price, 0) * cateringMult);
        const cost = price * guests;
        subtotal += cost;
        totalPlates = guests;
        lines.push(
          line(
            `Catering - ${str(chosen)}${cateringMult !== 1.0 ? `  [x${fmt(cateringMult)} rate]` : ""}`,
            cost,
            `Rs.${fmt(price)} / plate x ${guests}`
          )
        );
      }
    }
  }

  // 6. Venue from the catalogue
  let venueDecorFactor = 1.0;
  let venueUsed = false;
  if (str(venueArrangement).toLowerCase() === "arrange" && venue) {
    const venueMult = num(mults.venue, 1.0);
    const base = num(venue.basePrice, 0);
    const cost = roundTo10(base * venueMult * bandMult);
    venueDecorFactor = num(venue.decorFactor, 1.0);
    subtotal += cost;
    venueUsed = true;
    lines.push(
      line(
        `Venue - ${str(venue.name)} (${str(venue.area)})${venueMult !== 1.0 ? `  [x${fmt(venueMult)} rate]` : ""}`,
        cost,
        `capacity ${str(venue.capacity)}  ${bandNote}`
      )
    );
  }

  // 7. Other services
  if (isObj(selections) && Array.isArray(services)) {
    for (const service of services) {
      const sid = str(service.id);
      if (sid === "venue" || sid === "catering") continue;
      const chosen = selections[sid];
      if (chosen == null || !str(chosen) || str(chosen).toLowerCase() === "none") continue;
      const option = findOption(service, str(chosen));
      if (!option) continue;

      const base = num(option.price, 0);
      const mult = num(mults[sid], 1.0);
      let price = base * mult * bandMult;

      let extraNote = bandNote;
      if (sid === "decoration" && venueUsed && venueDecorFactor !== 1.0) {
        price *= venueDecorFactor;
        extraNote = `venue size/quality x${fmt(venueDecorFactor)}  ${bandNote}`;
      }
      price = roundTo10(price);

      subtotal += price;
      let label = `${str(service.name)} - ${str(option.name)}`;
      if (mult !== 1.0) label += `  [x${fmt(mult)} rate]`;
      lines.push(line(label, price, extraNote.trim()));
    }
  }

  // 8. Custom decoration theme
  if (customTheme) {
    const themeCharge = num(rules.customThemeCharge, 0);
    if (themeCharge > 0) {
      subtotal += themeCharge;
      lines.push(line("Custom decoration theme (design and setup by our team)", themeCharge, ""));
    }
  }

  const gst = round(subtotal * GST_RATE);
  const total = round(subtotal + gst);

  return {
    lines,
    subtotal: round(subtotal),
    gst,
    total,
    guests,
    hours,
    extraGuests,
    extraHours,
    guestBandMult: bandMult,
    totalPlates,
    venueArrangement: str(venueArrangement),
    venueName: venue ? str(venue.name) : "",
    decorFactor: venueUsed ? venueDecorFactor : 1.0,
    customTheme: Boolean(customTheme),
    advance: round(total * 0.30)
  };
}

export function guestBand(event, guests) {
  const bands = event && event.guestBands;
  if (Array.isArray(bands)) {
    for (const b of bands) {
      if (isObj(b)) {
        const max = Math.trunc(num(b.max, Number.MAX_SAFE_INTEGER));
        if (guests <= max) return num(b.mult, 1.0);
      }
    }
  }
  return 1.0;
}

function findCateringOption(services, name) {
  if (!Array.isArray(services)) return null;
  for (const s of services) {
    if (str(s.id) !== "catering") continue;
    return findOption(s, name);
  }
  return null;
}

function findOption(service, optionName) {
  const opts = service && service.options;
  const target = str(optionName).toLowerCase();
  if (Array.isArray(opts)) {
    for (const o of opts) {
      if (isObj(o) && str(o.name).toLowerCase() === target) return o;
    }
  }
  return null;
}

function line(label, amount, note) {
  const m = { label, amount: round(amount) };
  if (note) m.note = note;
  return m;
}

function isObj(v) {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function num(o, fallback) {
  if (typeof o === "number" && Number.isFinite(o)) return o;
  const n = Number(o);
  return o !== "" && o != null && Number.isFinite(n) ? n : fallback;
}

export function roundTo10(v) {
  return Math.round(v / 10.0) * 10.0;
}

function round(v) {
  return Math.round(v * 100.0) / 100.0;
}

function fmt(v) {
  return v === Math.round(v) ? String(Math.round(v)) : String(v);
}
