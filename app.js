if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

const REPO_RAW = "https://raw.githubusercontent.com/matchup-pulse/matchup-pulse.github.io/refs/heads/main";
const REGISTER_WORKER_URL = "https://matchup-pulse-register.whi1201.workers.dev";
const SPORT_LABELS = {
  ffl: "🏈 Fantasy Football",
  fba: "🏀 Fantasy Basketball",
  fhl: "🏒 Fantasy Hockey",
  flb: "⚾ Fantasy Baseball"
};
const SPORT_ICONS = {
  ffl: "🏈",
  fba: "🏀",
  fhl: "🏒",
  flb: "⚾"
};
const SCOREBOARD_ENDPOINTS = {
  ffl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  fba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
  fhl: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
  flb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard"
};

const ESPN_STAT_LABELS = {
  fba: {
    0: "PTS", 1: "BLK", 2: "STL", 3: "AST", 6: "REB", 11: "TO", 13: "FGM", 14: "FGA",
    15: "FTM", 16: "FTA", 17: "3PM", 18: "3PA", 19: "FG%", 20: "FT%", 21: "3P%",
    27: "OREB", 28: "DREB", 37: "DD", 38: "TD", 40: "MIN", 42: "GP"
  },
  fhl: {
    1: "W", 2: "L", 3: "GA", 4: "SV", 5: "SA", 6: "SO", 7: "TOI", 10: "GAA", 11: "SV%",
    13: "G", 14: "A", 15: "+/-", 16: "PTS", 17: "PIM", 18: "PPG", 19: "PPA", 20: "SHG",
    21: "SHA", 22: "GWG", 23: "FOW", 24: "FOL", 27: "ATOI", 29: "SOG", 31: "HIT", 32: "BLK", 38: "PPP"
  },
  flb: {
    0: "AB", 1: "H", 2: "AVG", 3: "2B", 4: "3B", 5: "HR", 6: "XBH", 7: "1B", 8: "TB", 9: "SLG",
    10: "BB", 12: "K", 16: "PA", 17: "OBP", 18: "OPS", 19: "RC", 20: "R", 21: "RBI", 23: "SB", 24: "CS",
    34: "IP", 37: "H", 39: "ER", 41: "WHIP", 45: "ER", 47: "ERA", 48: "K", 53: "W", 54: "L", 57: "SV", 60: "HD", 63: "QS", 83: "SVHD"
  },
  ffl: {
    0: "PA", 1: "PC", 3: "PY", 4: "PTD", 20: "INT", 23: "RA", 24: "RY", 25: "RTD",
    42: "REY", 43: "RETD", 53: "REC", 72: "FUML", 74: "2PT", 80: "FG", 99: "DEF"
  }
};

function getCurrentSeason(sport) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  if (sport === "ffl") return m >= 7 ? y : y - 1;
  if (sport === "fba" || sport === "fhl") return m >= 8 ? y + 1 : y;
  return y;
}

function getActiveMatchupPeriod(data) {
  return data?.status?.currentMatchupPeriod || data?.scoringPeriodId || 1;
}

function parseUtcTimestamp(rawTs) {
  if (!rawTs) return null;
  if (rawTs === "Live Now") return new Date();
  const utcMatch = rawTs.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?:\s*UTC)?$/i);
  if (!utcMatch) return null;
  const d = new Date(`${utcMatch[1]}T${utcMatch[2]}:00Z`);
  return isNaN(d.getTime()) ? null : d;
}

function formatLocalTimestamp(rawTs) {
  if (!rawTs || rawTs === "Live Now") return rawTs || "";
  const d = parseUtcTimestamp(rawTs);
  if (!d) return rawTs;

  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (isToday) return `Today ${timePart}`;
  const dayPart = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return `${dayPart} • ${timePart}`;
}

let teams = [];
let activeTeam = null;
let currentView = "home";
let editingTeamId = null;
let draggedTeamIndex = null;
let allRows = [];
let leagueScheduleCache = null;
let proScoreboardCache = {};
let chartInstance = null;
let currentSnapshotMeta = null;
let currentTheme = localStorage.getItem("mp_theme") || "dark";

/* Light / Dark Theme Handling */
function applyTheme(theme) {
  currentTheme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  const icon = theme === "light" ? "🌙" : "☀️";
  const btn = document.getElementById("themeToggleBtn");
  const homeBtn = document.getElementById("homeThemeBtn");
  if (btn) btn.textContent = icon;
  if (homeBtn) homeBtn.textContent = icon;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", theme === "light" ? "#f1f5f9" : "#090d16");
  const wSel = document.getElementById("weekSelect");
  if (currentView === "team" && wSel && wSel.value && (allRows.length > 0 || activeTeam?.isBye)) {
    renderWeek(Number(wSel.value));
  }
}

function toggleTheme() {
  const next = currentTheme === "dark" ? "light" : "dark";
  localStorage.setItem("mp_theme", next);
  applyTheme(next);
}

/* About Us & Privacy Policy Modal Controls */
function openInfoModal(tab = "about") {
  switchInfoTab(tab);
  document.getElementById("infoModal").classList.add("open");
}

function closeInfoModal() {
  document.getElementById("infoModal").classList.remove("open");
}

function switchInfoTab(tab) {
  const isAbout = tab === "about";
  document.getElementById("tabAboutBtn").classList.toggle("active", isAbout);
  document.getElementById("tabPrivacyBtn").classList.toggle("active", !isAbout);
  document.getElementById("aboutContent").style.display = isAbout ? "block" : "none";
  document.getElementById("privacyContent").style.display = isAbout ? "none" : "block";
}

/* View Navigation: Home <-> Team */
function goHome() {
  currentView = "home";
  document.getElementById("homeView").style.display = "block";
  document.getElementById("teamView").style.display = "none";
  renderHomeScreen();
  refreshHomeSummary();
}

function openTeam(teamId) {
  const found = teams.find(t => t.id === teamId) || teams[0];
  if (!found) {
    openModal();
    return;
  }
  activeTeam = found;
  localStorage.setItem("mp_active_team", activeTeam.id);
  currentView = "team";
  document.getElementById("homeView").style.display = "none";
  document.getElementById("teamView").style.display = "block";
  renderTeamDropdown();
  loadActiveTeamData();
}

/* Team Reordering (Drag-and-Drop + Touch + Up/Down Arrows) */
function reorderTeams(fromIdx, toIdx) {
  if (
    fromIdx == null || toIdx == null ||
    fromIdx === toIdx ||
    fromIdx < 0 || toIdx < 0 ||
    fromIdx >= teams.length || toIdx >= teams.length
  ) return;

  const [moved] = teams.splice(fromIdx, 1);
  teams.splice(toIdx, 0, moved);
  localStorage.setItem("mp_user_teams", JSON.stringify(teams));
  renderHomeScreen();
}

function moveTeamByStep(idx, delta, event) {
  if (event) event.stopPropagation();
  reorderTeams(idx, idx + delta);
}

