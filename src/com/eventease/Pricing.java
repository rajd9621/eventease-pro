package com.eventease;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The pricing engine.
 *
 * Rules (all configurable in data/events.json and data/venues.json):
 *   - Every event has a base organiser charge.
 *   - Guests above the included count add a per-head charge.
 *   - Time beyond the included hours adds an hourly charge.
 *   - A GUEST BAND multiplier scales the flat services (venue, decoration,
 *     photography, entertainment) as the guest count grows.
 *   - Catering is charged per plate. Multiple menus can be selected at once,
 *     each with its own plate count.
 *   - The venue is chosen from the venue catalogue (capacity, area, tier).
 *   - Decoration is scaled by the venue's size and quality (its decor factor).
 *   - A custom (uploaded) decoration theme adds a design charge.
 *   - 5% GST is applied, and a 30% advance is shown.
 */
public final class Pricing {

    private Pricing() {}

    public static final double GST_RATE = 0.05;

    /** Backwards-compatible entry point (no venue catalogue, single menu). */
    public static Map<String, Object> calculate(
            Map<String, Object> event,
            List<Map<String, Object>> services,
            Map<String, Object> selections,
            int guests, int hours) {
        return calculate(event, services, selections, null, null, guests, hours, "arrange", false);
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> calculate(
            Map<String, Object> event,
            List<Map<String, Object>> services,
            Map<String, Object> selections,
            List<Map<String, Object>> cateringMenus,
            Map<String, Object> venue,
            int guests, int hours,
            String venueArrangement,
            boolean customTheme) {

        Map<String, Object> breakdown = new LinkedHashMap<>();
        List<Object> lines = new ArrayList<>();

        Map<String, Object> rules = event.get("pricing") instanceof Map
                ? (Map<String, Object>) event.get("pricing") : new LinkedHashMap<>();
        Map<String, Object> mults = event.get("serviceMultipliers") instanceof Map
                ? (Map<String, Object>) event.get("serviceMultipliers") : new LinkedHashMap<>();

        double subtotal = 0;

        // 1. Base organiser charge
        double basePrice = num(rules.get("basePrice"), 0);
        subtotal += basePrice;
        lines.add(line("Organiser base charge (" + Store.str(event.get("name")) + ")", basePrice, ""));

        // 2. Extra guests
        int includedGuests = (int) num(rules.get("includedGuests"), 0);
        double perGuestCharge = num(rules.get("perGuestCharge"), 0);
        int extraGuests = Math.max(0, guests - includedGuests);
        double extraGuestCost = extraGuests * perGuestCharge;
        if (extraGuestCost > 0) {
            subtotal += extraGuestCost;
            lines.add(line("Extra guests (" + extraGuests + " x Rs." + fmt(perGuestCharge) + ")", extraGuestCost, ""));
        }

        // 3. Time extension
        int includedHours = (int) num(rules.get("includedHours"), 0);
        double perExtraHour = num(rules.get("perExtraHour"), 0);
        int extraHours = Math.max(0, hours - includedHours);
        double extensionCost = extraHours * perExtraHour;
        if (extensionCost > 0) {
            subtotal += extensionCost;
            lines.add(line("Time extension (" + extraHours + " hr x Rs." + fmt(perExtraHour) + ")", extensionCost, ""));
        }

        // 4. Guest band multiplier (scales the flat services)
        double bandMult = guestBand(event, guests);
        String bandNote = bandMult != 1.0 ? ("[x" + fmt(bandMult) + " for " + guests + " guests]") : "";

        // 5. Catering (one or more menus, each with its own plate count)
        double cateringMult = num(mults.get("catering"), 1.0);
        int totalPlates = 0;
        boolean cateringDone = false;
        if (cateringMenus != null && !cateringMenus.isEmpty()) {
            for (Map<String, Object> cm : cateringMenus) {
                String name = Store.str(cm.get("name"));
                int plates = (int) num(cm.get("plates"), 0);
                if (name.isEmpty() || plates <= 0) continue;
                Map<String, Object> opt = findCateringOption(services, name);
                if (opt == null) continue;
                double price = roundTo10(num(opt.get("price"), 0) * cateringMult);
                double cost = price * plates;
                subtotal += cost;
                totalPlates += plates;
                lines.add(line("Catering - " + name + (cateringMult != 1.0 ? "  [x" + fmt(cateringMult) + " rate]" : ""),
                        cost, "Rs." + fmt(price) + " / plate x " + plates));
            }
            cateringDone = totalPlates > 0;
        }
        if (!cateringDone && selections != null) {
            Object chosen = selections.get("catering");
            if (chosen != null && !Store.str(chosen).isEmpty()) {
                Map<String, Object> opt = findCateringOption(services, Store.str(chosen));
                if (opt != null) {
                    double price = roundTo10(num(opt.get("price"), 0) * cateringMult);
                    double cost = price * guests;
                    subtotal += cost;
                    totalPlates = guests;
                    lines.add(line("Catering - " + Store.str(chosen) + (cateringMult != 1.0 ? "  [x" + fmt(cateringMult) + " rate]" : ""),
                            cost, "Rs." + fmt(price) + " / plate x " + guests));
                }
            }
        }

        // 6. Venue from the catalogue
        double venueDecorFactor = 1.0;
        boolean venueUsed = false;
        if ("arrange".equalsIgnoreCase(Store.str(venueArrangement)) && venue != null) {
            double venueMult = num(mults.get("venue"), 1.0);
            double base = num(venue.get("basePrice"), 0);
            double cost = roundTo10(base * venueMult * bandMult);
            venueDecorFactor = num(venue.get("decorFactor"), 1.0);
            subtotal += cost;
            venueUsed = true;
            lines.add(line("Venue - " + Store.str(venue.get("name")) + " (" + Store.str(venue.get("area")) + ")"
                            + (venueMult != 1.0 ? "  [x" + fmt(venueMult) + " rate]" : ""),
                    cost, "capacity " + Store.str(venue.get("capacity")) + "  " + bandNote));
        }

        // 7. Other services (flat packages, scaled by event multiplier and guest band)
        if (selections != null && services != null) {
            for (Map<String, Object> service : services) {
                String sid = Store.str(service.get("id"));
                if ("venue".equals(sid) || "catering".equals(sid)) continue; // handled above

                Object chosen = selections.get(sid);
                if (chosen == null || Store.str(chosen).isEmpty() || "none".equalsIgnoreCase(Store.str(chosen)))
                    continue;
                Map<String, Object> option = findOption(service, Store.str(chosen));
                if (option == null) continue;

                double base = num(option.get("price"), 0);
                double mult = num(mults.get(sid), 1.0);
                double price = base * mult * bandMult;

                // decoration depends on the venue's size and quality
                String extraNote = bandNote;
                if ("decoration".equals(sid) && venueUsed && venueDecorFactor != 1.0) {
                    price *= venueDecorFactor;
                    extraNote = "venue size/quality x" + fmt(venueDecorFactor) + "  " + bandNote;
                }
                price = roundTo10(price);

                subtotal += price;
                String label = Store.str(service.get("name")) + " - " + Store.str(option.get("name"));
                if (mult != 1.0) label += "  [x" + fmt(mult) + " rate]";
                lines.add(line(label, price, extraNote.trim()));
            }
        }

        // 8. Custom decoration theme
        if (customTheme) {
            double themeCharge = num(rules.get("customThemeCharge"), 0);
            if (themeCharge > 0) {
                subtotal += themeCharge;
                lines.add(line("Custom decoration theme (design and setup by our team)", themeCharge, ""));
            }
        }

        double gst = round(subtotal * GST_RATE);
        double total = round(subtotal + gst);

        breakdown.put("lines", lines);
        breakdown.put("subtotal", round(subtotal));
        breakdown.put("gst", gst);
        breakdown.put("total", total);
        breakdown.put("guests", guests);
        breakdown.put("hours", hours);
        breakdown.put("extraGuests", extraGuests);
        breakdown.put("extraHours", extraHours);
        breakdown.put("guestBandMult", bandMult);
        breakdown.put("totalPlates", totalPlates);
        breakdown.put("venueArrangement", Store.str(venueArrangement));
        breakdown.put("venueName", venue != null ? Store.str(venue.get("name")) : "");
        breakdown.put("decorFactor", venueUsed ? venueDecorFactor : 1.0);
        breakdown.put("customTheme", customTheme);
        breakdown.put("advance", round(total * 0.30));
        return breakdown;
    }

    /** The guest-band multiplier for this event and guest count. */
    @SuppressWarnings("unchecked")
    public static double guestBand(Map<String, Object> event, int guests) {
        Object bands = event.get("guestBands");
        if (bands instanceof List) {
            for (Object b : (List<Object>) bands) {
                if (b instanceof Map) {
                    Map<String, Object> m = (Map<String, Object>) b;
                    if (guests <= (int) num(m.get("max"), Integer.MAX_VALUE)) {
                        return num(m.get("mult"), 1.0);
                    }
                }
            }
        }
        return 1.0;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> findCateringOption(List<Map<String, Object>> services, String name) {
        for (Map<String, Object> s : services) {
            if (!"catering".equals(Store.str(s.get("id")))) continue;
            return findOption(s, name);
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> findOption(Map<String, Object> service, String optionName) {
        Object opts = service.get("options");
        if (opts instanceof List) {
            for (Object o : (List<Object>) opts) {
                if (o instanceof Map) {
                    Map<String, Object> m = (Map<String, Object>) o;
                    if (optionName.equalsIgnoreCase(Store.str(m.get("name")))) return m;
                }
            }
        }
        return null;
    }

    private static Map<String, Object> line(String label, double amount, String note) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("amount", round(amount));
        if (note != null && !note.isEmpty()) m.put("note", note);
        return m;
    }

    private static double num(Object o, double fallback) {
        if (o instanceof Number) return ((Number) o).doubleValue();
        try { return Double.parseDouble(Store.str(o)); } catch (Exception e) { return fallback; }
    }

    public static double roundTo10(double v) { return Math.round(v / 10.0) * 10.0; }

    private static double round(double v) { return Math.round(v * 100.0) / 100.0; }

    private static String fmt(double v) {
        if (v == Math.rint(v)) return String.valueOf((long) v);
        return String.valueOf(v);
    }
}
