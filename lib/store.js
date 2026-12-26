import fs from "node:fs";
import path from "node:path";

/**
 * File-backed collection of JSON records (port of Store.java).
 * Persists the entire array to disk after every mutation.
 */
export class Store {
  constructor(filePath) {
    this.file = filePath;
    this.records = [];
    if (fs.existsSync(filePath)) {
      try {
        const text = fs.readFileSync(filePath, "utf8").trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) {
            this.records = parsed.filter((o) => o && typeof o === "object" && !Array.isArray(o));
          }
        }
      } catch (e) {
        console.error(`Could not read ${filePath}: ${e.message}`);
      }
    }
  }

  all() {
    return this.records.slice();
  }

  findById(id) {
    if (id == null) return null;
    const key = String(id);
    return this.records.find((r) => str(r.id) === key) || null;
  }

  where(key, value) {
    return this.records.filter((r) => (value == null ? r[key] == null : r[key] === value));
  }

  first(key, value) {
    return this.records.find((r) => (value == null ? r[key] == null : r[key] === value)) || null;
  }

  add(record) {
    this.records.push(record);
    this.save();
  }

  replace(record) {
    const id = str(record.id);
    const idx = this.records.findIndex((r) => str(r.id) === id);
    if (idx >= 0) {
      this.records[idx] = record;
    } else {
      this.records.push(record);
    }
    this.save();
  }

  removeById(id) {
    if (id == null) return false;
    const key = String(id);
    const before = this.records.length;
    this.records = this.records.filter((r) => str(r.id) !== key);
    if (this.records.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.records), "utf8");
    } catch (e) {
      console.error(`Could not write ${this.file}: ${e.message}`);
    }
  }
}

export function str(o) {
  return o == null ? "" : String(o);
}
