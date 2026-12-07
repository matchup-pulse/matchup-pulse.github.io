import {
  SCOREBOARD_ENDPOINTS,
  state,
  getCurrentSeason,
  parseUtcTimestamp,
  formatLocalTimestamp
} from "./state.js";

const SUMMARY_ENDPOINTS = {
  ffl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary",
  fba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
  flb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary",
  fhl: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary"
};

const playCache = new Map();

async function fetchLeagueSchedule(sport, leagueId) {
  const now = Date.now();
  if (
    state.leagueScheduleCache &&
    state.leagueScheduleCache.sport === sport &&
    state.leagueScheduleCache.leagueId === String(leagueId) &&
    now - state.leagueScheduleCache.ts < 20000
  ) {
    return state.leagueScheduleCache.data;
  }

  const season = getCurrentSeason(sport);
  const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/${sport}/seasons/${season}/segments/0/leagues/${leagueId}?view=mMatchup&view=mMatchupScore&view=mRoster&view=mTeam`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  state.leagueScheduleCache = { sport, leagueId: String(leagueId), ts: now, data };
  return data;
}

async function fetchLiveScoreboard(sport) {
  const endpoint = SCOREBOARD_ENDPOINTS[sport];
  if (!endpoint) return {};
  try {
    const res = await fetch(endpoint);
    if (!res.ok) return {};
    const data = await res.json();
    const map = {};
    for (const ev of data.events || []) {
      const gameState = ev.status?.type?.state || "pre";
      for (const comp of ev.competitions?.[0]?.competitors || []) {
        if (comp.team?.id) map[comp.team.id] = gameState;
      }
    }
    return map;
  } catch (e) {
    return {};
  }
}

function formatYyyymmddUtc(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function cleanPlayText(rawText) {
  return rawText
    .replace(/\s*\([^)]*Kick[^)]*\)/i, "")
    .replace(/\s*\(\d+:\d+\s*-\s*\d+\w+\)/g, "")
    .replace(/Field Goal/i, "FG")
    .trim();
}

function getPlayFantasyWeight(text, sport) {
  const t = text.toLowerCase();
  if (sport === "ffl") {
    if (t.includes("touchdown") || t.includes("td")) return 6;
    if (t.includes("two-point") || t.includes("2pt")) return 2;
    if (t.includes("field goal") || t.includes("fg")) return 3;
    if (t.includes("safety")) return 2;
    return 1;
  }
  return 4;
}

async function resolvePlayForSwing(weekNum, prevRow, peakRow, mySurged, surgePts = 0) {
  const sport = state.activeTeam?.sport;
  const leagueId = state.activeTeam?.leagueId;
  const myTeamId = Number(state.activeTeam?.teamId);
  if (!sport || !leagueId || !myTeamId) return null;

  const endDt = parseUtcTimestamp(peakRow.timestamp) || new Date();
  const startDt = parseUtcTimestamp(prevRow.timestamp) || new Date(endDt.getTime() - 20 * 60 * 1000);
  const cacheKey = `${sport}_${leagueId}_${weekNum}_${prevRow.timestamp}_${peakRow.timestamp}_${mySurged}`;
  if (playCache.has(cacheKey)) return playCache.get(cacheKey);

  try {
    const data = await fetchLeagueSchedule(sport, leagueId);
    if (!data?.schedule) return null;

    const matchup = data.schedule.find(m =>
      m.matchupPeriodId === weekNum &&
      (m.home?.teamId === myTeamId || m.away?.teamId === myTeamId)
    );
    if (!matchup) return null;

    const mySide = matchup.home?.teamId === myTeamId ? matchup.home : matchup.away;
    const oppSide = mySide === matchup.home ? matchup.away : matchup.home;
    const targetSide = mySurged ? mySide : oppSide;

    const entries = targetSide?.rosterForCurrentScoringPeriod?.entries
      || targetSide?.rosterForMatchupPeriod?.entries
      || [];

    const starters = entries
      .filter(e => e.lineupSlotId !== 20 && e.lineupSlotId !== 21)
      .map(e => {
        const p = e.playerPoolEntry?.player || {};
        const fullName = p.fullName || "";
        const lastName = p.lastName || fullName.split(" ").slice(-1)[0] || "";
        return {
          fullName,
          lastName,
          proTeamId: p.proTeamId
        };
      })
      .filter(s => s.lastName);

    if (!starters.length) return null;

    const sbBase = SCOREBOARD_ENDPOINTS[sport];
    if (!sbBase) return null;

    const dateStr = formatYyyymmddUtc(endDt);
    const sbRes = await fetch(`${sbBase}?dates=${dateStr}`);
    if (!sbRes.ok) return null;
    const sbData = await sbRes.json();

    const proTeamIds = new Set(starters.map(s => String(s.proTeamId)));
    const matchingEvents = (sbData.events || []).filter(ev => {
      const comps = ev.competitions?.[0]?.competitors || [];
      return comps.some(c => proTeamIds.has(String(c.team?.id)));
    });

    const windowStartMs = startDt.getTime() - 12 * 60 * 1000;
    const windowEndMs = endDt.getTime() + 4 * 60 * 1000;

    const matchedPlays = [];

    for (const ev of matchingEvents) {
      if (sport === "fba") continue;
      const sumBase = SUMMARY_ENDPOINTS[sport];
      if (!sumBase) continue;

      const sumRes = await fetch(`${sumBase}?event=${ev.id}`);
      if (!sumRes.ok) continue;
      const sumData = await sumRes.json();

      const scoringPlays = sumData.scoringPlays || [];
const scoringPlays = sumData.scoringPlays || [];
      for (const play of scoringPlays) {
        const text = play.text || "";
        if (!text) continue;

        const matchedStarter = starters.find(s =>
          (s.fullName && text.includes(s.fullName)) ||
          new RegExp(`\\b${s.lastName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)
        );
        if (!matchedStarter) continue;

        const playTs = play.wallclock ? new Date(play.wallclock).getTime() : null;
        const inWindow = !playTs || isNaN(playTs) || (playTs >= windowStartMs && playTs <= windowEndMs);

        if (inWindow) {
          const cleaned = cleanPlayText(text);
          if (!matchedPlays.some(p => p.text === cleaned)) {
            matchedPlays.push({
              text: cleaned,
              weight: getPlayFantasyWeight(text, sport),
              ts: playTs || endDt.getTime()
            });
          }
        }
      }
    }

    if (!matchedPlays.length) {
      playCache.set(cacheKey, null);
      return null;
    }

    matchedPlays.sort((a, b) => b.weight - a.weight || b.ts - a.ts);

    const topPlays = matchedPlays.slice(0, 2);
    const totalExplainedWeight = topPlays.reduce((acc, p) => acc + p.weight, 0);
    let summary = topPlays.map(p => p.text).join(" + ");

    if (surgePts >= totalExplainedWeight + 4.5) {
      summary += " & yardage/receptions";
    }

    playCache.set(cacheKey, summary);
    return summary;
  } catch (e) {
    return null;
  }
}