function attachHomeDragHandlers() {
  const cards = document.querySelectorAll(".home-team-card");
  cards.forEach(card => {
    const idx = Number(card.dataset.index);

    // Desktop HTML5 Drag & Drop
    card.addEventListener("dragstart", e => {
      draggedTeamIndex = idx;
      card.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(idx));
      }
    });

    card.addEventListener("dragend", () => {
      draggedTeamIndex = null;
      document.querySelectorAll(".home-team-card").forEach(c => {
        c.classList.remove("dragging", "drag-over");
      });
    });

    card.addEventListener("dragover", e => {
      e.preventDefault();
      if (draggedTeamIndex !== null && draggedTeamIndex !== idx) {
        card.classList.add("drag-over");
      }
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", e => {
      e.preventDefault();
      card.classList.remove("drag-over");
      if (draggedTeamIndex !== null && draggedTeamIndex !== idx) {
        reorderTeams(draggedTeamIndex, idx);
      }
    });

    // Mobile Touch Drag on the ⋮⋮ Handle
    const handle = card.querySelector(".drag-handle");
    if (handle) {
      let touchFromIdx = null;
      let touchTargetIdx = null;

      handle.addEventListener("touchstart", e => {
        e.stopPropagation();
        touchFromIdx = idx;
        touchTargetIdx = idx;
        card.classList.add("dragging");
      }, { passive: true });

      handle.addEventListener("touchmove", e => {
        if (touchFromIdx === null) return;
        e.preventDefault();
        const touch = e.touches[0];
        const el = document.elementFromPoint(touch.clientX, touch.clientY);
        const targetCard = el?.closest(".home-team-card");
        document.querySelectorAll(".home-team-card").forEach(c => c.classList.remove("drag-over"));
        if (targetCard) {
          const tIdx = Number(targetCard.dataset.index);
          if (!isNaN(tIdx) && tIdx !== touchFromIdx) {
            touchTargetIdx = tIdx;
            targetCard.classList.add("drag-over");
          } else {
            touchTargetIdx = touchFromIdx;
          }
        }
      }, { passive: false });

      handle.addEventListener("touchend", () => {
        document.querySelectorAll(".home-team-card").forEach(c => {
          c.classList.remove("dragging", "drag-over");
        });
        if (touchFromIdx !== null && touchTargetIdx !== null && touchFromIdx !== touchTargetIdx) {
          reorderTeams(touchFromIdx, touchTargetIdx);
        }
        touchFromIdx = null;
        touchTargetIdx = null;
      });
    }
  });
}

function renderHomeScreen() {
  const listEl = document.getElementById("homeTeamsList");
  const headerEl = document.getElementById("homeListHeader");

  if (!teams.length) {
    if (headerEl) headerEl.style.display = "none";
    listEl.innerHTML = `
      <div class="home-empty-card">
        No fantasy teams added yet.<br/>Tap <strong>+ Add Team</strong> below to connect your ESPN league.
      </div>
    `;
    document.getElementById("homeLastUpdated").textContent = "Add a team to get started";
    return;
  }

  if (headerEl) headerEl.style.display = teams.length > 1 ? "flex" : "none";

  listEl.innerHTML = teams.map((t, idx) => {
    const icon = SPORT_ICONS[t.sport] || "🏆";
    const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(t.scoringType);
    let badgeText = "--%";
    let badgeClass = "home-win-flat";

    if (t.isBye && !isSeasonStandings) {
      badgeText = "BYE";
      badgeClass = "home-win-bye";
    } else if (typeof t.lastWinPct === "number" && !isNaN(t.lastWinPct)) {
      badgeText = `${t.lastWinPct.toFixed(1)}%`;
      badgeClass = t.lastWinPct >= 50 ? "home-win-up" : "home-win-down";
    }

    const oppText = t.isBye && !isSeasonStandings
      ? `Wk ${t.currentWeek || ""} • On Bye`
      : (t.oppName ? `vs ${t.oppName}` : `${t.sport.toUpperCase()} • League #${t.leagueId}`);

    const showReorderControls = teams.length > 1;
    const reorderHtml = showReorderControls ? `
      <div class="drag-controls" title="Drag or use arrows to reorder">
        <button class="order-arrow-btn" onclick="moveTeamByStep(${idx}, -1, event)" ${idx === 0 ? "disabled" : ""} aria-label="Move up">▲</button>
        <span class="drag-handle" aria-label="Drag to reorder">⋮⋮</span>
        <button class="order-arrow-btn" onclick="moveTeamByStep(${idx}, 1, event)" ${idx === teams.length - 1 ? "disabled" : ""} aria-label="Move down">▼</button>
      </div>
    ` : "";

    return `
      <div class="home-team-card" data-index="${idx}" draggable="${showReorderControls}">
        ${reorderHtml}
        <button class="home-team-main-btn" onclick="openTeam('${t.id}')">
          <div class="home-team-left">
            <div class="home-sport-badge">${icon}</div>
            <div class="home-team-info">
              <div class="home-team-name">${t.name}</div>
              <div class="home-team-meta">${oppText}</div>
            </div>
          </div>
          <div class="home-team-right">
            <span class="home-win-pill ${badgeClass}">${badgeText}</span>
            <span class="home-chevron">›</span>
          </div>
        </button>
      </div>
    `;
  }).join("");

  if (teams.length > 1) {
    attachHomeDragHandlers();
  }
}

async function refreshHomeSummary() {
  if (!teams.length) return;
  document.getElementById("homeLastUpdated").textContent = "Syncing live win percentages...";
  let anySuccess = false;

  await Promise.all(teams.map(async t => {
    try {
      const names = await lookupRealEspnNames(t.sport, t.leagueId, t.teamId);
      if (names) {
        anySuccess = true;
        if (names.myName && !t.customName && t.name !== names.myName) t.name = names.myName;
        if (names.oppName !== undefined) t.oppName = names.oppName;
        if (names.oppByWeek) t.oppByWeek = names.oppByWeek;
        if (names.currentWeek != null) t.currentWeek = names.currentWeek;
        t.isBye = Boolean(names.isBye);
        if (names.scoringType) t.scoringType = names.scoringType;
      }

      if (!t.isBye) {
        const snap = await fetchLiveEspnSnapshot(t);
        if (snap.length > 0 && typeof snap[0].win_pct === "number") {
          anySuccess = true;
          t.lastWinPct = snap[0].win_pct;
        } else {
          const rows = await fetchCsvRowsForTeam(t);
          if (rows.length > 0) {
            t.lastWinPct = rows[rows.length - 1].win_pct;
          }
        }
      }
      persistUpdatedTeam(t);
    } catch (e) {}
  }));

  const statusPill = document.getElementById("systemStatusPill");
  if (statusPill) {
    if (anySuccess) {
      statusPill.classList.remove("degraded");
      statusPill.innerHTML = `<span class="status-dot"></span> ESPN Public Feed Live`;
    } else {
      statusPill.classList.add("degraded");
      statusPill.innerHTML = `<span class="status-dot"></span> Showing Cached Scores`;
    }
  }

  if (currentView === "home") {
    renderHomeScreen();
    const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    document.getElementById("homeLastUpdated").textContent = `Updated Today ${nowTime}`;
  }
}

const fiftyLinePlugin = {
  id: 'fiftyLine',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea: { left, right }, scales: { y } } = chart;
    const yPos = y.getPixelForValue(50);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = currentTheme === "light" ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.35)';
    ctx.moveTo(left, yPos);
    ctx.lineTo(right, yPos);
    ctx.stroke();
    ctx.restore();
  }
};

/* Paste-URL Auto-Parser */
function parseEspnUrl(raw) {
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

async function fetchProScoreboardEvents(sport) {
  const cached = proScoreboardCache[sport];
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
    proScoreboardCache[sport] = { fetchedAt: Date.now(), events };
    return events;
  } catch (e) {
    return [];
  }
}

