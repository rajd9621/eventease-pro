package com.eventease;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * EventEase Pro - zero-dependency Java backend.
 *
 * Serves the static front-end from /public, uploaded theme images from
 * /uploads, and a JSON API under /api.
 *
 * Run:  java -cp out com.eventease.Main  [port]
 */
public class Main {

    static final int DEFAULT_PORT = 8080;
    static Path ROOT;
    static Path PUBLIC;
    static Path DATA;
    static Path UPLOADS;

    static Store events, services, gallery, users, bookings, messages, venues;
    static final Map<String, String> TOKENS = new ConcurrentHashMap<>();
    static Store tokens; // persisted so a server restart does not log everyone out

    public static void main(String[] args) throws IOException {
        configureProxy();
        int port = args.length > 0 ? Integer.parseInt(args[0]) : DEFAULT_PORT;

        ROOT = Paths.get(System.getProperty("user.dir")).toAbsolutePath();
        if (!Files.exists(ROOT.resolve("public"))) {
            Path up = ROOT.getParent();
            if (up != null && Files.exists(up.resolve("public"))) ROOT = up;
        }
        PUBLIC = ROOT.resolve("public");
        DATA = ROOT.resolve("data");
        UPLOADS = DATA.resolve("uploads");
        try { Files.createDirectories(UPLOADS); } catch (IOException ignored) {}

        events   = new Store(DATA.resolve("events.json"));
        services = new Store(DATA.resolve("services.json"));
        gallery  = new Store(DATA.resolve("gallery.json"));
        users    = new Store(DATA.resolve("users.json"));
        bookings = new Store(DATA.resolve("bookings.json"));
        messages = new Store(DATA.resolve("messages.json"));
        venues   = new Store(DATA.resolve("venues.json"));
        tokens   = new Store(DATA.resolve("tokens.json"));
        for (Map<String, Object> t : tokens.all()) {
            String tk = str(t.get("token"));
            if (!tk.isEmpty()) TOKENS.put(tk, str(t.get("userId")));
        }

        ensureAdmin();
        Ai.init(DATA);

        HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
        server.createContext("/api", new ApiHandler());
        server.createContext("/uploads", new UploadHandler());
        server.createContext("/", new StaticHandler());
        server.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(8));
        server.start();

