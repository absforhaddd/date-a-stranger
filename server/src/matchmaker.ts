import type { DASWebSocket, MatchPrefs } from "./types.ts";

/**
 * High-speed in-memory Matchmaker for Date-a-Stranger.
 * - Matches by Gender, LookingFor, and Region (Bangladesh vs Worldwide)
 * - Respects per-device block lists
 * - Avoids immediately re-matching the exact same last peer when alternatives exist
 * - Supports explicit user opt-in "relax" expansion after waiting
 */
export class Matchmaker {
  private queue: DASWebSocket[] = [];
  private queuedSet = new Set<DASWebSocket>();

  get size(): number {
    return this.queue.length;
  }

  enqueue(ws: DASWebSocket, prefs: MatchPrefs): DASWebSocket | null {
    // Ensure not already queued
    this.remove(ws);

    ws.data.prefs = prefs;
    ws.data.waiting = true;
    ws.data.queuedAt = Date.now();
    ws.data.expandHintSent = false;

    const match = this.findBestPartner(ws);
    if (match) {
      this.remove(match);
      ws.data.waiting = false;
      match.data.waiting = false;
      return match;
    }

    this.queue.push(ws);
    this.queuedSet.add(ws);
    return null;
  }

  remove(ws: DASWebSocket): boolean {
    if (!this.queuedSet.has(ws)) {
      ws.data.waiting = false;
      return false;
    }
    this.queuedSet.delete(ws);
    ws.data.waiting = false;
    const idx = this.queue.indexOf(ws);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    return true;
  }

  /**
   * Sweep waiting users and emit an expand hint if they've waited >= thresholdMs
   * with restrictive filters (lookingFor !== 'any' or region === 'bd').
   */
  collectExpandHints(thresholdMs = 8000): DASWebSocket[] {
    const now = Date.now();
    const toNotify: DASWebSocket[] = [];
    for (const ws of this.queue) {
      if (ws.data.expandHintSent || ws.data.prefs.relax) continue;
      const isFiltered =
        ws.data.prefs.lookingFor !== "any" || ws.data.prefs.region === "bd";
      if (isFiltered && now - ws.data.queuedAt >= thresholdMs) {
        ws.data.expandHintSent = true;
        toNotify.push(ws);
      }
    }
    return toNotify;
  }

  private findBestPartner(seeker: DASWebSocket): DASWebSocket | null {
    let fallbackRepeat: DASWebSocket | null = null;

    for (let i = 0; i < this.queue.length; i++) {
      const cand = this.queue[i];
      if (cand === seeker) continue;
      if (cand.readyState !== 1) continue;
      if (!this.isCompatible(seeker, cand)) continue;

      // Prefer someone we didn't literally just disconnect from
      const isRepeat =
        seeker.data.lastPeerDevice !== null &&
        seeker.data.lastPeerDevice === cand.data.deviceId;

      if (!isRepeat) {
        return cand;
      }
      if (!fallbackRepeat) {
        fallbackRepeat = cand;
      }
    }

    // Only rematch last peer if nobody else compatible is waiting and they waited > 4s
    if (fallbackRepeat && Date.now() - fallbackRepeat.data.queuedAt > 4000) {
      return fallbackRepeat;
    }

    return null;
  }

  private isCompatible(a: DASWebSocket, b: DASWebSocket): boolean {
    // Prevent matching same device across two tabs (unless explicitly in local dev test mode)
    if (
      process.env.ALLOW_SAME_DEVICE !== "1" &&
      a.data.deviceId === b.data.deviceId
    ) {
      return false;
    }

    // Respect mutual block lists
    if (
      a.data.blockedDevices.has(b.data.deviceId) ||
      b.data.blockedDevices.has(a.data.deviceId)
    ) {
      return false;
    }

    const pa = a.data.prefs;
    const pb = b.data.prefs;

    // Gender / Looking-For compatibility (honored unless user opted into relax)
    const aAcceptsB =
      pa.relax || pa.lookingFor === "any" || pa.lookingFor === pb.gender;
    const bAcceptsA =
      pb.relax || pb.lookingFor === "any" || pb.lookingFor === pa.gender;
    if (!aAcceptsB || !bAcceptsA) return false;

    // Region compatibility (Bangladesh-only vs Worldwide)
    const aIsBD = a.data.country === "BD" || pa.region === "bd";
    const bIsBD = b.data.country === "BD" || pb.region === "bd";

    if (pa.region === "bd" && !pa.relax && !bIsBD) return false;
    if (pb.region === "bd" && !pb.relax && !aIsBD) return false;

    return true;
  }
}