async function lookupRealEspnNames(sport, leagueId, teamId) {
  if (!leagueId || !teamId) return null;
  try {
    const season = getCurrentSeason(sport);
    const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/${sport}/seasons/${season}/segments/0/leagues/${leagueId}?view=mTeam&view=mMatchupScore&view=mSettings&view=mStandings&view=mRoster`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    leagueScheduleCache = { sport, leagueId: String(leagueId), data };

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

/* Compute Active & Remaining Starting Players for Both Teams */
async function updateRosterCounts(weekNum) {
  const myPill = document.getElementById("myRosterStatus");
  const oppPill = document.getElementById("oppRosterStatus");
  if (!myPill || !oppPill) return;

  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(activeTeam?.scoringType);
  if (isSeasonStandings || !leagueScheduleCache || leagueScheduleCache.leagueId !== String(activeTeam?.leagueId)) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  const data = leagueScheduleCache.data;
  const activeWk = getActiveMatchupPeriod(data);
  if (weekNum !== activeWk) {
    myPill.style.display = "none";
    oppPill.style.display = "none";
    return;
  }

  const myTeamId = Number(activeTeam.teamId);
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

  const events = await fetchProScoreboardEvents(activeTeam.sport);
  const proTeamState = {};
  for (const ev of events) {
    const state = ev.status?.type?.state || "pre";
    const comp = ev.competitions?.[0];
    for (const c of (comp?.competitors || [])) {
      const pId = Number(c.id || c.team?.id);
      if (pId) proTeamState[pId] = state;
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
      const state = proTeamState[proId] || "pre";
      if (state === "in") active++;
      else if (state === "pre") left++;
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

/* Biggest Turning Point / Swing Analysis with Play-by-Play Cause */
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

async function renderBiggestSwing(weekNum, rows, isCat, isSeasonStandings) {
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

  const cacheKey = `${activeTeam.id}_wk${weekNum}_${curr.timestamp}`;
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
    fallbackCause = `${activeTeam.name} shifted from ${Math.round(prev.my_live)}-${Math.round(prev.opp_live)} to ${Math.round(curr.my_live)}-${Math.round(curr.opp_live)} categories`;
  } else if (isUp && myScoreDiff >= 5) {
    fallbackCause = `${activeTeam.name} surged +${myScoreDiff.toFixed(1)} pts (${prev.my_live.toFixed(1)} → ${curr.my_live.toFixed(1)})`;
  } else if (!isUp && oppScoreDiff >= 5) {
    fallbackCause = `${activeTeam.oppName || "Opponent"} surged +${oppScoreDiff.toFixed(1)} pts (${prev.opp_live.toFixed(1)} → ${curr.opp_live.toFixed(1)})`;
  } else if (Math.abs(myProjDiff) >= 3 || Math.abs(oppProjDiff) >= 3) {
    fallbackCause = `Projection swing (${activeTeam.name} ${myProjDiff >= 0 ? "+" : ""}${myProjDiff.toFixed(1)} vs ${oppProjDiff >= 0 ? "+" : ""}${oppProjDiff.toFixed(1)} proj)`;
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
    const events = await fetchProScoreboardEvents(activeTeam.sport);
    const activeProIds = new Set();
    let bestPlayText = null;

    for (const ev of events) {
      const state = ev.status?.type?.state || "pre";
      const comp = ev.competitions?.[0];
      if (!comp) continue;

      if (state === "in" || state === "post") {
        for (const c of (comp.competitors || [])) {
          const pid = Number(c.id || c.team?.id);
          if (pid) activeProIds.add(pid);
        }
      }

      if (state === "in") {
        const lastPlay = comp.situation?.lastPlay?.text;
        const scoringPlays = comp.scoringPlays || [];
        const latestScorePlay = scoringPlays.length ? scoringPlays[scoringPlays.length - 1]?.text : null;
        const candidatePlay = latestScorePlay || lastPlay;
        if (candidatePlay && !bestPlayText) {
          bestPlayText = candidatePlay;
        }
      }
    }

    const data = leagueScheduleCache?.data;
    const myTeamId = Number(activeTeam.teamId);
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

/* Shareable Matchup Snapshot Card Generator (1080x1350 PNG with Matchup Pulse Branding) */
function closeShareModal() {
  document.getElementById("shareModal").classList.remove("open");
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function shareMatchupCard() {
  if (!activeTeam || !currentSnapshotMeta) {
    alert("Wait a moment for your matchup data to finish loading first.");
    return;
  }

  const meta = currentSnapshotMeta;
  const W = 1080, H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#131c31");
  bg.addColorStop(0.55, "#090d16");
  bg.addColorStop(1, "#060911");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 42);
  ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
  drawRoundedRect(ctx, 76, 82, 420, 52, 16);
  ctx.fill();
  ctx.fillStyle = "#38bdf8";
  ctx.font = "700 24px Inter, -apple-system, sans-serif";
  ctx.fillText(`${meta.sportLabel.toUpperCase()} • WK ${meta.weekNum}`, 100, 116);

  const diff = meta.diff;
  const deltaText = diff > 0.05 ? `▲ +${diff.toFixed(1)}%` : (diff < -0.05 ? `▼ ${diff.toFixed(1)}%` : "— 0.0%");
  ctx.fillStyle = diff > 0.05 ? "rgba(16, 185, 129, 0.2)" : (diff < -0.05 ? "rgba(244, 63, 94, 0.2)" : "rgba(148, 163, 184, 0.18)");
  drawRoundedRect(ctx, W - 280, 82, 204, 52, 26);
  ctx.fill();
  ctx.fillStyle = diff > 0.05 ? "#34d399" : (diff < -0.05 ? "#fb7185" : "#94a3b8");
  ctx.font = "800 24px Inter, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(deltaText, W - 178, 116);
  ctx.textAlign = "left";

  ctx.fillStyle = meta.winPct >= 50 ? "#34d399" : "#fb7185";
  ctx.font = "800 124px Inter, -apple-system, sans-serif";
  ctx.fillText(`${meta.winPct.toFixed(1)}%`, 76, 265);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 24px Inter, -apple-system, sans-serif";
  ctx.fillText("LIVE WIN PROBABILITY", 82, 306);

  drawRoundedRect(ctx, 76, 344, W - 152, 230, 28);
  ctx.fillStyle = "#111827";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 24px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.myName.slice(0, 22).toUpperCase(), 112, 398);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 62px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.myScoreText, 112, 470);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 24px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.mySubText, 112, 514);

  ctx.textAlign = "right";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 24px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.oppName.slice(0, 22).toUpperCase(), W - 112, 398);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 62px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.oppScoreText, W - 112, 470);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 24px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.oppSubText, W - 112, 514);
  ctx.textAlign = "left";

  const barX = 112, barY = 536, barW = W - 224, barH = 16;
  drawRoundedRect(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = "rgba(244, 63, 94, 0.35)";
  ctx.fill();
  const fillW = Math.max(16, (Math.min(100, Math.max(0, meta.winPct)) / 100) * barW);
  drawRoundedRect(ctx, barX, barY, fillW, barH, 8);
  ctx.fillStyle = "#10b981";
  ctx.fill();

  const cBoxX = 76, cBoxY = 604, cBoxW = W - 152, cBoxH = 420;
  drawRoundedRect(ctx, cBoxX, cBoxY, cBoxW, cBoxH, 28);
  ctx.fillStyle = "#111827";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 26px Inter, -apple-system, sans-serif";
  ctx.fillText("Momentum Timeline", cBoxX + 34, cBoxY + 52);
  ctx.textAlign = "right";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 22px Inter, -apple-system, sans-serif";
  ctx.fillText(`Peak ${meta.peakPct.toFixed(1)}% • Low ${meta.lowPct.toFixed(1)}%`, cBoxX + cBoxW - 34, cBoxY + 52);
  ctx.textAlign = "left";

  const pX = cBoxX + 76, pY = cBoxY + 86, pW = cBoxW - 114, pH = cBoxH - 132;
  const midY = pY + pH / 2;

  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.38)";
  ctx.lineWidth = 2;
  ctx.moveTo(pX, midY);
  ctx.lineTo(pX + pW, midY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#64748b";
  ctx.font = "600 20px Inter, -apple-system, sans-serif";
  ctx.fillText("100%", cBoxX + 18, pY + 14);
  ctx.fillText("50%", cBoxX + 26, midY + 7);
  ctx.fillText("0%", cBoxX + 36, pY + pH);

  const pts = meta.probs;
  if (pts.length > 0) {
    const coords = pts.map((val, idx) => ({
      x: pts.length === 1 ? pX + pW / 2 : pX + (idx / (pts.length - 1)) * pW,
      y: pY + ((100 - val) / 100) * pH,
      val
    }));

    if (coords.length > 1) {
      for (let i = 1; i < coords.length; i++) {
        const p0 = coords[i - 1], p1 = coords[i];
        ctx.beginPath();
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.strokeStyle = (p0.val >= 50 && p1.val >= 50) ? "#10b981" :
                          (p0.val < 50 && p1.val < 50) ? "#f43f5e" : "#38bdf8";
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }
    const lastPt = coords[coords.length - 1];
    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
  }

  const swingEl = document.getElementById("swingCalloutCard");
  if (swingEl && swingEl.style.display !== "none") {
    const sDelta = document.getElementById("swingDelta").textContent;
    const sCause = document.getElementById("swingCause").textContent;
    drawRoundedRect(ctx, 76, 1048, W - 152, 92, 20);
    ctx.fillStyle = "rgba(56, 189, 248, 0.1)";
    ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.font = "800 20px Inter, -apple-system, sans-serif";
    ctx.fillText(`⚡ BIGGEST SWING (${sDelta})`, 104, 1084);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 22px Inter, -apple-system, sans-serif";
    const trimmedCause = sCause.length > 64 ? sCause.slice(0, 61) + "..." : sCause;
    ctx.fillText(trimmedCause, 104, 1118);
  }

  const footerY = 1235;
  drawRoundedRect(ctx, 76, footerY - 36, 52, 52, 14);
  ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = "30px serif";
  ctx.fillText("📈", 87, footerY);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 28px Inter, -apple-system, sans-serif";
  ctx.fillText("Matchup Pulse", 144, footerY - 8);
  ctx.fillStyle = "#38bdf8";
  ctx.font = "600 20px Inter, -apple-system, sans-serif";
  ctx.fillText("matchup-pulse.github.io", 144, footerY + 18);

  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = "600 20px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.updatedText, W - 76, footerY + 4);
  ctx.textAlign = "left";

  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (blob) {
    const file = new File([blob], "matchup-pulse.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `${meta.myName} vs ${meta.oppName} • Matchup Pulse`,
          text: `${meta.myName} (${meta.winPct.toFixed(1)}% win prob) vs ${meta.oppName} — tracked on Matchup Pulse`,
          files: [file]
        });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
  }

  const dataUrl = canvas.toDataURL("image/png");
  document.getElementById("sharePreviewImg").src = dataUrl;
  document.getElementById("shareDownloadLink").href = dataUrl;
  document.getElementById("shareModal").classList.add("open");
}

  const swingEl = document.getElementById("swingCalloutCard");
  if (swingEl && swingEl.style.display !== "none") {
    const sDelta = document.getElementById("swingDelta").textContent;
    const sCause = document.getElementById("swingCause").textContent;
    drawRoundedRect(ctx, 76, 1048, W - 152, 92, 20);
    ctx.fillStyle = "rgba(56, 189, 248, 0.1)";
    ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.font = "800 20px Inter, -apple-system, sans-serif";
    ctx.fillText(`⚡ BIGGEST SWING (${sDelta})`, 104, 1084);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 22px Inter, -apple-system, sans-serif";
    const trimmedCause = sCause.length > 64 ? sCause.slice(0, 61) + "..." : sCause;
    ctx.fillText(trimmedCause, 104, 1118);
  }

  const footerY = 1235;
  drawRoundedRect(ctx, 76, footerY - 36, 52, 52, 14);
  ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = "30px serif";
  ctx.fillText("📈", 87, footerY);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 28px Inter, -apple-system, sans-serif";
  ctx.fillText("Matchup Pulse", 144, footerY - 8);
  ctx.fillStyle = "#38bdf8";
  ctx.font = "600 20px Inter, -apple-system, sans-serif";
  ctx.fillText("matchup-pulse.github.io", 144, footerY + 18);

  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = "600 20px Inter, -apple-system, sans-serif";
  ctx.fillText(meta.updatedText, W - 76, footerY + 4);
  ctx.textAlign = "left";

  const dataUrl = canvas.toDataURL("image/png");
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], "matchup-pulse.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${meta.myName} vs ${meta.oppName} • Matchup Pulse`,
        text: `${meta.myName} (${meta.winPct.toFixed(1)}% win prob) vs ${meta.oppName} — tracked on Matchup Pulse`,
        files: [file]
      });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }

  document.getElementById("sharePreviewImg").src = dataUrl;
  document.getElementById("shareDownloadLink").href = dataUrl;
  document.getElementById("shareModal").classList.add("open");
}

