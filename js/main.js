import {
  REGISTER_WORKER_URL,
  SPORT_LABELS,
  state,
  getCurrentSeason,
  persistUpdatedTeam
} from "./state.js";
import {
  parseEspnUrl,
  lookupRealEspnNames,
  fetchCsvRowsForTeam,
  fetchLiveEspnSnapshot
} from "./espnApi.js";
import {
  shareMatchupCard,
  closeShareModal
} from "./shareCard.js";
import {
  applyTheme,
  toggleTheme,
  openInfoModal,
  closeInfoModal,
  switchInfoTab,
  moveTeamByStep,
  renderHomeScreen,
  getFormatTag,
  clearDisplay,
  renderWeek,
  resetModalForm,
  openModal,
  closeModal,
  startEditTeam,
  copyTeamShareLink,
  renderSavedList
} from "./ui.js";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
      .then(reg => reg.update())
      .catch(() => {});
  });
}

const LIVE_POLL_INTERVAL_MS = 60000;
let livePollTimer = null;

function stopLivePolling() {
  if (livePollTimer) {
    clearInterval(livePollTimer);
    livePollTimer = null;
  }
}

function startLivePolling() {
  stopLivePolling();
  if (state.currentView !== "team" || !state.activeTeam || document.hidden) return;

  livePollTimer = setInterval(() => {
    if (state.currentView === "team" && state.activeTeam && !document.hidden) {
      loadActiveTeamData(true);
    }
  }, LIVE_POLL_INTERVAL_MS);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopLivePolling();
  } else if (state.currentView === "team" && state.activeTeam) {
    loadActiveTeamData(true);
    startLivePolling();
  }
});

function goHome() {
  stopLivePolling();
  state.currentView = "home";
  document.getElementById("homeView").style.display = "block";
  document.getElementById("teamView").style.display = "none";
  renderHomeScreen();
  refreshHomeSummary();
}

function openTeam(teamId) {
  const found = state.teams.find(t => t.id === teamId) || state.teams[0];
  if (!found) {
    openModal();
    return;
  }
  state.activeTeam = found;
  localStorage.setItem("mp_active_team", state.activeTeam.id);
  state.currentView = "team";
  document.getElementById("homeView").style.display = "none";
  document.getElementById("teamView").style.display = "block";
  renderTeamDropdown();
  loadActiveTeamData();
  startLivePolling();
}

