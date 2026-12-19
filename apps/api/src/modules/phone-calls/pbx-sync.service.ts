import { dialableNumber } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { captureError } from "../../lib/observability/error-capture";
import { lookupCaller, noteMissedCall } from "./phone-calls.service";

/**
 * Every call on the store's IP Call BD line, from its call log API (portal › Developers): calls made or taken in the
 * admin, and those the admin never sees — the IP Call app, a desk phone, a ring while nobody had the admin open.
 * Each record is kept as reported (PbxCallRecord) and joined to the call the admin already logged, or made into one.
 * Read-only towards IP Call BD; never places, ends or changes a call there.
 */

export interface PbxApiRow {
  id: number;
  call_type: string;
  caller: string;
  agent: string | null;
  duration: number;
  status: string;
  call_time: string;
  recording: string | null;
}

export type PbxPageFetcher = (page: number, perPage: number) => Promise<{ rows: PbxApiRow[]; totalPages: number }>;

const API_URL = "https://portal.ipcall.bd/voiceapi/calllogs/";
const PER_PAGE = 200;
/** The first sync takes the line's whole history; later ones stop at the first record already kept. */
const MAX_PAGES = 100;
/** IP Call BD's clock and the browser's differ by a few seconds; a call logged both ways starts within this. */
const MATCH_WINDOW_MS = 90_000;
/** A missed call this recent rings the bell and moves a pending order to Call now, as a ring heard live does. */
const LIVE_MISSED_MS = 30 * 60_000;
/** Missed calls older than this when first seen (the history import) don't fill the call-back list. */
const STALE_CALLBACK_MS = 48 * 3_600_000;

/** IP Call BD reports Bangladesh time without a zone: "2026-12-20 01:13:06". */
export function pbxTime(raw: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}+06:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Only IP Call BD's own recording links are kept, so the recording proxy can never be pointed anywhere else. */
export function safeRecordingUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && /(^|\.)ipcall\.bd$/i.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

const OUT_RESULT: Record<string, string> = { ANSWERED: "ANSWERED", "NO ANSWER": "NO_ANSWER", BUSY: "BUSY", FAILED: "FAILED" };

