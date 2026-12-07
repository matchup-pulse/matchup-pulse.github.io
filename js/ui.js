import {
  SPORT_LABELS,
  SPORT_ICONS,
  ESPN_STAT_LABELS,
  state,
  parseUtcTimestamp,
  formatLocalTimestamp,
  persistUpdatedTeam
} from "./state.js";
import { updateRosterCounts, renderBiggestSwing } from "./analytics.js";

function formatAxisTimestamp(rawTs, sameDayOnly = false) {
  if (!rawTs) return "";
  if (rawTs === "Live Now") return "Now";
  const d = parseUtcTimestamp(rawTs);
  if (!d) return rawTs;

  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDayOnly) return timePart;
  const dayPart = d.toLocaleDateString([], { weekday: "short" });
  return `${dayPart} ${timePart}`;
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
    ctx.strokeStyle = state.currentTheme === "light" ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.35)';
    ctx.moveTo(left, yPos);
    ctx.lineTo(right, yPos);
    ctx.stroke();
    ctx.restore();
  }
};

export function applyTheme(theme) {
  state.currentTheme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  const icon = theme === "light" ? "🌙" : "☀️";
  const btn = document.getElementById("themeToggleBtn");
  const homeBtn = document.getElementById("homeThemeBtn");
  if (btn) btn.textContent = icon;
  if (homeBtn) homeBtn.textContent = icon;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", theme === "light" ? "#f1f5f9" : "#090d16");
  const wSel = document.getElementById("weekSelect");
  if (state.currentView === "team" && wSel && wSel.value && (state.allRows.length > 0 || state.activeTeam?.isBye)) {
    renderWeek(Number(wSel.value));
  }
}

export function toggleTheme() {
  const next = state.currentTheme === "dark" ? "light" : "dark";
  localStorage.setItem("mp_theme", next);
  applyTheme(next);
}

/* About Us & Privacy Policy Modal Controls */
export function openInfoModal(tab = "about") {
  switchInfoTab(tab);
  document.getElementById("infoModal").classList.add("open");
}

export function closeInfoModal() {
  document.getElementById("infoModal").classList.remove("open");
}

export function switchInfoTab(tab) {
  const isAbout = tab === "about";
  document.getElementById("tabAboutBtn").classList.toggle("active", isAbout);
  document.getElementById("tabPrivacyBtn").classList.toggle("active", !isAbout);
  document.getElementById("aboutContent").style.display = isAbout ? "block" : "none";
  document.getElementById("privacyContent").style.display = isAbout ? "none" : "block";
}

/* Home Screen Team Reordering */
export function reorderTeams(fromIdx, toIdx) {
  if (
    fromIdx == null || toIdx == null ||
    fromIdx === toIdx ||
    fromIdx < 0 || toIdx < 0 ||
    fromIdx >= state.teams.length || toIdx >= state.teams.length
  ) return;

  const [moved] = state.teams.splice(fromIdx, 1);
  state.teams.splice(toIdx, 0, moved);
  localStorage.setItem("mp_user_teams", JSON.stringify(state.teams));
  renderHomeScreen();
}

export function moveTeamByStep(idx, delta, event) {
  if (event) event.stopPropagation();
  reorderTeams(idx, idx + delta);
}

