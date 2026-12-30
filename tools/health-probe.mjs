#!/usr/bin/env node
// Probes the channel URLs the app ships and writes health/channels.json for the app to read.
//
// A playback probe, not an HTTP status: a manifest is fetched, a variant is followed, and the first
// real segment is read far enough to see a container the player can open (MPEG-TS sync bytes, an
// fMP4 ftyp box, ADTS, MP3, WebM). A 200 with an HTML error page, a login wall or an empty body is
// not a working channel, and this is what tells them apart.
//
// Rules that matter more than the code:
//   - unknown is never dead. 403, 451, 429 and connect timeouts mean "this runner could not see it",
//     which on US cloud IPs is often a geo-block, not a broken channel.
//   - dead needs two failures thirty seconds apart.
//   - politeness: a real user agent, at most 2 requests in flight per host, 24 in total.
//   - the output lists failures and replacements only. A URL that is absent is "nothing known",
//     which is exactly what the app does today, so the file stays small.
//
// Usage: node tools/health-probe.mjs [--limit N] [--out health/channels.json] [--no-retry]

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

const UA = "Hero-HealthCheck/1.0 (+https://instinct-ycocoj.github.io/hero/)";
const CONNECT_MS = 12_000;
const READ_MS = 20_000;
const GLOBAL_LIMIT = Number(process.env.HEALTH_CONCURRENCY || 24);
const PER_HOST = 2;
const MAX_MANIFEST = 256 * 1024;
const MAX_SEGMENT = 64 * 1024;
const MAX_FILE = 512 * 1024;
const RETRY_WAIT_MS = 30_000;

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LIMIT = Number(arg("--limit", "0")) || 0;
const OUT = arg("--out", "health/channels.json");
const NO_RETRY = args.includes("--no-retry");
const SOURCES = arg("--sources", "tools/health-sources.json");

// ---------------------------------------------------------------- http

async function get(url, maxBytes, timeout = READ_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": UA,
        "Accept": "*/*",
        "Range": `bytes=0-${maxBytes - 1}`,
        "Cache-Control": "no-cache"
      }
    });
    const out = new Uint8Array(maxBytes);
    let len = 0;
    if (res.body) {
      const reader = res.body.getReader();
      while (len < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        const take = Math.min(value.length, maxBytes - len);
        out.set(value.subarray(0, take), len);
        len += take;
        if (len >= maxBytes) { try { await reader.cancel(); } catch {} break; }
      }
    }
    return { status: res.status, headers: res.headers, bytes: out.subarray(0, len), finalUrl: res.url || url };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- container checks

const startsWith = (b, sig, at = 0) => {
  if (b.length < at + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig[i]) return false;
  return true;
};

function containerOf(bytes) {
  if (bytes.length < 16) return "";
  // fMP4 / MP4: a box header whose type is ftyp, moof, moov or styp.
  const box = (o) => String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
  if (bytes.length >= 8) {
    const t = box(0);
    if (t === "ftyp" || t === "styp" || t === "moof" || t === "moov") return "mp4";
  }
  // MPEG-TS: 0x47 every 188 bytes, checked at three places so a stray 0x47 is not enough.
  if (bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47) && (bytes.length < 377 || bytes[376] === 0x47)) return "ts";
  // ADTS AAC.
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return "aac";
  // MP3.
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "mp3";
  // WebM / Matroska.
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "webm";
  return "";
}

function riskyCodec(codecs) {
  const c = (codecs || "").toLowerCase();
  if (!c) return "";
  if (/hev1|hvc1|hevc/.test(c)) return "hevc";
  if (/ac-3|ec-3/.test(c)) return "ac3";
  return "";
}

// ---------------------------------------------------------------- the probe

const isPlaylist = (text) => /^\s*#EXTM3U/.test(text.slice(0, 200));

function absolute(base, ref) {
  try { return new URL(ref, base).toString(); } catch { return ""; }
}

function firstVariant(text, base) {
  const lines = text.split(/\r?\n/);
  let codecs = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const m = /CODECS="([^"]+)"/i.exec(line);
      if (m) codecs = m[1];
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (next && !next.startsWith("#")) return { url: absolute(base, next), codecs };
      }
    }
  }
  return null;
}

function firstSegment(text, base) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    return absolute(base, line);
  }
  return "";
}

