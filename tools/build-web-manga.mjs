#!/usr/bin/env node
// Builds app/data/manga.json for the web (PWA) edition.
//
// The app calls the MangaDex API directly. A browser cannot: api.mangadex.org
// only answers CORS for its own origins and localhost, so a page served from
// GitHub Pages gets nothing back. So the catalogue the page shows is read here
// and baked in: titles, covers, the latest Arabic chapters, and the page list of
// each chapter. Chapter images themselves are plain <img> URLs on
// uploads.mangadex.org, which a page can load directly.
//
// Cost: one run is ~200 polite requests to MangaDex (5/s limit). Re-run it to
// refresh, or move it into a scheduled workflow.
//
// Usage: node tools/build-web-manga.mjs [--titles 24] [--chapters 6]

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = arg("--out", "app/data/manga.json");
const WANT_TITLES = Number(arg("--titles", "24"));
const WANT_CHAPTERS = Number(arg("--chapters", "6"));
const UA = "Hero-WebBuild/1.0 (+https://instinct-ycocoj.github.io/hero/)";
const API = "https://api.mangadex.org";

let last = 0;
async function get(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = Math.max(0, 260 - (Date.now() - last));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(API + path, { headers: { "User-Agent": UA } });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`${res.status} ${path}`);
    return res.json();
  }
  throw new Error("rate limited " + path);
}

// 1. the latest Arabic chapters, which is the honest answer to "what is new"
const recent = await get("/chapter?translatedLanguage%5B%5D=ar&order%5BreadableAt%5D=desc&limit=100"
  + "&contentRating%5B%5D=safe&contentRating%5B%5D=suggestive&includes%5B%5D=manga");

const order = [];
const count = new Map();
for (const c of recent.data) {
  const mg = c.relationships.find((r) => r.type === "manga");
  if (!mg) continue;
  if (!count.has(mg.id)) { order.push(mg.id); count.set(mg.id, 0); }
  count.set(mg.id, count.get(mg.id) + 1);
}
const picked = order.slice(0, WANT_TITLES);

const titles = [];
for (const id of picked) {
  let manga;
  try {
    manga = await get(`/manga/${id}?includes%5B%5D=cover_art`);
  } catch (e) { console.error("skip manga", id, e.message); continue; }
  const a = manga.data.attributes;
  const cover = manga.data.relationships.find((r) => r.type === "cover_art");
  const coverFile = cover && cover.attributes ? cover.attributes.fileName : "";
  const en = a.title.en || a.title["ja-ro"] || Object.values(a.title)[0] || "";
  const alt = a.altTitles.map((t) => t.en).filter(Boolean)[0] || "";
  const tags = (a.tags || []).map((t) => (t.attributes.name.ar || t.attributes.name.en || "")).filter(Boolean).slice(0, 3);

  let feed;
  try {
    feed = await get(`/manga/${id}/feed?translatedLanguage%5B%5D=ar&order%5Bchapter%5D=desc&limit=${WANT_CHAPTERS}`
      + "&contentRating%5B%5D=safe&contentRating%5B%5D=suggestive&includeExternalUrl=0");
  } catch (e) { console.error("skip feed", id, e.message); continue; }

  const chapters = [];
  for (const ch of feed.data) {
    if (ch.attributes.externalUrl) continue;
    let home;
    try {
      home = await get(`/at-home/server/${ch.id}`);
    } catch (e) { continue; }
    const hash = home.chapter.hash;
    const pages = home.chapter.data || [];
    if (!hash || !pages.length) continue;
    chapters.push({
      id: ch.id,
      num: ch.attributes.chapter || "",
      t: ch.attributes.title || "",
      hash,
      pages: pages.map((f) => `${hash}/${f}`)
    });
  }
  if (!chapters.length) continue;

  titles.push({
    id,
    n: en,
    alt,
    cover: coverFile ? `https://uploads.mangadex.org/covers/${id}/${coverFile}.256.jpg` : "",
    tags,
    chapters
  });
  console.error("ok", en, chapters.length);
}

const payload = { schema: 1, generated: new Date().toISOString(), source: "MangaDex", titles };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(payload));
console.log(`wrote ${OUT}: ${titles.length} titles, ${titles.reduce((n, t) => n + t.chapters.length, 0)} chapters, ${(JSON.stringify(payload).length / 1024).toFixed(0)}KB`);
