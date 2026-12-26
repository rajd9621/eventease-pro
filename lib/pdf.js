import fs from "node:fs";
import path from "node:path";
import { str } from "./store.js";

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 48;
const BOTTOM = 60;

/**
 * Dependency-free PDF writer + booking summary builder (port of Pdf.java + BookingPdf.java).
 */
class Pdf {
  constructor() {
    this.pages = [];
    this.pageImgs = [];
    this.cur = "";
    this.curImgs = [];
    this.y = PAGE_H - MARGIN;
    this.imgSeq = 0;
    this.accent = "0.48 0.23 0.93";
    this.newPage();
  }

  newPage() {
    this.cur = "";
    this.curImgs = [];
    this.pages.push(this.cur);
    this.pageImgs.push(this.curImgs);
    this.y = PAGE_H - MARGIN;
  }

  append(s) {
    this.pages[this.pages.length - 1] += s;
  }

  ensure(need) {
    if (this.y - need < BOTTOM) this.newPage();
  }

  title(text) {
    this.ensure(34);
    this.text(text, MARGIN, this.y, 20, true, "0.10 0.08 0.18");
    this.y -= 26;
    return this;
  }

  subtitle(text) {
    this.ensure(20);
    this.text(text, MARGIN, this.y, 10.5, false, "0.42 0.40 0.50");
    this.y -= 18;
    return this;
  }

  heading(text) {
    this.ensure(30);
    this.y -= 8;
    this.text(text, MARGIN, this.y, 13, true, this.accent);
    this.y -= 8;
    this.rule(0.85);
    this.y -= 12;
    return this;
  }

  kv(label, value) {
    const labelLines = wrap(label == null ? "" : label, 10.5, 170);
    const valueLines = wrap(value == null ? "" : value, 11, 300);

    if (labelLines.length === 1) {
      this.ensure(20);
      this.text(labelLines[0], MARGIN, this.y, 10.5, false, "0.42 0.40 0.50");
      for (let i = 0; i < valueLines.length; i++) {
        if (i > 0) {
          this.y -= 15;
          this.ensure(20);
        }
        this.text(valueLines[i], 235, this.y, 11, true, "0.10 0.08 0.18");
      }
      this.y -= 17;
    } else {
      for (const ll of labelLines) {
        this.ensure(18);
        this.text(ll, MARGIN, this.y, 10.5, false, "0.42 0.40 0.50");
        this.y -= 15;
      }
      for (const vl of valueLines) {
        this.ensure(18);
        this.text(vl, MARGIN + 14, this.y, 11, true, "0.10 0.08 0.18");
        this.y -= 15;
      }
      this.y -= 4;
    }
    return this;
  }

  para(text) {
    for (const line of wrap(text, 10.5, PAGE_W - 2 * MARGIN)) {
      this.ensure(18);
      this.text(line, MARGIN, this.y, 10.5, false, "0.20 0.18 0.30");
      this.y -= 16;
    }
    return this;
  }

  bullet(text) {
    const lines = wrap(text, 10.5, PAGE_W - 2 * MARGIN - 14);
    for (let i = 0; i < lines.length; i++) {
      this.ensure(18);
      if (i === 0) this.text("\u2022", MARGIN + 2, this.y, 10.5, false, this.accent);
      this.text(lines[i], MARGIN + 16, this.y, 10.5, false, "0.20 0.18 0.30");
      this.y -= 16;
    }
    return this;
  }

  note(text) {
    for (const line of wrap(text, 9.5, PAGE_W - 2 * MARGIN)) {
      this.ensure(16);
      this.text(line, MARGIN, this.y, 9.5, false, "0.50 0.48 0.58");
      this.y -= 14;
    }
    return this;
  }

  spacer(h) {
    this.ensure(h);
    this.y -= h;
    return this;
  }

  rule(gray) {
    this.ensure(10);
    const g = gray.toFixed(3);
    this.append(`${g} ${g} ${g} RG 0.7 w ${MARGIN.toFixed(1)} ${this.y.toFixed(1)} m ${(PAGE_W - MARGIN).toFixed(1)} ${this.y.toFixed(1)} l S\n`);
    return this;
  }