function getFormatTag(scoringType) {
  if (!scoringType) return "";
  if (scoringType === "ROTO") return " • Roto";
  if (scoringType === "SEASON_POINTS" || scoringType === "POINTS") return " • Season Pts";
  if (scoringType.includes("CATEGORY")) return " • H2H Cats";
  return "";
}

function setChartVisibility(showCanvas) {
  document.getElementById("winChart").style.display = showCanvas ? "block" : "none";
  document.getElementById("byeEmptyState").style.display = showCanvas ? "none" : "flex";
}

function clearDisplay(msg) {
  currentSnapshotMeta = null;
  setChartVisibility(true);
  document.getElementById("catBreakdownCard").style.display = "none";
  document.getElementById("swingCalloutCard").style.display = "none";
  document.getElementById("myRosterStatus").style.display = "none";
  document.getElementById("oppRosterStatus").style.display = "none";
  document.getElementById("heroProb").textContent = "--%";
  document.getElementById("heroProb").style.color = "var(--text-main)";
  const badge = document.getElementById("deltaBadge");
  badge.className = "delta-badge delta-flat";
  badge.textContent = "--";
  document.getElementById("myScore").textContent = "--";
  document.getElementById("oppScore").textContent = "--";
  document.getElementById("myProj").textContent = "Proj: --";
  document.getElementById("oppProj").textContent = "Proj: --";
  document.getElementById("oppLabel").textContent = activeTeam?.oppName || "Opponent";
  document.getElementById("probBar").style.width = "50%";
  document.getElementById("peakProb").textContent = "--%";
  document.getElementById("lowProb").textContent = "--%";
  document.getElementById("projMargin").textContent = "--";
  document.getElementById("projMargin").style.color = "var(--text-main)";
  document.getElementById("stepCount").textContent = "t = 0";
  document.getElementById("weekSelect").style.display = "none";
  document.getElementById("lastUpdated").textContent = msg || "Add a team to start tracking.";
  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
}

