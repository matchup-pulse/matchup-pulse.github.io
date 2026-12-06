import { state } from "./state.js";

export function closeShareModal() {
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

export async function shareMatchupCard() {
  if (!state.activeTeam || !state.currentSnapshotMeta) {
    alert("Wait a moment for your matchup data to finish loading first.");
    return;
  }

  const meta = state.currentSnapshotMeta;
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

  // Use compressed displayPoints when available so snapshot matches UI timeline
  const series = (meta.displayPoints && meta.displayPoints.length > 0)
    ? meta.displayPoints.map(p => ({ val: p.row.win_pct, compressed: Boolean(p.compressedFrom) }))
    : meta.probs.map(val => ({ val, compressed: false }));

  if (series.length > 0) {
    const coords = series.map((pt, idx) => ({
      x: series.length === 1 ? pX + pW / 2 : pX + (idx / (series.length - 1)) * pW,
      y: pY + ((100 - pt.val) / 100) * pH,
      val: pt.val,
      compressed: pt.compressed
    }));

    if (coords.length > 1) {
      for (let i = 1; i < coords.length; i++) {
        const p0 = coords[i - 1], p1 = coords[i];
        ctx.save();
        ctx.beginPath();
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        if (p1.compressed) {
          ctx.setLineDash([10, 10]);
        }
        ctx.strokeStyle = (p0.val >= 50 && p1.val >= 50) ? "#10b981" :
                          (p0.val < 50 && p1.val < 50) ? "#f43f5e" : "#38bdf8";
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Highlight first global peak & global low dots, plus live endpoint
    const vals = coords.map(c => c.val);
    const firstPeakIdx = vals.indexOf(meta.peakPct);
    const firstLowIdx = vals.indexOf(meta.lowPct);

    coords.forEach((pt, idx) => {
      const isPeak = idx === firstPeakIdx;
      const isLow = idx === firstLowIdx;
      const isLast = idx === coords.length - 1;
      if (!isPeak && !isLow && !isLast) return;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isPeak || isLow ? 11 : 9, 0, Math.PI * 2);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();

      if (isPeak || isLow) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = isPeak ? "#10b981" : "#f43f5e";
        ctx.stroke();
      }
    });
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