  image(jpeg, maxW, maxH) {
    if (!jpeg || jpeg.length < 4) return this;
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return this;
    const dim = jpegSize(jpeg);
    if (!dim || dim[0] <= 0 || dim[1] <= 0) return this;

    const scale = Math.min(maxW / dim[0], maxH / dim[1]);
    const w = dim[0] * scale;
    const h = dim[1] * scale;

    if (this.y - h < BOTTOM) this.newPage();
    const x = MARGIN + (maxW - w) / 2;
    const bottom = this.y - h;

    const name = `Im${++this.imgSeq}`;
    this.pageImgs[this.pageImgs.length - 1].push({ name, data: jpeg, w: dim[0], h: dim[1] });
    this.append(`q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(x)} ${fmt(bottom)} cm /${name} Do Q\n`);
    this.y -= h + 10;
    return this;
  }

  text(s, x, yy, size, bold, rgb) {
    this.append(`BT\n${rgb} rg\n/${bold ? "F2" : "F1"} ${fmt(size)} Tf\n${fmt(x)} ${fmt(yy)} Td\n(${escapePdf(s)}) Tj\nET\n`);
  }

  build() {
    const objs = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
    ];

    const pageNums = [];
    for (let pi = 0; pi < this.pages.length; pi++) {
      const content = this.pages[pi];
      const imgs = this.pageImgs[pi];

      let xobj = "";
      for (const im of imgs) {
        const num = objs.length + 1;
        xobj += `/${im.name} ${num} 0 R `;
        const head =
          `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h}` +
          ` /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`;
        objs.push({ raw: true, head, data: im.data, tail: "\nendstream" });
      }

      const cbytes = Buffer.from(content, "latin1");
      const contNum = objs.length + 1;
      objs.push(`<< /Length ${cbytes.length} >>\nstream\n${content}\nendstream`);

      const pageNum = objs.length + 1;
      let res = "<< /Font << /F1 3 0 R /F2 4 0 R >>";
      if (xobj.length > 0) res += ` /XObject << ${xobj.trim()} >>`;
      res += " >>";
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${res} /Contents ${contNum} 0 R >>`
      );
      pageNums.push(pageNum);
    }

    const kids = pageNums.map((pn) => `${pn} 0 R`).join(" ");
    objs[1] = `<< /Type /Pages /Kids [ ${kids} ] /Count ${pageNums.length} >>`;

    const chunks = [];
    let offset = 0;
    const pushBuf = (buf) => {
      chunks.push(buf);
      offset += buf.length;
    };
    const pushStr = (s) => pushBuf(Buffer.from(s, "latin1"));

    const offsets = [];
    pushStr("%PDF-1.4\n");
    for (let i = 0; i < objs.length; i++) {
      offsets.push(offset);
      pushStr(`${i + 1} 0 obj\n`);
      const o = objs[i];
      if (o && typeof o === "object" && o.raw) {
        pushStr(o.head);
        pushBuf(o.data);
        pushStr(o.tail);
      } else {
        pushStr(String(o));
      }
      pushStr("\nendobj\n");
    }

    const xrefStart = offset;
    pushStr(`xref\n0 ${objs.length + 1}\n`);
    pushStr("0000000000 65535 f \n");
    for (const off of offsets) {
      pushStr(`${String(off).padStart(10, "0")} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

    return Buffer.concat(chunks);
  }
}