function renderByeWeek(weekNum) {
  currentSnapshotMeta = null;
  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
  setChartVisibility(false);
  document.getElementById("catBreakdownCard").style.display = "none";
  document.getElementById("swingCalloutCard").style.display = "none";
  document.getElementById("myRosterStatus").style.display = "none";
  document.getElementById("oppRosterStatus").style.display = "none";

  const heroEl = document.getElementById("heroProb");
  heroEl.textContent = "ON BYE";
  heroEl.style.color = "var(--accent)";

  const badge = document.getElementById("deltaBadge");
  badge.className = "delta-badge delta-bye";
  badge.textContent = `Wk ${weekNum} Bye`;

  document.getElementById("oppLabel").textContent = "Opponent";
  document.getElementById("myScore").textContent = "BYE";
  document.getElementById("oppScore").textContent = "—";
  document.getElementById("myProj").textContent = "No matchup scheduled";
  document.getElementById("oppProj").textContent = "Resting this week";
  document.getElementById("probBar").style.width = "100%";

  document.getElementById("peakLabel").textContent = "Peak Win%";
  document.getElementById("lowLabel").textContent = "Low Win%";
  document.getElementById("marginLabel").textContent = "Status";
  document.getElementById("peakProb").textContent = "—";
  document.getElementById("lowProb").textContent = "—";
  const marginEl = document.getElementById("projMargin");
  marginEl.textContent = "BYE";
  marginEl.style.color = "var(--accent)";

  document.getElementById("stepCount").textContent = `Wk ${weekNum} • Bye`;
  document.getElementById("lastUpdated").textContent = `${activeTeam.name} is on bye for Week ${weekNum}`;
}

function formatStatVal(val) {
  if (val == null || isNaN(val)) return "0";
  const num = Number(val);
  if (Number.isInteger(num)) return String(num);
  if (Math.abs(num) < 1 && num !== 0) return num.toFixed(3).replace(/^0+/, "");
  return num.toFixed(1);
}

function renderCategoryBreakdown(weekNum, weekOpp) {
  const card = document.getElementById("catBreakdownCard");
  const isCat = activeTeam?.scoringType?.includes("CATEGORY");
  if (!isCat || !leagueScheduleCache || leagueScheduleCache.leagueId !== String(activeTeam.leagueId)) {
    card.style.display = "none";
    return;
  }

  const data = leagueScheduleCache.data;
  const sport = activeTeam.sport;
  const teamId = Number(activeTeam.teamId);
  const scoringItems = data.settings?.scoringSettings?.scoringItems || [];

  const matchup = (data.schedule || []).find(m =>
    m.matchupPeriodId === weekNum &&
    (m.home?.teamId === teamId || m.away?.teamId === teamId)
  );

  if (!matchup) {
    card.style.display = "none";
    return;
  }

  const me = matchup.home?.teamId === teamId ? matchup.home : matchup.away;
  const opp = me === matchup.home ? matchup.away : matchup.home;
  const myStats = me?.cumulativeScore?.scoreByStat || {};
  const oppStats = opp?.cumulativeScore?.scoreByStat || {};

  const statEntries = scoringItems.length > 0
    ? scoringItems.map(item => ({
        statId: item.statId,
        isReverse: Boolean(item.isReverseItem)
      }))
    : Object.keys(myStats).map(k => ({
        statId: Number(k),
        isReverse: false
      }));

  if (!statEntries.length) {
    card.style.display = "none";
    return;
  }

  document.getElementById("catMyHeader").textContent = activeTeam.name;
  document.getElementById("catOppHeader").textContent = weekOpp || "Opponent";

  let myWins = 0, oppWins = 0, ties = 0;
  const rowsHtml = statEntries.map((entry, idx) => {
    const sid = entry.statId;
    const label = ESPN_STAT_LABELS[sport]?.[sid] || `Stat #${sid}`;
    const myObj = myStats[sid] || {};
    const oppObj = oppStats[sid] || {};
    const myVal = Number(myObj.score ?? 0);
    const oppVal = Number(oppObj.score ?? 0);

    let result = myObj.result || null;
    if (!result) {
      if (myVal === oppVal) result = "TIE";
      else if (entry.isReverse) result = myVal < oppVal ? "WIN" : "LOSS";
      else result = myVal > oppVal ? "WIN" : "LOSS";
    }

    if (result === "WIN") myWins++;
    else if (result === "LOSS") oppWins++;
    else ties++;

    const leftAdv = result === "WIN"
      ? `<span class="adv-check">✓</span>`
      : (result === "TIE" ? `<span class="adv-tie">—</span>` : "");
    const rightAdv = result === "LOSS"
      ? `<span class="adv-check">✓</span>`
      : (result === "TIE" ? `<span class="adv-tie">—</span>` : "");

    return `
      <tr>
        <td class="cat-name">${idx + 1} - ${label}</td>
        <td class="cat-val-me">${formatStatVal(myVal)}</td>
        <td class="adv-cell">${leftAdv}</td>
        <td class="adv-cell">${rightAdv}</td>
        <td class="cat-val-opp">${formatStatVal(oppVal)}</td>
      </tr>
    `;
  }).join("");

  const overallLeftAdv = myWins > oppWins
    ? `<span class="adv-check">✓</span>`
    : (myWins === oppWins ? `<span class="adv-tie">—</span>` : "");
  const overallRightAdv = oppWins > myWins
    ? `<span class="adv-check">✓</span>`
    : (myWins === oppWins ? `<span class="adv-tie">—</span>` : "");

  const overallRowHtml = `
    <tr class="overall-row">
      <td class="cat-name">Overall</td>
      <td class="cat-val-me">${myWins}</td>
      <td class="adv-cell">${overallLeftAdv}</td>
      <td class="adv-cell">${overallRightAdv}</td>
      <td class="cat-val-opp">${oppWins}</td>
    </tr>
  `;

  document.getElementById("catRecordSub").textContent = `${myWins}-${oppWins}-${ties}`;
  document.getElementById("catTableBody").innerHTML = rowsHtml + overallRowHtml;
  card.style.display = "block";
}

function loadTeamsFromStorage() {
  const params = new URLSearchParams(window.location.search);
  let saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  let openedFromShareLink = false;

  if (params.get("league") && params.get("team")) {
    const sport = params.get("sport") || "ffl";
    const leagueId = params.get("league");
    const teamId = Number(params.get("team"));
    const name = params.get("name") || `Team #${teamId}`;
    const sharedId = `${sport}_${leagueId}_${teamId}`;
    if (!saved.some(t => t.id === sharedId)) {
      saved.push({
        id: sharedId,
        name,
        customName: false,
        sport,
        leagueId,
        teamId,
        csvFile: `logs/${sharedId}.csv`
      });
      localStorage.setItem("mp_user_teams", JSON.stringify(saved));
    }
    localStorage.setItem("mp_active_team", sharedId);
    openedFromShareLink = true;
  }

  teams = saved;
  const lastId = localStorage.getItem("mp_active_team");
  activeTeam = teams.find(t => t.id === lastId) || teams[0] || null;

  if (openedFromShareLink && activeTeam) {
    openTeam(activeTeam.id);
  } else {
    goHome();
  }
}

