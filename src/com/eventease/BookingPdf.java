package com.eventease;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Renders a full event booking summary as a PDF. */
public final class BookingPdf {

    private BookingPdf() {}

    private static HttpClient HTTP;

    /** Built lazily so it picks up any proxy settings configured at startup. */
    private static synchronized HttpClient http() {
        if (HTTP == null) HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        return HTTP;
    }

    @SuppressWarnings("unchecked")
    public static byte[] build(Map<String, Object> b, List<Map<String, Object>> services) {
        Pdf pdf = new Pdf();

        pdf.title("EventEase Pro");
        pdf.subtitle("Event Booking Summary  |  Booking ID: " + str(b.get("id")) + "  |  Status: " + str(b.get("status")));
        pdf.rule(0.85);
        pdf.spacer(6);

        // ---------------- customer
        pdf.heading("Customer Details");
        pdf.kv("Name", str(b.get("name")));
        pdf.kv("Phone", str(b.get("phone")));
        pdf.kv("Email", str(b.get("email")));
        pdf.kv("Booking created", str(b.get("createdAt")));

        // ---------------- event
        pdf.heading("Event Details");
        String eventName = str(b.get("eventName"));
        String customName = str(b.get("customEventName"));
        if (!customName.isEmpty()) eventName = customName + "  (" + str(b.get("eventName")) + ")";
        pdf.kv("Event type", eventName);
        String customDesc = str(b.get("customEventDescription"));
        if (!customDesc.isEmpty()) pdf.kv("About this event", customDesc);
        pdf.kv("Location / Venue", str(b.get("location")));
        pdf.kv("Date", str(b.get("date")));
        pdf.kv("Time", str(b.get("startTime")) + " - " + str(b.get("endTime")) + "  (" + str(b.get("hours")) + " hours)");
        pdf.kv("Guests", str(b.get("guests")));
        pdf.kv("Venue arrangement", venueText(str(b.get("venueArrangement"))));
        if (!str(b.get("venueName")).isEmpty()) {
            String vn = str(b.get("venueName"));
            if (!str(b.get("venueArea")).isEmpty()) vn += "  (" + str(b.get("venueArea")) + ")";
            pdf.kv("Venue selected", vn);
        }

        // ---------------- services
        pdf.heading("Services Selected");
        Map<String, Object> sel = b.get("selections") instanceof Map
                ? (Map<String, Object>) b.get("selections") : new LinkedHashMap<>();
        List<Map<String, Object>> menus = b.get("cateringMenus") instanceof List
                ? (List<Map<String, Object>>) (List<?>) b.get("cateringMenus") : null;
        boolean any = false;
        for (Map.Entry<String, Object> e : sel.entrySet()) {
            if ("catering".equals(e.getKey()) && menus != null && !menus.isEmpty()) continue;
            if ("venue".equals(e.getKey())) continue;
            pdf.kv(serviceName(services, e.getKey()), str(e.getValue()));
            any = true;
        }
        if (!any && (menus == null || menus.isEmpty())) pdf.para("No optional services were selected.");

        // ---------------- catering menus (one or more)
        if (menus != null && !menus.isEmpty()) {
            pdf.heading("Catering Menus");
            for (Map<String, Object> m : menus) {
                String n = str(m.get("name"));
                String p = str(m.get("plates"));
                if (!n.isEmpty()) pdf.kv(n, p + " plates");
            }
            Object tp = b.get("breakdown") instanceof Map
                    ? ((Map<String, Object>) b.get("breakdown")).get("totalPlates") : null;
            if (tp != null) pdf.kv("Total plates", str(tp));
        }

        // ---------------- theme (with image)
        Map<String, Object> theme = b.get("theme") instanceof Map
                ? (Map<String, Object>) b.get("theme") : null;
        if (theme != null && !str(theme.get("name")).isEmpty()) {
            pdf.heading("Decoration Theme");
            pdf.kv("Theme", str(theme.get("name")));
            if (!str(theme.get("description")).isEmpty()) pdf.kv("Your description", str(theme.get("description")));
            byte[] img = themeImage(theme, services);
            if (img != null) {
                pdf.spacer(4);
                pdf.image(img, 300, 200);
                pdf.note("Theme reference image.");
            } else if (!str(theme.get("imageUrl")).isEmpty()) {
                pdf.note("Customer reference image uploaded: " + str(theme.get("imageUrl")));
            }
        }

        // ---------------- menu
        Map<String, Object> menu = b.get("customMenu") instanceof Map
                ? (Map<String, Object>) b.get("customMenu") : null;
        if (menu != null && !menu.isEmpty()) {
            pdf.heading("Catering Menu (as customised)");
            boolean nested = menu.values().iterator().next() instanceof Map;
            if (nested) {
                for (Map.Entry<String, Object> e : menu.entrySet()) {
                    pdf.kv(e.getKey(), "");
                    Map<String, Object> courses = (Map<String, Object>) e.getValue();
                    for (Map.Entry<String, Object> c : courses.entrySet()) {
                        String joined = c.getValue() instanceof List ? join((List<Object>) c.getValue()) : str(c.getValue());
                        if (!joined.isEmpty()) pdf.kv("   " + c.getKey(), joined);
                    }
                }
            } else {
                for (Map.Entry<String, Object> e : menu.entrySet()) {
                    String joined = e.getValue() instanceof List ? join((List<Object>) e.getValue()) : str(e.getValue());
                    if (!joined.isEmpty()) pdf.kv(e.getKey(), joined);
                }
            }
        }

        // ---------------- price
        pdf.heading("Price Breakdown");
        Map<String, Object> bd = b.get("breakdown") instanceof Map
                ? (Map<String, Object>) b.get("breakdown") : new LinkedHashMap<>();
        Object linesObj = bd.get("lines");
        if (linesObj instanceof List) {
            for (Object o : (List<Object>) linesObj) {
                if (o instanceof Map) {
                    Map<String, Object> l = (Map<String, Object>) o;
                    String label = str(l.get("label"));
                    if (!str(l.get("note")).isEmpty()) label += "  [" + str(l.get("note")) + "]";
                    pdf.kv(label, "Rs. " + money(l.get("amount")));
                }
            }
        }
        pdf.kv("Subtotal", "Rs. " + money(bd.get("subtotal")));
        pdf.kv("GST (5%)", "Rs. " + money(bd.get("gst")));
        pdf.kv("TOTAL PAYABLE", "Rs. " + money(bd.get("total")));
        pdf.kv("Advance (30%)", "Rs. " + money(bd.get("advance")));

        // ---------------- payment
        Map<String, Object> pay = b.get("payment") instanceof Map
                ? (Map<String, Object>) b.get("payment") : new LinkedHashMap<>();
        pdf.heading("Payment Details");
        pdf.kv("Method", str(pay.get("method")));
        pdf.kv("Reference no.", str(pay.get("reference")));
        pdf.kv("Amount paying now", "Rs. " + money(pay.get("advance")));

        // ---------------- notes
        pdf.heading("Special Requests and Feedback");
        String notes = str(b.get("notes"));
        String feedback = str(b.get("feedback"));
        pdf.kv("Special requests", notes.isEmpty() ? "-" : notes);
        pdf.kv("Anything else", feedback.isEmpty() ? "-" : feedback);

        // ---------------- terms
        pdf.heading("Terms and Conditions Accepted");
        Object terms = b.get("termsAccepted");
        if (terms instanceof List) {
            for (Object t : (List<Object>) terms) pdf.bullet(str(t));
        }
        pdf.spacer(6);
        pdf.note("The customer accepted these terms and conditions at the time of booking.");
        pdf.spacer(10);
        pdf.rule(0.85);
        pdf.note("Thank you for booking with EventEase Pro. Our organiser will contact you to confirm the final details.");

        return pdf.build();
    }

