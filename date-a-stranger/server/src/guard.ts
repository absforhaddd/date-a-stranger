import type { Database } from "bun:sqlite";

const ONE_HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * ONE_HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export interface BanRecord {
  key: string;
  reason: string;
  until: number;
}

/**
 * Minimal Hard-Floor Safety Guard.
 * - Zero nagging word filters on adult/flirty/casual speech.
 * - Protects strictly against: Under-18 signals, Scam/Spam floods, Bots, and repeated Harassment reports.
 * - Uses 128-bit devPrint + deviceId so private-tab evasion is resisted cleanly at O(1) cost.
 */
export class SafetyGuard {
  private db: Database;
  private bans = new Map<string, BanRecord>();
  private recentReports = new Map<string, Map<string, { reason: string; at: number }>>();

  constructor(db: Database) {
    this.db = db;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS safety_bans (
        key TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        until INTEGER NOT NULL
      );
    `);
    this.loadActiveBans();
  }

  private loadActiveBans(): void {
    const now = Date.now();
    this.db.query("DELETE FROM safety_bans WHERE until <= ?").run(now);
    const rows = this.db
      .query("SELECT key, reason, until FROM safety_bans WHERE until > ?")
      .all(now) as BanRecord[];
    for (const r of rows) {
      this.bans.set(r.key, r);
    }
  }

  isBanned(deviceId: string, devPrint: string): BanRecord | null {
    const now = Date.now();
    const keys = [`d:${deviceId}`];
    if (devPrint && devPrint.length >= 16) keys.push(`p:${devPrint}`);

    for (const k of keys) {
      const rec = this.bans.get(k);
      if (!rec) continue;
      if (rec.until <= now) {
        this.bans.delete(k);
        this.db.query("DELETE FROM safety_bans WHERE key = ?").run(k);
        continue;
      }
      return rec;
    }
    return null;
  }

  ban(deviceId: string, devPrint: string, reason: string, durationMs: number): void {
    const until = Date.now() + durationMs;
    const keys = [`d:${deviceId}`];
    if (devPrint && devPrint.length >= 16) keys.push(`p:${devPrint}`);
    const stmt = this.db.query(
      "INSERT OR REPLACE INTO safety_bans (key, reason, until) VALUES (?, ?, ?)"
    );
    for (const k of keys) {
      const rec: BanRecord = { key: k, reason, until };
      this.bans.set(k, rec);
      stmt.run(k, reason, until);
    }
  }

  recordReport(
    reporterDevice: string,
    targetDevice: string,
    targetPrint: string,
    reason: string
  ): { escalated: boolean } {
    const now = Date.now();
    let bucket = this.recentReports.get(targetDevice);
    if (!bucket) {
      bucket = new Map();
      this.recentReports.set(targetDevice, bucket);
    }
    // Prune reports older than 1 hour
    for (const [rep, info] of bucket) {
      if (now - info.at > ONE_HOUR_MS) bucket.delete(rep);
    }
    bucket.set(reporterDevice, { reason, at: now });

    // Underage reports escalate immediately after 2 independent reports; others at 3
    const threshold = reason === "underage" ? 2 : 3;
    if (bucket.size >= threshold) {
      const dur = reason === "underage" ? WEEK_MS : DAY_MS;
      this.ban(targetDevice, targetPrint, reason, dur);
      this.recentReports.delete(targetDevice);
      return { escalated: true };
    }
    return { escalated: false };
  }

  flagUnderageSelfDisclosure(deviceId: string, devPrint: string): void {
    this.ban(deviceId, devPrint, "underage", WEEK_MS);
  }

  async verifyTurnstile(token: string): Promise<boolean> {
    const secret = process.env.TURNSTILE_SECRET;
    if (!secret) return true; // Optional in $0 dev/free mode unless configured
    if (!token) return false;
    try {
      const body = new URLSearchParams({ secret, response: token });
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body,
      });
      const json = (await res.json()) as { success?: boolean };
      return Boolean(json.success);
    } catch {
      return false;
    }
  }
}