async function refreshHomeSummary() {
  if (!state.teams.length) return;
  document.getElementById("homeLastUpdated").textContent = "Syncing live win percentages...";
  let anySuccess = false;

  await Promise.all(state.teams.map(async t => {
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

  if (state.currentView === "home") {
    renderHomeScreen();
    const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    document.getElementById("homeLastUpdated").textContent = `Updated Today ${nowTime}`;
  }
}

function renderTeamDropdown() {
  const sel = document.getElementById("teamSelect");
  if (!state.activeTeam) {
    goHome();
    return;
  }

  document.getElementById("myLabel").textContent = state.activeTeam.name;
  const selectedWeek = Number(document.getElementById("weekSelect").value);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam.scoringType);
  const currentOpp = (selectedWeek && state.activeTeam.oppByWeek?.[selectedWeek])
    || state.activeTeam.oppName
    || (isSeasonStandings ? "1st Place" : "Opponent");
  document.getElementById("oppLabel").textContent = currentOpp === "ON BYE" ? "Opponent" : currentOpp;
  document.getElementById("sportLabel").textContent = (SPORT_LABELS[state.activeTeam.sport] || "🏆 Fantasy") + getFormatTag(state.activeTeam.scoringType);

  sel.innerHTML = state.teams.map(t =>
    `<option value="${t.id}" ${t.id === state.activeTeam.id ? "selected" : ""}>${t.name} • ${t.sport.toUpperCase()}</option>`
  ).join("");
  sel.onchange = () => {
    state.activeTeam = state.teams.find(t => t.id === sel.value) || state.teams[0];
    localStorage.setItem("mp_active_team", state.activeTeam.id);
    renderTeamDropdown();
    loadActiveTeamData();
    startLivePolling();
  };
}

function populateWeekDropdownAndRender(preferredWeek = null) {
  const wSel = document.getElementById("weekSelect");
  const weekSet = new Set(state.allRows.map(r => r.week));
  if (state.activeTeam?.isBye && state.activeTeam?.currentWeek != null) {
    weekSet.add(Number(state.activeTeam.currentWeek));
  }
  const weeks = [...weekSet].sort((a, b) => b - a);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam?.scoringType);

  if (weeks.length > 0) {
    wSel.style.display = "inline-block";
    const periodPrefix = isSeasonStandings ? "Day " : "Wk ";
    wSel.innerHTML = weeks.map(w => {
      const isByeWk = !isSeasonStandings && state.activeTeam?.oppByWeek?.[w] === "ON BYE";
      return `<option value="${w}">${periodPrefix}${w}${isByeWk ? " (Bye)" : ""}</option>`;
    }).join("");
    const targetWeek = (preferredWeek && weeks.includes(preferredWeek)) ? preferredWeek : weeks[0];
    wSel.value = targetWeek;
    wSel.onchange = () => renderWeek(Number(wSel.value));
    renderWeek(targetWeek);
  } else {
    clearDisplay(`No live data found for League #${state.activeTeam.leagueId} (Team #${state.activeTeam.teamId}). Make sure the ESPN league is set to Public.`);
  }
}

async function loadActiveTeamData(silent = false) {
  if (!state.activeTeam) return;
  if (!silent) {
    state.allRows = [];
    clearDisplay(`Fetching ${state.activeTeam.name}...`);
  }

  const prevSelectedWeek = Number(document.getElementById("weekSelect").value) || null;

  let metaPromise = Promise.resolve(null);
  if (state.activeTeam.leagueId) {
    metaPromise = lookupRealEspnNames(state.activeTeam.sport, state.activeTeam.leagueId, state.activeTeam.teamId).then(names => {
      if (!names) return;
      let changed = false;
      if (names.myName && !state.activeTeam.customName && state.activeTeam.name !== names.myName) {
        state.activeTeam.name = names.myName;
        changed = true;
      }
      if (names.oppName !== undefined && state.activeTeam.oppName !== names.oppName) {
        state.activeTeam.oppName = names.oppName;
        changed = true;
      }
      if (names.oppByWeek && JSON.stringify(state.activeTeam.oppByWeek || {}) !== JSON.stringify(names.oppByWeek)) {
        state.activeTeam.oppByWeek = names.oppByWeek;
        changed = true;
      }
      if (names.currentWeek != null && state.activeTeam.currentWeek !== names.currentWeek) {
        state.activeTeam.currentWeek = names.currentWeek;
        changed = true;
      }
      if (state.activeTeam.isBye !== names.isBye) {
        state.activeTeam.isBye = names.isBye;
        changed = true;
      }
      if (names.scoringType && state.activeTeam.scoringType !== names.scoringType) {
        state.activeTeam.scoringType = names.scoringType;
        changed = true;
      }
      if (changed) {
        persistUpdatedTeam(state.activeTeam);
        renderTeamDropdown();
      }
    });
  }

  const loadedRows = await fetchCsvRowsForTeam(state.activeTeam);
  await metaPromise;

  if (state.activeTeam.leagueId && !state.activeTeam.isBye) {
    const liveSnap = await fetchLiveEspnSnapshot(state.activeTeam);
    if (liveSnap.length > 0) {
      const snap = liveSnap[0];
      const wkRows = loadedRows.filter(r => r.week === snap.week);
      const last = wkRows[wkRows.length - 1];
      if (!last || last.my_live !== snap.my_live || last.opp_live !== snap.opp_live || last.win_pct !== snap.win_pct) {
        loadedRows.push(snap);
      }
    }
  }

  state.allRows = loadedRows;
  populateWeekDropdownAndRender(prevSelectedWeek);
}

function refreshNow() {
  if (state.currentView === "home") {
    const btn = document.getElementById("homeRefreshBtn");
    if (btn) btn.classList.add("spinning");
    refreshHomeSummary().finally(() => {
      if (btn) setTimeout(() => btn.classList.remove("spinning"), 450);
    });
    return;
  }
  if (!state.activeTeam) return;
  const btn = document.getElementById("refreshNowBtn");
  btn.classList.add("spinning");
  loadActiveTeamData(true).finally(() => {
    setTimeout(() => btn.classList.remove("spinning"), 450);
  });
  startLivePolling();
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
  const existingIdx = saved.findIndex(t => t.id === newId || t.id === state.editingTeamId);
  const filtered = saved.filter(t => t.id !== newId && t.id !== state.editingTeamId);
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
  state.teams = filtered;
  openTeam(updatedTeam.id);
}

function deleteTeam(id) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]").filter(t => t.id !== id);
  localStorage.setItem("mp_user_teams", JSON.stringify(saved));
  state.teams = saved;
  if (localStorage.getItem("mp_active_team") === id) {
    localStorage.removeItem("mp_active_team");
  }
  if (state.editingTeamId === id) {
    resetModalForm();
  }
  renderSavedList();
  if (state.currentView === "home") {
    renderHomeScreen();
  } else if (!state.teams.length) {
    goHome();
  } else if (state.activeTeam?.id === id) {
    openTeam(state.teams[0].id);
  }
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

  state.teams = saved;
  const lastId = localStorage.getItem("mp_active_team");
  state.activeTeam = state.teams.find(t => t.id === lastId) || state.teams[0] || null;

  if (openedFromShareLink && state.activeTeam) {
    openTeam(state.activeTeam.id);
  } else {
    goHome();
  }
}

/* Mobile Pull-to-Refresh */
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
      const task = state.currentView === "home" ? refreshHomeSummary() : loadActiveTeamData(true);
      task.finally(() => {
        setTimeout(() => ptr.classList.remove("visible"), 500);
      });
    } else {
      ptr.classList.remove("visible");
    }
  }, { passive: true });
})();

/* Expose functions to inline HTML onclick/oninput handlers */
Object.assign(window, {
  goHome,
  openTeam,
  refreshNow,
  toggleTheme,
  openModal,
  closeModal,
  saveNewTeam,
  startEditTeam,
  copyTeamShareLink,
  deleteTeam,
  parseEspnUrl,
  shareMatchupCard,
  closeShareModal,
  openInfoModal,
  closeInfoModal,
  switchInfoTab,
  moveTeamByStep
});

applyTheme(state.currentTheme);
loadTeamsFromStorage();