function attachHomeDragHandlers() {
  const cards = document.querySelectorAll(".home-team-card");
  cards.forEach(card => {
    const idx = Number(card.dataset.index);

    card.addEventListener("dragstart", e => {
      state.draggedTeamIndex = idx;
      card.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(idx));
      }
    });

    card.addEventListener("dragend", () => {
      state.draggedTeamIndex = null;
      document.querySelectorAll(".home-team-card").forEach(c => {
        c.classList.remove("dragging", "drag-over");
      });
    });

    card.addEventListener("dragover", e => {
      e.preventDefault();
      if (state.draggedTeamIndex !== null && state.draggedTeamIndex !== idx) {
        card.classList.add("drag-over");
      }
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", e => {
      e.preventDefault();
      card.classList.remove("drag-over");
      if (state.draggedTeamIndex !== null && state.draggedTeamIndex !== idx) {
        reorderTeams(state.draggedTeamIndex, idx);
      }
    });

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

export function renderHomeScreen() {
  const listEl = document.getElementById("homeTeamsList");
  const headerEl = document.getElementById("homeListHeader");

  if (!state.teams.length) {
    if (headerEl) headerEl.style.display = "none";
    listEl.innerHTML = `
      <div class="home-empty-card">
        No fantasy teams added yet.<br/>Tap <strong>+ Add Team</strong> below to connect your ESPN league.
      </div>
    `;
    document.getElementById("homeLastUpdated").textContent = "Add a team to get started";
    return;
  }

  if (headerEl) headerEl.style.display = state.teams.length > 1 ? "flex" : "none";

  listEl.innerHTML = state.teams.map((t, idx) => {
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

    const showReorderControls = state.teams.length > 1;
    const reorderHtml = showReorderControls ? `
      <div class="drag-controls" title="Drag or use arrows to reorder">
        <button class="order-arrow-btn" onclick="moveTeamByStep(${idx}, -1, event)" ${idx === 0 ? "disabled" : ""} aria-label="Move up">▲</button>
        <span class="drag-handle" aria-label="Drag to reorder">⋮⋮</span>
        <button class="order-arrow-btn" onclick="moveTeamByStep(${idx}, 1, event)" ${idx === state.teams.length - 1 ? "disabled" : ""} aria-label="Move down">▼</button>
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

  if (state.teams.length > 1) {
    attachHomeDragHandlers();
  }
}

export function getFormatTag(scoringType) {
  if (!scoringType) return "";
  if (scoringType === "ROTO") return " • Roto";
  if (scoringType === "SEASON_POINTS" || scoringType === "POINTS") return " • Season Pts";
  if (scoringType.includes("CATEGORY")) return " • H2H Cats";
  return "";
}

function setChartVisibility(showCanvas) {
  document.getElementById("winChart").style.display = showCanvas ? "block" : "none";
  document.getElementById("byeEmptyState").style.display = showCanvas ? "none" : "flex";
  const exportBtn = document.getElementById("desktopExportBtn");
  if (exportBtn) exportBtn.style.visibility = showCanvas ? "visible" : "hidden";
}

export function clearDisplay(msg) {
  state.currentSnapshotMeta = null;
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
  document.getElementById("oppLabel").textContent = state.activeTeam?.oppName || "Opponent";
  document.getElementById("probBar").style.width = "50%";
  document.getElementById("peakProb").textContent = "--%";
  document.getElementById("lowProb").textContent = "--%";
  document.getElementById("projMargin").textContent = "--";
  document.getElementById("projMargin").style.color = "var(--text-main)";
  document.getElementById("stepCount").textContent = "No snapshots yet";
  document.getElementById("weekSelect").style.display = "none";
  document.getElementById("lastUpdated").textContent = msg || "Add a team to start tracking.";
  if (state.chartInstance) { state.chartInstance.destroy(); state.chartInstance = null; }
}

function renderByeWeek(weekNum) {
  state.currentSnapshotMeta = null;
  if (state.chartInstance) { state.chartInstance.destroy(); state.chartInstance = null; }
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
  document.getElementById("lastUpdated").textContent = `${state.activeTeam.name} is on bye for Week ${weekNum}`;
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
  const isCat = state.activeTeam?.scoringType?.includes("CATEGORY");
  if (!isCat || !state.leagueScheduleCache || state.leagueScheduleCache.leagueId !== String(state.activeTeam.leagueId)) {
    card.style.display = "none";
    return;
  }

  const data = state.leagueScheduleCache.data;
  const sport = state.activeTeam.sport;
  const teamId = Number(state.activeTeam.teamId);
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

  document.getElementById("catMyHeader").textContent = state.activeTeam.name;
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

export function renderWeek(weekNum) {
  const rows = state.allRows.filter(r => r.week === weekNum);
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam?.scoringType);
  const isByeWeek = !isSeasonStandings
    && (state.activeTeam?.oppByWeek?.[weekNum] === "ON BYE" || (state.activeTeam?.isBye && Number(state.activeTeam?.currentWeek) === weekNum));

  if (isByeWeek) {
    renderByeWeek(weekNum);
    return;
  }
  if (!rows.length) return;

  setChartVisibility(true);
  const latest = rows[rows.length - 1];
  const prev = rows.length > 1 ? rows[rows.length - 2] : latest;
  const diff = latest.win_pct - prev.win_pct;

  if (state.activeTeam && typeof latest.win_pct === "number") {
    state.activeTeam.lastWinPct = latest.win_pct;
    persistUpdatedTeam(state.activeTeam);
  }

  const isCat = state.activeTeam?.scoringType?.includes("CATEGORY");
  const isRoto = state.activeTeam?.scoringType === "ROTO";

  const weekOpp = state.activeTeam?.oppByWeek?.[weekNum]
    || state.activeTeam?.oppName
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
    document.getElementById("marginLabel").textContent = "Points Diff";
    const margin = latest.my_proj - latest.opp_proj;
    const marginEl = document.getElementById("projMargin");
    marginEl.textContent = `${margin >= 0 ? "+" : ""}${margin.toFixed(1)} pts`;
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
  const firstTimeLabel = formatAxisTimestamp(rows[0].timestamp);
  const lastTimeLabel = formatAxisTimestamp(latest.timestamp);
  document.getElementById("stepCount").textContent = rows.length > 1
    ? `${firstTimeLabel} – ${lastTimeLabel}`
    : lastTimeLabel;
  document.getElementById("lastUpdated").textContent = updatedText;

  // Compress long flat stretches (keep start & end of runs where win_pct & scores barely move)
  const displayPoints = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const origStep = i + 1;
    if (i === 0 || i === rows.length - 1) {
      displayPoints.push({ row: r, origStep, compressedFrom: null });
      continue;
    }
    const prevR = rows[i - 1];
    const nextR = rows[i + 1];
    const flatBefore = Math.abs(r.win_pct - prevR.win_pct) < 0.2 && r.my_live === prevR.my_live && r.opp_live === prevR.opp_live;
    const flatAfter = Math.abs(nextR.win_pct - r.win_pct) < 0.2 && nextR.my_live === r.my_live && nextR.opp_live === r.opp_live;

    if (flatBefore && flatAfter) continue;

    const lastKept = displayPoints[displayPoints.length - 1];
    const skippedCount = lastKept ? (origStep - lastKept.origStep - 1) : 0;
    displayPoints.push({
      row: r,
      origStep,
      compressedFrom: skippedCount > 0 ? lastKept.origStep : null
    });
  }

  state.currentSnapshotMeta = {
    sportLabel: SPORT_LABELS[state.activeTeam.sport] || "Fantasy",
    weekNum,
    myName: state.activeTeam.name,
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
    displayPoints,
    updatedText
  };

  updateRosterCounts(weekNum);
  renderBiggestSwing(weekNum, rows, isCat, isSeasonStandings);
  renderCategoryBreakdown(weekNum, weekOpp);

  const displayProbs = displayPoints.map(p => p.row.win_pct);
  const firstPeakIdx = displayProbs.indexOf(peakPct);
  const firstLowIdx = displayProbs.indexOf(lowPct);

  // Dynamic point radii: 6px global extrema (first occurrence), 4.5px local extrema, 0px regular points
  const pointRadii = displayProbs.map((val, i) => {
    if (displayProbs.length <= 2) return 4.5;
    if (i === firstPeakIdx || i === firstLowIdx) return 6;

    if (i > 0 && i < displayProbs.length - 1) {
      const prevVal = displayProbs[i - 1];
      const nextVal = displayProbs[i + 1];
      const isLocalPeak = val > prevVal && val >= nextVal && (val - Math.min(prevVal, nextVal) >= 1.5);
      const isLocalValley = val < prevVal && val <= nextVal && (Math.max(prevVal, nextVal) - val >= 1.5);
      if (isLocalPeak || isLocalValley) return 4.5;
    }
    return 0;
  });

  const cs = getComputedStyle(document.documentElement);
  const gridColor = cs.getPropertyValue("--chart-grid").trim();
  const tickColor = cs.getPropertyValue("--chart-tick").trim();
  const ttBg = cs.getPropertyValue("--tooltip-bg").trim();
  const ttTitle = cs.getPropertyValue("--tooltip-title").trim();
  const ttBody = cs.getPropertyValue("--tooltip-body").trim();
  const pointFill = state.currentTheme === "light" ? "#0f172a" : "#f8fafc";

  const firstDate = parseUtcTimestamp(displayPoints[0]?.row.timestamp);
  const lastDate = parseUtcTimestamp(displayPoints[displayPoints.length - 1]?.row.timestamp);
  const sameDayOnly = Boolean(
    firstDate && lastDate && firstDate.toDateString() === lastDate.toDateString()
  );

  if (state.chartInstance) state.chartInstance.destroy();
  const ctx = document.getElementById("winChart").getContext("2d");
  state.chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: displayPoints.map(p => formatAxisTimestamp(p.row.timestamp, sameDayOnly)),
      datasets: [{
        data: displayProbs, borderWidth: 3, tension: 0.3,
        pointRadius: pointRadii,
        pointHoverRadius: 6,
        pointHitRadius: 10,
        pointBackgroundColor: pointFill,
        segment: {
          borderColor: c => (c.p0.parsed.y >= 50 && c.p1.parsed.y >= 50) ? "#10b981" :
                            (c.p0.parsed.y < 50 && c.p1.parsed.y < 50) ? "#f43f5e" : "#38bdf8",
          borderDash: c => {
            const targetPt = displayPoints[c.p1DataIndex];
            return targetPt?.compressedFrom ? [4, 4] : undefined;
          }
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
            title: items => {
              const pt = displayPoints[items[0].dataIndex];
              if (pt.compressedFrom) {
                const startRow = rows[pt.compressedFrom - 1];
                const startTime = startRow ? formatLocalTimestamp(startRow.timestamp) : "";
                return `${startTime} → ${formatLocalTimestamp(pt.row.timestamp)}`;
              }
              return formatLocalTimestamp(pt.row.timestamp);
            },
            label: item => {
              const pt = displayPoints[item.dataIndex];
              const r = pt.row;
              const scoreLine = isCat
                ? `Cats: ${Math.round(r.my_live)} – ${Math.round(r.opp_live)}`
                : isSeasonStandings
                ? `Pts: ${r.my_live.toFixed(1)} (Leader: ${r.opp_live.toFixed(1)})`
                : `Score: ${r.my_live.toFixed(1)} – ${r.opp_live.toFixed(1)}`;
              const lines = [`Win Prob: ${r.win_pct.toFixed(1)}%`, scoreLine];
              if (pt.compressedFrom) {
                lines.push(`(Compressed ${pt.origStep - pt.compressedFrom - 1} quiet intervals)`);
              }
              return lines;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: {
            color: tickColor,
            maxTicksLimit: 6,
            maxRotation: 0,
            font: { size: 10 }
          },
          grid: { display: false }
        },
        y: { min: 0, max: 100, ticks: { color: tickColor, stepSize: 25, font: { size: 11 }, callback: v => v + "%" }, grid: { color: gridColor } }
      }
    },
    plugins: [fiftyLinePlugin]
  });
}

/* Add / Edit Modal Controls */
export function resetModalForm() {
  state.editingTeamId = null;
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

export function openModal() {
  resetModalForm();
  document.getElementById("teamModal").classList.add("open");
  renderSavedList();
}

export function closeModal() {
  resetModalForm();
  document.getElementById("teamModal").classList.remove("open");
}

export function startEditTeam(id) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const t = saved.find(item => item.id === id);
  if (!t) return;

  state.editingTeamId = id;
  document.getElementById("modalTitle").textContent = "✏️ Edit Fantasy Team";
  document.getElementById("modalSub").textContent = "Update your sport, League/Team IDs, or leave Team Name blank to auto-sync from ESPN.";
  document.getElementById("modalSaveBtn").textContent = "Update Team";
  document.getElementById("pasteBox").style.display = "none";
  document.getElementById("inSport").value = t.sport || "ffl";
  document.getElementById("inLeague").value = t.leagueId || "";
  document.getElementById("inTeam").value = t.teamId || "";
  document.getElementById("inName").value = t.customName ? (t.name || "") : "";
}

export function copyTeamShareLink(id, btnEl) {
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

export function renderSavedList() {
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