    /* ------------------------------ theme image ------------------------------ */

    /**
     * Resolves the theme's image bytes: an uploaded file from disk, or the
     * catalogue image downloaded over HTTP. Returns null when unavailable.
     */
    @SuppressWarnings("unchecked")
    private static byte[] themeImage(Map<String, Object> theme, List<Map<String, Object>> services) {
        String url = str(theme.get("imageUrl"));
        if (!url.isEmpty() && url.startsWith("/uploads/")) {
            try {
                Path f = Main.UPLOADS.resolve(url.substring("/uploads/".length())).normalize();
                if (f.startsWith(Main.UPLOADS) && Files.exists(f)) return Files.readAllBytes(f);
            } catch (Exception ignored) {}
        }
        if (url.isEmpty()) {
            String name = str(theme.get("name"));
            for (Map<String, Object> s : services) {
                if (!"decoration".equals(Store.str(s.get("id")))) continue;
                Object th = s.get("themes");
                if (th instanceof List) {
                    for (Object o : (List<Object>) th) {
                        if (o instanceof Map && name.equalsIgnoreCase(Store.str(((Map<String, Object>) o).get("name")))) {
                            url = Store.str(((Map<String, Object>) o).get("image"));
                        }
                    }
                }
            }
        }
        if (url.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) return null;
        try {
            HttpRequest req = HttpRequest.newBuilder().uri(URI.create(url))
                    .timeout(Duration.ofSeconds(15)).GET().build();
            HttpResponse<byte[]> r = http().send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (r.statusCode() == 200 && r.body() != null && r.body().length > 0
                    && r.body().length < 4_000_000) {
                return r.body();
            }
        } catch (Exception ignored) {}
        return null;
    }

    /* ------------------------------ helpers ------------------------------ */

    private static String venueText(String v) {
        if ("own".equalsIgnoreCase(v)) return "Customer will use their own place";
        if ("home".equalsIgnoreCase(v)) return "Decoration at customer's home / place";
        if ("arrange".equalsIgnoreCase(v)) return "Organiser will arrange the venue";
        return v == null || v.isEmpty() ? "-" : v;
    }

    private static String serviceName(List<Map<String, Object>> services, String id) {
        for (Map<String, Object> s : services) {
            if (id.equals(Store.str(s.get("id")))) return Store.str(s.get("name"));
        }
        return id;
    }

    private static String join(List<Object> items) {
        StringBuilder sb = new StringBuilder();
        for (Object o : items) {
            if (sb.length() > 0) sb.append(", ");
            sb.append(str(o));
        }
        return sb.toString();
    }

    private static String money(Object o) {
        double v = 0;
        if (o instanceof Number) v = ((Number) o).doubleValue();
        else try { v = Double.parseDouble(str(o)); } catch (Exception ignored) {}
        return group(String.valueOf(Math.round(v)));
    }

    private static String group(String digits) {
        boolean neg = digits.startsWith("-");
        if (neg) digits = digits.substring(1);
        if (digits.length() <= 3) return (neg ? "-" : "") + digits;
        String last3 = digits.substring(digits.length() - 3);
        String rest = digits.substring(0, digits.length() - 3);
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (int i = rest.length() - 1; i >= 0; i--) {
            sb.append(rest.charAt(i));
            count++;
            if (count == 2 && i != 0) { sb.append(','); count = 0; }
        }
        return (neg ? "-" : "") + sb.reverse().toString() + "," + last3;
    }

    private static String str(Object o) { return o == null ? "" : String.valueOf(o); }
}
