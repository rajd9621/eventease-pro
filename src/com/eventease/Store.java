package com.eventease;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Thread-safe, file-backed collection of JSON records.
 * Each record is a Map&lt;String,Object&gt;. The whole list is persisted
 * to a .json file after every mutation.
 */
public class Store {

    private final Path file;
    private final List<Map<String, Object>> records = new ArrayList<>();

    @SuppressWarnings("unchecked")
    public Store(Path file) {
        this.file = file;
        if (Files.exists(file)) {
            try {
                String text = new String(Files.readAllBytes(file), StandardCharsets.UTF_8).trim();
                if (!text.isEmpty()) {
                    Object parsed = Json.parse(text);
                    if (parsed instanceof List) {
                        for (Object o : (List<Object>) parsed) {
                            if (o instanceof Map) records.add((Map<String, Object>) o);
                        }
                    }
                }
            } catch (IOException e) {
                System.err.println("Could not read " + file + ": " + e.getMessage());
            }
        }
    }

    public synchronized List<Map<String, Object>> all() {
        return new ArrayList<>(records);
    }

    public synchronized Map<String, Object> findById(String id) {
        for (Map<String, Object> r : records) {
            if (id != null && id.equals(str(r.get("id")))) return r;
        }
        return null;
    }

    public synchronized List<Map<String, Object>> where(String key, Object value) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : records) {
            Object v = r.get(key);
            if (value == null ? v == null : value.equals(v)) out.add(r);
        }
        return out;
    }

    public synchronized Map<String, Object> first(String key, Object value) {
        List<Map<String, Object>> list = where(key, value);
        return list.isEmpty() ? null : list.get(0);
    }

    public synchronized void add(Map<String, Object> record) {
        records.add(record);
        save();
    }

    public synchronized void replace(Map<String, Object> record) {
        for (int i = 0; i < records.size(); i++) {
            if (str(records.get(i).get("id")).equals(str(record.get("id")))) {
                records.set(i, record);
                save();
                return;
            }
        }
        records.add(record);
        save();
    }

    public synchronized boolean removeById(String id) {
        boolean removed = records.removeIf(r -> id != null && id.equals(str(r.get("id"))));
        if (removed) save();
        return removed;
    }

    public synchronized void save() {
        try {
            Files.createDirectories(file.getParent());
            Files.write(file, Json.stringify(records).getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            System.err.println("Could not write " + file + ": " + e.getMessage());
        }
    }

    public static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }
}
