// Builds football/football.json for the Hero site: the shape the app's «غاوي كورة» screen reads.
//
// Input is matches.json, which the same job already builds (Egyptian league and cup typed by hand,
// the European competitions from football-data.org). One owner for the job, one file per screen.
// When FOOTBALL_DATA_TOKEN is present the script also asks for the league tables; without it the
// standings array is simply empty and the screen shows the matches only.
//
// Output shape: {updatedAt, matches[], standings[], news[], channels[]}

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SRC = "matches.json";
const OUT = "football/football.json";
const BASE = "https://api.football-data.org/v4";
const TOKEN = process.env.FOOTBALL_DATA_TOKEN;

const src = JSON.parse(readFileSync(SRC, "utf8"));
const compNames = src.compNames || {};
const channelsByComp = src.channels || {};

// One channel per competition, named from matches.json's own channel list, so the app can open the
// right row of its own channel list for a match.
const channels = [];
const channelIdOf = {};
for (const comp of Object.keys(compNames)) {
  const names = channelsByComp[comp] || [];
  if (!names.length) continue;
  const id = "comp-" + comp;
  channelIdOf[comp] = id;
  channels.push({ id, name: names[0], group: "قنوات رياضية" });
}

function arabicDate(iso) {
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", year: "numeric",
    }).format(new Date(iso));
  } catch { return ""; }
}
function cairoTime(iso) {
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(new Date(iso));
  } catch { return "--:--"; }
}

const matches = [];
for (const m of src.matches || []) {
  if (!m || !m.id || !m.home || !m.away || !m.start) continue;
  // The provider's rows are filtered by age in build-matches; the Egyptian ones come from the same
  // filter now, so nothing extra is dropped here. Dropping by age again here is what silently
  // removed local football from this file.
  if (!m.start) continue;
  const comp = m.comp || "";
  matches.push({
    id: m.id,
    leagueName: compNames[comp] || comp,
    leagueLogo: "",
    homeName: m.home,
    homeLogo: "",
    awayName: m.away,
    awayLogo: "",
    dateLocal: arabicDate(m.start),
    kickoffLocal: cairoTime(m.start),
    status: m.postponed ? "PST" : "NS",
    statusLabel: m.postponed ? "مؤجلة" : "لم تبدأ",
    venue: m.venue || "",
    isLive: false,
    channelIds: channelIdOf[comp] ? [channelIdOf[comp]] : [],
    startUtc: m.start,
  });
}
matches.sort((a, b) => String(a.startUtc).localeCompare(String(b.startUtc)));

// The tables, only when the job has the provider token.
const standings = [];
const TABLE_COMPS = { CL: "دوري أبطال أوروبا", PL: "الدوري الإنجليزي", PD: "الدوري الإسباني", SA: "الدوري الإيطالي", BL1: "الدوري الألماني", FL1: "الدوري الفرنسي" };
if (TOKEN) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [code, name] of Object.entries(TABLE_COMPS)) {
    try {
      const res = await fetch(`${BASE}/competitions/${code}/standings`, { headers: { "X-Auth-Token": TOKEN } });
      if (!res.ok) { console.error(`standings ${code}: HTTP ${res.status}`); continue; }
      const body = await res.json();
      const total = (body.standings || []).find((s) => s.type === "TOTAL") || (body.standings || [])[0];
      if (!total) continue;
      standings.push({
        name,
        logo: "",
        rows: (total.table || []).map((r) => ({
          position: r.position || 0,
          teamName: r.team?.name || r.team?.shortName || "",
          teamLogo: r.team?.crest || "",
          played: r.playedGames || 0,
          won: r.won || 0,
          drawn: r.draw || 0,
          lost: r.lost || 0,
          goalsDiff: r.goalDifference || 0,
          points: r.points || 0,
        })),
      });
    } catch (e) {
      console.error(`standings ${code}: ${e.message}`);
    }
    await sleep(7000); // the free tier allows ten calls a minute
  }
}

const out = {
  updatedAt: new Date().toISOString(),
  // The attribution the source asks for travels with the data, so the screen can show it.
  credit: src.credit || "Football data provided by the Football-Data.org API",
  matches,
  standings,
  news: [],
  channels,
};

const text = JSON.stringify(out, null, 2) + "\n";
let previous = "";
try { previous = readFileSync(OUT, "utf8"); } catch {}
if (previous === text) {
  console.log("football.json unchanged");
} else {
  mkdirSync("football", { recursive: true });
  writeFileSync(OUT, text);
  console.log(`football.json written: ${matches.length} matches, ${standings.length} tables`);
}
