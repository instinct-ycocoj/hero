#!/usr/bin/env node
// Builds the channel catalogue the web (PWA) edition ships.
//
// Why a build step: the page must open fast on a slow phone and must not read
// 24 iptv-org lists on every launch. So the lists the app already uses are read
// once here, URLs the daily playback probe marked dead are dropped, http-only
// streams are left out (Safari blocks them on an https page), and the result is
// one compact JSON file: a flat channel table plus group views over it.
//
// Usage: node tools/build-web-channels.mjs [--out app/data/channels.json]

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = arg("--out", "app/data/channels.json");
const SRC = arg("--sources", "tools/health-sources.json");
const HEALTH = arg("--health", "health/channels.json");
const ALIAS = arg("--names", "tools/web-channel-names.json");
const MAX_TOTAL = Number(arg("--max", "1400"));

const key = (u) => createHash("sha256").update(u.trim()).digest("hex").slice(0, 16);
const read = (p, d) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };

const sources = read(SRC, { lists: [] });
const bad = (read(HEALTH, { bad: {} }).bad) || {};
const aliases = read(ALIAS, {});

const GROUP_OF = {
  eg: "مصر", sa: "السعودية", ae: "الإمارات",
  sy: "الشام", lb: "الشام", jo: "الشام", ps: "الشام",
  ma: "مغرب عربي", dz: "مغرب عربي", tn: "مغرب عربي", ly: "مغرب عربي",
  iq: "العراق",
  kw: "الخليج", qa: "الخليج", bh: "الخليج", om: "الخليج", ye: "الخليج", sd: "الخليج"
};
const CATEGORY = { "قرآن": "قرآن", "أطفال": "أطفال", "رياضة": "رياضة", "أخبار": "أخبار", "أنمي وكرتون": "أنمي وكرتون" };
const ORDER = ["مصر", "السعودية", "الإمارات", "الشام", "العراق", "الخليج", "مغرب عربي", "قرآن", "أطفال", "رياضة", "أخبار", "عربي"];

const clean = (s) => s
  .replace(/\((?:[0-9]{3,4}p|[A-Z]{2,}|[^)]*?[0-9]{3,4}p)\)/gi, "")
  .replace(/\[(?:not 24\/7|geo[^\]]*|offline)\]/gi, "")
  .replace(/\b(?:FHD|UHD|HD|SD|HEVC|H\.?265)\b/gi, "")
  .replace(/\s+/g, " ")
  .replace(/[\s\-–|·]+$/g, "")
  .trim();
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 40);
const ccOf = (id) => { const m = /\.[a-z]{2}(?:@|$)/.exec(id || ""); return m ? m[0].slice(1, 3) : ""; };

function parseM3U(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      const id = /tvg-id="([^"]*)"/.exec(line);
      const logo = /tvg-logo="([^"]*)"/.exec(line);
      const name = line.slice(line.indexOf(",") + 1);
      cur = { id: id ? id[1] : "", logo: logo ? logo[1] : "", name };
    } else if (line.startsWith("#")) {
      continue;
    } else if (cur) {
      cur.url = line;
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Hero-WebBuild/1.0 (+https://instinct-ycocoj.github.io/hero/)" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

// ---------------------------------------------------------------- read every list once
const parsed = [];
for (const list of sources.lists) {
  try {
    parsed.push({ list, entries: parseM3U(await get(list.url)) });
  } catch (e) {
    console.error("skip", e.message);
  }
}
const araUrls = new Set();
for (const { list, entries } of parsed) {
  if (list.url.includes("/languages/ara")) for (const e of entries) araUrls.add(e.url);
}

// ---------------------------------------------------------------- pick what belongs
const table = new Map(); // url → record
const tags = new Map();  // url → Set(group names)
let checked = 0, dead = 0, insecure = 0;

function add(e, groups) {
  checked++;
  if (!e.url || !/^https:\/\//i.test(e.url)) { insecure++; return; }
  if ((bad[key(e.url)] || {}).s === "dead") { dead++; return; }
  if (!table.has(e.url)) {
    const name = aliases[e.name] || aliases[e.name.trim()] || aliases[clean(e.name)] || clean(e.name) || e.name.trim();
    table.set(e.url, { n: name, u: e.url, a: [], l: /^https:\/\//.test(e.logo) ? e.logo : "" });
    tags.set(e.url, new Set());
  }
  for (const g of groups) if (g) tags.get(e.url).add(g);
}

for (const { list, entries } of parsed) {
  const isCountry = list.url.includes("/countries/");
  const cat = CATEGORY[list.group] || "";
  for (const e of entries) {
    const cc = ccOf(e.id);
    const ar = GROUP_OF[cc] || "";
    if (isCountry) {
      add(e, [ar, "عربي"]);
    } else if (cat) {
      // the worldwide category lists: keep what an Arabic viewer can use
      if (ar || araUrls.has(e.url)) add(e, [cat, ar, "عربي"]);
    } else if (list.url.includes("/languages/ara")) {
      add(e, [ar, "عربي"]);
    } else if (list.url.includes("/regions/mena")) {
      if (ar) add(e, [ar, "عربي"]);
    }
  }
}

// ---------------------------------------------------------------- curated row (the app's own sections)
const ours = (read(SRC, { channels: [] }).channels || [])
  .filter((c) => /^https:\/\//i.test(c.url) && (bad[key(c.url)] || {}).s !== "dead");
for (const c of ours) {
  const name = aliases[c.name] || clean(c.name) || c.name;
  if (!table.has(c.url)) {
    table.set(c.url, { n: name, u: c.url, a: [], l: "" });
    tags.set(c.url, new Set());
  } else {
    table.get(c.url).n = name;
  }
  tags.get(c.url).add("قنواتنا");
}

// ---------------------------------------------------------------- flatten + group views
let list = [...table.entries()];
// alt sources: same display name from another url becomes a fallback of the first
const byName = new Map();
for (const [url, rec] of list) {
  const k = slug(rec.n);
  const first = byName.get(k);
  if (!first) { byName.set(k, url); continue; }
  const host = table.get(first);
  if (host.a.length < 2) host.a.push(url);
}
const alts = new Set([...table.values()].flatMap((r) => r.a));
list = list.filter(([url]) => !alts.has(url));
if (list.length > MAX_TOTAL) list = list.slice(0, MAX_TOTAL);

const index = new Map(list.map(([url], i) => [url, i]));
const channels = list.map(([, r]) => (r.l ? { n: r.n, u: r.u, a: r.a, l: r.l } : { n: r.n, u: r.u, a: r.a }));
const groups = [];
const oursOrder = new Map(ours.map((c, i) => [c.url, i]));
for (const g of ["قنواتنا", ...ORDER]) {
  const members = list
    .map(([url], i) => ({ url, i }))
    .filter(({ url }) => tags.get(url).has(g))
    .map(({ i }) => i);
  if (!members.length) continue;
  if (g === "قنواتنا") {
    members.sort((a, b) => (oursOrder.get(channels[a].u) ?? 999) - (oursOrder.get(channels[b].u) ?? 999));
  } else {
    members.sort((a, b) => channels[a].n.localeCompare(channels[b].n, "ar"));
  }
  groups.push({ id: g, name: g, items: members });
}

const payload = {
  schema: 1,
  generated: new Date().toISOString(),
  counts: { lists: parsed.length, checked, dead, insecure, channels: channels.length },
  groups,
  channels
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(payload));
console.log(`wrote ${OUT}: ${channels.length} channels, ${groups.length} groups (checked ${checked}, dead ${dead}, http-only ${insecure}) ${(JSON.stringify(payload).length / 1024).toFixed(0)}KB`);
