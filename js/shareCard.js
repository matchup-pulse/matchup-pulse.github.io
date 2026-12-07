import {
  state,
  formatLocalTimestamp
} from "./state.js";

const CARD_SPORT_LABELS = {
  ffl: "Fantasy Football",
  fba: "Fantasy Basketball",
  flb: "Fantasy Baseball",
  fhl: "Fantasy Hockey"
};

const CARD_SPORT_ICONS = {
  ffl: "🏈",
  fba: "🏀",
  flb: "⚾",
  fhl: "🏒"
};

function compressTimelineRows(rows) {
  if (!rows || rows.length <= 2) {
    return (rows || []).map(row => ({ row, isBridge: false }));
  }

  const out = [{ row: rows[0], isBridge: false }];
  let i = 1;

  while (i < rows.length - 1) {
    const prevPct = out[out.length - 1].row.win_pct;
    let j = i;
    while (j < rows.length - 1 && Math.abs(rows[j].win_pct - prevPct) < 0.05) {
      j++;
    }
    const flatCount = j - i;
    if (flatCount >= 3) {
      out.push({ row: rows[j - 1], isBridge: true });
      i = j;
    } else {
      out.push({ row: rows[i], isBridge: false });
      i++;
    }
  }

  out.push({ row: rows[rows.length - 1], isBridge: false });
  return out;
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth, startSize, weight = "800") {
  let size = startSize;
  while (size > 16) {
    ctx.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    while (ctx.measureText(current).width > maxWidth && current.length > 3) {
      current = `${current.slice(0, -4)}...`;
    }
    lines.push(current);
  }
  return lines;
}

function getSwingDetailsForCard(weekNum, rows, isCat, isSeasonStandings) {
  if (!rows || rows.length < 2) return null;

  let maxAbsSwing = 0;
  let bestIdx = -1;
  for (let i = 1; i < rows.length; i++) {
    const absDelta = Math.abs(rows[i].win_pct - rows[i - 1].win_pct);
    if (absDelta > maxAbsSwing) {
      maxAbsSwing = absDelta;
      bestIdx = i;
    }
  }
  if (bestIdx === -1 || maxAbsSwing < 0.5) return null;

  const prevRow = rows[bestIdx - 1];
  const peakRow = rows[bestIdx];
  const swingDelta = peakRow.win_pct - prevRow.win_pct;
  const isPositive = swingDelta > 0;

  // Prefer the live enriched DOM cause text (includes play-by-play callout when resolved)
  const domCard = document.getElementById("swingCalloutCard");
  const domCause = document.getElementById("swingCause")?.textContent?.trim();
  let causeText = (domCard && domCard.style.display !== "none" && domCause) ? domCause : "";

  if (!causeText) {
    const myName = state.activeTeam?.name || "Your team";
    const oppName = state.activeTeam?.oppByWeek?.[weekNum]
      || state.activeTeam?.oppName
      || (isSeasonStandings ? "1st Place" : "Opponent");
    const myDiff = peakRow.my_live - prevRow.my_live;
    const oppDiff = peakRow.opp_live - prevRow.opp_live;

    if (isCat) {
      if (Math.abs(myDiff) >= Math.abs(oppDiff) && myDiff !== 0) {
        const c = Math.round(myDiff);
        causeText = `${myName} ${c > 0 ? `gained +${c}` : `dropped ${c}`} ${Math.abs(c) === 1 ? "cat" : "cats"}`;
      } else {
        const c = Math.round(oppDiff);
        causeText = `${oppName} ${c > 0 ? `gained +${c}` : `dropped ${c}`} ${Math.abs(c) === 1 ? "cat" : "cats"}`;
      }
    } else if (Math.abs(myDiff) >= Math.abs(oppDiff) && Math.abs(myDiff) >= 0.05) {
      causeText = myDiff > 0
        ? `${myName} surged +${myDiff.toFixed(1)} pts (${prevRow.my_live.toFixed(1)} → ${peakRow.my_live.toFixed(1)})`
        : `${myName} lost ${myDiff.toFixed(1)} pts (${prevRow.my_live.toFixed(1)} → ${peakRow.my_live.toFixed(1)})`;
    } else if (Math.abs(oppDiff) >= 0.05) {
      causeText = oppDiff > 0
        ? `${oppName} surged +${oppDiff.toFixed(1)} pts (${prevRow.opp_live.toFixed(1)} → ${peakRow.opp_live.toFixed(1)})`
        : `${oppName} lost ${oppDiff.toFixed(1)} pts (${prevRow.opp_live.toFixed(1)} → ${peakRow.opp_live.toFixed(1)})`;
    } else {
      causeText = `Win% shifted ${prevRow.win_pct.toFixed(1)}% → ${peakRow.win_pct.toFixed(1)}%`;
    }
  }

  return {
    isPositive,
    deltaText: `${isPositive ? "+" : ""}${swingDelta.toFixed(1)}%`,
    causeText,
    timeText: formatLocalTimestamp(peakRow.timestamp)
  };
}