function jpegSize(d) {
  let i = 2;
  while (i + 9 < d.length) {
    if (d[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = d[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (d[i + 2] << 8) | d[i + 3];
    const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSOF) {
      const h = (d[i + 5] << 8) | d[i + 6];
      const w = (d[i + 7] << 8) | d[i + 8];
      return [w, h];
    }
    i += 2 + len;
  }
  return null;
}

function wrap(text, size, maxWidth) {
  const out = [];
  const t = text == null ? "" : String(text);
  const charW = size * 0.5;
  const maxChars = Math.max(10, Math.floor(maxWidth / charW));
  let cur = "";
  for (const w of t.split(" ")) {
    if (cur.length > 0 && cur.length + 1 + w.length > maxChars) {
      out.push(cur);
      cur = "";
    }
    if (cur.length > 0) cur += " ";
    cur += w;
  }
  if (cur.length > 0) out.push(cur);
  if (out.length === 0) out.push("");
  return out;
}

function escapePdf(s) {
  if (s == null) return "";
  let b = "";
  const strVal = String(s);
  for (let i = 0; i < strVal.length; i++) {
    const code = strVal.charCodeAt(i);
    if (code === 0x20b9) { b += "Rs."; continue; }
    if (code === 0x2013 || code === 0x2014 || code === 0x2022 || code === 0x00b7) { b += "-"; continue; }
    if (strVal[i] === "\\" || strVal[i] === "(" || strVal[i] === ")") { b += "\\" + strVal[i]; continue; }
    if (code < 32 || code > 255) { b += "?"; continue; }
    b += strVal[i];
  }
  return b;
}

function fmt(d) {
  return d === Math.round(d) ? String(Math.round(d)) : d.toFixed(2);
}

export async function buildBookingPdf(b, services, uploadsDir) {
  const pdf = new Pdf();

  pdf.title("EventEase Pro");
  pdf.subtitle(`Event Booking Summary  |  Booking ID: ${str(b.id)}  |  Status: ${str(b.status)}`);
  pdf.rule(0.85);
  pdf.spacer(6);

  // customer
  pdf.heading("Customer Details");
  pdf.kv("Name", str(b.name));
  pdf.kv("Phone", str(b.phone));
  pdf.kv("Email", str(b.email));
  pdf.kv("Booking created", str(b.createdAt));

  // event
  pdf.heading("Event Details");
  let eventName = str(b.eventName);
  const customName = str(b.customEventName);
  if (customName) eventName = `${customName}  (${str(b.eventName)})`;
  pdf.kv("Event type", eventName);
  const customDesc = str(b.customEventDescription);
  if (customDesc) pdf.kv("About this event", customDesc);
  pdf.kv("Location / Venue", str(b.location));
  pdf.kv("Date", str(b.date));
  pdf.kv("Time", `${str(b.startTime)} - ${str(b.endTime)}  (${str(b.hours)} hours)`);
  pdf.kv("Guests", str(b.guests));
  pdf.kv("Venue arrangement", venueText(str(b.venueArrangement)));
  if (str(b.venueName)) {
    let vn = str(b.venueName);
    if (str(b.venueArea)) vn += `  (${str(b.venueArea)})`;
    pdf.kv("Venue selected", vn);
  }

  // services
  pdf.heading("Services Selected");
  const sel = isObj(b.selections) ? b.selections : {};
  const menus = Array.isArray(b.cateringMenus) ? b.cateringMenus : null;
  let any = false;
  for (const [k, v] of Object.entries(sel)) {
    if (k === "catering" && menus && menus.length > 0) continue;
    if (k === "venue") continue;
    pdf.kv(serviceName(services, k), str(v));
    any = true;
  }
  if (!any && (!menus || menus.length === 0)) pdf.para("No optional services were selected.");

  // catering menus
  if (menus && menus.length > 0) {
    pdf.heading("Catering Menus");
    for (const m of menus) {
      const n = str(m?.name);
      const p = str(m?.plates);
      if (n) pdf.kv(n, `${p} plates`);
    }
    const tp = isObj(b.breakdown) ? b.breakdown.totalPlates : null;
    if (tp != null) pdf.kv("Total plates", str(tp));
  }

  // theme
  const theme = isObj(b.theme) ? b.theme : null;
  if (theme && str(theme.name)) {
    pdf.heading("Decoration Theme");
    pdf.kv("Theme", str(theme.name));
    if (str(theme.description)) pdf.kv("Your description", str(theme.description));
    const img = await themeImage(theme, services, uploadsDir);
    if (img) {
      pdf.spacer(4);
      pdf.image(img, 300, 200);
      pdf.note("Theme reference image.");
    } else if (str(theme.imageUrl)) {
      pdf.note(`Customer reference image uploaded: ${str(theme.imageUrl)}`);
    }
  }

  // menu
  const menu = isObj(b.customMenu) ? b.customMenu : null;
  if (menu && Object.keys(menu).length > 0) {
    pdf.heading("Catering Menu (as customised)");
    const firstVal = Object.values(menu)[0];
    if (isObj(firstVal)) {
      for (const [menuTitle, courses] of Object.entries(menu)) {
        pdf.kv(menuTitle, "");
        if (isObj(courses)) {
          for (const [course, items] of Object.entries(courses)) {
            const joined = Array.isArray(items) ? items.map(str).join(", ") : str(items);
            if (joined) pdf.kv(`   ${course}`, joined);
          }
        }
      }
    } else {
      for (const [course, items] of Object.entries(menu)) {
        const joined = Array.isArray(items) ? items.map(str).join(", ") : str(items);
        if (joined) pdf.kv(course, joined);
      }
    }
  }

  // price
  pdf.heading("Price Breakdown");
  const bd = isObj(b.breakdown) ? b.breakdown : {};
  if (Array.isArray(bd.lines)) {
    for (const l of bd.lines) {
      if (isObj(l)) {
        let label = str(l.label);
        if (str(l.note)) label += `  [${str(l.note)}]`;
        pdf.kv(label, `Rs. ${money(l.amount)}`);
      }
    }
  }
  pdf.kv("Subtotal", `Rs. ${money(bd.subtotal)}`);
  pdf.kv("GST (5%)", `Rs. ${money(bd.gst)}`);
  pdf.kv("TOTAL PAYABLE", `Rs. ${money(bd.total)}`);
  pdf.kv("Advance (30%)", `Rs. ${money(bd.advance)}`);

  // payment
  const pay = isObj(b.payment) ? b.payment : {};
  pdf.heading("Payment Details");
  pdf.kv("Method", str(pay.method));
  pdf.kv("Reference no.", str(pay.reference));
  pdf.kv("Amount paying now", `Rs. ${money(pay.advance)}`);

  // notes
  pdf.heading("Special Requests and Feedback");
  const notes = str(b.notes);
  const feedback = str(b.feedback);
  pdf.kv("Special requests", notes || "-");
  pdf.kv("Anything else", feedback || "-");

  // terms
  pdf.heading("Terms and Conditions Accepted");
  if (Array.isArray(b.termsAccepted)) {
    for (const t of b.termsAccepted) pdf.bullet(str(t));
  }
  pdf.spacer(6);
  pdf.note("The customer accepted these terms and conditions at the time of booking.");
  pdf.spacer(10);
  pdf.rule(0.85);
  pdf.note("Thank you for booking with EventEase Pro. Our organiser will contact you to confirm the final details.");

  return pdf.build();
}

async function themeImage(theme, services, uploadsDir) {
  let url = str(theme.imageUrl);
  const publicImagesDir = path.resolve(uploadsDir, "..", "..", "public", "images");

  if (!url) {
    const name = str(theme.name).toLowerCase();
    for (const s of services) {
      if (str(s.id) !== "decoration" || !Array.isArray(s.themes)) continue;
      for (const o of s.themes) {
        if (isObj(o) && str(o.name).toLowerCase() === name) {
          url = str(o.image);
        }
      }
    }
  }

  if (url && url.startsWith("/uploads/")) {
    try {
      const rel = url.slice("/uploads/".length);
      const base = path.resolve(uploadsDir);
      const file = path.resolve(base, rel);
      if (file.startsWith(base + path.sep) && fs.existsSync(file)) {
        return fs.readFileSync(file);
      }
    } catch {
      // ignore
    }
  }

  if (url && url.startsWith("/images/")) {
    try {
      const rel = url.slice("/images/".length);
      const file = path.resolve(publicImagesDir, rel);
      if (file.startsWith(publicImagesDir + path.sep) && fs.existsSync(file)) {
        return fs.readFileSync(file);
      }
    } catch {
      // ignore
    }
  }

  return null;
}

function venueText(v) {
  const low = str(v).toLowerCase();
  if (low === "own") return "Customer will use their own place";
  if (low === "home") return "Decoration at customer's home / place";
  if (low === "arrange") return "Organiser will arrange the venue";
  return v ? v : "-";
}

function serviceName(services, id) {
  for (const s of services) {
    if (str(s.id) === id) return str(s.name);
  }
  return id;
}

function money(o) {
  const n = typeof o === "number" ? o : Number(o);
  const v = Number.isFinite(n) ? Math.round(n) : 0;
  return groupIndian(String(v));
}

function groupIndian(digits) {
  const neg = digits.startsWith("-");
  if (neg) digits = digits.slice(1);
  if (digits.length <= 3) return (neg ? "-" : "") + digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  let out = "";
  let count = 0;
  for (let i = rest.length - 1; i >= 0; i--) {
    out = rest[i] + out;
    count++;
    if (count === 2 && i !== 0) {
      out = "," + out;
      count = 0;
    }
  }
  return (neg ? "-" : "") + out + "," + last3;
}

function isObj(v) {
  return v != null && typeof v === "object" && !Array.isArray(v);
}
