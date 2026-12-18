import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DASWebSocket, LoverPair } from "./types.ts";

export const MAX_LOVER_SLOTS = 100;
export const INVITE_TTL_MS = 60_000;

export interface PendingInvite {
  id: string;
  pairId: string;
  fromDevice: string;
  toDevice: string;
  fromWs: DASWebSocket;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
}

export interface LoverStatusItem {
  pairId: string;
  online: boolean;
  inChat: boolean;
  createdAt: number;
}

function sendJSON(ws: DASWebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function randomId(bytes = 8): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Zero-cost SQLite-backed Potential Lover store + O(1) live presence & 1-tap invite engine.
 * Stores ONLY ~64-byte opaque hashed pair records (pair_id, dev_a, dev_b, created_at).
 * Zero names, zero notes, zero messages stored on the server.
 */
export class LoverManager {
  private db: Database;
  private onlineMap = new Map<string, Set<DASWebSocket>>();
  private invites = new Map<string, PendingInvite>();

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    this.db.run("PRAGMA journal_mode = WAL;");
    this.db.run(`
      CREATE TABLE IF NOT EXISTS lover_pairs (
        pair_id TEXT PRIMARY KEY,
        dev_a TEXT NOT NULL,
        dev_b TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    this.db.run("CREATE INDEX IF NOT EXISTS idx_lp_a ON lover_pairs(dev_a);");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_lp_b ON lover_pairs(dev_b);");
  }

  getDatabase(): Database {
    return this.db;
  }

  /* ---------- Presence Tracking (O(1)) ---------- */
  onConnect(ws: DASWebSocket): void {
    const dev = ws.data.deviceId;
    let set = this.onlineMap.get(dev);
    if (!set) {
      set = new Set();
      this.onlineMap.set(dev, set);
    }
    set.add(ws);
    this.broadcastPresence(dev);
  }

  onDisconnect(ws: DASWebSocket): void {
    const dev = ws.data.deviceId;
    const set = this.onlineMap.get(dev);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        this.onlineMap.delete(dev);
      }
    }
    // Cancel any outgoing invites from this socket
    for (const [invId, inv] of this.invites) {
      if (inv.fromWs === ws) {
        clearTimeout(inv.timer);
        this.invites.delete(invId);
        this.sendToDevice(inv.toDevice, { t: "lover_inv_x", invId, pairId: inv.pairId });
      }
    }
    this.broadcastPresence(dev);
  }

  notifyRoomStateChange(deviceId: string): void {
    this.broadcastPresence(deviceId);
  }

  getDevicePresence(deviceId: string): { online: boolean; inChat: boolean } {
    const set = this.onlineMap.get(deviceId);
    if (!set || set.size === 0) return { online: false, inChat: false };
    let inChat = false;
    for (const s of set) {
      if (s.readyState === 1 && s.data.roomId) {
        inChat = true;
        break;
      }
    }
    return { online: true, inChat };
  }

  sendToDevice(deviceId: string, payload: Record<string, unknown>): boolean {
    const set = this.onlineMap.get(deviceId);
    if (!set || set.size === 0) return false;
    let sent = false;
    for (const s of set) {
      if (s.readyState === 1) {
        sendJSON(s, payload);
        sent = true;
      }
    }
    return sent;
  }

  private broadcastPresence(deviceId: string): void {
    const pairs = this.getPairsForDevice(deviceId);
    if (pairs.length === 0) return;
    const status = this.getDevicePresence(deviceId);
    for (const p of pairs) {
      const other = p.devA === deviceId ? p.devB : p.devA;
      this.sendToDevice(other, {
        t: "lover_status",
        pairId: p.pairId,
        online: status.online,
        inChat: status.inChat,
      });
    }
  }

  /* ---------- Pair Persistence ---------- */
  getPairsForDevice(deviceId: string): LoverPair[] {
    const rows = this.db
      .query(
        "SELECT pair_id, dev_a, dev_b, created_at FROM lover_pairs WHERE dev_a = ? OR dev_b = ? ORDER BY created_at DESC"
      )
      .all(deviceId, deviceId) as Array<{
      pair_id: string;
      dev_a: string;
      dev_b: string;
      created_at: number;
    }>;
    return rows.map((r) => ({
      pairId: r.pair_id,
      devA: r.dev_a,
      devB: r.dev_b,
      createdAt: r.created_at,
    }));
  }

  getPairById(pairId: string): LoverPair | null {
    const r = this.db
      .query("SELECT pair_id, dev_a, dev_b, created_at FROM lover_pairs WHERE pair_id = ?")
      .get(pairId) as {
      pair_id: string;
      dev_a: string;
      dev_b: string;
      created_at: number;
    } | null;
    if (!r) return null;
    return { pairId: r.pair_id, devA: r.dev_a, devB: r.dev_b, createdAt: r.created_at };
  }

  hasPair(dev1: string, dev2: string): LoverPair | null {
    const [a, b] = dev1 < dev2 ? [dev1, dev2] : [dev2, dev1];
    const r = this.db
      .query("SELECT pair_id, dev_a, dev_b, created_at FROM lover_pairs WHERE dev_a = ? AND dev_b = ?")
      .get(a, b) as {
      pair_id: string;
      dev_a: string;
      dev_b: string;
      created_at: number;
    } | null;
    if (!r) return null;
    return { pairId: r.pair_id, devA: r.dev_a, devB: r.dev_b, createdAt: r.created_at };
  }

  countForDevice(deviceId: string): number {
    const row = this.db
      .query("SELECT COUNT(*) as c FROM lover_pairs WHERE dev_a = ? OR dev_b = ?")
      .get(deviceId, deviceId) as { c: number };
    return row ? row.c : 0;
  }

  createPair(
    dev1: string,
    dev2: string
  ):
    | { ok: true; pair: LoverPair }
    | { ok: false; reason: "same_device" | "already_paired" | "limit_reached" } {
    if (dev1 === dev2 && process.env.ALLOW_SAME_DEVICE !== "1") {
      return { ok: false, reason: "same_device" };
    }
    const existing = this.hasPair(dev1, dev2);
    if (existing) {
      return { ok: false, reason: "already_paired" };
    }
    if (this.countForDevice(dev1) >= MAX_LOVER_SLOTS || this.countForDevice(dev2) >= MAX_LOVER_SLOTS) {
      return { ok: false, reason: "limit_reached" };
    }
    const [devA, devB] = dev1 < dev2 ? [dev1, dev2] : [dev2, dev1];
    const pair: LoverPair = {
      pairId: randomId(8),
      devA,
      devB,
      createdAt: Date.now(),
    };
    this.db
      .query("INSERT INTO lover_pairs (pair_id, dev_a, dev_b, created_at) VALUES (?, ?, ?, ?)")
      .run(pair.pairId, pair.devA, pair.devB, pair.createdAt);
    return { ok: true, pair };
  }

  deletePair(pairId: string, requesterDevice: string): { deleted: boolean; otherDevice?: string } {
    const p = this.getPairById(pairId);
    if (!p) return { deleted: false };
    if (p.devA !== requesterDevice && p.devB !== requesterDevice) {
      return { deleted: false };
    }
    this.db.query("DELETE FROM lover_pairs WHERE pair_id = ?").run(pairId);
    const otherDevice = p.devA === requesterDevice ? p.devB : p.devA;
    return { deleted: true, otherDevice };
  }

  listWithPresence(deviceId: string): LoverStatusItem[] {
    const pairs = this.getPairsForDevice(deviceId);
    return pairs.map((p) => {
      const other = p.devA === deviceId ? p.devB : p.devA;
      const st = this.getDevicePresence(other);
      return {
        pairId: p.pairId,
        online: st.online,
        inChat: st.inChat,
        createdAt: p.createdAt,
      };
    });
  }

  /* ---------- 1-Tap Live Invites ---------- */
  createInvite(
    fromWs: DASWebSocket,
    pairId: string
  ): { ok: true; inv: PendingInvite } | { ok: false; reason: string } {
    const p = this.getPairById(pairId);
    const fromDev = fromWs.data.deviceId;
    if (!p || (p.devA !== fromDev && p.devB !== fromDev)) {
      return { ok: false, reason: "not_found" };
    }
    const toDev = p.devA === fromDev ? p.devB : p.devA;
    const st = this.getDevicePresence(toDev);
    if (!st.online) {
      return { ok: false, reason: "offline" };
    }

    // Cancel any duplicate pending invite for this same pair
    for (const [id, existing] of this.invites) {
      if (existing.pairId === pairId && existing.fromDevice === fromDev) {
        clearTimeout(existing.timer);
        this.invites.delete(id);
      }
    }

    const invId = randomId(6);
    const expiresAt = Date.now() + INVITE_TTL_MS;
    const timer = setTimeout(() => {
      const cur = this.invites.get(invId);
      if (!cur) return;
      this.invites.delete(invId);
      sendJSON(cur.fromWs, { t: "lover_inv_expired", invId, pairId });
      this.sendToDevice(cur.toDevice, { t: "lover_inv_x", invId, pairId });
    }, INVITE_TTL_MS);

    const inv: PendingInvite = {
      id: invId,
      pairId,
      fromDevice: fromDev,
      toDevice: toDev,
      fromWs,
      expiresAt,
      timer,
    };
    this.invites.set(invId, inv);

    this.sendToDevice(toDev, {
      t: "lover_inv",
      invId,
      pairId,
      expiresIn: Math.floor(INVITE_TTL_MS / 1000),
    });

    return { ok: true, inv };
  }

  acceptInvite(toWs: DASWebSocket, invId: string): PendingInvite | null {
    const inv = this.invites.get(invId);
    if (!inv) return null;
    if (inv.toDevice !== toWs.data.deviceId) return null;
    if (inv.fromWs.readyState !== 1) {
      clearTimeout(inv.timer);
      this.invites.delete(invId);
      return null;
    }
    clearTimeout(inv.timer);
    this.invites.delete(invId);
    return inv;
  }

  declineInvite(toWs: DASWebSocket, invId: string): boolean {
    const inv = this.invites.get(invId);
    if (!inv || inv.toDevice !== toWs.data.deviceId) return false;
    clearTimeout(inv.timer);
    this.invites.delete(invId);
    sendJSON(inv.fromWs, { t: "lover_inv_no", invId, pairId: inv.pairId });
    return true;
  }

  cancelInvite(fromWs: DASWebSocket, invId: string): boolean {
    const inv = this.invites.get(invId);
    if (!inv || inv.fromDevice !== fromWs.data.deviceId) return false;
    clearTimeout(inv.timer);
    this.invites.delete(invId);
    this.sendToDevice(inv.toDevice, { t: "lover_inv_x", invId, pairId: inv.pairId });
    return true;
  }
}
