import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { SafetyGuard } from "./guard.ts";
import { LoverManager } from "./lovers.ts";
import { Matchmaker } from "./matchmaker.ts";
import {
  ALLOWED_REACTIONS,
  REPORT_REASONS,
  sanitizeGender,
  sanitizeLookingFor,
  sanitizeRegion,
  type ClientData,
  type DASWebSocket,
  type Room,
} from "./types.ts";

const PORT = Number(process.env.PORT || 7860);
const SERVE_FRONTEND = process.env.SERVE_FRONTEND !== "0";
const FRONTEND_DIR = resolve(import.meta.dir, "../../frontend");
const HAS_FRONTEND = SERVE_FRONTEND && existsSync(join(FRONTEND_DIR, "index.html"));
const DB_PATH = process.env.DAS_DB_PATH || resolve(import.meta.dir, "../data/das.sqlite");

const MAX_MSG_LEN = 2000;
const MAX_RELAY_BIN_BYTES = 260 * 1024; // 260 KB ceiling for strict-NAT voice/photo fallback
const RATE_MAX_TOKENS = 8;
const RATE_REFILL_PER_SEC = 1.6; // ~8 msgs per 5s burst
const LOVER_MIN_EACH = 15; // 15+ from each person => 30+ total messages

const matchmaker = new Matchmaker();
const lovers = new LoverManager(DB_PATH);
const guard = new SafetyGuard(lovers.getDatabase());
const clients = new Set<DASWebSocket>();
const rooms = new Map<string, Room>();
const startedAt = Date.now();