export async function updateRosterCounts(weekNum) {
  const myPill = document.getElementById("myRosterStatus");
  const oppPill = document.getElementById("oppRosterStatus");
  if (!myPill || !oppPill) return;

  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam?.scoringType);
  if (isSeasonStandings || !state.activeTeam?.leagueId) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  try {
    const sport = state.activeTeam.sport;
    const [data, teamStateMap] = await Promise.all([
      fetchLeagueSchedule(sport, state.activeTeam.leagueId),
      fetchLiveScoreboard(sport)
    ]);

    if (!data || !data.schedule) {
      myPill.style.display = "none";
      oppPill.style.display = "none";
      return;
    }

    const myTeamId = Number(state.activeTeam.teamId);
    const matchup = data.schedule.find(m =>
      m.matchupPeriodId === weekNum &&
      (m.home?.teamId === myTeamId || m.away?.teamId === myTeamId)
    );

    if (!matchup) {
      myPill.style.display = "none";
      oppPill.style.display = "none";
      return;
    }

    const mySide = matchup.home?.teamId === myTeamId ? matchup.home : matchup.away;
    const oppSide = mySide === matchup.home ? matchup.away : matchup.home;

    const countSide = side => {
      const entries = side?.rosterForCurrentScoringPeriod?.entries
        || side?.rosterForMatchupPeriod?.entries
        || [];
      if (!entries.length) return null;
      let active = 0, left = 0;
      for (const entry of entries) {
        const slot = entry.lineupSlotId;
        if (slot === 20 || slot === 21) continue;
        const proTeamId = entry.playerPoolEntry?.player?.proTeamId;
        const gameState = teamStateMap[proTeamId] || "pre";
        if (gameState === "in") active++;
        else if (gameState === "pre") left++;
      }
      return { active, left };
    };

    const myCounts = countSide(mySide);
    const oppCounts = countSide(oppSide);

    if (myCounts) {
      myPill.textContent = `${myCounts.active} active • ${myCounts.left} left`;
      myPill.classList.toggle("has-live", myCounts.active > 0);
      myPill.style.display = "inline-block";
    } else {
      myPill.style.display = "none";
    }

    if (oppCounts) {
      oppPill.textContent = `${oppCounts.active} active • ${oppCounts.left} left`;
      oppPill.classList.toggle("has-live", oppCounts.active > 0);
      oppPill.style.display = "inline-block";
    } else {
      oppPill.style.display = "none";
    }
  } catch (e) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
  }
}

