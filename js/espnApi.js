import {
  REPO_RAW,
  SCOREBOARD_ENDPOINTS,
  state,
  getCurrentSeason,
  getActiveMatchupPeriod
} from "./state.js";

export async function fetchProScoreboardEvents(sport) {
  const cached = state.proScoreboardCache[sport];
  if (cached && (Date.now() - cached.fetchedAt) < 45000) {
    return cached.events;
  }
  const url = SCOREBOARD_ENDPOINTS[sport];
  if (!url) return [];
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    const events = data.events || [];
    state.proScoreboardCache[sport] = { fetchedAt: Date.now(), events };
    return events;
  } catch (e) {
    return [];
  }
}

export async function lookupRealEspnNames(sport, leagueId, teamId) {
  if (!leagueId || !teamId) return null;
  try {
    const season = getCurrentSeason(sport);
    const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/${sport}/seasons/${season}/segments/0/leagues/${leagueId}?view=mTeam&view=mMatchupScore&view=mSettings&view=mStandings&view=mRoster`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    state.leagueScheduleCache = { sport, leagueId: String(leagueId), data };

    const scoringType = data.settings?.scoringSettings?.scoringType || "H2H_POINTS";
    const teamMap = {};
    for (const t of (data.teams || [])) {
      const fullName = t.name || `${t.location || ""} ${t.nickname || ""}`.trim() || t.abbrev || `Team #${t.id}`;
      teamMap[t.id] = fullName;
    }

    const myName = teamMap[Number(teamId)] || null;
    let oppName = null;
    const oppByWeek = {};
    const byeWeeks = [];
    const wk = getActiveMatchupPeriod(data);

    if (scoringType === "ROTO" || scoringType === "SEASON_POINTS" || scoringType === "POINTS") {
      let bestId = null, bestPts = -1;
      for (const t of (data.teams || [])) {
        if (t.id !== Number(teamId) && (t.points ?? 0) > bestPts) {
          bestPts = t.points ?? 0;
          bestId = t.id;
        }
      }
      oppName = bestId ? `Leader (${teamMap[bestId]})` : "1st Place";
    } else {
      const allMatchupWeeks = new Set();
      for (const m of (data.schedule || [])) {
        if (m.matchupPeriodId != null) allMatchupWeeks.add(m.matchupPeriodId);
        const h = m.home || {}, a = m.away || {};
        let weekOpp = null;
        if (h.teamId === Number(teamId) && a.teamId != null) weekOpp = teamMap[a.teamId] || null;
        else if (a.teamId === Number(teamId) && h.teamId != null) weekOpp = teamMap[h.teamId] || null;

        if (weekOpp && m.matchupPeriodId != null) {
          oppByWeek[m.matchupPeriodId] = weekOpp;
          if (m.matchupPeriodId === wk) oppName = weekOpp;
        }
      }
      for (const p of allMatchupWeeks) {
        if (!oppByWeek[p]) {
          oppByWeek[p] = "ON BYE";
          byeWeeks.push(p);
        }
      }
      if (wk != null && !oppByWeek[wk]) {
        oppByWeek[wk] = "ON BYE";
        if (!byeWeeks.includes(wk)) byeWeeks.push(wk);
      }
      if (oppByWeek[wk] === "ON BYE") oppName = "ON BYE";
    }

    const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(scoringType);
    const isBye = !isSeasonStandings && wk != null && oppByWeek[wk] === "ON BYE";
    return { myName, oppName, oppByWeek, byeWeeks, currentWeek: wk, isBye, scoringType };
  } catch (e) {
    return null;
  }
}

export function parseEspnUrl(raw) {
  const statusEl = document.getElementById("pasteStatus");
  if (!raw || !raw.trim()) { statusEl.textContent = ""; return; }

  const lower = raw.toLowerCase();
  let sport = null;
  if (lower.includes("/football/") || lower.includes("ffl")) sport = "ffl";
  else if (lower.includes("/basketball/") || lower.includes("fba")) sport = "fba";
  else if (lower.includes("/hockey/") || lower.includes("fhl")) sport = "fhl";
  else if (lower.includes("/baseball/") || lower.includes("flb")) sport = "flb";

  const leagueMatch = raw.match(/[?&]leagueId=(\d+)/i);
  const teamMatch = raw.match(/[?&]teamId=(\d+)/i);

  if (sport) document.getElementById("inSport").value = sport;
  if (leagueMatch) document.getElementById("inLeague").value = leagueMatch[1];
  if (teamMatch) document.getElementById("inTeam").value = teamMatch[1];

  if (leagueMatch && teamMatch) {
    statusEl.style.color = "var(--green-text)";
    statusEl.textContent = `✓ Detected ${(sport || "ffl").toUpperCase()} • League #${leagueMatch[1]} • Team #${teamMatch[1]}`;
    lookupRealEspnNames(sport || document.getElementById("inSport").value, leagueMatch[1], Number(teamMatch[1])).then(names => {
      if (names && names.myName && !document.getElementById("inName").value.trim()) {
        document.getElementById("inName").value = names.myName;
        statusEl.textContent += ` (${names.myName})`;
      }
    });
  } else if (leagueMatch) {
    statusEl.style.color = "var(--accent)";
    statusEl.textContent = `✓ Found League #${leagueMatch[1]} — enter your Team ID (1–20) below.`;
  } else {
    statusEl.style.color = "var(--red-text)";
    statusEl.textContent = "Could not find leagueId in that URL. Enter IDs manually below.";
  }
}

