import {
  state,
  getActiveMatchupPeriod,
  parseUtcTimestamp,
  formatLocalTimestamp
} from "./state.js";
import { fetchProScoreboardEvents } from "./espnApi.js";

export async function updateRosterCounts(weekNum) {
  const myPill = document.getElementById("myRosterStatus");
  const oppPill = document.getElementById("oppRosterStatus");
  if (!myPill || !oppPill) return;

  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam?.scoringType);
  if (isSeasonStandings || !state.leagueScheduleCache || state.leagueScheduleCache.leagueId !== String(state.activeTeam?.leagueId)) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  const data = state.leagueScheduleCache.data;
  const activeWk = getActiveMatchupPeriod(data);
  if (weekNum !== activeWk) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  const myTeamId = Number(state.activeTeam.teamId);
  const matchup = (data.schedule || []).find(m =>
    m.matchupPeriodId === weekNum &&
    (m.home?.teamId === myTeamId || m.away?.teamId === myTeamId)
  );
  if (!matchup) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  const oppTeamId = matchup.home?.teamId === myTeamId
    ? Number(matchup.away?.teamId)
    : Number(matchup.home?.teamId);

  const events = await fetchProScoreboardEvents(state.activeTeam.sport);
  const proTeamState = {};
  for (const ev of events) {
    const evState = ev.status?.type?.state || "pre";
    const comp = ev.competitions?.[0];
    for (const c of (comp?.competitors || [])) {
      const pId = Number(c.id || c.team?.id);
      if (pId) proTeamState[pId] = evState;
    }
  }

  function countTeamRoster(tId) {
    const teamObj = (data.teams || []).find(t => t.id === tId);
    const entries = teamObj?.roster?.entries || [];
    if (!entries.length) return null;

    let active = 0;
    let left = 0;
    let totalStarters = 0;

    for (const entry of entries) {
      if (entry.lineupSlotId >= 20) continue;
      const pInfo = entry.playerPoolEntry?.player || {};
      const injury = (pInfo.injuryStatus || "").toUpperCase();
      if (injury === "OUT" || injury === "IR" || injury === "SUSPENSION") continue;

      totalStarters++;
      const proId = Number(pInfo.proTeamId);
      const pState = proTeamState[proId] || "pre";
      if (pState === "in") active++;
      else if (pState === "pre") left++;
    }

    if (!totalStarters) return null;
    return { active, left, totalStarters };
  }

  function applyPill(el, counts) {
    if (!counts) {
      el.style.display = "none";
      return;
    }
    el.style.display = "inline-block";
    if (counts.active === 0 && counts.left === 0) {
      el.textContent = "All starters final";
      el.classList.remove("has-live");
    } else {
      el.textContent = `${counts.active} active • ${counts.left} left`;
      el.classList.toggle("has-live", counts.active > 0);
    }
  }

  applyPill(myPill, countTeamRoster(myTeamId));
  applyPill(oppPill, countTeamRoster(oppTeamId));
}

function getSwingCauseCache() {
  try {
    return JSON.parse(localStorage.getItem("mp_swing_causes") || "{}");
  } catch (e) {
    return {};
  }
}

function saveSwingCauseCache(key, text) {
  try {
    const cache = getSwingCauseCache();
    cache[key] = text;
    localStorage.setItem("mp_swing_causes", JSON.stringify(cache));
  } catch (e) {}
}

function findMatchingStarterHighlight(data, myTeamId, oppTeamId, proTeamIdsInWindow, isPositiveSwing) {
  const targetTeamId = isPositiveSwing ? myTeamId : oppTeamId;
  const teamObj = (data?.teams || []).find(t => t.id === targetTeamId);
  const entries = teamObj?.roster?.entries || [];
  let bestStarter = null;
  let bestPts = -1;

  for (const entry of entries) {
    if (entry.lineupSlotId >= 20) continue;
    const pInfo = entry.playerPoolEntry?.player || {};
    const proId = Number(pInfo.proTeamId);
    const pts = Number(entry.playerPoolEntry?.appliedStatTotal ?? 0);
    if (proTeamIdsInWindow.has(proId) && pts > bestPts) {
      bestPts = pts;
      bestStarter = { name: pInfo.fullName, pts };
    }
  }
  return bestStarter;
}