function randomId(bytes = 8): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function sendJSON(ws: DASWebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function consumeMessageToken(ws: DASWebSocket): boolean {
  const now = Date.now();
  const b = ws.data.msgBucket;
  const elapsedSec = Math.max(0, (now - b.lastRefill) / 1000);
  b.tokens = Math.min(RATE_MAX_TOKENS, b.tokens + elapsedSec * RATE_REFILL_PER_SEC);
  b.lastRefill = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

function getPeer(ws: DASWebSocket): { room: Room; peer: DASWebSocket } | null {
  const roomId = ws.data.roomId;
  if (!roomId) return null;
  const room = rooms.get(roomId);
  if (!room) {
    ws.data.roomId = null;
    return null;
  }
  const peer = room.a === ws ? room.b : room.a;
  return { room, peer };
}

function recordRoomMessage(room: Room, sender: DASWebSocket): void {
  if (room.a === sender) room.aCount++;
  else room.bCount++;
  sender.data.msgCountInRoom++;

  // Silent unlock at >= 15 messages from EACH person (30+ total)
  if (
    !room.isLoverChat &&
    !room.loverUnlocked &&
    room.aCount >= LOVER_MIN_EACH &&
    room.bCount >= LOVER_MIN_EACH
  ) {
    // Only unlock if they are not already paired as Potential Lovers
    const existing = lovers.hasPair(room.a.data.deviceId, room.b.data.deviceId);
    if (!existing) {
      room.loverUnlocked = true;
      sendJSON(room.a, { t: "lover_unlock", c: room.id });
      sendJSON(room.b, { t: "lover_unlock", c: room.id });
    }
  }
}

function createRoom(
  a: DASWebSocket,
  b: DASWebSocket,
  opts?: { isLoverChat?: boolean; pairId?: string }
): Room {
  const roomId = randomId(10);
  const existingPair = opts?.pairId
    ? { pairId: opts.pairId }
    : lovers.hasPair(a.data.deviceId, b.data.deviceId);

  const room: Room = {
    id: roomId,
    a,
    b,
    createdAt: Date.now(),
    aCount: 0,
    bCount: 0,
    loverUnlocked: false,
    loverReqBy: null,
    isLoverChat: Boolean(opts?.isLoverChat || existingPair),
    pairId: existingPair ? existingPair.pairId : null,
  };
  rooms.set(roomId, room);

  a.data.roomId = roomId;
  b.data.roomId = roomId;
  a.data.lastPeerDevice = b.data.deviceId;
  b.data.lastPeerDevice = a.data.deviceId;
  a.data.msgCountInRoom = 0;
  b.data.msgCountInRoom = 0;

  sendJSON(a, {
    t: "match",
    c: roomId,
    initiator: true,
    pc: b.data.country,
    mc: a.data.country,
    pg: b.data.prefs.gender,
    n: clients.size,
    ...(room.pairId ? { loverPairId: room.pairId } : {}),
  });
  sendJSON(b, {
    t: "match",
    c: roomId,
    initiator: false,
    pc: a.data.country,
    mc: b.data.country,
    pg: a.data.prefs.gender,
    n: clients.size,
    ...(room.pairId ? { loverPairId: room.pairId } : {}),
  });

  lovers.notifyRoomStateChange(a.data.deviceId);
  lovers.notifyRoomStateChange(b.data.deviceId);

  return room;
}

function closeRoom(ws: DASWebSocket, why: "left" | "disconnected"): void {
  const found = getPeer(ws);
  if (!found) return;
  const { room, peer } = found;
  rooms.delete(room.id);
  room.a.data.roomId = null;
  room.b.data.roomId = null;
  room.a.data.msgCountInRoom = 0;
  room.b.data.msgCountInRoom = 0;

  if (peer.readyState === 1) {
    sendJSON(peer, { t: "end", c: room.id, why });
  }
  lovers.notifyRoomStateChange(room.a.data.deviceId);
  lovers.notifyRoomStateChange(room.b.data.deviceId);
}

function startSearch(ws: DASWebSocket, raw: Record<string, unknown>): void {
  const ban = guard.isBanned(ws.data.deviceId, ws.data.devPrint);
  if (ban) {
    sendJSON(ws, { t: "banned", reason: ban.reason, until: ban.until });
    return;
  }
  if (ws.data.roomId) {
    closeRoom(ws, "left");
  }
  const prefs = {
    gender: sanitizeGender(raw.g ?? ws.data.prefs.gender),
    lookingFor: sanitizeLookingFor(raw.lf ?? ws.data.prefs.lookingFor),
    region: sanitizeRegion(raw.r ?? ws.data.prefs.region),
    relax: Boolean(raw.relax),
  };

  const partner = matchmaker.enqueue(ws, prefs);
  if (partner) {
    createRoom(ws, partner);
  } else {
    sendJSON(ws, { t: "searching", n: clients.size, relax: prefs.relax });
  }
}

setInterval(() => {
  const hints = matchmaker.collectExpandHints(8000);
  for (const ws of hints) {
    sendJSON(ws, { t: "expand_hint" });
  }
}, 2000);

setInterval(() => {
  if (clients.size === 0) return;
  const msg = JSON.stringify({ t: "count", n: clients.size });
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(msg);
  }
}, 10000);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const server = Bun.serve<ClientData>({
  port: PORT,
  fetch(req, srv) {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/ws") {
      const deviceParam = (url.searchParams.get("d") || "").trim();
      const deviceId = /^[a-f0-9]{16,64}$/i.test(deviceParam)
        ? deviceParam.toLowerCase()
        : randomId(16);

      const printParam = (url.searchParams.get("p") || "").trim();
      const devPrint = /^[a-f0-9]{16,64}$/i.test(printParam)
        ? printParam.toLowerCase()
        : "";

      const cfCountry = (req.headers.get("cf-ipcountry") || "").toUpperCase();
      const country = /^[A-Z]{2}$/.test(cfCountry) ? cfCountry : "BD";

      const upgraded = srv.upgrade(req, {
        data: {
          id: randomId(8),
          deviceId,
          devPrint,
          country,
          connectedAt: Date.now(),
          roomId: null,
          waiting: false,
          queuedAt: 0,
          expandHintSent: false,
          prefs: { gender: "o", lookingFor: "any", region: "world", relax: false },
          lastPeerDevice: null,
          blockedDevices: new Set<string>(),
          msgBucket: { tokens: RATE_MAX_TOKENS, lastRefill: Date.now() },
          lastTypingAt: 0,
          msgCountInRoom: 0,
        },
      });
      if (upgraded) return undefined;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    if (url.pathname === "/health") {
      return Response.json(
        {
          ok: true,
          service: "date-a-stranger",
          phase: 5,
          online: clients.size,
          waiting: matchmaker.size,
          rooms: rooms.size,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        },
        { headers: CORS_HEADERS }
      );
    }

    if (url.pathname === "/api/live.json") {
      return Response.json(
        {
          online: clients.size,
          at: Math.floor(Date.now() / 1000),
          v: "1.1.0",
        },
        { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    if (HAS_FRONTEND) {
      let relPath = url.pathname === "/" ? "/index.html" : url.pathname;
      relPath = relPath.replace(/\.\./g, "");
      const filePath = join(FRONTEND_DIR, relPath);
      if (existsSync(filePath)) {
        return new Response(Bun.file(filePath));
      }
    }

    return new Response("Date-a-Stranger Signaling Server", { status: 200 });
  },

  websocket: {
    maxPayloadLength: 128 * 1024,
    idleTimeout: 120,
    open(ws) {
      const ban = guard.isBanned(ws.data.deviceId, ws.data.devPrint);
      if (ban) {
        sendJSON(ws, { t: "banned", reason: ban.reason, until: ban.until });
        ws.close(4003, "banned");
        return;
      }

      clients.add(ws);
      lovers.onConnect(ws);
      sendJSON(ws, {
        t: "hello",
        n: clients.size,
        mc: ws.data.country,
        now: Date.now(),
        lovers: lovers.listWithPresence(ws.data.deviceId),
      });
    },

    message(ws, message) {
      const rawStr = typeof message === "string" ? message : new TextDecoder().decode(message);
      if (rawStr === "ping") {
        ws.send("pong");
        return;
      }

      let m: Record<string, unknown>;
      try {
        m = JSON.parse(rawStr);
      } catch {
        return;
      }

      const type = m.t;
      switch (type) {
        case "find":
          startSearch(ws, m);
          break;

        case "cancel":
          matchmaker.remove(ws);
          sendJSON(ws, { t: "idle", n: clients.size });
          break;

        case "count":
          sendJSON(ws, { t: "count", n: clients.size });
          break;

        case "msg": {
          const found = getPeer(ws);
          if (!found) {
            sendJSON(ws, { t: "err", id: m.id, e: "no_chat" });
            return;
          }
          if (!consumeMessageToken(ws)) {
            sendJSON(ws, { t: "err", id: m.id, e: "slow_down" });
            return;
          }
          const text = String(m.x ?? "").trim();
          if (!text || text.length > MAX_MSG_LEN) {
            sendJSON(ws, { t: "err", id: m.id, e: "invalid_text" });
            return;
          }
          const msgId = String(m.id || randomId(6));
          const replyTo = m.re ? String(m.re) : undefined;

          recordRoomMessage(found.room, ws);

          sendJSON(ws, { t: "ack", id: msgId });
          sendJSON(found.peer, {
            t: "msg",
            id: msgId,
            x: text,
            ...(replyTo ? { re: replyTo } : {}),
          });
          break;
        }

        // Tiny 16-byte heartbeat when messages flow over direct P2P so the 30-msg threshold stays exact
        case "bond_tick": {
          const found = getPeer(ws);
          if (!found) return;
          if (!consumeMessageToken(ws)) return;
          recordRoomMessage(found.room, ws);
          break;
        }

        case "ice": {
          const found = getPeer(ws);
          if (!found) return;
          if (!consumeMessageToken(ws)) return;
          const text = String(m.x ?? "").trim().slice(0, 280);
          if (!text) return;
          sendJSON(found.peer, {
            t: "ice",
            id: String(m.id || randomId(6)),
            cat: String(m.cat || "flirt").slice(0, 20),
            x: text,
          });
          break;
        }

        case "photo_req":
        case "photo_allow":
        case "photo_deny": {
          const found = getPeer(ws);
          if (!found) return;
          sendJSON(found.peer, { t: type });
          break;
        }

        case "photo_opened": {
          const found = getPeer(ws);
          if (!found || !m.id) return;
          sendJSON(found.peer, { t: "photo_opened", id: String(m.id) });
          break;
        }

        case "photo_capture_warn": {
          const found = getPeer(ws);
          if (!found) return;
          sendJSON(found.peer, { t: "photo_capture_warn" });
          break;
        }

        case "unsend": {
          const found = getPeer(ws);
          if (!found || !m.id) return;
          sendJSON(found.peer, { t: "unsend", id: String(m.id) });
          break;
        }

        case "typ": {
          const found = getPeer(ws);
          if (!found) return;
          const now = Date.now();
          if (now - ws.data.lastTypingAt < 1200 && m.on) return;
          ws.data.lastTypingAt = now;
          sendJSON(found.peer, { t: "typ", on: Boolean(m.on) });
          break;
        }

        case "rec": {
          const found = getPeer(ws);
          if (!found) return;
          sendJSON(found.peer, { t: "rec", on: Boolean(m.on) });
          break;
        }

        case "seen": {
          const found = getPeer(ws);
          if (!found || !m.id) return;
          sendJSON(found.peer, { t: "seen", id: String(m.id) });
          break;
        }

        case "react": {
          const found = getPeer(ws);
          if (!found || !m.id) return;
          const r = String(m.r || "");
          if (r && !ALLOWED_REACTIONS.has(r)) return;
          sendJSON(found.peer, { t: "react", id: String(m.id), r: r || null });
          break;
        }

        case "rtc_offer":
        case "rtc_answer":
        case "rtc_ice": {
          const found = getPeer(ws);
          if (!found) return;
          sendJSON(found.peer, { t: type, payload: m.payload });
          break;
        }

        case "bin_start": {
          const found = getPeer(ws);
          if (!found) return;
          const size = Number(m.size || 0);
          if (size <= 0 || size > MAX_RELAY_BIN_BYTES) {
            sendJSON(ws, { t: "err", id: m.id, e: "too_large" });
            return;
          }
          if (!consumeMessageToken(ws)) {
            sendJSON(ws, { t: "err", id: m.id, e: "slow_down" });
            return;
          }
          recordRoomMessage(found.room, ws);
          sendJSON(found.peer, {
            t: "bin_start",
            id: String(m.id || ""),
            kind: m.kind === "photo" ? "photo" : "voice",
            mime: String(m.mime || "audio/webm"),
            dur: Number(m.dur || 0),
            peaks: Array.isArray(m.peaks) ? m.peaks.slice(0, 40) : [],
            size,
            total: Number(m.total || 0),
          });
          break;
        }

        case "bin_chunk": {
          const found = getPeer(ws);
          if (!found || typeof m.d !== "string" || m.d.length > 32 * 1024) return;
          sendJSON(found.peer, {
            t: "bin_chunk",
            id: String(m.id || ""),
            i: Number(m.i || 0),
            d: m.d,
          });
          break;
        }

        case "bin_end": {
          const found = getPeer(ws);
          if (!found) return;
          sendJSON(found.peer, { t: "bin_end", id: String(m.id || "") });
          break;
        }

        /* ---------- PHASE 4: POTENTIAL LOVER REQUEST & PRESENCE ---------- */
        case "lover_sync": {
          sendJSON(ws, { t: "lover_list", items: lovers.listWithPresence(ws.data.deviceId) });
          break;
        }

        case "lover_req": {
          const found = getPeer(ws);
          if (!found || !found.room.loverUnlocked) {
            sendJSON(ws, { t: "lover_err", reason: "not_unlocked" });
            return;
          }
          const { room, peer } = found;
          // If peer already requested, finalize immediately!
          if (room.loverReqBy && room.loverReqBy !== ws.data.deviceId) {
            const res = lovers.createPair(room.a.data.deviceId, room.b.data.deviceId);
            if (!res.ok) {
              sendJSON(room.a, { t: "lover_err", reason: res.reason });
              sendJSON(room.b, { t: "lover_err", reason: res.reason });
              return;
            }
            room.isLoverChat = true;
            room.pairId = res.pair.pairId;
            room.loverReqBy = null;
            sendJSON(room.a, { t: "lover_saved", pairId: res.pair.pairId, createdAt: res.pair.createdAt });
            sendJSON(room.b, { t: "lover_saved", pairId: res.pair.pairId, createdAt: res.pair.createdAt });
            return;
          }
          room.loverReqBy = ws.data.deviceId;
          sendJSON(ws, { t: "lover_req_sent" });
          sendJSON(peer, { t: "lover_req" });
          break;
        }

        case "lover_yes": {
          const found = getPeer(ws);
          if (!found || !found.room.loverUnlocked) return;
          const { room } = found;
          if (!room.loverReqBy || room.loverReqBy === ws.data.deviceId) return;
          const res = lovers.createPair(room.a.data.deviceId, room.b.data.deviceId);
          if (!res.ok) {
            sendJSON(room.a, { t: "lover_err", reason: res.reason });
            sendJSON(room.b, { t: "lover_err", reason: res.reason });
            return;
          }
          room.isLoverChat = true;
          room.pairId = res.pair.pairId;
          room.loverReqBy = null;
          sendJSON(room.a, { t: "lover_saved", pairId: res.pair.pairId, createdAt: res.pair.createdAt });
          sendJSON(room.b, { t: "lover_saved", pairId: res.pair.pairId, createdAt: res.pair.createdAt });
          break;
        }

        case "lover_no": {
          const found = getPeer(ws);
          if (!found) return;
          found.room.loverReqBy = null;
          sendJSON(found.peer, { t: "lover_no" });
          break;
        }

        case "lover_inv": {
          const pairId = String(m.pairId || "");
          const res = lovers.createInvite(ws, pairId);
          if (!res.ok) {
            sendJSON(ws, { t: "lover_inv_err", pairId, reason: res.reason });
            return;
          }
          sendJSON(ws, { t: "lover_inv_sent", invId: res.inv.id, pairId });
          break;
        }

        case "lover_inv_yes": {
          const invId = String(m.invId || "");
          const inv = lovers.acceptInvite(ws, invId);
          if (!inv) {
            sendJSON(ws, { t: "lover_inv_err", reason: "expired" });
            return;
          }
          // Cleanly exit any current queue or room for both sides
          matchmaker.remove(inv.fromWs);
          matchmaker.remove(ws);
          if (inv.fromWs.data.roomId) closeRoom(inv.fromWs, "left");
          if (ws.data.roomId) closeRoom(ws, "left");
          createRoom(inv.fromWs, ws, { isLoverChat: true, pairId: inv.pairId });
          break;
        }

        case "lover_inv_no": {
          lovers.declineInvite(ws, String(m.invId || ""));
          break;
        }

        case "lover_inv_x": {
          lovers.cancelInvite(ws, String(m.invId || ""));
          break;
        }

        case "lover_del": {
          const pairId = String(m.pairId || "");
          const res = lovers.deletePair(pairId, ws.data.deviceId);
          if (res.deleted) {
            sendJSON(ws, { t: "lover_removed", pairId });
            if (res.otherDevice) {
              lovers.sendToDevice(res.otherDevice, { t: "lover_removed", pairId });
            }
          }
          break;
        }

        /* ---------- PHASE 4: MINIMAL HARD-FLOOR SAFETY ---------- */
        case "report": {
          const found = getPeer(ws);
          const reason = String(m.reason || "");
          if (!REPORT_REASONS.has(reason)) return;
          if (found) {
            ws.data.blockedDevices.add(found.peer.data.deviceId);
            const outcome = guard.recordReport(
              ws.data.deviceId,
              found.peer.data.deviceId,
              found.peer.data.devPrint,
              reason
            );
            const peerWs = found.peer;
            closeRoom(ws, "left");
            if (outcome.escalated && peerWs.readyState === 1) {
              sendJSON(peerWs, { t: "banned", reason, until: Date.now() + 24 * 60 * 60 * 1000 });
              peerWs.close(4003, "banned");
            }
          }
          sendJSON(ws, { t: "reported", reason });
          break;
        }

        case "u18_flag": {
          guard.flagUnderageSelfDisclosure(ws.data.deviceId, ws.data.devPrint);
          matchmaker.remove(ws);
          closeRoom(ws, "left");
          sendJSON(ws, { t: "banned", reason: "underage", until: Date.now() + 7 * 24 * 60 * 60 * 1000 });
          ws.close(4003, "underage");
          break;
        }

        case "end":
          matchmaker.remove(ws);
          closeRoom(ws, "left");
          sendJSON(ws, { t: "idle", n: clients.size });
          break;

        case "next":
          closeRoom(ws, "left");
          startSearch(ws, m);
          break;

        case "block": {
          const found = getPeer(ws);
          if (found) {
            ws.data.blockedDevices.add(found.peer.data.deviceId);
            closeRoom(ws, "left");
          }
          sendJSON(ws, { t: "blocked" });
          break;
        }
      }
    },

    close(ws) {
      clients.delete(ws);
      matchmaker.remove(ws);
      closeRoom(ws, "disconnected");
      lovers.onDisconnect(ws);
    },
  },
});

console.log(
  `[Date-a-Stranger] v1.1.0 Production Server listening on http://0.0.0.0:${server.port} (frontend=${HAS_FRONTEND}, db=${DB_PATH})`
);
