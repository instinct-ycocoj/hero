// Builds matches.json for the Hero site.
//
// The Egyptian league and cup are typed in by hand in matches-egy.json (no free feed carries them).
// The European competitions come from football-data.org, called here with the token from the repo
// secret FOOTBALL_DATA_TOKEN, so the token never ships inside the app or in a public file.
//
// Output shape is the one the app already reads: {updated, credit, compNames, channels, matches[]}.

import { readFileSync, writeFileSync } from "node:fs";

const BASE = "https://api.football-data.org/v4";
const TOKEN = process.env.FOOTBALL_DATA_TOKEN;
const OUT = "matches.json";
const EGY = "matches-egy.json";

// Which competitions to ask for, and the Arabic names the app shows.
const EUROPE = {
  CL: "دوري أبطال أوروبا",
  PL: "الدوري الإنجليزي",
  BL1: "الدوري الألماني",
  SA: "الدوري الإيطالي",
  PD: "الدوري الإسباني",
  FL1: "الدوري الفرنسي",
};
const MAX_PER_COMP = 12;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!TOKEN) fail("FOOTBALL_DATA_TOKEN is not set");

const egy = JSON.parse(readFileSync(EGY, "utf8"));
const out = {
  updated: new Date().toISOString().slice(0, 10),
  credit: "Football data provided by the Football-Data.org API",
  compNames: { ...(egy.compNames || {}) },
  channels: { ...(egy.channels || {}) },
  matches: [...(egy.matches || [])],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [code, name] of Object.entries(EUROPE)) {
  out.compNames[code] = out.compNames[code] || name;
  const url = `${BASE}/competitions/${code}/matches?status=SCHEDULED`;
  let res;
  try {
    res = await fetch(url, { headers: { "X-Auth-Token": TOKEN } });
  } catch (e) {
    console.error(`skip ${code}: network ${e.message}`);
    continue;
  }
  if (!res.ok) {
    console.error(`skip ${code}: HTTP ${res.status}`);
    continue;
  }
  let body;
  try {
    body = await res.json();
  } catch (e) {
    console.error(`skip ${code}: bad json ${e.message}`);
    continue;
  }
  const rows = Array.isArray(body.matches) ? body.matches : [];
  let taken = 0;
  for (const m of rows) {
    if (taken >= MAX_PER_COMP) break;
    const start = m.utcDate;
    if (!start) continue;
    // A match the provider still lists as scheduled can already be over; drop anything that
    // started more than six hours ago so the file only carries what is still ahead.
    if (Date.parse(start) < Date.now() - 6 * 3600 * 1000) continue;
    const home = m.homeTeam?.name || m.homeTeam?.shortName;
    const away = m.awayTeam?.name || m.awayTeam?.shortName;
    if (!home || !away) continue;
    out.matches.push({
      id: `fd:${m.id}`,
      comp: code,
      home,
      away,
      start,
      venue: m.venue || "",
      postponed: m.status === "POSTPONED",
    });
    taken++;
  }
  console.log(`${code}: ${taken} matches`);
  await sleep(7000); // the free tier allows 10 calls a minute
}

out.matches.sort((a, b) => String(a.start).localeCompare(String(b.start)));

const text = JSON.stringify(out, null, 2) + "\n";
let previous = "";
try {
  previous = readFileSync(OUT, "utf8");
} catch {}
if (previous === text) {
  console.log("matches.json unchanged");
} else {
  writeFileSync(OUT, text);
  console.log(`matches.json written: ${out.matches.length} matches`);
}
