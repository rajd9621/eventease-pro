import { GoogleGenAI } from "@google/genai";
import { str } from "./store.js";

const MODEL = "gemini-helium";
const ALLOWED_DISTRICTS = ["Mumbai", "Thane", "Palghar"];

let client = null;
let cachedKey = "";

function getClient() {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return null;
  if (!client || cachedKey !== key) {
    cachedKey = key;
    client = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return client;
}

export function initAi() {
  console.log(
    `  AI planner: ${
      isConfigured()
        ? `gemini (${MODEL})`
        : "no GEMINI_API_KEY found - using Mumbai/Thane/Palghar built-in planner"
    }`
  );
}

export function isConfigured() {
  return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

export function providerName() {
  return "gemini";
}

export function modelName() {
  return MODEL;
}

/**
 * Generates a structured event plan grounded strictly in EventEase Pro's
 * event catalogue, services, and Mumbai/Thane/Palghar venues.
 */
export async function generatePlan(userRequest, guests, budget, locationQuery, events, services, venues) {
  const ai = getClient();
  if (!ai) {
    const err = new Error("GEMINI_API_KEY is not configured");
    err.code = "NO_KEY";
    throw err;
  }

  const eventList = events
    .map(
      (e) =>
        `- ${str(e.id)} : ${str(e.name)} (base Rs.${e.pricing?.basePrice ?? "?"}, includes ${e.pricing?.includedGuests ?? "?"} guests / ${e.pricing?.includedHours ?? "?"} hrs)`
    )
    .join("\n");

  const serviceList = services
    .map((s) => {
      const opts = Array.isArray(s.options) ? s.options.map((o) => str(o?.name)).filter(Boolean) : [];
      return `- ${str(s.id)} : ${str(s.name)} -> ${opts.join(" | ")}`;
    })
    .join("\n");

  const venueList = venues
    .map((v) => `- ${str(v.id)} : ${str(v.name)} (${str(v.area)}, ${str(v.city)}, district: ${str(v.district)}, capacity: ${v.capacity}, tier: ${str(v.tier)}, base: Rs.${v.basePrice})`)
    .join("\n");

  const systemInstruction =
    "You are the planning assistant for EventEase Pro, an Indian event booking platform serving ONLY Mumbai, Thane, and Palghar districts in Maharashtra.\n" +
    "Rules:\n" +
    "1. Recommend ONLY venues and areas located in Mumbai, Thane, or Palghar from the provided catalogue. Never suggest Navi Mumbai, Pune, or any location outside Mumbai, Thane, and Palghar.\n" +
    "2. If the user asks for an area outside Mumbai, Thane, or Palghar, clearly note in 'reason' that EventEase Pro serves only Mumbai, Thane, and Palghar, and pick the closest valid option.\n" +
    "3. Use ONLY exact event IDs, service option names, and venue IDs from the provided lists.\n" +
    "4. Keep 'plan' to 4 concise actionable steps and 'tips' to 2-3 practical Mumbai/Thane/Palghar event planning tips.\n" +
    "5. Remind users they can drop a venue availability query before booking and pay via the organiser QR after confirmation.";

  const input =
    `Available event types:\n${eventList}\n\n` +
    `Available services:\n${serviceList}\n\n` +
    `Available venues (Mumbai, Thane, Palghar ONLY):\n${venueList}\n\n` +
    `Customer request: "${userRequest}"\n` +
    `Preferred location/area: ${locationQuery || "not specified"}\n` +
    `Guests: ${guests > 0 ? guests : "not specified"}\n` +
    `Budget: ${budget || "not specified"}`;

  const responseSchema = {
    type: "object",
    properties: {
      eventId: { type: "string" },
      reason: { type: "string" },
      district: { type: "string" },
      recommendedVenueId: { type: "string" },
      recommendedArea: { type: "string" },
      guests: { type: "number" },
      hours: { type: "number" },
      selections: {
        type: "object",
        properties: {
          catering: { type: "string" },
          decoration: { type: "string" },
          photography: { type: "string" },
          entertainment: { type: "string" }
        }
      },
      theme: { type: "string" },
      plan: { type: "array", items: { type: "string" } },
      tips: { type: "array", items: { type: "string" } }
    },
    required: ["eventId", "reason", "district", "guests", "hours", "selections", "theme", "plan", "tips"]
  };

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: systemInstruction,
    input,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: responseSchema
    }
  });

  const text = interaction.output_text?.trim() || "";
  if (!text) throw new Error("Empty response from Gemini");
  const parsed = JSON.parse(text);
  if (!ALLOWED_DISTRICTS.includes(parsed.district)) parsed.district = "Mumbai";
  return parsed;
}