function persistUpdatedTeam(updated) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const idx = saved.findIndex(t => t.id === updated.id);
  if (idx !== -1) {
    saved[idx] = updated;
    localStorage.setItem("mp_user_teams", JSON.stringify(saved));
  }
}

function renderTeamDropdown() {
  const sel = document.getElementById("teamSelect");
  if (!activeTeam) {
    goHome();
    return;
  }

  document.getElementById("myLabel").textContent = activeTeam.name;
  const selectedWeek = Number(document.getElementById("weekSelect").value);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(activeTeam.scoringType);
  const currentOpp = (selectedWeek && activeTeam.oppByWeek?.[selectedWeek])
    || activeTeam.oppName
    || (isSeasonStandings ? "1st Place" : "Opponent");
  document.getElementById("oppLabel").textContent = currentOpp === "ON BYE" ? "Opponent" : currentOpp;
  document.getElementById("sportLabel").textContent = (SPORT_LABELS[activeTeam.sport] || "🏆 Fantasy") + getFormatTag(activeTeam.scoringType);

  sel.innerHTML = teams.map(t =>
    `<option value="${t.id}" ${t.id === activeTeam.id ? "selected" : ""}>${t.name} • ${t.sport.toUpperCase()}</option>`
  ).join("");
  sel.onchange = () => {
    activeTeam = teams.find(t => t.id === sel.value) || teams[0];
    localStorage.setItem("mp_active_team", activeTeam.id);
    renderTeamDropdown();
    loadActiveTeamData();
  };
}

function populateWeekDropdownAndRender(preferredWeek = null) {
  const wSel = document.getElementById("weekSelect");
  const weekSet = new Set(allRows.map(r => r.week));
  if (activeTeam?.isBye && activeTeam?.currentWeek != null) {
    weekSet.add(Number(activeTeam.currentWeek));
  }
  const weeks = [...weekSet].sort((a, b) => b - a);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(activeTeam?.scoringType);

  if (weeks.length > 0) {
    wSel.style.display = "inline-block";
    const periodPrefix = isSeasonStandings ? "Day " : "Wk ";
    wSel.innerHTML = weeks.map(w => {
      const isByeWk = !isSeasonStandings && activeTeam?.oppByWeek?.[w] === "ON BYE";
      return `<option value="${w}">${periodPrefix}${w}${isByeWk ? " (Bye)" : ""}</option>`;
    }).join("");
    const targetWeek = (preferredWeek && weeks.includes(preferredWeek)) ? preferredWeek : weeks[0];
    wSel.value = targetWeek;
    wSel.onchange = () => renderWeek(Number(wSel.value));
    renderWeek(targetWeek);
  } else {
    clearDisplay(`No live data found for League #${activeTeam.leagueId} (Team #${activeTeam.teamId}). Make sure the ESPN league is set to Public.`);
  }
}