export function pbxApiFetcher(apiKey: string): PbxPageFetcher {
  return async (page, perPage) => {
    const url = `${API_URL}?apikey=${encodeURIComponent(apiKey)}&page=${page}&per_page=${perPage}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => null)) as { status?: string; message?: string; data?: PbxApiRow[]; total_pages?: number } | null;
    if (!res.ok || body?.status !== "success" || !Array.isArray(body.data)) {
      throw new Error(`IP Call BD call log: ${body?.message ?? `HTTP ${res.status}`}`);
    }
    return { rows: body.data, totalPages: Number(body.total_pages) || 1 };
  };
}

/** Records newer than the newest one kept, newest page first; the whole history the first time. */
async function newRows(fetchPage: PbxPageFetcher): Promise<PbxApiRow[]> {
  const newest = await prisma.pbxCallRecord.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  const known = newest?.id ?? 0;
  const rows: PbxApiRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { rows: got, totalPages } = await fetchPage(page, PER_PAGE);
    rows.push(...got.filter((r) => r.id > known));
    if (got.length === 0 || got.some((r) => r.id <= known) || page >= totalPages) break;
  }
  return rows;
}

/** One sync: keeps the new records, then joins every record not yet joined to a call. Returns how many of each. */
export async function syncPbxCalls(fetchPage: PbxPageFetcher, now: Date = new Date()): Promise<{ fetched: number; joined: number }> {
  const rows = await newRows(fetchPage);
  const data = rows.flatMap((r) => {
    const callAt = pbxTime(r.call_time);
    if (!callAt || !Number.isInteger(r.id)) return [];
    return [{
      id: r.id,
      direction: r.call_type === "in" ? "IN" : "OUT",
      phone: (dialableNumber(r.caller) ?? r.caller.trim()).slice(0, 32),
      agent: r.agent ? String(r.agent).slice(0, 20) : null,
      status: String(r.status).slice(0, 20),
      durationSec: Math.max(0, Math.round(Number(r.duration) || 0)),
      callAt,
      recordingUrl: safeRecordingUrl(r.recording),
    }];
  });
  for (let i = 0; i < data.length; i += 500) {
    await prisma.pbxCallRecord.createMany({ data: data.slice(i, i + 500), skipDuplicates: true });
  }

  const pending = await prisma.pbxCallRecord.findMany({ where: { phoneCallId: null }, orderBy: { id: "asc" }, take: 5000 });
  if (pending.length === 0) return { fetched: rows.length, joined: 0 };
  const staff = await prisma.adminUser.findMany({ where: { sipExtension: { not: null } }, select: { id: true, sipExtension: true } });
  const adminByExt = new Map(staff.map((s) => [s.sipExtension!.trim(), s.id]));
  let joined = 0;
  for (const rec of pending) {
    try {
      if (await joinRecord(rec, adminByExt, now)) joined++;
    } catch (err) {
      captureError(err, { msg: "[pbx-sync] joining a call failed:", detail: String(rec.id) });
    }
  }
  return { fetched: rows.length, joined };
}

type Rec = { id: number; direction: string; phone: string; agent: string | null; status: string; durationSec: number; callAt: Date };

async function joinRecord(rec: Rec, adminByExt: Map<string, string>, now: Date): Promise<boolean> {
  const phone = dialableNumber(rec.phone);
  if (!phone) return false;
  const answered = rec.status === "ANSWERED";
  const adminId = rec.agent ? (adminByExt.get(rec.agent) ?? null) : null;
  const agentExtension = rec.agent && !adminId ? rec.agent : null;
  const talk = answered && rec.durationSec > 0 ? rec.durationSec : null;
  const window = { gte: new Date(rec.callAt.getTime() - MATCH_WINDOW_MS), lte: new Date(rec.callAt.getTime() + MATCH_WINDOW_MS) };
  const orderId = (await lookupCaller(phone).catch(() => null))?.lastOrder?.id ?? null;

  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pbx-call:${phone}`}))`;
    const fresh = await tx.pbxCallRecord.findUnique({ where: { id: rec.id }, select: { phoneCallId: true } });
    if (!fresh || fresh.phoneCallId) return null;
    const near = (
      await tx.phoneCall.findMany({
        where: { phone, direction: rec.direction, startedAt: window },
        select: { id: true, result: true, adminId: true, durationSec: true, startedAt: true, _count: { select: { pbxRecords: true } } },
      })
    ).sort((a, b) => Math.abs(a.startedAt.getTime() - rec.callAt.getTime()) - Math.abs(b.startedAt.getTime() - rec.callAt.getTime()));
    const link = (phoneCallId: string) => tx.pbxCallRecord.update({ where: { id: rec.id }, data: { phoneCallId } });

    let missedNew = false;
    let target: string;
    if (rec.direction === "OUT") {
      const mine = near.find((c) => c._count.pbxRecords === 0);
      const result = OUT_RESULT[rec.status] ?? "FAILED";
      if (mine) {
        target = mine.id;
        // The browser closes its own row; fill what it couldn't know (a stale RINGING, the billed talk time).
        const data: { result?: string; durationSec?: number } = {};
        if (mine.result === "RINGING") data.result = result;
        if (mine.durationSec == null && talk != null) data.durationSec = talk;
        if (Object.keys(data).length > 0) await tx.phoneCall.update({ where: { id: mine.id }, data });
      } else {
        target = (
          await tx.phoneCall.create({
            data: {
              direction: "OUT", phone, orderId, adminId, agentExtension, result, startedAt: rec.callAt,
              answeredAt: answered ? rec.callAt : null, durationSec: talk,
              endedAt: new Date(rec.callAt.getTime() + rec.durationSec * 1000),
            },
          })
        ).id;
      }
    } else if (answered) {
      const took = near.find((c) => c.result === "ANSWERED");
      const nobody = near.find((c) => c.adminId === null && (c.result === "MISSED" || c.result === "ELSEWHERE"));
      if (took) {
        target = took.id;
        if (took.durationSec == null && talk != null) await tx.phoneCall.update({ where: { id: took.id }, data: { durationSec: talk } });
      } else if (nobody) {
        // The server heard the ring but not who took it: IP Call BD knows.
        target = nobody.id;
        await tx.phoneCall.update({
          where: { id: nobody.id },
          data: { result: "ANSWERED", adminId, agentExtension, answeredAt: rec.callAt, durationSec: talk, callbackClosedAt: null },
        });
      } else {
        target = (
          await tx.phoneCall.create({
            data: {
              direction: "IN", phone, orderId, adminId, agentExtension, result: "ANSWERED", startedAt: rec.callAt,
              answeredAt: rec.callAt, durationSec: talk, endedAt: new Date(rec.callAt.getTime() + rec.durationSec * 1000),
            },
          })
        ).id;
      }
    } else if (near[0]) {
      // The same ring, already logged (by a browser, the server, or another leg of it in IP Call BD's log).
      target = near[0].id;
    } else {
      missedNew = true;
      const stale = now.getTime() - rec.callAt.getTime() > STALE_CALLBACK_MS;
      target = (
        await tx.phoneCall.create({
          data: {
            direction: "IN", phone, orderId, adminId: null, agentExtension, result: "MISSED", startedAt: rec.callAt,
            endedAt: new Date(rec.callAt.getTime() + rec.durationSec * 1000), callbackClosedAt: stale ? now : null,
          },
        })
      ).id;
    }
    await link(target);
    return { missedNew };
  });
  if (!outcome) return false;
  if (outcome.missedNew && now.getTime() - rec.callAt.getTime() < LIVE_MISSED_MS) await noteMissedCall(phone, rec.callAt);
  return true;
}

/** The recording to play for a call: its longest answered IP Call BD record (an unanswered leg records only the ringing). Staff hear their own calls; `seeAll` every call. */
export async function recordingFor(callId: string, me: string, seeAll: boolean): Promise<string> {
  const call = await prisma.phoneCall.findUnique({
    where: { id: callId },
    select: { adminId: true, pbxRecords: { where: { recordingUrl: { not: null }, durationSec: { gt: 0 }, status: "ANSWERED" }, orderBy: { durationSec: "desc" }, take: 1, select: { recordingUrl: true } } },
  });
  if (!call) throw AppError.notFound("Call not found");
  if (!seeAll && call.adminId !== me) throw AppError.forbidden("Only the person on the call or an owner can play its recording");
  const url = safeRecordingUrl(call.pbxRecords[0]?.recordingUrl);
  if (!url) throw AppError.notFound("This call has no recording");
  return url;
}