export function fallbackPlan(request, guests, locationQuery, events, services, venues) {
  const r = `${str(request)} ${str(locationQuery)}`.toLowerCase();
  let eventId = "birthday";
  if (r.includes("wedding") || r.includes("shaadi") || r.includes("marriage") || r.includes("vivah")) eventId = "wedding";
  else if (r.includes("corporate") || r.includes("office") || r.includes("conference") || r.includes("company")) eventId = "corporate";
  else if (r.includes("baby") || r.includes("shower") || r.includes("godh bharai")) eventId = "babyshower";
  else if (r.includes("engage") || r.includes("sagai") || r.includes("ring")) eventId = "engagement";
  else if (r.includes("anniversar")) eventId = "anniversary";
  else if (r.includes("house") || r.includes("griha") || r.includes("gruhapravesh")) eventId = "housewarming";
  else if (r.includes("concert") || r.includes("fest") || r.includes("dj night") || r.includes("college")) eventId = "concert";

  const g = guests > 0 ? guests : 120;
  const hours = eventId === "wedding" ? 6 : eventId === "concert" ? 8 : 4;

  // Match strictly inside Mumbai, Thane, or Palghar
  const validVenues = venues.filter((v) => ALLOWED_DISTRICTS.includes(v.district) && v.capacity >= g);
  const scored = validVenues.length ? validVenues : venues.filter((v) => ALLOWED_DISTRICTS.includes(v.district));
  const areaMatch = scored.find((v) =>
    [v.area, v.city, v.district, v.name].some((f) => r.includes(str(f).toLowerCase()))
  );
  const pickedVenue = areaMatch || scored.sort((a, b) => a.capacity - b.capacity)[0] || null;

  const selections = {};
  for (const s of services) {
    const sid = str(s.id);
    if (sid === "venue") continue;
    const opts = Array.isArray(s.options) ? s.options : [];
    if (opts.length) selections[sid] = str(opts[Math.floor(opts.length / 2)].name);
  }

  let theme = "Floral Elegance";
  const deco = services.find((s) => str(s.id) === "decoration");
  if (deco && Array.isArray(deco.themes) && deco.themes.length) {
    theme = str(deco.themes[0].name);
  }

  return {
    eventId,
    reason: pickedVenue
      ? `Matched ${pickedVenue.name} in ${pickedVenue.area}, ${pickedVenue.district} based on your description and guest count.`
      : "Picked from EventEase Pro's Mumbai, Thane & Palghar catalogue.",
    district: pickedVenue ? pickedVenue.district : "Mumbai",
    recommendedVenueId: pickedVenue ? pickedVenue.id : "",
    recommendedArea: pickedVenue ? `${pickedVenue.area}, ${pickedVenue.district}` : "Andheri West, Mumbai",
    guests: g,
    hours,
    selections,
    theme,
    plan: [
      `Drop a quick venue availability query for ${pickedVenue ? pickedVenue.area + ", " + pickedVenue.district : "your preferred Mumbai/Thane/Palghar area"}.`,
      "Confirm the event date, guest count, and catering menu plates.",
      "Approve the decoration theme using our local workspace previews.",
      "After organiser confirmation, scan the QR code and upload your payment screenshot."
    ],
    tips: [
      "EventEase Pro serves Mumbai, Thane, and Palghar districts only.",
      "Wait for organiser confirmation before transferring your advance payment."
    ]
  };
}