export async function generateShareCardBlob() {
  const weekNum = state.activeWeek;
  const rows = state.weekDataCache[weekNum] || [];
  if (!rows.length || !state.activeTeam) return null;

  const isLight = document.body.classList.contains("light-mode");
  const isCat = state.activeTeam.scoringType === "H2H_CATEGORY";
  const isSeasonStandings = ["ROTO", "SEASON_POINTS", "POINTS"].includes(state.activeTeam.scoringType);
  const latest = rows[rows.length - 1];
  const first = rows[0];

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const theme = isLight ? {
    bgTop: "#f8fafc",
    bgBottom: "#e2e8f0",
    cardBg: "#ffffff",
    cardBorder: "#cbd5e1",
    textPrimary: "#0f172a",
    textSecondary: "#475569",
    textMuted: "#64748b",
    pillBg: "#f1f5f9",
    gridLine: "#e2e8f0",
    midLine: "#cbd5e1",
    green: "#16a34a",
    red: "#dc2626",
    accent: "#0284c7"
  } : {
    bgTop: "#0b0f17",
    bgBottom: "#111827",
    cardBg: "#151c28",
    cardBorder: "#263042",
    textPrimary: "#f8fafc",
    textSecondary: "#94a3b8",
    textMuted: "#64748b",
    pillBg: "#1e293b",
    gridLine: "#1e293b",
    midLine: "#334155",
    green: "#22c55e",
    red: "#ef4444",
    accent: "#38bdf8"
  };

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, theme.bgTop);
  bgGrad.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const pad = 56;
  const cardW = width - pad * 2;

  // Header Branding
  const sport = state.activeTeam.sport || "ffl";
  const sportIcon = CARD_SPORT_ICONS[sport] || "🏆";
  const sportLabel = CARD_SPORT_LABELS[sport] || "FANTASY";
  const periodLabel = isSeasonStandings ? `Period ${weekNum}` : `Week ${weekNum}`;

  ctx.fillStyle = theme.accent;
  ctx.font = '800 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`${sportIcon}  ${sportLabel.toUpperCase()}  •  ${periodLabel.toUpperCase()}`, pad, 84);

  ctx.fillStyle = theme.textMuted;
  ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const brandText = "MATCHUP PULSE";
  ctx.fillText(brandText, width - pad - ctx.measureText(brandText).width, 84);

  // Hero Card (Win% + Matchup Scores)
  const heroY = 114;
  const heroH = 340;
  drawRoundedRect(ctx, pad, heroY, cardW, heroH, 28);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.cardBorder;
  ctx.stroke();

  const winPct = latest.win_pct;
  const isWinning = winPct >= 50;
  ctx.fillStyle = isWinning ? theme.green : theme.red;
  ctx.font = '900 104px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`${winPct.toFixed(1)}%`, pad + 36, heroY + 124);

  // Delta Pill
  const delta = winPct - first.win_pct;
  const deltaStr = `${delta > 0 ? "▲ +" : delta < 0 ? "▼ " : "— "}${Math.abs(delta).toFixed(1)}%`;
  ctx.font = '800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const pillW = ctx.measureText(deltaStr).width + 36;
  drawRoundedRect(ctx, width - pad - 36 - pillW, heroY + 46, pillW, 48, 24);
  ctx.fillStyle = theme.pillBg;
  ctx.fill();
  ctx.fillStyle = delta > 0 ? theme.green : delta < 0 ? theme.red : theme.textSecondary;
  ctx.fillText(deltaStr, width - pad - 18 - pillW, heroY + 78);

  // Team Names & Scores
  const myName = state.activeTeam.name || "My Team";
  const oppName = state.activeTeam.oppByWeek?.[weekNum]
    || state.activeTeam.oppName
    || (isSeasonStandings ? "1st Place" : "Opponent");

  ctx.fillStyle = theme.textSecondary;
  ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(myName.toUpperCase(), pad + 36, heroY + 186);
  const oppHeader = oppName.toUpperCase();
  ctx.fillText(oppHeader, width - pad - 36 - ctx.measureText(oppHeader).width, heroY + 186);

  const myScoreStr = isCat ? `${Math.round(latest.my_live)}` : latest.my_live.toFixed(2);
  const oppScoreStr = isCat ? `${Math.round(latest.opp_live)}` : latest.opp_live.toFixed(2);

  ctx.fillStyle = theme.textPrimary;
  ctx.font = '900 54px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(myScoreStr, pad + 36, heroY + 248);
  ctx.fillText(oppScoreStr, width - pad - 36 - ctx.measureText(oppScoreStr).width, heroY + 248);

  // Progress Bar
  const barX = pad + 36;
  const barY = heroY + 282;
  const barW = cardW - 72;
  const barH = 16;
  drawRoundedRect(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = theme.red;
  ctx.fill();
  const greenW = Math.max(0, Math.min(barW, (winPct / 100) * barW));
  if (greenW > 0) {
    drawRoundedRect(ctx, barX, barY, greenW, barH, 8);
    ctx.fillStyle = theme.green;
    ctx.fill();
  }

  // Compressed Momentum Chart Card
  const chartCardY = 478;
  const chartCardH = 440;
  drawRoundedRect(ctx, pad, chartCardY, cardW, chartCardH, 28);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.cardBorder;
  ctx.stroke();

  ctx.fillStyle = theme.textPrimary;
  ctx.font = '800 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText("Momentum Timeline", pad + 36, chartCardY + 48);

  const rangeLabel = `${formatLocalTimestamp(first.timestamp)} → ${formatLocalTimestamp(latest.timestamp)}`;
  ctx.fillStyle = theme.textMuted;
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(rangeLabel, width - pad - 36 - ctx.measureText(rangeLabel).width, chartCardY + 48);

  const compressed = compressTimelineRows(rows);
  const plotX = pad + 88;
  const plotY = chartCardY + 84;
  const plotW = cardW - 128;
  const plotH = 290;

  // Grid lines & Y-axis labels
  [100, 75, 50, 25, 0].forEach(pct => {
    const y = plotY + plotH - (pct / 100) * plotH;
    ctx.beginPath();
    ctx.moveTo(plotX, y);
    ctx.lineTo(plotX + plotW, y);
    ctx.strokeStyle = pct === 50 ? theme.midLine : theme.gridLine;
    ctx.lineWidth = pct === 50 ? 2 : 1.5;
    if (pct === 50) ctx.setLineDash([8, 6]);
    else ctx.setLineDash([]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = theme.textMuted;
    ctx.font = '600 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const lbl = `${pct}%`;
    ctx.fillText(lbl, plotX - 14 - ctx.measureText(lbl).width, y + 6);
  });

  // Compute coordinates
  const n = compressed.length;
  const coords = compressed.map((item, idx) => {
    const x = n === 1 ? plotX + plotW / 2 : plotX + (idx / (n - 1)) * plotW;
    const y = plotY + plotH - (item.row.win_pct / 100) * plotH;
    return { x, y, item };
  });

  // Line segments (dashed for compressed bridges)
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(curr.x, curr.y);
    ctx.lineWidth = curr.item.isBridge ? 2.5 : 4.5;
    if (curr.item.isBridge) ctx.setLineDash([6, 6]);
    else ctx.setLineDash([]);
    ctx.strokeStyle = curr.item.isBridge
      ? theme.textMuted
      : curr.item.row.win_pct >= 50
        ? theme.green
        : theme.red;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Extrema markers (start, peak, low, latest)
  let peakIdx = 0;
  let lowIdx = 0;
  coords.forEach((c, i) => {
    if (c.item.row.win_pct > coords[peakIdx].item.row.win_pct) peakIdx = i;
    if (c.item.row.win_pct < coords[lowIdx].item.row.win_pct) lowIdx = i;
  });

  const markerSet = new Set([0, peakIdx, lowIdx, coords.length - 1]);
  markerSet.forEach(idx => {
    const c = coords[idx];
    if (!c) return;
    ctx.beginPath();
    ctx.arc(c.x, c.y, idx === coords.length - 1 ? 8 : 6, 0, Math.PI * 2);
    ctx.fillStyle = c.item.row.win_pct >= 50 ? theme.green : theme.red;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = theme.cardBg;
    ctx.stroke();
  });

  // X-axis local timestamps
  const xTickIndices = n <= 4
    ? coords.map((_, i) => i)
    : [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1];
  ctx.fillStyle = theme.textMuted;
  ctx.font = '600 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  xTickIndices.forEach(idx => {
    const c = coords[idx];
    if (!c) return;
    const tLabel = formatLocalTimestamp(c.item.row.timestamp);
    const tw = ctx.measureText(tLabel).width;
    const clampedX = Math.max(plotX, Math.min(plotX + plotW - tw, c.x - tw / 2));
    ctx.fillText(tLabel, clampedX, plotY + plotH + 34);
  });

  // 3 Summary Stat Boxes (Peak Win%, Low Win%, Points Diff)
  const statsY = 942;
  const statsH = 136;
  const gap = 20;
  const boxW = (cardW - gap * 2) / 3;

  const peakVal = Math.max(...rows.map(r => r.win_pct));
  const lowVal = Math.min(...rows.map(r => r.win_pct));

  let thirdLabel = "POINTS DIFF";
  let thirdVal = "";
  let thirdColor = theme.textPrimary;

  if (isCat) {
    thirdLabel = "CAT LEAD";
    const catDiff = Math.round(latest.my_live - latest.opp_live);
    thirdVal = `${catDiff >= 0 ? "+" : ""}${catDiff}`;
    thirdColor = catDiff >= 0 ? theme.green : theme.red;
  } else if (isSeasonStandings) {
    thirdLabel = "PTS BEHIND";
    const gapPts = Math.max(0, latest.opp_live - latest.my_live);
    thirdVal = gapPts === 0 ? "1st" : `-${gapPts.toFixed(1)} pts`;
    thirdColor = gapPts === 0 ? theme.green : theme.red;
  } else {
    thirdLabel = "POINTS DIFF";
    const margin = latest.my_proj - latest.opp_proj;
    thirdVal = `${margin >= 0 ? "+" : ""}${margin.toFixed(1)} pts`;
    thirdColor = margin >= 0 ? theme.green : theme.red;
  }

  const statBoxes = [
    { label: "PEAK WIN%", value: `${peakVal.toFixed(1)}%`, color: theme.green },
    { label: "LOW WIN%", value: `${lowVal.toFixed(1)}%`, color: theme.red },
    { label: thirdLabel, value: thirdVal, color: thirdColor }
  ];

  statBoxes.forEach((box, idx) => {
    const bx = pad + idx * (boxW + gap);
    drawRoundedRect(ctx, bx, statsY, boxW, statsH, 22);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.cardBorder;
    ctx.stroke();

    ctx.fillStyle = theme.textSecondary;
    ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const lw = ctx.measureText(box.label).width;
    ctx.fillText(box.label, bx + (boxW - lw) / 2, statsY + 46);

    ctx.fillStyle = box.color;
    const vSize = fitText(ctx, box.value, boxW - 28, 38, "900");
    ctx.font = `900 ${vSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const vw = ctx.measureText(box.value).width;
    ctx.fillText(box.value, bx + (boxW - vw) / 2, statsY + 100);
  });

  // Biggest Turning Point Card (synced with play-by-play callout)
  const swing = getSwingDetailsForCard(weekNum, rows, isCat, isSeasonStandings);
  const swingY = 1102;
  const swingH = 176;

  drawRoundedRect(ctx, pad, swingY, cardW, swingH, 24);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.cardBorder;
  ctx.stroke();

  if (swing) {
    drawRoundedRect(ctx, pad, swingY, 10, swingH, 5);
    ctx.fillStyle = swing.isPositive ? theme.green : theme.red;
    ctx.fill();

    ctx.fillStyle = theme.textSecondary;
    ctx.font = '800 19px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText("⚡  BIGGEST TURNING POINT", pad + 32, swingY + 44);

    ctx.fillStyle = theme.textMuted;
    ctx.font = '600 19px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(swing.timeText, width - pad - 32 - ctx.measureText(swing.timeText).width, swingY + 44);

    ctx.fillStyle = swing.isPositive ? theme.green : theme.red;
    ctx.font = '900 36px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const deltaW = ctx.measureText(swing.deltaText).width;
    ctx.fillText(swing.deltaText, pad + 32, swingY + 102);

    const causeX = pad + 32 + deltaW + 22;
    const causeMaxW = cardW - (causeX - pad) - 32;
    ctx.fillStyle = theme.textPrimary;
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const causeLines = wrapTextLines(ctx, swing.causeText, causeMaxW, 2);

    if (causeLines.length === 1) {
      ctx.fillText(causeLines[0], causeX, swingY + 100);
    } else {
      ctx.fillText(causeLines[0], causeX, swingY + 86);
      ctx.fillText(causeLines[1], causeX, swingY + 120);
    }
  } else {
    ctx.fillStyle = theme.textMuted;
    ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const steadyText = "Steady matchup progression — no major swings logged";
    ctx.fillText(steadyText, pad + (cardW - ctx.measureText(steadyText).width) / 2, swingY + 96);
  }

  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(blob), "image/png");
  });
}

let currentShareBlob = null;
let currentShareObjectUrl = null;

function getDownloadFilename() {
  const weekNum = state.activeWeek || "week";
  const teamSlug = (state.activeTeam?.name || "matchup")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `${teamSlug}-week-${weekNum}-pulse.png`;
}

export function downloadShareImage() {
  if (!currentShareBlob) return;
  const url = currentShareObjectUrl || URL.createObjectURL(currentShareBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = getDownloadFilename();
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function closeShareModal() {
  const overlay = document.getElementById("shareModalOverlay") || document.getElementById("shareModal");
  if (overlay) {
    overlay.classList.remove("open");
    overlay.style.display = "none";
  }
}

function showFallbackModal(blob, objectUrl) {
  const overlay = document.getElementById("shareModalOverlay") || document.getElementById("shareModal");
  if (!overlay) {
    downloadShareImage();
    return;
  }

  const previewImg = document.getElementById("sharePreviewImg");
  const imgContainer = document.getElementById("shareImgContainer")
    || document.getElementById("shareImagePreview")
    || overlay.querySelector(".share-img-wrap, .share-preview, .modal-body");

  if (previewImg) {
    previewImg.src = objectUrl;
    previewImg.style.display = "block";
  } else if (imgContainer) {
    imgContainer.innerHTML = `<img src="${objectUrl}" alt="Matchup Snapshot" style="width:100%;max-height:55vh;object-fit:contain;border-radius:12px;margin:12px 0;display:block;">`;
  } else {
    // If no dedicated image container exists inside the modal, insert right before the button row
    const modalCard = overlay.firstElementChild || overlay;
    let existingImg = modalCard.querySelector("img.generated-share-img");
    if (!existingImg) {
      existingImg = document.createElement("img");
      existingImg.className = "generated-share-img";
      existingImg.style.cssText = "width:100%;max-height:55vh;object-fit:contain;border-radius:12px;margin:12px 0;display:block;";
      const btnRow = modalCard.querySelector("div:last-child, .modal-actions, .share-actions");
      if (btnRow && btnRow.parentNode === modalCard) {
        modalCard.insertBefore(existingImg, btnRow);
      } else {
        modalCard.appendChild(existingImg);
      }
    }
    existingImg.src = objectUrl;
  }

  const dlBtn = document.getElementById("downloadShareBtn")
    || Array.from(overlay.querySelectorAll("button, a")).find(el =>
      /download/i.test(el.textContent || "")
    );
  if (dlBtn) {
    dlBtn.onclick = e => {
      e.preventDefault();
      downloadShareImage();
    };
  }

  overlay.classList.add("open");
  overlay.style.display = "flex";
}

export async function shareMatchupCard() {
  try {
    const blob = await generateShareCardBlob();
    if (!blob) return;

    currentShareBlob = blob;
    if (currentShareObjectUrl) URL.revokeObjectURL(currentShareObjectUrl);
    currentShareObjectUrl = URL.createObjectURL(blob);

    const fileName = getDownloadFilename();
    const file = new File([blob], fileName, { type: "image/png" });
    const weekNum = state.activeWeek || "";

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: "Matchup Pulse",
          text: `${state.activeTeam?.name || "My Team"} — Week ${weekNum} Win Probability`
        });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
        // Fall through to modal if NotAllowedError or unsupported file share occurs
      }
    }

    showFallbackModal(blob, currentShareObjectUrl);
  } catch (err) {
    console.error("Share card error:", err);
  }
}

export { shareMatchupCard as openShareModal };
