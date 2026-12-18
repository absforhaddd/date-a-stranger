import type { ServerWebSocket } from "bun";

export type Gender = "m" | "f" | "o";
export type LookingFor = "any" | "m" | "f";
export type RegionPref = "bd" | "world";

export interface MatchPrefs {
  gender: Gender;
  lookingFor: LookingFor;
  region: RegionPref;
  relax?: boolean;
}

export interface RateBucket {
  tokens: number;
  lastRefill: number;
}

export interface ClientData {
  id: string;
  deviceId: string;
  devPrint: string;
  country: string;
  connectedAt: number;
  roomId: string | null;
  waiting: boolean;
  queuedAt: number;
  expandHintSent: boolean;
  prefs: MatchPrefs;
  lastPeerDevice: string | null;
  blockedDevices: Set<string>;
  msgBucket: RateBucket;
  lastTypingAt: number;
  msgCountInRoom: number;
}

export type DASWebSocket = ServerWebSocket<ClientData>;

export interface Room {
  id: string;
  a: DASWebSocket;
  b: DASWebSocket;
  createdAt: number;
  aCount: number;
  bCount: number;
  loverUnlocked: boolean;
  loverReqBy: string | null;
  isLoverChat: boolean;
  pairId: string | null;
}

export interface LoverPair {
  pairId: string;
  devA: string;
  devB: string;
  createdAt: number;
}

export const ALLOWED_REACTIONS = new Set([
  "heart",
  "laugh",
  "fire",
  "wow",
  "plead",
  "like",
]);

export const REPORT_REASONS = new Set([
  "underage",
  "scam",
  "bot",
  "harassment",
]);

export function sanitizeGender(v: unknown): Gender {
  return v === "m" || v === "f" || v === "o" ? v : "o";
}

export function sanitizeLookingFor(v: unknown): LookingFor {
  return v === "m" || v === "f" || v === "any" ? v : "any";
}

export function sanitizeRegion(v: unknown): RegionPref {
  return v === "bd" ? "bd" : "world";
}
