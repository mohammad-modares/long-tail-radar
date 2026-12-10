// Alert persistence via node:sqlite (built into Node 22+). Falls back to an
// in-memory store if the SQLite file cannot be opened (e.g. read-only FS).
import { DatabaseSync } from "node:sqlite";

export function createStore(dbPath = process.env.ALERTS_DB_PATH || "./alerts.db") {
  let db = null;
  try {
    db = new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      pool_address TEXT NOT NULL,
      token_symbol TEXT,
      baseline_price REAL NOT NULL,
      threshold_pct REAL NOT NULL,
      direction TEXT NOT NULL DEFAULT 'any',
      status TEXT NOT NULL DEFAULT 'active',
      fired_change_pct REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      fired_at TEXT
    )`);
  } catch {
    db = null; // in-memory fallback below
  }
  const mem = [];
  let memId = 0;

  function rowToAlert(r) {
    return {
      id: r.id,
      userId: r.user_id,
      poolAddress: r.pool_address,
      tokenSymbol: r.token_symbol,
      baselinePrice: r.baseline_price,
      thresholdPct: r.threshold_pct,
      direction: r.direction,
      status: r.status,
      firedChangePct: r.fired_change_pct,
      createdAt: r.created_at,
      firedAt: r.fired_at,
    };
  }

  return {
    persistent: Boolean(db),
    createAlert({ userId, poolAddress, tokenSymbol, baselinePrice, thresholdPct, direction }) {
      if (db) {
        const info = db.prepare(
          `INSERT INTO alerts (user_id, pool_address, token_symbol, baseline_price, threshold_pct, direction)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(String(userId), poolAddress, tokenSymbol || null, baselinePrice, thresholdPct, direction || "any");
        return rowToAlert(db.prepare("SELECT * FROM alerts WHERE id = ?").get(info.lastInsertRowid));
      }
      const alert = {
        id: ++memId, user_id: String(userId), pool_address: poolAddress,
        token_symbol: tokenSymbol || null, baseline_price: baselinePrice,
        threshold_pct: thresholdPct, direction: direction || "any",
        status: "active", fired_change_pct: null,
        created_at: new Date().toISOString(), fired_at: null,
      };
      mem.push(alert);
      return rowToAlert(alert);
    },
    listAlerts(userId) {
      if (db) {
        return db.prepare("SELECT * FROM alerts WHERE user_id = ? ORDER BY id DESC").all(String(userId)).map(rowToAlert);
      }
      return mem.filter((a) => a.user_id === String(userId)).map(rowToAlert).reverse();
    },
    deleteAlert(id, userId) {
      if (db) {
        const info = db.prepare("DELETE FROM alerts WHERE id = ? AND user_id = ?").run(id, String(userId));
        return info.changes > 0;
      }
      const i = mem.findIndex((a) => a.id === Number(id) && a.user_id === String(userId));
      if (i >= 0) mem.splice(i, 1);
      return i >= 0;
    },
    listActive() {
      if (db) return db.prepare("SELECT * FROM alerts WHERE status = 'active'").all().map(rowToAlert);
      return mem.filter((a) => a.status === "active").map(rowToAlert);
    },
    markFired(id, changePct) {
      if (db) {
        db.prepare("UPDATE alerts SET status = 'fired', fired_change_pct = ?, fired_at = datetime('now') WHERE id = ?")
          .run(changePct, id);
      } else {
        const a = mem.find((x) => x.id === Number(id));
        if (a) { a.status = "fired"; a.fired_change_pct = changePct; a.fired_at = new Date().toISOString(); }
      }
    },
  };
}