export async function renderBiggestSwing(weekNum, rows, isCat, isSeasonStandings) {
  const card = document.getElementById("swingCalloutCard");
  if (!card || rows.length < 2 || isSeasonStandings) {
    if (card) card.style.display = "none";
    return;
  }

  let maxAbsDelta = 0;
  let bestIdx = -1;
  for (let i = 1; i < rows.length; i++) {
    const d = rows[i].win_pct - rows[i - 1].win_pct;
    if (Math.abs(d) > maxAbsDelta) {
      maxAbsDelta = Math.abs(d);
      bestIdx = i;
    }
  }

  if (bestIdx === -1 || maxAbsDelta < 0.5) {
    card.style.display = "none";
    return;
  }

  const curr = rows[bestIdx];
  const prev = rows[bestIdx - 1];
  const delta = curr.win_pct - prev.win_pct;
  const isUp = delta >= 0;
  const sign = isUp ? "+" : "";

  card.style.display = "block";
  card.className = `swing-card ${isUp ? "swing-up" : "swing-down"}`;
  document.getElementById("swingTime").textContent = formatLocalTimestamp(curr.timestamp);

  const deltaEl = document.getElementById("swingDelta");
  deltaEl.textContent = `${sign}${delta.toFixed(1)}%`;
  deltaEl.className = `swing-delta ${isUp ? "up" : "down"}`;

  const cacheKey = `${state.activeTeam.id}_wk${weekNum}_${curr.timestamp}`;
  const cachedCause = getSwingCauseCache()[cacheKey];
  if (cachedCause) {
    document.getElementById("swingCause").textContent = cachedCause;
    return;
  }

  const myScoreDiff = curr.my_live - prev.my_live;
  const oppScoreDiff = curr.opp_live - prev.opp_live;
  const myProjDiff = curr.my_proj - prev.my_proj;
  const oppProjDiff = curr.opp_proj - prev.opp_proj;

  let fallbackCause = "";
  if (isCat) {
    fallbackCause = `${state.activeTeam.name} shifted from ${Math.round(prev.my_live)}-${Math.round(prev.opp_live)} to ${Math.round(curr.my_live)}-${Math.round(curr.opp_live)} categories`;
  } else if (isUp && myScoreDiff >= 5) {
    fallbackCause = `${state.activeTeam.name} surged +${myScoreDiff.toFixed(1)} pts (${prev.my_live.toFixed(1)} → ${curr.my_live.toFixed(1)})`;
  } else if (!isUp && oppScoreDiff >= 5) {
    fallbackCause = `${state.activeTeam.oppName || "Opponent"} surged +${oppScoreDiff.toFixed(1)} pts (${prev.opp_live.toFixed(1)} → ${curr.opp_live.toFixed(1)})`;
  } else if (Math.abs(myProjDiff) >= 3 || Math.abs(oppProjDiff) >= 3) {
    fallbackCause = `Projection swing (${state.activeTeam.name} ${myProjDiff >= 0 ? "+" : ""}${myProjDiff.toFixed(1)} vs ${oppProjDiff >= 0 ? "+" : ""}${oppProjDiff.toFixed(1)} proj)`;
  } else {
    fallbackCause = `Score moved to ${curr.my_live.toFixed(1)} – ${curr.opp_live.toFixed(1)}`;
  }

  document.getElementById("swingCause").textContent = fallbackCause;

  const swingDate = parseUtcTimestamp(curr.timestamp);
  if (!swingDate) return;
  const minsAgo = (Date.now() - swingDate.getTime()) / 60000;
  if (minsAgo > 360) {
    saveSwingCauseCache(cacheKey, fallbackCause);
    return;
  }

  try {
    const events = await fetchProScoreboardEvents(state.activeTeam.sport);
    const activeProIds = new Set();
    let bestPlayText = null;

    for (const ev of events) {
      const evState = ev.status?.type?.state || "pre";
      const comp = ev.competitions?.[0];
      if (!comp) continue;

      if (evState === "in" || evState === "post") {
        for (const c of (comp.competitors || [])) {
          const pid = Number(c.id || c.team?.id);
          if (pid) activeProIds.add(pid);
        }
      }

      if (evState === "in") {
        const lastPlay = comp.situation?.lastPlay?.text;
        const scoringPlays = comp.scoringPlays || [];
        const latestScorePlay = scoringPlays.length ? scoringPlays[scoringPlays.length - 1]?.text : null;
        const candidatePlay = latestScorePlay || lastPlay;
        if (candidatePlay && !bestPlayText) {
          bestPlayText = candidatePlay;
        }
      }
    }

    const data = state.leagueScheduleCache?.data;
    const myTeamId = Number(state.activeTeam.teamId);
    const matchup = (data?.schedule || []).find(m =>
      m.matchupPeriodId === weekNum &&
      (m.home?.teamId === myTeamId || m.away?.teamId === myTeamId)
    );
    const oppTeamId = matchup
      ? (matchup.home?.teamId === myTeamId ? Number(matchup.away?.teamId) : Number(matchup.home?.teamId))
      : null;

    const starterHit = data ? findMatchingStarterHighlight(data, myTeamId, oppTeamId, activeProIds, isUp) : null;

    let enriched = fallbackCause;
    if (bestPlayText && starterHit) {
      const cleanPlay = bestPlayText.length > 78 ? bestPlayText.slice(0, 75) + "..." : bestPlayText;
      enriched = `${cleanPlay} • ${starterHit.name} (${starterHit.pts.toFixed(1)} pts)`;
    } else if (bestPlayText) {
      enriched = bestPlayText.length > 90 ? bestPlayText.slice(0, 87) + "..." : bestPlayText;
    } else if (starterHit && starterHit.pts > 0) {
      enriched = `${starterHit.name} (${starterHit.pts.toFixed(1)} pts) • ${fallbackCause}`;
    }

    document.getElementById("swingCause").textContent = enriched;
    saveSwingCauseCache(cacheKey, enriched);
  } catch (e) {}
}