export function renderBiggestSwing(weekNum, rows, isCat, isSeasonStandings) {
  const card = document.getElementById("swingCalloutCard");
  if (!card) return;

  if (!rows || rows.length < 2) {
    card.style.display = "none";
    return;
  }

  let maxAbsSwing = 0;
  let bestIdx = -1;

  for (let i = 1; i < rows.length; i++) {
    const delta = rows[i].win_pct - rows[i - 1].win_pct;
    const absDelta = Math.abs(delta);
    if (absDelta > maxAbsSwing) {
      maxAbsSwing = absDelta;
      bestIdx = i;
    }
  }

  if (bestIdx === -1 || maxAbsSwing < 0.5) {
    card.style.display = "none";
    return;
  }

  const prevRow = rows[bestIdx - 1];
  const peakRow = rows[bestIdx];
  const swingDelta = peakRow.win_pct - prevRow.win_pct;
  const isPositive = swingDelta > 0;

  const myName = state.activeTeam?.name || "Your team";
  const oppName = state.activeTeam?.oppByWeek?.[weekNum]
    || state.activeTeam?.oppName
    || (isSeasonStandings ? "1st Place" : "Opponent");

  const myScoreDiff = peakRow.my_live - prevRow.my_live;
  const oppScoreDiff = peakRow.opp_live - prevRow.opp_live;

  let fallbackCauseText = "";
  let mySurged = isPositive;

  if (isCat) {
    if (Math.abs(myScoreDiff) >= Math.abs(oppScoreDiff) && myScoreDiff !== 0) {
      const catChange = Math.round(myScoreDiff);
      mySurged = catChange > 0;
      fallbackCauseText = catChange > 0
        ? `${myName} gained +${catChange} ${catChange === 1 ? "category" : "categories"} (${Math.round(prevRow.my_live)} → ${Math.round(peakRow.my_live)})`
        : `${myName} dropped ${catChange} ${Math.abs(catChange) === 1 ? "category" : "categories"} (${Math.round(prevRow.my_live)} → ${Math.round(peakRow.my_live)})`;
    } else if (oppScoreDiff !== 0) {
      const catChange = Math.round(oppScoreDiff);
      mySurged = false;
      fallbackCauseText = catChange > 0
        ? `${oppName} gained +${catChange} ${catChange === 1 ? "category" : "categories"} (${Math.round(prevRow.opp_live)} → ${Math.round(peakRow.opp_live)})`
        : `${oppName} dropped ${catChange} ${Math.abs(catChange) === 1 ? "category" : "categories"}`;
    } else {
      fallbackCauseText = `Live category tiebreakers shifted (${prevRow.win_pct.toFixed(1)}% → ${peakRow.win_pct.toFixed(1)}%)`;
    }
  } else if (isSeasonStandings) {
    if (Math.abs(myScoreDiff) >= 0.05) {
      mySurged = myScoreDiff > 0;
      fallbackCauseText = `${myName} ${myScoreDiff > 0 ? "added" : "lost"} ${myScoreDiff > 0 ? "+" : ""}${myScoreDiff.toFixed(1)} pts (${prevRow.my_live.toFixed(1)} → ${peakRow.my_live.toFixed(1)})`;
    } else {
      mySurged = false;
      fallbackCauseText = `${oppName} moved ${oppScoreDiff > 0 ? "+" : ""}${oppScoreDiff.toFixed(1)} pts (${prevRow.opp_live.toFixed(1)} → ${peakRow.opp_live.toFixed(1)})`;
    }
  } else {
    if (Math.abs(myScoreDiff) >= Math.abs(oppScoreDiff) && Math.abs(myScoreDiff) >= 0.05) {
      mySurged = myScoreDiff > 0;
      fallbackCauseText = myScoreDiff > 0
        ? `${myName} surged +${myScoreDiff.toFixed(1)} pts (${prevRow.my_live.toFixed(1)} → ${peakRow.my_live.toFixed(1)})`
        : `${myName} lost ${myScoreDiff.toFixed(1)} pts (${prevRow.my_live.toFixed(1)} → ${peakRow.my_live.toFixed(1)})`;
    } else if (Math.abs(oppScoreDiff) >= 0.05) {
      mySurged = false;
      fallbackCauseText = oppScoreDiff > 0
        ? `${oppName} surged +${oppScoreDiff.toFixed(1)} pts (${prevRow.opp_live.toFixed(1)} → ${peakRow.opp_live.toFixed(1)})`
        : `${oppName} lost ${oppScoreDiff.toFixed(1)} pts (${prevRow.opp_live.toFixed(1)} → ${peakRow.opp_live.toFixed(1)})`;
    } else {
      const projShift = (peakRow.my_proj - peakRow.opp_proj) - (prevRow.my_proj - prevRow.opp_proj);
      fallbackCauseText = `Projected margin shifted ${projShift >= 0 ? "+" : ""}${projShift.toFixed(1)} pts`;
    }
  }

  card.className = `swing-card ${isPositive ? "swing-up" : "swing-down"}`;
  const deltaEl = document.getElementById("swingDelta");
  deltaEl.className = `swing-delta ${isPositive ? "up" : "down"}`;
  deltaEl.textContent = `${isPositive ? "+" : ""}${swingDelta.toFixed(1)}%`;

  const causeEl = document.getElementById("swingCause");
  causeEl.textContent = fallbackCauseText;
  document.getElementById("swingTime").textContent = formatLocalTimestamp(peakRow.timestamp);
  card.style.display = "block";

  if (!isCat && !isSeasonStandings && (Math.abs(myScoreDiff) >= 0.5 || Math.abs(oppScoreDiff) >= 0.5)) {
    const absSurgePts = Math.abs(mySurged ? myScoreDiff : oppScoreDiff);
    const scoreTag = `+${absSurgePts.toFixed(1)} pts`;
    const whoTag = mySurged ? myName : oppName;

    resolvePlayForSwing(weekNum, prevRow, peakRow, mySurged, absSurgePts).then(playDesc => {
      if (playDesc && document.getElementById("swingCause")?.textContent === fallbackCauseText) {
        document.getElementById("swingCause").textContent = `${playDesc} (${whoTag} ${scoreTag})`;
      }
    });
  }
}