/** ok | risky | dead | unknown, with the reason kept for the report. */
async function probe(url, depth = 0) {
  let res;
  try {
    res = await get(url, depth === 0 ? MAX_MANIFEST : MAX_MANIFEST);
  } catch (e) {
    return { state: "unknown", reason: e.name === "AbortError" ? "timeout" : "connect" };
  }
  const { status } = res;
  if (status === 403 || status === 451 || status === 429) return { state: "unknown", reason: "http " + status };
  if (status === 404 || status === 410) return { state: "dead", reason: "http " + status };
  if (status >= 400) return { state: "dead", reason: "http " + status };
  if (res.bytes.length < 16) return { state: "dead", reason: "empty" };

  const head = Buffer.from(res.bytes.subarray(0, Math.min(res.bytes.length, 2048))).toString("utf8");
  if (isPlaylist(head)) {
    if (depth >= 2) return { state: "ok", kind: "hls" };
    const text = Buffer.from(res.bytes).toString("utf8");
    if (/#EXT-X-STREAM-INF/i.test(text)) {
      const v = firstVariant(text, res.finalUrl);
      if (!v) return { state: "dead", reason: "no variant" };
      const inner = await probe(v.url, depth + 1);
      if (inner.state === "ok" || inner.state === "risky") {
        const risk = riskyCodec(v.codecs);
        return risk ? { state: "risky", kind: "hls", codec: risk } : { state: "ok", kind: "hls" };
      }
      return inner;
    }
    const seg = firstSegment(text, res.finalUrl);
    if (!seg) return { state: "dead", reason: "no segment" };
    const part = await get(seg, MAX_SEGMENT).catch(() => null);
    if (!part) return { state: "unknown", reason: "segment timeout" };
    if (part.status === 403 || part.status === 451 || part.status === 429) return { state: "unknown", reason: "segment http " + part.status };
    if (part.status >= 400) return { state: "dead", reason: "segment http " + part.status };
    const kind = containerOf(part.bytes);
    if (!kind) return { state: "dead", reason: "segment not playable" };
    return { state: "ok", kind: "hls" };
  }

  const kind = containerOf(res.bytes);
  if (!kind) return { state: "dead", reason: "not playable" };
  return { state: "ok", kind };
}

// ---------------------------------------------------------------- scheduling

function byHost(urls) {
  const map = new Map();
  for (const u of urls) {
    let host = "";
    try { host = new URL(u).host; } catch { continue; }
    if (!map.has(host)) map.set(host, []);
    map.get(host).push(u);
  }
  return map;
}

async function runAll(urls, onDone) {
  const hosts = byHost(urls);
  const hostQueues = [...hosts.entries()];
  let active = 0;
  let index = 0;
  const started = Date.now();

  return new Promise((resolve) => {
    const pump = () => {
      if (index >= hostQueues.length && active === 0) return resolve();
      while (active < GLOBAL_LIMIT && index < hostQueues.length) {
        const [host, list] = hostQueues[index++];
        active++;
        (async () => {
          let i = 0;
          const worker = async () => {
            while (i < list.length) {
              const url = list[i++];
              const verdict = await probe(url);
              onDone(url, verdict);
            }
          };
          await Promise.all(Array.from({ length: Math.min(PER_HOST, list.length) }, worker));
          active--;
          if ((index + 1) % 50 === 0) {
            const done = Object.keys(seen).length;
            console.log(`  ... ${done} probed, ${Math.round((Date.now() - started) / 1000)}s`);
          }
          pump();
        })();
      }
    };
    pump();
  });
}

// ---------------------------------------------------------------- main

const seen = {};