export async function fetchCsvRowsForTeam(team) {
  const season = getCurrentSeason(team.sport);
  const candidates = [
    team.csvFile,
    `logs/${season}_${team.sport}_${team.leagueId}_${team.teamId}.csv`,
    `logs/${team.sport}_${team.leagueId}_${team.teamId}.csv`
  ].filter(Boolean);

  for (const path of [...new Set(candidates)]) {
    try {
      const res = await fetch(`${REPO_RAW}/${path}?t=${Date.now()}`);
      if (res.ok) {
        const text = await res.text();
        const lines = text.trim().split("\n").slice(1);
        const parsed = lines.map(line => {
          const [timestamp, week, my_live, opp_live, my_proj, opp_proj, win_pct] = line.split(",");
          return {
            timestamp,
            week: Number(week),
            my_live: Number(my_live),
            opp_live: Number(opp_live),
            my_proj: Number(my_proj),
            opp_proj: Number(opp_proj),
            win_pct: Number(win_pct)
          };
        }).filter(r => !isNaN(r.week));
        if (parsed.length > 0) return parsed;
      }
    } catch (e) {}
  }
  return [];
}

export async function fetchLiveEspnSnapshot(team) {
  const snap = [];
  try {
    const season = getCurrentSeason(team.sport);
    const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/${team.sport}/seasons/${season}/segments/0/leagues/${team.leagueId}?view=mMatchupScore&view=mScoreboard&view=mSettings&view=mStandings&view=mRoster`;
    const res = await fetch(url);
    if (!res.ok) return snap;
    const data = await res.json();
    state.leagueScheduleCache = { sport: team.sport, leagueId: String(team.leagueId), data };
    const wk = getActiveMatchupPeriod(data);
    const scoringSettings = data.settings?.scoringSettings || {};
    const scoringType = scoringSettings.scoringType || "H2H_POINTS";
    const numCats = scoringSettings.scoringItems?.length || 9;
    team.scoringType = scoringType;

    if (scoringType === "ROTO" || scoringType === "SEASON_POINTS" || scoringType === "POINTS") {
      const teamsList = data.teams || [];
      const meTeam = teamsList.find(t => t.id === Number(team.teamId));
      if (!meTeam) return snap;
      const myPts = Number((meTeam.points ?? 0).toFixed(1));
      const others = teamsList.filter(t => t.id !== Number(team.teamId)).map(t => t.points ?? 0);
      const leaderPts = Number((others.length ? Math.max(...others) : myPts).toFixed(1));
      const maxPossible = scoringType === "ROTO" ? (teamsList.length || 10) * numCats : Math.max(myPts, leaderPts, 1);
      const pct = Math.min(99.9, Math.max(0.1, Number(((myPts / Math.max(1, maxPossible)) * 100).toFixed(1))));
      snap.push({
        timestamp: "Live Now",
        week: wk,
        my_live: myPts,
        opp_live: leaderPts,
        my_proj: maxPossible,
        opp_proj: leaderPts,
        win_pct: pct
      });
    }

    for (const m of (data.schedule || [])) {
      if (m.matchupPeriodId !== wk) continue;
      const h = m.home || {}, a = m.away || {};
      if (h.teamId !== Number(team.teamId) && a.teamId !== Number(team.teamId)) continue;
      if (h.teamId == null || a.teamId == null) {
        team.isBye = true;
        team.currentWeek = wk;
        return snap;
      }
      const me = h.teamId === Number(team.teamId) ? h : a;
      const opp = me === h ? a : h;

      if (scoringType.includes("CATEGORY")) {
        const myCum = me.cumulativeScore || {};
        const oppCum = opp.cumulativeScore || {};
        const wins = Number(myCum.wins ?? 0);
        const losses = Number(myCum.losses ?? oppCum.wins ?? 0);
        const ties = Number(myCum.ties ?? 0);
        const wp = me.winProbability != null
          ? (me.winProbability <= 1 ? me.winProbability * 100 : me.winProbability)
          : Math.min(99, Math.max(1, 50 + (wins - losses) * 12));
        snap.push({
          timestamp: "Live Now", week: wk,
          my_live: wins, opp_live: losses,
          my_proj: Number((wins + 0.5 * ties).toFixed(1)),
          opp_proj: Number((losses + 0.5 * ties).toFixed(1)),
          win_pct: Number(wp.toFixed(1))
        });
        break;
      }

      const myLive = me.totalPointsLive ?? me.totalPoints ?? 0;
      const oppLive = opp.totalPointsLive ?? opp.totalPoints ?? 0;
      const myProj = me.totalProjectedPointsLive ?? myLive;
      const oppProj = opp.totalProjectedPointsLive ?? oppLive;
      const wp = me.winProbability != null ? (me.winProbability <= 1 ? me.winProbability * 100 : me.winProbability) : 50;
      snap.push({ timestamp: "Live Now", week: wk, my_live: myLive, opp_live: oppLive, my_proj: myProj, opp_proj: oppProj, win_pct: Number(wp.toFixed(1)) });
      break;
    }
  } catch (e) {}
  return snap;
}
