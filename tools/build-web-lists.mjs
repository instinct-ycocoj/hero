#!/usr/bin/env node
// Builds the web channel catalogue from the same iptv-org lists the app ships, one file per list.
//
// The app reads these lists itself at runtime; the web page cannot, because a phone would parse
// sixty M3U files on first open. So each list is fetched once here and written as one small JSON,
// with a small index beside it: the page loads the index to draw the groups, then one list when a
// group is opened. Same lists, same names, same order as Ipt.kt.
//
// Usage: node tools/build-web-lists.mjs [--out app/data]

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = arg("--out", "app/data");
const SRC = arg("--lists", "tools/web-lists.json");
const BASE = "https://iptv-org.github.io/iptv/";

const lists = JSON.parse(readFileSync(SRC, "utf8"));
const clean = (s) => s
  .replace(/\((?:[0-9]{3,4}p|[A-Z]{2,}|[^)]*?[0-9]{3,4}p)\)/gi, "")
  .replace(/\[(?:not 24\/7|geo[^\]]*|offline)\]/gi, "")
  .replace(/\b(?:FHD|UHD|HD|SD|HEVC|H\.?265)\b/gi, "")
  .replace(/\s+/g, " ").trim();

function parse(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      const logo = /tvg-logo="([^"]*)"/.exec(line);
      // The name starts after the first comma OUTSIDE the quoted attributes. A stream that carries
      // its own user agent puts a comma inside that value, and splitting on the first comma glued
      // half the attributes onto the name (319 channels in the last build).
      let q = false, cut = -1;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') q = !q;
        else if (ch === "," && !q) { cut = i; break; }
      }
      if (cut < 0) cut = line.indexOf(",");
      out.push(cur = { n: clean(line.slice(cut + 1)), l: logo ? logo[1] : "", u: "" });
    } else if (line.startsWith("#")) continue;
    else if (cur) { cur.u = line; cur = null; }
  }
  return out;
}

mkdirSync(OUT + "/l", { recursive: true });
// Channels a probe proved playable from a datacenter but that iptv-org's list for that group does
// not carry. Kept here so a rebuild does not drop them.
const EXTRA = (() => { try { return JSON.parse(readFileSync("tools/web-extra.json", "utf8")); } catch (e) { return {}; } })();

const index = [];
for (const [id, name, path] of lists) {
  try {
    const res = await fetch(BASE + path + ".m3u", { headers: { "User-Agent": "Hero-WebBuild/1.0 (+https://instinct-ycocoj.github.io/hero/)" } });
    if (!res.ok) { console.error("skip", id, res.status); continue; }
    const all = parse(await res.text());
    const seen = new Set();
    const items = [];
    for (const e of all) {
      if (!e.u || !/^https:\/\//i.test(e.u) || !e.n) continue;
      if (seen.has(e.u)) continue;
      seen.add(e.u);
      items.push({ n: e.n, u: e.u, l: /^https:\/\//.test(e.l) ? e.l : "" });
    }
    for (const x of EXTRA[id] || []) {
      if (!x.u || seen.has(x.u)) continue;
      seen.add(x.u);
      items.push({ n: x.n, u: x.u, l: x.l || "" });
    }
    writeFileSync(`${OUT}/l/${id}.json`, JSON.stringify({ id, name, items }));
    index.push({ id, name, count: items.length });
    console.log(id, items.length);
  } catch (e) {
    console.error("skip", id, e.message);
  }
}
writeFileSync(`${OUT}/lists.json`, JSON.stringify({ schema: 1, generated: new Date().toISOString(), lists: index }));
console.log("lists", index.length, "channels", index.reduce((a, b) => a + b.count, 0));
