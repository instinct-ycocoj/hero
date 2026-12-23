#!/usr/bin/env node
// Builds app/data/quran.json for the web (PWA) edition: the 114 surahs, the
// reciters the reader can play ayah by ayah, and the radio stations.
//
// Sources (all public, no key): api.alquran.cloud for the surah list and the
// per-ayah audio editions, mp3quran.net for the stations. Only https stations
// are kept: the page is served over https and Safari drops http audio.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const OUT = "app/data/quran.json";
const UA = "Hero-WebBuild/1.0 (+https://instinct-ycocoj.github.io/hero/)";
const RECITERS = [
  "ar.alafasy", "ar.abdulbasitmurattal", "ar.abdurrahmaansudais",
  "ar.husary", "ar.minshawi", "ar.mahermuaiqly", "ar.hudhaify", "ar.shaatree"
];

const getJSON = async (u) => {
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`${r.status} ${u}`);
  return r.json();
};

const surahsRes = await getJSON("https://api.alquran.cloud/v1/surah");
// Plain names for the list: diacritics and the alef wasla only get in the way
// of scanning a 114-row list (and not every phone font has the glyph).
const plain = (t) => t.replace(/^سُورَةُ\s*/, "").replace(/\u0671/g, "ا").replace(/[\u0640\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "").trim();
const FIX = { "ال عمران": "آل عمران" };
const surahs = surahsRes.data.map((s) => ({
  n: s.number,
  name: FIX[plain(s.name)] || plain(s.name),
  ayahs: s.numberOfAyahs,
  type: s.revelationType === "Meccan" ? "مكية" : "مدنية"
}));

const editions = await getJSON("https://api.alquran.cloud/v1/edition?format=audio&language=ar");
const byId = new Map(editions.data.map((e) => [e.identifier, e]));
const reciters = RECITERS.filter((id) => byId.has(id)).map((id) => ({ id, name: byId.get(id).name }));

const radiosRaw = await getJSON("https://mp3quran.net/api/v3/radios?language=ar");
const candidates = (radiosRaw.radios || []).filter((r) => /^https:\/\//i.test(r.url)).slice(0, 80);

async function alive(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": UA, Range: "bytes=0-256", "Icy-MetaData": "0" } });
    const ct = r.headers.get("content-type") || "";
    return r.ok && /audio|mpeg|aac|ogg/i.test(ct);
  } catch { return false; } finally { clearTimeout(t); }
}

const radios = [];
const seen = new Set();
const queue = [...candidates];
async function worker() {
  while (queue.length && radios.length < 24) {
    const r = queue.shift();
    const name = r.name.trim().replace(/\s+/g, " ");
    if (seen.has(name)) continue;
    if (await alive(r.url)) { seen.add(name); radios.push({ name, u: r.url }); }
  }
}
await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);

const payload = {
  schema: 1,
  generated: new Date().toISOString(),
  surahs,
  reciters,
  radios,
  // The Cairo station he subscribes to only redirects to http, which Safari
  // blocks inside an https page, so it is offered as a link-out instead.
  radioLinks: [{ name: "إذاعة القرآن الكريم من القاهرة", u: "https://holyquranradio.com/" }]
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(payload));
console.log(`wrote ${OUT}: ${surahs.length} surahs, ${reciters.length} reciters, ${radios.length} radios, ${(JSON.stringify(payload).length / 1024).toFixed(0)}KB`);