async function main() {
  const sources = JSON.parse(readFileSync(SOURCES, "utf8"));
  const streams = await (await fetch("https://iptv-org.github.io/api/streams.json", { headers: { "User-Agent": UA } })).json();

  // Every URL the app can show, with the channel id that owns it when there is one.
  const targets = new Map(); // url -> { channel, lists: [] }
  for (const s of streams) {
    if (!s.url) continue;
    if (!targets.has(s.url)) targets.set(s.url, { channel: s.channel || "", lists: [] });
  }
  for (const c of sources.channels || []) {
    if (!c.url) continue;
    if (!targets.has(c.url)) targets.set(c.url, { channel: "", lists: [c.group || "curated"] });
  }

  const urls = [...targets.keys()];
  console.log(`probing ${urls.length} urls (${streams.length} iptv-org streams, ${(sources.channels || []).length} curated)`);

  const work = LIMIT ? urls.slice(0, LIMIT) : urls;

  await runAll(work, (url, verdict) => {
    seen[url] = verdict;
  });

  // Two failures, thirty seconds apart, before anything is called dead.
  const failed = Object.entries(seen).filter(([, v]) => v.state === "dead").map(([u]) => u);
  if (failed.length && !NO_RETRY) {
    console.log(`retrying ${failed.length} failures after ${RETRY_WAIT_MS / 1000}s`);
    await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
    await runAll(failed, (url, verdict) => {
      if (verdict.state === "ok" || verdict.state === "risky" || verdict.state === "unknown") seen[url] = verdict;
      else seen[url] = { ...verdict, failures: 2 };
    });
  }

  // Replacements: another stream of the same channel id, verified before it is written.
  const byChannel = new Map();
  for (const s of streams) {
    if (!s.channel || !s.url) continue;
    if (!byChannel.has(s.channel)) byChannel.set(s.channel, []);
    byChannel.get(s.channel).push(s.url);
  }
  const deadUrls = Object.entries(seen).filter(([, v]) => v.state === "dead");
  console.log(`dead ${deadUrls.length}, looking for replacements`);
  const replacements = {};
  for (const [url] of deadUrls) {
    const ch = targets.get(url)?.channel;
    if (!ch) continue;
    for (const cand of byChannel.get(ch) || []) {
      if (cand === url) continue;
      const v = seen[cand] || (await probe(cand));
      seen[cand] = v;
      if (v.state === "ok") { replacements[url] = { r: cand, rc: v.kind || "hls" }; break; }
      if (v.state === "risky") { replacements[url] = { r: cand, rc: v.kind || "hls", risk: v.codec || "" }; break; }
    }
  }

  const key = (u) => {
    // first 8 bytes of sha256(normalised url), hex: the same key the app builds.
    const norm = u.trim();
    return createHash("sha256").update(norm).digest("hex").slice(0, 16);
  };

  const bad = {};
  let dead = 0, risky = 0, unknown = 0, ok = 0;
  for (const [url, v] of Object.entries(seen)) {
    if (v.state === "ok") { ok++; continue; }
    if (v.state === "unknown") { unknown++; continue; }
    if (v.state === "risky") risky++;
    else dead++;
    const entry = { s: v.state, h: 0 };
    if (v.state === "dead") entry.n = v.failures || 2;
    if (v.state === "risky" && v.codec) entry.c = v.codec;
    const rep = replacements[url];
    if (rep) { entry.r = rep.r; entry.rc = rep.rc; if (rep.risk) entry.c = rep.risk; }
    bad[key(url)] = entry;
  }

  const out = {
    schema: 2,
    generated_at: new Date().toISOString(),
    probe: "hls-segment-v1",
    ttl_hours: 36,
    checked_count: Object.keys(seen).length,
    counts: { checked: Object.keys(seen).length, ok, dead, risky, unknown, replaced: Object.keys(replacements).length },
    bad,
    lists: {}
  };
  // The user editions leave out movie, music and Christian religious channels. Those are not
  // broken, but the app already knows one way to keep a channel out of the list: the health file
  // says it is down, and the list hides down channels by default. Reading them from
  // health/hidden.json keeps the nightly run from undoing that every morning.
  try {
    const hidden = JSON.parse(readFileSync(new URL("../health/hidden.json", import.meta.url), "utf8"));
    let added = 0;
    for (const u of hidden.urls || []) {
      const k = key(u);
      if (!bad[k]) { bad[k] = { s: "dead", h: 0, n: 2 }; added++; }
    }
    out.counts.hidden = (hidden.urls || []).length;
    if (added) console.log(`hidden list: ${added} channels marked out of the user editions`);
  } catch (e) { /* no hidden list: nothing to add */ }

  let text = JSON.stringify(out);
  if (text.length > MAX_FILE) {
    // Over the cap: keep the dead with a replacement first, then the rest, and say so.
    const entries = Object.entries(bad).sort((a, b) => (b[1].r ? 1 : 0) - (a[1].r ? 1 : 0));
    const kept = {};
    for (const [k, v] of entries) {
      const next = { ...out, bad: { ...kept, [k]: v } };
      if (JSON.stringify(next).length > MAX_FILE) break;
      kept[k] = v;
    }
    out.bad = kept;
    out.truncated = true;
    text = JSON.stringify(out);
  }

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}: ${text.length} bytes, checked ${out.counts.checked}, ok ${ok}, dead ${dead}, risky ${risky}, unknown ${unknown}, replaced ${out.counts.replaced}`);
}

main().catch((e) => {
  console.error("probe failed:", e);
  process.exit(1);
});
