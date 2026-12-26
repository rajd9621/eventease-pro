package com.eventease;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * LLM client for EventEase Pro.
 *
 * Supports Google Gemini and Anthropic Claude over plain HTTP (JDK HttpClient,
 * so still zero external libraries).
 *
 * IMPORTANT: the API key is NEVER hard-coded. It is read, in order, from:
 *   1. Environment variables  - AI_API_KEY (or GEMINI_API_KEY / ANTHROPIC_API_KEY)
 *   2. A local file           - data/ai-config.json   {"provider","apiKey","model"}
 *
 * If no key is present the app still works: the AI planner falls back to a
 * built-in rule-based planner, so the feature can be demonstrated offline.
 */
public final class Ai {

    private Ai() {}

    static String provider = "gemini";
    static String apiKey = "";
    static String model = "";
    static String baseUrl = "";

    private static HttpClient HTTP;

    /** Built lazily so it picks up any proxy settings configured at startup. */
    private static synchronized HttpClient http() {
        if (HTTP == null) HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
        return HTTP;
    }

    /* ------------------------------ config ------------------------------ */

    @SuppressWarnings("unchecked")
    public static void init(Path dataDir) {
        // 1. local config file (optional, git-ignored)
        Path cfg = dataDir.resolve("ai-config.json");
        if (Files.exists(cfg)) {
            try {
                Map<String, Object> m = Json.parseObject(
                        new String(Files.readAllBytes(cfg), StandardCharsets.UTF_8));
                provider = or(m.get("provider"), provider);
                apiKey = or(m.get("apiKey"), apiKey);
                model = or(m.get("model"), model);
                baseUrl = or(m.get("baseUrl"), baseUrl);
            } catch (Exception e) {
                System.err.println("Could not read ai-config.json: " + e.getMessage());
            }
        }

        // 2. environment variables win over the file
        provider = envOr("AI_PROVIDER", provider);
        apiKey = envOr("AI_API_KEY", apiKey);
        model = envOr("AI_MODEL", model);
        baseUrl = envOr("AI_BASE_URL", baseUrl);

        // provider-specific fallbacks
        if (apiKey.isEmpty()) apiKey = envOr("GEMINI_API_KEY", "");
        if (apiKey.isEmpty()) apiKey = envOr("ANTHROPIC_API_KEY", "");
        if (apiKey.isEmpty()) apiKey = envOr("GOOGLE_API_KEY", "");

        if (!apiKey.isEmpty() && envOr("ANTHROPIC_API_KEY", "").equals(apiKey)) provider = "anthropic";

        if (model.isEmpty()) {
            model = provider.equalsIgnoreCase("anthropic")
                    ? "claude-3-5-sonnet-latest" : "gemini-2.0-flash";
        }
        if (baseUrl.isEmpty()) {
            baseUrl = provider.equalsIgnoreCase("anthropic")
                    ? "https://api.anthropic.com" : "https://generativelanguage.googleapis.com";
        }

        System.out.println("  AI planner: " + (isConfigured()
                ? provider + " (" + model + ")"
                : "no API key found - using the built-in fallback planner"));
    }

    private static String envOr(String k, String d) {
        String v = System.getenv(k);
        return (v == null || v.isBlank()) ? d : v.trim();
    }

    private static String or(Object v, String d) {
        return v == null || String.valueOf(v).isBlank() ? d : String.valueOf(v);
    }

    public static boolean isConfigured() { return apiKey != null && !apiKey.isBlank(); }
    public static String providerName() { return provider; }
    public static String modelName() { return model; }

    /* ------------------------------ the call ------------------------------ */

    /** Send a single-turn prompt to the configured LLM and return its text. */
    public static String complete(String prompt, int maxTokens) throws IOException, InterruptedException {
        if (!isConfigured()) throw new IOException("No AI API key configured");
        return provider.equalsIgnoreCase("anthropic")
                ? callAnthropic(prompt, maxTokens)
                : callGemini(prompt, maxTokens);
    }