        System.out.println("=====================================================");
        System.out.println("  EventEase Pro server running");
        System.out.println("  Open:  http://localhost:" + port);
        System.out.println("  Admin: http://localhost:" + port + "/admin.html");
        System.out.println("=====================================================");
    }

    /**
     * Makes outbound HTTPS work behind a proxy. Many networks (and CI/sandbox
     * environments) expose HTTPS_PROXY / HTTP_PROXY, which Java does not read on
     * its own - so we copy them into the JVM's proxy system properties.
     */
    static void configureProxy() {
        String p = firstNonEmpty(System.getenv("HTTPS_PROXY"), System.getenv("https_proxy"),
                System.getenv("HTTP_PROXY"), System.getenv("http_proxy"));
        if (p == null || p.isBlank()) return;
        try {
            java.net.URI u = java.net.URI.create(p);
            String host = u.getHost();
            int port = u.getPort() > 0 ? u.getPort() : 8080;
            System.setProperty("https.proxyHost", host);
            System.setProperty("https.proxyPort", String.valueOf(port));
            System.setProperty("http.proxyHost", host);
            System.setProperty("http.proxyPort", String.valueOf(port));
            String no = firstNonEmpty(System.getenv("NO_PROXY"), System.getenv("no_proxy"));
            if (no != null && !no.isBlank()) {
                System.setProperty("http.nonProxyHosts", no.replace(",", "|").replace(" ", ""));
            }
            System.out.println("  Network proxy: " + host + ":" + port);
        } catch (Exception ignored) {}
    }

    private static String firstNonEmpty(String... vals) {
        for (String v : vals) if (v != null && !v.isBlank()) return v;
        return null;
    }

    /** Seed a default administrator the first time the app runs. */
    static void ensureAdmin() {
        if (users.first("role", "admin") == null) {
            Map<String, Object> admin = new LinkedHashMap<>();
            admin.put("id", uid());
            admin.put("name", "Event Organiser");
            admin.put("email", "admin@eventease.in");
            admin.put("phone", "9876543210");
            admin.put("password", "admin123");
            admin.put("role", "admin");
            admin.put("createdAt", now());
            users.add(admin);
            System.out.println("  Seeded admin -> admin@eventease.in / admin123");
        }
    }

    /* ============================= API ============================= */

    static class ApiHandler implements HttpHandler {
        @Override public void handle(HttpExchange ex) throws IOException {
            String method = ex.getRequestMethod();
            String path = ex.getRequestURI().getPath();
            Map<String, String> q = query(ex);

            try {
                if (path.equals("/api/health")) { sendJson(ex, 200, ok("EventEase API is running")); return; }

                if (path.equals("/api/register") && method.equals("POST")) { register(ex); return; }
                if (path.equals("/api/login") && method.equals("POST")) { login(ex); return; }
                if (path.equals("/api/me") && method.equals("GET")) { me(ex); return; }

                if (path.equals("/api/events") && method.equals("GET")) { sendJson(ex, 200, events.all()); return; }
                if (path.startsWith("/api/events/") && method.equals("GET")) {
                    Map<String, Object> e = events.findById(path.substring("/api/events/".length()));
                    if (e == null) { sendJson(ex, 404, err("Event not found")); return; }
                    sendJson(ex, 200, e); return;
                }

                if (path.equals("/api/services") && method.equals("GET")) { sendJson(ex, 200, services.all()); return; }
                if (path.equals("/api/gallery") && method.equals("GET")) { sendJson(ex, 200, gallery.all()); return; }
                if (path.equals("/api/venues") && method.equals("GET")) { listVenues(ex, q); return; }

                if (path.equals("/api/upload") && method.equals("POST")) { upload(ex); return; }

                if (path.equals("/api/quote") && method.equals("POST")) { quote(ex); return; }
                if (path.equals("/api/bookings") && method.equals("POST")) { createBooking(ex); return; }
                if (path.equals("/api/bookings") && method.equals("GET")) { listBookings(ex, q); return; }
                if (path.matches("/api/bookings/[^/]+/status") && method.equals("POST")) { updateStatus(ex, path); return; }
                if (path.matches("/api/bookings/[^/]+/pdf") && method.equals("GET")) { bookingPdf(ex, path); return; }

                if (path.equals("/api/messages") && method.equals("GET")) { listMessages(ex, q); return; }
                if (path.equals("/api/messages") && method.equals("POST")) { postMessage(ex); return; }

                if (path.equals("/api/admin/stats") && method.equals("GET")) { adminStats(ex); return; }

                if (path.equals("/api/ai/status") && method.equals("GET")) { aiStatus(ex); return; }
                if (path.equals("/api/ai/plan") && method.equals("POST")) { aiPlan(ex); return; }

                sendJson(ex, 404, err("Unknown endpoint: " + path));
            } catch (Exception e) {
                e.printStackTrace();
                sendJson(ex, 500, err("Server error: " + e.getMessage()));
            }
        }
    }

    /* ------------------------------ AUTH ------------------------------ */

    @SuppressWarnings("unchecked")
    static void register(HttpExchange ex) throws IOException {
        Map<String, Object> body = body(ex);
        String name = str(body.get("name"));
        String email = str(body.get("email")).toLowerCase();
        String phone = str(body.get("phone"));
        String password = str(body.get("password"));

        if (name.isEmpty() || email.isEmpty() || password.isEmpty())
            { sendJson(ex, 400, err("Name, email and password are required")); return; }
        if (users.first("email", email) != null)
            { sendJson(ex, 409, err("An account with this email already exists")); return; }

        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", uid());
        user.put("name", name);
        user.put("email", email);
        user.put("phone", phone);
        user.put("password", password); // demo only - not hashed
        user.put("role", "citizen");     // public sign-up is always a customer
        user.put("createdAt", now());
        users.add(user);

        String token = UUID.randomUUID().toString();
        rememberToken(token, str(user.get("id")));
        sendJson(ex, 200, authPayload(user, token));
    }

    /** Keeps a login alive across server restarts by persisting the token. */
    static void rememberToken(String token, String userId) {
        TOKENS.put(token, userId);
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("id", token);
        rec.put("token", token);
        rec.put("userId", userId);
        rec.put("at", now());
        tokens.add(rec);
    }

    static void login(HttpExchange ex) throws IOException {
        Map<String, Object> body = body(ex);
        String email = str(body.get("email")).toLowerCase();
        String password = str(body.get("password"));

        Map<String, Object> user = users.first("email", email);
        if (user == null || !str(user.get("password")).equals(password))
            { sendJson(ex, 401, err("Invalid email or password")); return; }

        String token = UUID.randomUUID().toString();
        rememberToken(token, str(user.get("id")));
        sendJson(ex, 200, authPayload(user, token));
    }

    static void me(HttpExchange ex) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        sendJson(ex, 200, publicUser(user));
    }

    static Map<String, Object> authPayload(Map<String, Object> user, String token) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("token", token);
        m.put("user", publicUser(user));
        return m;
    }

    static Map<String, Object> publicUser(Map<String, Object> u) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", u.get("id"));
        m.put("name", u.get("name"));
        m.put("email", u.get("email"));
        m.put("phone", u.get("phone"));
        m.put("role", u.get("role"));
        return m;
    }

    /* ------------------------------ UPLOAD ------------------------------ */

    static void upload(HttpExchange ex) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;

        Map<String, Object> body = body(ex);
        String dataUrl = str(body.get("dataUrl"));
        String name = str(body.get("name"));
        int comma = dataUrl.indexOf(',');
        if (!dataUrl.startsWith("data:") || comma < 0)
            { sendJson(ex, 400, err("Invalid image data")); return; }

        String meta = dataUrl.substring(5, dataUrl.indexOf(';'));
        String ext = "png";
        if (meta.contains("jpeg") || meta.contains("jpg")) ext = "jpg";
        else if (meta.contains("webp")) ext = "webp";
        else if (meta.contains("gif")) ext = "gif";

        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(dataUrl.substring(comma + 1));
        } catch (IllegalArgumentException e) {
            sendJson(ex, 400, err("Could not read the image")); return;
        }
        if (bytes.length > 5 * 1024 * 1024)
            { sendJson(ex, 413, err("Image is too large (max 5 MB)")); return; }

        String safe = (name == null || name.isEmpty() ? "theme" : name.replaceAll("[^a-zA-Z0-9._-]", "_"));
        String file = uid() + "_" + safe;
        if (!file.endsWith("." + ext)) file += "." + ext;
        Files.write(UPLOADS.resolve(file), bytes);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("url", "/uploads/" + file);
        sendJson(ex, 200, res);
    }

    /* ------------------------------ VENUES ------------------------------ */

    /**
     * Returns venues that can host the given guest count, ranked with those in
     * the requested area first and then by the smallest adequate capacity.
     */
    static void listVenues(HttpExchange ex, Map<String, String> q) throws IOException {
        int guests = (int) dbl(q.get("guests"), 0);
        String area = str(q.get("area")).toLowerCase().trim();

        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> v : venues.all()) {
            int cap = (int) dbl(v.get("capacity"), 0);
            if (guests > 0 && cap < guests) continue;
            Map<String, Object> copy = new LinkedHashMap<>(v);
            String va = Store.str(v.get("area")).toLowerCase();
            String vc = Store.str(v.get("city")).toLowerCase();
            boolean match = !area.isEmpty() && (va.contains(area) || vc.contains(area) || area.contains(va));
            copy.put("areaMatch", match);
            copy.put("available", true);
            copy.put("capacityFit", guests > 0 ? (cap - guests) : cap);
            out.add(copy);
        }
        out.sort((a, b) -> {
            int am = Boolean.TRUE.equals(a.get("areaMatch")) ? 0 : 1;
            int bm = Boolean.TRUE.equals(b.get("areaMatch")) ? 0 : 1;
            if (am != bm) return am - bm;
            return (int) (dbl(a.get("capacity"), 0) - dbl(b.get("capacity"), 0));
        });

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("guests", guests);
        res.put("area", area);
        res.put("count", out.size());
        res.put("venues", out);
        sendJson(ex, 200, res);
    }

    static Map<String, Object> resolveVenue(String id) {
        if (id == null || id.isEmpty()) return null;
        return venues.findById(id);
    }

    /** Reads the cateringMenus array from a request body. */
    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> asMenuList(Object o) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (o instanceof List) {
            for (Object e : (List<Object>) o) {
                if (e instanceof Map) out.add((Map<String, Object>) e);
            }
        }
        return out;
    }

    /* ------------------------------ PRICING ------------------------------ */

    static void quote(HttpExchange ex) throws IOException {
        Map<String, Object> body = body(ex);
        Map<String, Object> event = events.findById(str(body.get("eventId")));
        if (event == null) { sendJson(ex, 404, err("Event not found")); return; }
        int guests = (int) dbl(body.get("guests"), 0);
        int hours = (int) dbl(body.get("hours"), 0);
        String venueArrangement = str(body.get("venueArrangement"));
        if (venueArrangement.isEmpty()) venueArrangement = "arrange";
        boolean customTheme = Boolean.TRUE.equals(body.get("customTheme"));
        @SuppressWarnings("unchecked")
        Map<String, Object> selections = body.get("selections") instanceof Map
                ? (Map<String, Object>) body.get("selections") : new HashMap<>();
        List<Map<String, Object>> cateringMenus = asMenuList(body.get("cateringMenus"));
        Map<String, Object> venue = resolveVenue(str(body.get("venueId")));
        sendJson(ex, 200, Pricing.calculate(event, services.all(), selections, cateringMenus, venue,
                guests, hours, venueArrangement, customTheme));
    }

    /* ------------------------------ BOOKINGS ------------------------------ */

    @SuppressWarnings("unchecked")
    static void createBooking(HttpExchange ex) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;

        Map<String, Object> body = body(ex);
        Map<String, Object> event = events.findById(str(body.get("eventId")));
        if (event == null) { sendJson(ex, 400, err("Please choose a valid event type")); return; }

        String name = str(body.get("name"));
        String email = str(body.get("email"));
        String phone = str(body.get("phone"));
        String location = str(body.get("location"));
        String date = str(body.get("date"));
        String startTime = str(body.get("startTime"));
        String endTime = str(body.get("endTime"));
        String notes = str(body.get("notes"));
        String feedback = str(body.get("feedback"));
        String customEventName = str(body.get("customEventName"));
        String customEventDescription = str(body.get("customEventDescription"));
        String venueArrangement = str(body.get("venueArrangement"));
        if (venueArrangement.isEmpty()) venueArrangement = "arrange";
        boolean accepted = Boolean.TRUE.equals(body.get("acceptedTerms"));

        if (name.isEmpty() || phone.isEmpty() || email.isEmpty() || location.isEmpty() || date.isEmpty())
            { sendJson(ex, 400, err("Name, email, phone, location and date are required")); return; }
        if (!accepted) { sendJson(ex, 400, err("You must accept the terms & conditions to book")); return; }
        if (Boolean.TRUE.equals(event.get("custom")) && customEventName.isEmpty())
            { sendJson(ex, 400, err("Please tell us what kind of event you want to plan")); return; }

        int guests = (int) dbl(body.get("guests"), 0);
        if (guests <= 0) { sendJson(ex, 400, err("Please enter the number of guests")); return; }

        int hours = hoursBetween(startTime, endTime);
        if (hours <= 0) hours = (int) dbl(body.get("hours"), 4);

        Map<String, Object> selections = body.get("selections") instanceof Map
                ? (Map<String, Object>) body.get("selections") : new HashMap<>();

        Map<String, Object> theme = body.get("theme") instanceof Map
                ? (Map<String, Object>) body.get("theme") : new LinkedHashMap<>();
        boolean customTheme = Boolean.TRUE.equals(theme.get("custom"))
                || str(theme.get("name")).toLowerCase().contains("custom");

        Map<String, Object> customMenu = body.get("customMenu") instanceof Map
                ? (Map<String, Object>) body.get("customMenu") : new LinkedHashMap<>();

        List<Map<String, Object>> cateringMenus = asMenuList(body.get("cateringMenus"));
        Map<String, Object> venue = resolveVenue(str(body.get("venueId")));
        Map<String, Object> breakdown = Pricing.calculate(
                event, services.all(), selections, cateringMenus, venue,
                guests, hours, venueArrangement, customTheme);

        Map<String, Object> booking = new LinkedHashMap<>();
        booking.put("id", "BK" + System.currentTimeMillis() % 1000000 + (int) (Math.random() * 900 + 100));
        booking.put("userId", user.get("id"));
        booking.put("name", name);
        booking.put("email", email);
        booking.put("phone", phone);
        booking.put("eventId", event.get("id"));
        booking.put("eventName", event.get("name"));
        booking.put("customEventName", customEventName);
        booking.put("customEventDescription", customEventDescription);
        booking.put("location", location);
        booking.put("venueArrangement", venueArrangement);
        booking.put("date", date);
        booking.put("startTime", startTime);
        booking.put("endTime", endTime);
        booking.put("hours", hours);
        booking.put("guests", guests);
        booking.put("selections", selections);
        booking.put("cateringMenus", cateringMenus);
        booking.put("venueId", venue != null ? venue.get("id") : "");
        booking.put("venueName", venue != null ? venue.get("name") : "");
        booking.put("venueArea", venue != null ? venue.get("area") : "");
        booking.put("theme", theme);
        booking.put("customMenu", customMenu);
        booking.put("payment", body.get("payment") != null ? body.get("payment") : new LinkedHashMap<>());
        booking.put("notes", notes);
        booking.put("feedback", feedback);
        booking.put("acceptedTerms", true);
        booking.put("termsAccepted", event.get("terms") != null ? event.get("terms") : new java.util.ArrayList<>());
        booking.put("breakdown", breakdown);
        booking.put("total", breakdown.get("total"));
        booking.put("status", "Pending");
        booking.put("createdAt", now());
        bookings.add(booking);

        addMessage(str(booking.get("id")), "system", "Organiser",
                "Booking received for " + event.get("name") + ". Our organiser will review and reply shortly.");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("booking", booking);
        sendJson(ex, 200, out);
    }

    static void listBookings(HttpExchange ex, Map<String, String> q) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        if ("admin".equals(str(user.get("role")))) {
            sendJson(ex, 200, bookings.all());
        } else {
            sendJson(ex, 200, bookings.where("userId", user.get("id")));
        }
    }

    static void updateStatus(HttpExchange ex, String path) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        if (!"admin".equals(str(user.get("role")))) { sendJson(ex, 403, err("Admin access required")); return; }

        String id = path.substring("/api/bookings/".length(), path.length() - "/status".length());
        Map<String, Object> booking = bookings.findById(id);
        if (booking == null) { sendJson(ex, 404, err("Booking not found")); return; }

        Map<String, Object> body = body(ex);
        String oldStatus = str(booking.get("status"));
        String newStatus = str(body.get("status"));
        booking.put("status", newStatus);
        bookings.replace(booking);
        if (!newStatus.isEmpty() && !newStatus.equals(oldStatus)) {
            addMessage(id, "system", "Organiser", "Booking status updated to: " + newStatus);
        }
        sendJson(ex, 200, booking);
    }

    static void bookingPdf(HttpExchange ex, String path) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;

        String id = path.substring("/api/bookings/".length(), path.length() - "/pdf".length());
        Map<String, Object> booking = bookings.findById(id);
        if (booking == null) { sendJson(ex, 404, err("Booking not found")); return; }

        boolean isAdmin = "admin".equals(str(user.get("role")));
        if (!isAdmin && !str(booking.get("userId")).equals(str(user.get("id"))))
            { sendJson(ex, 403, err("Not allowed")); return; }

        byte[] pdf = BookingPdf.build(booking, services.all());
        Headers h = ex.getResponseHeaders();
        h.set("Content-Type", "application/pdf");
        h.set("Content-Disposition", "attachment; filename=\"EventEase-" + id + ".pdf\"");
        ex.sendResponseHeaders(200, pdf.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(pdf); }
    }

    /* ------------------------------ MESSAGES ------------------------------ */

    static void listMessages(HttpExchange ex, Map<String, String> q) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        String bookingId = q.get("bookingId");
        if (bookingId == null || bookingId.isEmpty()) { sendJson(ex, 400, err("bookingId required")); return; }

        Map<String, Object> booking = bookings.findById(bookingId);
        if (booking == null) { sendJson(ex, 404, err("Booking not found")); return; }
        if (!"admin".equals(str(user.get("role"))) && !str(booking.get("userId")).equals(str(user.get("id"))))
            { sendJson(ex, 403, err("Not allowed")); return; }

        sendJson(ex, 200, messages.where("bookingId", bookingId));
    }

    static void postMessage(HttpExchange ex) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        Map<String, Object> body = body(ex);
        String bookingId = str(body.get("bookingId"));
        String text = str(body.get("text")).trim();
        if (bookingId.isEmpty() || text.isEmpty()) { sendJson(ex, 400, err("bookingId and text required")); return; }

        Map<String, Object> booking = bookings.findById(bookingId);
        if (booking == null) { sendJson(ex, 404, err("Booking not found")); return; }

        boolean isAdmin = "admin".equals(str(user.get("role")));
        if (!isAdmin && !str(booking.get("userId")).equals(str(user.get("id"))))
            { sendJson(ex, 403, err("Not allowed")); return; }

        Map<String, Object> msg = addMessage(bookingId, isAdmin ? "admin" : "user",
                str(user.get("name")), text);
        sendJson(ex, 200, msg);
    }

    static Map<String, Object> addMessage(String bookingId, String from, String sender, String text) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("id", uid());
        msg.put("bookingId", bookingId);
        msg.put("from", from);
        msg.put("sender", sender);
        msg.put("text", text);
        msg.put("at", now());
        messages.add(msg);
        return msg;
    }

    /* ------------------------------ ADMIN ------------------------------ */

    static void adminStats(HttpExchange ex) throws IOException {
        Map<String, Object> user = requireUser(ex);
        if (user == null) return;
        if (!"admin".equals(str(user.get("role")))) { sendJson(ex, 403, err("Admin access required")); return; }

        double revenue = 0;
        int pending = 0, confirmed = 0;
        for (Map<String, Object> b : bookings.all()) {
            revenue += dbl(b.get("total"), 0);
            String s = str(b.get("status"));
            if ("Pending".equals(s)) pending++;
            if ("Confirmed".equals(s)) confirmed++;
        }
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalBookings", bookings.all().size());
        stats.put("pending", pending);
        stats.put("confirmed", confirmed);
        stats.put("revenue", Math.round(revenue));
        stats.put("users", users.all().size());
        stats.put("events", events.all().size());
        sendJson(ex, 200, stats);
    }

    /* ------------------------------ AI PLANNER ------------------------------ */

    static void aiStatus(HttpExchange ex) throws IOException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("configured", Ai.isConfigured());
        m.put("provider", Ai.isConfigured() ? Ai.providerName() : "");
        m.put("model", Ai.isConfigured() ? Ai.modelName() : "");
        sendJson(ex, 200, m);
    }

    /**
     * Turns a plain-language request into a concrete plan. The LLM does the
     * choosing; our own pricing engine then computes the authoritative estimate
     * from those choices, so the numbers always match the rest of the site.
     */
    @SuppressWarnings("unchecked")
    static void aiPlan(HttpExchange ex) throws IOException {
        Map<String, Object> body = body(ex);
        String request = str(body.get("prompt"));
        if (request.isBlank()) { sendJson(ex, 400, err("Please describe the event you want to plan")); return; }
        int guests = (int) dbl(body.get("guests"), 0);
        String budget = str(body.get("budget"));

        List<Map<String, Object>> evs = events.all();
        List<Map<String, Object>> svcs = services.all();

        Map<String, Object> plan;
        String source, warning = "";

        if (Ai.isConfigured()) {
            try {
                String reply = Ai.complete(Ai.buildPrompt(request, guests, budget, evs, svcs), 1400);
                plan = Ai.extractJson(reply);
                source = "ai";
                if (plan.isEmpty()) {
                    plan = Ai.fallbackPlan(request, guests, evs, svcs);
                    source = "fallback";
                    warning = "The AI reply could not be parsed, so the built-in plan is shown.";
                }
            } catch (Exception e) {
                plan = Ai.fallbackPlan(request, guests, evs, svcs);
                source = "fallback";
                warning = "AI request failed (" + e.getMessage() + "). Showing the built-in plan.";
            }
        } else {
            plan = Ai.fallbackPlan(request, guests, evs, svcs);
            source = "fallback";
            warning = ""; // no developer message on a customer-facing page
        }

        // --- validate the chosen event against our catalogue ---
        Map<String, Object> event = events.findById(str(plan.get("eventId")));
        if (event == null && !evs.isEmpty()) event = evs.get(0);
        if (event == null) { sendJson(ex, 500, err("No event types are configured")); return; }
        plan.put("eventId", event.get("id"));

        // --- keep only selections that really exist ---
        Map<String, Object> clean = new LinkedHashMap<>();
        if (plan.get("selections") instanceof Map) {
            Map<String, Object> sel = (Map<String, Object>) plan.get("selections");
            for (Map<String, Object> s : svcs) {
                String sid = str(s.get("id"));
                Object chosen = sel.get(sid);
                if (chosen == null) continue;
                String name = str(chosen);
                if (s.get("options") instanceof List) {
                    for (Object o : (List<Object>) s.get("options")) {
                        if (o instanceof Map && str(((Map<String, Object>) o).get("name")).equalsIgnoreCase(name)) {
                            name = str(((Map<String, Object>) o).get("name"));
                            clean.put(sid, name);
                            break;
                        }
                    }
                }
            }
        }

        int g = (int) dbl(plan.get("guests"), guests > 0 ? guests : 100);
        if (g <= 0) g = 100;
        Map<String, Object> rules = event.get("pricing") instanceof Map
                ? (Map<String, Object>) event.get("pricing") : new LinkedHashMap<>();
        int h = (int) dbl(plan.get("hours"), 4);
        int incH = (int) dbl(rules.get("includedHours"), 4);
        if (h < incH) h = incH;

        Map<String, Object> estimate = Pricing.calculate(event, svcs, clean, null, null, g, h, "arrange", false);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("source", source);
        out.put("provider", Ai.isConfigured() ? Ai.providerName() : "");
        out.put("model", Ai.isConfigured() ? Ai.modelName() : "");
        out.put("warning", warning);
        out.put("eventId", event.get("id"));
        out.put("eventName", event.get("name"));
        out.put("reason", str(plan.get("reason")));
        out.put("guests", g);
        out.put("hours", h);
        out.put("selections", clean);
        out.put("theme", str(plan.get("theme")));
        out.put("plan", plan.get("plan") instanceof List ? plan.get("plan") : new java.util.ArrayList<>());
        out.put("tips", plan.get("tips") instanceof List ? plan.get("tips") : new java.util.ArrayList<>());
        out.put("estimate", estimate);
        sendJson(ex, 200, out);
    }

    /* ------------------------------ STATIC FILES ------------------------------ */

    static class StaticHandler implements HttpHandler {
        @Override public void handle(HttpExchange ex) throws IOException {
            String path = ex.getRequestURI().getPath();
            if (path.equals("/") || path.isEmpty()) path = "/index.html";
            Path file = PUBLIC.resolve(path.substring(1)).normalize();
            serveFile(ex, file, PUBLIC);
        }
    }

    /** Serves user-uploaded theme images from data/uploads. */
    static class UploadHandler implements HttpHandler {
        @Override public void handle(HttpExchange ex) throws IOException {
            String path = ex.getRequestURI().getPath();
            String rel = path.startsWith("/uploads/") ? path.substring("/uploads/".length()) : "";
            Path file = UPLOADS.resolve(rel).normalize();
            serveFile(ex, file, UPLOADS);
        }
    }

    static void serveFile(HttpExchange ex, Path file, Path base) throws IOException {
        if (!file.startsWith(base) || !Files.exists(file) || Files.isDirectory(file)) {
            byte[] body = "404 Not Found".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(404, body.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(body); }
            return;
        }
        byte[] bytes = Files.readAllBytes(file);
        ex.getResponseHeaders().set("Content-Type", contentType(file.toString()));
        // always serve fresh files, so a browser never runs a stale cached script
        ex.getResponseHeaders().set("Cache-Control", "no-store, no-cache, must-revalidate");
        ex.getResponseHeaders().set("Pragma", "no-cache");
        ex.getResponseHeaders().set("Expires", "0");
        ex.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }

    static String contentType(String name) {
        if (name.endsWith(".html")) return "text/html; charset=utf-8";
        if (name.endsWith(".css")) return "text/css; charset=utf-8";
        if (name.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (name.endsWith(".json")) return "application/json; charset=utf-8";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".gif")) return "image/gif";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    /* ------------------------------ HELPERS ------------------------------ */

    static Map<String, Object> requireUser(HttpExchange ex) throws IOException {
        String token = tokenOf(ex);
        String userId = token == null ? null : TOKENS.get(token);
        Map<String, Object> user = userId == null ? null : users.findById(userId);
        if (user == null) sendJson(ex, 401, err("Please log in to continue"));
        return user;
    }

    static String tokenOf(HttpExchange ex) {
        Headers h = ex.getRequestHeaders();
        String auth = h.getFirst("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) return auth.substring(7).trim();
        Map<String, String> q = query(ex);
        return q.get("token");
    }

    static Map<String, Object> body(HttpExchange ex) throws IOException {
        String text = readAll(ex.getRequestBody());
        if (text == null || text.trim().isEmpty()) return new LinkedHashMap<>();
        return Json.parseObject(text);
    }

    static String readAll(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) sb.append(new String(buf, 0, n, StandardCharsets.UTF_8));
        return sb.toString();
    }

    static Map<String, String> query(HttpExchange ex) {
        Map<String, String> map = new HashMap<>();
        String raw = ex.getRequestURI().getRawQuery();
        if (raw == null) return map;
        for (String pair : raw.split("&")) {
            int i = pair.indexOf('=');
            if (i < 0) continue;
            try {
                map.put(URLDecoder.decode(pair.substring(0, i), "UTF-8"),
                        URLDecoder.decode(pair.substring(i + 1), "UTF-8"));
            } catch (Exception ignored) {}
        }
        return map;
    }

    static void sendJson(HttpExchange ex, int status, Object payload) throws IOException {
        byte[] bytes = Json.stringify(payload).getBytes(StandardCharsets.UTF_8);
        Headers h = ex.getResponseHeaders();
        h.set("Content-Type", "application/json; charset=utf-8");
        h.set("Access-Control-Allow-Origin", "*");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }

    static Map<String, Object> ok(String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", true);
        m.put("message", message);
        return m;
    }

    static Map<String, Object> err(String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", false);
        m.put("error", message);
        return m;
    }

    static String uid() { return UUID.randomUUID().toString().substring(0, 8); }

    static String now() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
    }

    static String str(Object o) { return o == null ? "" : String.valueOf(o); }

    static double dbl(Object o, double fallback) {
        if (o instanceof Number) return ((Number) o).doubleValue();
        try { return Double.parseDouble(str(o)); } catch (Exception e) { return fallback; }
    }

    static int hoursBetween(String start, String end) {
        try {
            int sh = Integer.parseInt(start.split(":")[0]);
            int sm = Integer.parseInt(start.split(":")[1]);
            int eh = Integer.parseInt(end.split(":")[0]);
            int em = Integer.parseInt(end.split(":")[1]);
            int mins = (eh * 60 + em) - (sh * 60 + sm);
            if (mins <= 0) mins += 24 * 60;
            return Math.max(1, (int) Math.round(mins / 60.0));
        } catch (Exception e) {
            return 0;
        }
    }
}