async function fetchCsvRowsForTeam(team) {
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

async function loadActiveTeamData(silent = false) {
  if (!activeTeam) return;
  if (!silent) {
    allRows = [];
    clearDisplay(`Fetching ${activeTeam.name}...`);
  }

  const prevSelectedWeek = Number(document.getElementById("weekSelect").value) || null;

  let metaPromise = Promise.resolve(null);
  if (activeTeam.leagueId) {
    metaPromise = lookupRealEspnNames(activeTeam.sport, activeTeam.leagueId, activeTeam.teamId).then(names => {
      if (!names) return;
      let changed = false;
      if (names.myName && !activeTeam.customName && activeTeam.name !== names.myName) {
        activeTeam.name = names.myName;
        changed = true;
      }
      if (names.oppName !== undefined && activeTeam.oppName !== names.oppName) {
        activeTeam.oppName = names.oppName;
        changed = true;
      }
      if (names.oppByWeek && JSON.stringify(activeTeam.oppByWeek || {}) !== JSON.stringify(names.oppByWeek)) {
        activeTeam.oppByWeek = names.oppByWeek;
        changed = true;
      }
      if (names.currentWeek != null && activeTeam.currentWeek !== names.currentWeek) {
        activeTeam.currentWeek = names.currentWeek;
        changed = true;
      }
      if (activeTeam.isBye !== names.isBye) {
        activeTeam.isBye = names.isBye;
        changed = true;
      }
      if (names.scoringType && activeTeam.scoringType !== names.scoringType) {
        activeTeam.scoringType = names.scoringType;
        changed = true;
      }
      if (changed) {
        persistUpdatedTeam(activeTeam);
        renderTeamDropdown();
      }
    });
  }

  const loadedRows = await fetchCsvRowsForTeam(activeTeam);
  await metaPromise;

  if (activeTeam.leagueId && !activeTeam.isBye) {
    const liveSnap = await fetchLiveEspnSnapshot(activeTeam);
    if (liveSnap.length > 0) {
      const snap = liveSnap[0];
      const wkRows = loadedRows.filter(r => r.week === snap.week);
      const last = wkRows[wkRows.length - 1];
      if (!last || last.my_live !== snap.my_live || last.opp_live !== snap.opp_live || last.win_pct !== snap.win_pct) {
        loadedRows.push(snap);
      }
    }
  }

  allRows = loadedRows;
  populateWeekDropdownAndRender(prevSelectedWeek);
}

async function fetchLiveEspnSnapshot(team) {
  const snap = [];
  try {
    const season = getCurrentSeason(team.sport);
    const url = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/${team.sport}/seasons/${season}/segments/0/leagues/${team.leagueId}?view=mMatchupScore&view=mScoreboard&view=mSettings&view=mStandings&view=mRoster`;
    const res = await fetch(url);
    if (!res.ok) return snap;
    const data = await res.json();
    leagueScheduleCache = { sport: team.sport, leagueId: String(team.leagueId), data };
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
      snap.push({ timestamp: "Live Now", week: data.scoringPeriodId || wk, my_live: myPts, opp_live: leaderPts, my_proj: maxPossible, opp_proj: leaderPts, win_pct: pct });
      return snap;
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

function renderWeek(weekNum) {
  const rows = allRows.filter(r => r.week === weekNum);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(activeTeam?.scoringType);
  const isByeWeek = !isSeasonStandings
    && (activeTeam?.oppByWeek?.[weekNum] === "ON BYE" || (activeTeam?.isBye && Number(activeTeam?.currentWeek) === weekNum));

  if (isByeWeek) {
    renderByeWeek(weekNum);
    return;
  }
  if (!rows.length) return;

  setChartVisibility(true);
  const latest = rows[rows.length - 1];
  const prev = rows.length > 1 ? rows[rows.length - 2] : latest;
  const diff = latest.win_pct - prev.win_pct;

  if (activeTeam && typeof latest.win_pct === "number") {
    activeTeam.lastWinPct = latest.win_pct;
    persistUpdatedTeam(activeTeam);
  }

  const isCat = activeTeam?.scoringType?.includes("CATEGORY");
  const isRoto = activeTeam?.scoringType === "ROTO";

  const weekOpp = activeTeam?.oppByWeek?.[weekNum]
    || activeTeam?.oppName
    || (isSeasonStandings ? "1st Place" : "Opponent");
  document.getElementById("oppLabel").textContent = weekOpp;

  const heroEl = document.getElementById("heroProb");
  heroEl.textContent = latest.win_pct.toFixed(1) + "%";
  heroEl.style.color = latest.win_pct >= 50 ? "var(--green-text)" : "var(--red-text)";

  const badge = document.getElementById("deltaBadge");
  if (diff > 0.05) { badge.className = "delta-badge delta-up"; badge.textContent = `▲ +${diff.toFixed(1)}%`; }
  else if (diff < -0.05) { badge.className = "delta-badge delta-down"; badge.textContent = `▼ ${diff.toFixed(1)}%`; }
  else { badge.className = "delta-badge delta-flat"; badge.textContent = "— 0.0%"; }

  let myScoreText = "", oppScoreText = "", mySubText = "", oppSubText = "";
  if (isCat) {
    const ties = Math.max(0, Math.round((latest.my_proj - latest.my_live) * 2));
    myScoreText = `${Math.round(latest.my_live)} Cats`;
    oppScoreText = `${Math.round(latest.opp_live)} Cats`;
    mySubText = `Tied: ${ties}`;
    oppSubText = `Tied: ${ties}`;
    document.getElementById("marginLabel").textContent = "Cat Lead";
    const catDiff = Math.round(latest.my_live - latest.opp_live);
    const marginEl = document.getElementById("projMargin");
    marginEl.textContent = (catDiff >= 0 ? "+" : "") + catDiff;
    marginEl.style.color = catDiff >= 0 ? "var(--green-text)" : "var(--red-text)";
  } else if (isSeasonStandings) {
    myScoreText = `${latest.my_live.toFixed(1)} pts`;
    oppScoreText = `${latest.opp_live.toFixed(1)} pts`;
    mySubText = isRoto ? `Max: ${latest.my_proj.toFixed(0)}` : `Season Total`;
    oppSubText = `Leader Pace`;
    document.getElementById("marginLabel").textContent = isRoto ? "Roto Gap" : "Pts Gap";
    const rotoDiff = latest.my_live - latest.opp_live;
    const marginEl = document.getElementById("projMargin");
    marginEl.textContent = (rotoDiff >= 0 ? "+" : "") + rotoDiff.toFixed(1);
    marginEl.style.color = rotoDiff >= 0 ? "var(--green-text)" : "var(--red-text)";
  } else {
    myScoreText = latest.my_live.toFixed(2);
    oppScoreText = latest.opp_live.toFixed(2);
    mySubText = `Proj: ${latest.my_proj.toFixed(1)}`;
    oppSubText = `Proj: ${latest.opp_proj.toFixed(1)}`;
    document.getElementById("marginLabel").textContent = "Proj Margin";
    const margin = latest.my_proj - latest.opp_proj;
    const marginEl = document.getElementById("projMargin");
    marginEl.textContent = (margin >= 0 ? "+" : "") + margin.toFixed(1);
    marginEl.style.color = margin >= 0 ? "var(--green-text)" : "var(--red-text)";
  }

  document.getElementById("myScore").textContent = myScoreText;
  document.getElementById("oppScore").textContent = oppScoreText;
  document.getElementById("myProj").textContent = mySubText;
  document.getElementById("oppProj").textContent = oppSubText;
  document.getElementById("probBar").style.width = `${Math.min(100, Math.max(0, latest.win_pct))}%`;

  const probs = rows.map(r => r.win_pct);
  const peakPct = Math.max(...probs);
  const lowPct = Math.min(...probs);
  document.getElementById("peakLabel").textContent = "Peak Win%";
  document.getElementById("lowLabel").textContent = "Low Win%";
  document.getElementById("peakProb").textContent = peakPct.toFixed(1) + "%";
  document.getElementById("lowProb").textContent = lowPct.toFixed(1) + "%";

  const updatedText = `Updated ${formatLocalTimestamp(latest.timestamp)}`;
  document.getElementById("stepCount").textContent = `t = 1 to ${rows.length}`;
  document.getElementById("lastUpdated").textContent = updatedText;

  currentSnapshotMeta = {
    sportLabel: SPORT_LABELS[activeTeam.sport] || "Fantasy",
    weekNum,
    myName: activeTeam.name,
    oppName: weekOpp,
    myScoreText,
    oppScoreText,
    mySubText,
    oppSubText,
    winPct: latest.win_pct,
    diff,
    peakPct,
    lowPct,
    probs,
    updatedText
  };

  updateRosterCounts(weekNum);
  renderBiggestSwing(weekNum, rows, isCat, isSeasonStandings);
  renderCategoryBreakdown(weekNum, weekOpp);

  const cs = getComputedStyle(document.documentElement);
  const gridColor = cs.getPropertyValue("--chart-grid").trim();
  const tickColor = cs.getPropertyValue("--chart-tick").trim();
  const ttBg = cs.getPropertyValue("--tooltip-bg").trim();
  const ttTitle = cs.getPropertyValue("--tooltip-title").trim();
  const ttBody = cs.getPropertyValue("--tooltip-body").trim();
  const pointFill = currentTheme === "light" ? "#0f172a" : "#f8fafc";

  if (chartInstance) chartInstance.destroy();
  const ctx = document.getElementById("winChart").getContext("2d");
  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: rows.map((_, i) => i + 1),
      datasets: [{
        data: probs, borderWidth: 3, tension: 0.3,
        pointRadius: rows.length > 35 ? 1.5 : 3.5, pointHoverRadius: 6, pointBackgroundColor: pointFill,
        segment: {
          borderColor: c => (c.p0.parsed.y >= 50 && c.p1.parsed.y >= 50) ? "#10b981" :
                            (c.p0.parsed.y < 50 && c.p1.parsed.y < 50) ? "#f43f5e" : "#38bdf8"
        },
        fill: { target: { value: 50 }, above: "rgba(16, 185, 129, 0.16)", below: "rgba(244, 63, 94, 0.16)" }
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: ttBg, titleColor: ttTitle, bodyColor: ttBody,
          borderColor: "rgba(148,163,184,0.2)", borderWidth: 1, padding: 10, displayColors: false,
          callbacks: {
            title: items => `t = ${items[0].label} • ${formatLocalTimestamp(rows[items[0].dataIndex].timestamp)}`,
            label: item => {
              const r = rows[item.dataIndex];
              const scoreLine = isCat
                ? `Cats: ${Math.round(r.my_live)} – ${Math.round(r.opp_live)}`
                : isSeasonStandings
                ? `Pts: ${r.my_live.toFixed(1)} (Leader: ${r.opp_live.toFixed(1)})`
                : `Score: ${r.my_live.toFixed(1)} – ${r.opp_live.toFixed(1)}`;
              return [`Win Prob: ${r.win_pct.toFixed(1)}%`, scoreLine];
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: tickColor, maxTicksLimit: 8, font: { size: 11 } }, grid: { display: false } },
        y: { min: 0, max: 100, ticks: { color: tickColor, stepSize: 25, font: { size: 11 }, callback: v => v + "%" }, grid: { color: gridColor } }
      }
    },
    plugins: [fiftyLinePlugin]
  });
}

/* Manual Refresh Button */
function refreshNow() {
  if (currentView === "home") {
    const btn = document.getElementById("homeRefreshBtn");
    if (btn) btn.classList.add("spinning");
    refreshHomeSummary().finally(() => {
      if (btn) setTimeout(() => btn.classList.remove("spinning"), 450);
    });
    return;
  }
  if (!activeTeam) return;
  const btn = document.getElementById("refreshNowBtn");
  btn.classList.add("spinning");
  loadActiveTeamData(true).finally(() => {
    setTimeout(() => btn.classList.remove("spinning"), 450);
  });
}

/* Mobile Pull-to-Refresh Feel */
(function setupPullToRefresh() {
  let startY = 0;
  let pulling = false;
  const ptr = document.getElementById("ptrIndicator");
  const container = document.getElementById("mainContainer");

  window.addEventListener("touchstart", e => {
    const anyModalOpen = document.querySelector(".modal-backdrop.open");
    if (window.scrollY === 0 && !anyModalOpen) {
      startY = e.touches[0].clientY;
      pulling = true;
    }
  }, { passive: true });

  window.addEventListener("touchmove", e => {
    if (!pulling) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 20 && window.scrollY === 0) {
      const pull = Math.min(dy * 0.45, 55);
      container.style.transform = `translateY(${pull}px)`;
      ptr.classList.add("visible");
      ptr.textContent = dy > 95 ? "↑ Release to refresh now" : "↓ Pull to refresh live scores";
    }
  }, { passive: true });

  window.addEventListener("touchend", e => {
    if (!pulling) return;
    const dy = (e.changedTouches[0]?.clientY || startY) - startY;
    pulling = false;
    container.style.transform = "";
    if (dy > 95 && window.scrollY === 0) {
      ptr.textContent = "⟳ Refreshing...";
      const task = currentView === "home" ? refreshHomeSummary() : loadActiveTeamData(true);
      task.finally(() => {
        setTimeout(() => ptr.classList.remove("visible"), 500);
      });
    } else {
      ptr.classList.remove("visible");
    }
  }, { passive: true });
})();

/* Add / Edit Modal Controls */
function resetModalForm() {
  editingTeamId = null;
  document.getElementById("modalTitle").textContent = "+ Add Fantasy Team";
  document.getElementById("modalSub").textContent = "Paste your ESPN team link below to auto-fill everything, or enter your League & Team IDs manually.";
  document.getElementById("modalSaveBtn").textContent = "Save & Switch";
  document.getElementById("pasteBox").style.display = "block";
  document.getElementById("inPasteUrl").value = "";
  document.getElementById("pasteStatus").textContent = "";
  document.getElementById("inSport").value = "ffl";
  document.getElementById("inLeague").value = "";
  document.getElementById("inTeam").value = "";
  document.getElementById("inName").value = "";
}

function openModal() {
  resetModalForm();
  document.getElementById("teamModal").classList.add("open");
  renderSavedList();
}

function closeModal() {
  resetModalForm();
  document.getElementById("teamModal").classList.remove("open");
}

function startEditTeam(id) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const t = saved.find(item => item.id === id);
  if (!t) return;

  editingTeamId = id;
  document.getElementById("modalTitle").textContent = "✏️ Edit Fantasy Team";
  document.getElementById("modalSub").textContent = "Update your sport, League/Team IDs, or leave Team Name blank to auto-sync from ESPN.";
  document.getElementById("modalSaveBtn").textContent = "Update Team";
  document.getElementById("pasteBox").style.display = "none";
  document.getElementById("inSport").value = t.sport || "ffl";
  document.getElementById("inLeague").value = t.leagueId || "";
  document.getElementById("inTeam").value = t.teamId || "";
  document.getElementById("inName").value = t.customName ? (t.name || "") : "";
}

function copyTeamShareLink(id, btnEl) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const t = saved.find(item => item.id === id);
  if (!t) return;
  const url = `${window.location.origin}${window.location.pathname}?sport=${encodeURIComponent(t.sport)}&league=${encodeURIComponent(t.leagueId)}&team=${encodeURIComponent(t.teamId)}&name=${encodeURIComponent(t.name)}`;
  navigator.clipboard?.writeText(url).then(() => {
    const prev = btnEl.textContent;
    btnEl.textContent = "Copied!";
    setTimeout(() => { btnEl.textContent = prev; }, 1500);
  });
}

function renderSavedList() {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const list = document.getElementById("savedTeamsList");
  if (!saved.length) { list.innerHTML = ""; return; }
  list.innerHTML = saved.map(t => `
    <div class="saved-item">
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.name} (${t.sport.toUpperCase()} ${t.leagueId ? "• #" + t.leagueId : ""})</span>
      <div class="saved-item-actions">
        <button class="edit-link" onclick="startEditTeam('${t.id}')">Edit</button>
        <button class="share-link" onclick="copyTeamShareLink('${t.id}', this)">Share</button>
        <button class="del-link" onclick="deleteTeam('${t.id}')">Remove</button>
      </div>
    </div>
  `).join("");
}

async function saveNewTeam() {
  const rawInputName = document.getElementById("inName").value.trim();
  const hasCustomName = Boolean(rawInputName);
  let name = rawInputName;
  const sport = document.getElementById("inSport").value;
  const leagueId = document.getElementById("inLeague").value.trim();
  const teamId = Number(document.getElementById("inTeam").value);
  if (!leagueId || !teamId) return alert("Please enter both League ID and Team ID (or paste your ESPN URL above).");

  let oppName = null;
  let oppByWeek = {};
  let currentWeek = null;
  let isBye = false;
  let scoringType = null;
  const names = await lookupRealEspnNames(sport, leagueId, teamId);
  if (names) {
    if (!name && names.myName) name = names.myName;
    if (names.oppName) oppName = names.oppName;
    if (names.oppByWeek) oppByWeek = names.oppByWeek;
    if (names.currentWeek != null) currentWeek = names.currentWeek;
    isBye = Boolean(names.isBye);
    if (names.scoringType) scoringType = names.scoringType;
  }
  if (!name) name = `Team #${teamId}`;

  const season = getCurrentSeason(sport);
  const newId = `${sport}_${leagueId}_${teamId}`;
  const updatedTeam = {
    id: newId,
    name,
    customName: hasCustomName,
    oppName,
    oppByWeek,
    currentWeek,
    isBye,
    scoringType,
    sport,
    leagueId,
    teamId,
    csvFile: `logs/${season}_${sport}_${leagueId}_${teamId}.csv`
  };

  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const existingIdx = saved.findIndex(t => t.id === newId || t.id === editingTeamId);
  const filtered = saved.filter(t => t.id !== newId && t.id !== editingTeamId);
  if (existingIdx !== -1 && existingIdx <= filtered.length) {
    filtered.splice(existingIdx, 0, updatedTeam);
  } else {
    filtered.push(updatedTeam);
  }
  localStorage.setItem("mp_user_teams", JSON.stringify(filtered));
  localStorage.setItem("mp_active_team", updatedTeam.id);

  fetch(REGISTER_WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sport, leagueId, teamId, name })
  }).catch(() => {});

  closeModal();
  teams = filtered;
  openTeam(updatedTeam.id);
}

function deleteTeam(id) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]").filter(t => t.id !== id);
  localStorage.setItem("mp_user_teams", JSON.stringify(saved));
  teams = saved;
  if (localStorage.getItem("mp_active_team") === id) {
    localStorage.removeItem("mp_active_team");
  }
  if (editingTeamId === id) {
    resetModalForm();
  }
  renderSavedList();
  if (currentView === "home") {
    renderHomeScreen();
  } else if (!teams.length) {
    goHome();
  } else if (activeTeam?.id === id) {
    openTeam(teams[0].id);
  }
}

applyTheme(currentTheme);
loadTeamsFromStorage();