    @SuppressWarnings("unchecked")
    private static String callGemini(String prompt, int maxTokens) throws IOException, InterruptedException {
        Map<String, Object> body = new LinkedHashMap<>();
        List<Object> contents = new ArrayList<>();
        Map<String, Object> c = new LinkedHashMap<>();
        List<Object> parts = new ArrayList<>();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("text", prompt);
        parts.add(p);
        c.put("parts", parts);
        contents.add(c);
        body.put("contents", contents);

        Map<String, Object> gen = new LinkedHashMap<>();
        gen.put("temperature", 0.6);
        gen.put("maxOutputTokens", maxTokens);
        body.put("generationConfig", gen);

        String url = baseUrl + "/v1beta/models/" + model + ":generateContent?key=" + apiKey;
        String resp = post(url, Json.stringify(body), null);

        Map<String, Object> json = Json.parseObject(resp);
        Object cands = json.get("candidates");
        if (cands instanceof List && !((List<Object>) cands).isEmpty()) {
            Map<String, Object> cand = (Map<String, Object>) ((List<Object>) cands).get(0);
            Map<String, Object> content = cand.get("content") instanceof Map
                    ? (Map<String, Object>) cand.get("content") : null;
            if (content != null && content.get("parts") instanceof List) {
                StringBuilder sb = new StringBuilder();
                for (Object o : (List<Object>) content.get("parts")) {
                    if (o instanceof Map) sb.append(Store.str(((Map<String, Object>) o).get("text")));
                }
                if (sb.length() > 0) return sb.toString();
            }
        }
        throw new IOException("Unexpected response from Gemini");
    }

    @SuppressWarnings("unchecked")
    private static String callAnthropic(String prompt, int maxTokens) throws IOException, InterruptedException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", model);
        body.put("max_tokens", maxTokens);
        List<Object> msgs = new ArrayList<>();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("role", "user");
        m.put("content", prompt);
        msgs.add(m);
        body.put("messages", msgs);

        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("x-api-key", apiKey);
        headers.put("anthropic-version", "2023-06-01");

        String resp = post(baseUrl + "/v1/messages", Json.stringify(body), headers);

        Map<String, Object> json = Json.parseObject(resp);
        Object content = json.get("content");
        if (content instanceof List && !((List<Object>) content).isEmpty()) {
            Map<String, Object> first = (Map<String, Object>) ((List<Object>) content).get(0);
            String text = Store.str(first.get("text"));
            if (!text.isEmpty()) return text;
        }
        throw new IOException("Unexpected response from Anthropic");
    }

    private static String post(String url, String body, Map<String, String> extraHeaders)
            throws IOException, InterruptedException {
        HttpRequest.Builder b = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(45))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        if (extraHeaders != null) extraHeaders.forEach(b::header);

        HttpResponse<String> r = http().send(b.build(), HttpResponse.BodyHandlers.ofString());
        if (r.statusCode() < 200 || r.statusCode() >= 300) {
            throw new IOException("AI provider returned HTTP " + r.statusCode() + ": " + trim(r.body()));
        }
        return r.body();
    }

    private static String trim(String s) {
        if (s == null) return "";
        return s.length() > 300 ? s.substring(0, 300) + "..." : s;
    }

    /* ------------------------------ prompt + parsing ------------------------------ */

    @SuppressWarnings("unchecked")
    public static String buildPrompt(String userRequest, int guests, String budget,
                                     List<Map<String, Object>> events,
                                     List<Map<String, Object>> services) {
        StringBuilder ev = new StringBuilder();
        for (Map<String, Object> e : events) {
            ev.append("- ").append(Store.str(e.get("id"))).append(" : ").append(Store.str(e.get("name")))
              .append(" (base Rs.").append(pricingOf(e, "basePrice"))
              .append(", includes ").append(pricingOf(e, "includedGuests")).append(" guests / ")
              .append(pricingOf(e, "includedHours")).append(" hours)\n");
        }
        StringBuilder sv = new StringBuilder();
        for (Map<String, Object> s : services) {
            sv.append("- ").append(Store.str(s.get("id"))).append(" : ").append(Store.str(s.get("name"))).append(" -> ");
            Object opts = s.get("options");
            if (opts instanceof List) {
                List<String> names = new ArrayList<>();
                for (Object o : (List<Object>) opts) {
                    if (o instanceof Map) names.add(Store.str(((Map<String, Object>) o).get("name")));
                }
                sv.append(String.join(" | ", names));
            }
            sv.append("\n");
        }

        return "You are the planning assistant for EventEase Pro, an Indian event booking website.\n\n"
                + "Available event types (id : name):\n" + ev + "\n"
                + "Available services (id : service -> allowed option names):\n" + sv + "\n"
                + "Customer request: \"" + userRequest + "\"\n"
                + "Guests (if given): " + (guests > 0 ? guests : "not specified") + "\n"
                + "Budget (if given): " + (budget == null || budget.isBlank() ? "not specified" : budget) + "\n\n"
                + "Choose the best event type and the best option for each relevant service. "
                + "Use ONLY the ids and option names listed above, spelled exactly as given. "
                + "Reply with STRICT JSON only, no markdown, no extra text, in exactly this shape:\n"
                + "{\"eventId\":\"...\",\"reason\":\"one short sentence\",\"guests\":150,\"hours\":5,"
                + "\"selections\":{\"catering\":\"...\",\"venue\":\"...\",\"decoration\":\"...\",\"photography\":\"...\",\"entertainment\":\"...\"},"
                + "\"theme\":\"...\",\"plan\":[\"step 1\",\"step 2\",\"step 3\"],\"tips\":[\"tip 1\",\"tip 2\"]}\n"
                + "Only include a service in \"selections\" if it is useful for this event.";
    }

    private static String pricingOf(Map<String, Object> event, String key) {
        Object p = event.get("pricing");
        if (p instanceof Map) {
            Object v = ((Map<String, Object>) p).get(key);
            if (v != null) return Store.str(v);
        }
        return "?";
    }

    /** Pull the first JSON object out of an LLM reply (handles stray text / code fences). */
    public static Map<String, Object> extractJson(String text) {
        if (text == null) return new LinkedHashMap<>();
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) return new LinkedHashMap<>();
        try {
            return Json.parseObject(text.substring(start, end + 1));
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    /* ------------------------------ offline fallback ------------------------------ */

    /**
     * Rule-based planner used when no API key is configured, so the feature can
     * still be demonstrated. It picks an event from keywords and mid-tier options.
     */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> fallbackPlan(String request, int guests,
                                                   List<Map<String, Object>> events,
                                                   List<Map<String, Object>> services) {
        String r = request == null ? "" : request.toLowerCase();
        String eventId = "birthday";
        if (r.contains("wedding") || r.contains("shaadi") || r.contains("marriage") || r.contains("vivah")) eventId = "wedding";
        else if (r.contains("corporate") || r.contains("office") || r.contains("conference") || r.contains("company")) eventId = "corporate";
        else if (r.contains("baby") || r.contains("shower") || r.contains("godh bharai")) eventId = "babyshower";
        else if (r.contains("engage") || r.contains("sagai") || r.contains("ring")) eventId = "engagement";
        else if (r.contains("anniversar")) eventId = "anniversary";
        else if (r.contains("house") || r.contains("griha") || r.contains("gruhapravesh")) eventId = "housewarming";
        else if (r.contains("concert") || r.contains("fest") || r.contains("dj night") || r.contains("college")) eventId = "concert";
        else if (r.contains("birthday") || r.contains("bday") || r.contains("cake")) eventId = "birthday";

        int g = guests > 0 ? guests : 100;
        int hours = eventId.equals("wedding") ? 6 : eventId.equals("concert") ? 8 : 4;

        Map<String, Object> selections = new LinkedHashMap<>();
        for (Map<String, Object> s : services) {
            String sid = Store.str(s.get("id"));
            if (sid.equals("venue")) continue; // venue depends on the customer's choice
            Map<String, Object> opt = pickMiddle(s);
            if (opt != null) selections.put(sid, Store.str(opt.get("name")));
        }

        String theme = "Floral Elegance";
        for (Map<String, Object> s : services) {
            if ("decoration".equals(Store.str(s.get("id")))) {
                Object th = s.get("themes");
                if (th instanceof List && !((List<Object>) th).isEmpty())
                    theme = Store.str(((List<Object>) th).get(0));
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("eventId", eventId);
        out.put("reason", "Picked from your description (built-in planner - no AI key configured).");
        out.put("guests", g);
        out.put("hours", hours);
        out.put("selections", selections);
        out.put("theme", theme);
        List<Object> plan = new ArrayList<>();
        plan.add("Confirm the event date, guest count and venue with the organiser.");
        plan.add("Lock the catering menu and finalise the per-plate count.");
        plan.add("Approve the decoration theme and share any reference images.");
        plan.add("Share the final schedule with photography and entertainment teams.");
        out.put("plan", plan);
        List<Object> tips = new ArrayList<>();
        tips.add("Set the API key (see README) to get richer, AI-generated plans.");
        tips.add("Adding a few extra guests or hours changes the total - check the live summary.");
        out.put("tips", tips);
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> pickMiddle(Map<String, Object> service) {
        Object opts = service.get("options");
        if (!(opts instanceof List) || ((List<Object>) opts).isEmpty()) return null;
        List<Object> list = (List<Object>) opts;
        Object pick = list.get(list.size() / 2);
        return pick instanceof Map ? (Map<String, Object>) pick : null;
    }
}
