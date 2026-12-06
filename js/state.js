export const REPO_RAW = "https://raw.githubusercontent.com/matchup-pulse/matchup-pulse.github.io/main";
export const REGISTER_WORKER_URL = "https://mp-register.eddieh2712.workers.dev";

export const SPORT_LABELS = {
  ffl: "🏈 NFL Fantasy",
  fba: "🏀 NBA Fantasy",
  flb: "⚾ MLB Fantasy",
  fhl: "🏒 NHL Fantasy"
};

export const SPORT_ICONS = {
  ffl: "🏈",
  fba: "🏀",
  flb: "⚾",
  fhl: "🏒"
};

export const SCOREBOARD_ENDPOINTS = {
  ffl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  fba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
  flb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
  fhl: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard"
};

export const ESPN_STAT_LABELS = {
  fba: {
    0: "PTS", 1: "BLK", 2: "STL", 3: "AST", 4: "OREB", 5: "DREB", 6: "REB",
    7: "EJ", 8: "FF", 9: "PF", 10: "TF", 11: "TO", 12: "DQ",
    13: "FGM", 14: "FGA", 15: "FTM", 16: "FTA", 17: "3PM", 18: "3PA",
    19: "FG%", 20: "FT%", 21: "3P%", 22: "AFG%", 23: "FGMI", 24: "FTMI",
    25: "3PMI", 26: "APG", 27: "BPG", 28: "MPG", 29: "PPG", 30: "RPG",
    31: "SPG", 32: "TOPG", 33: "3P%M", 34: "PPM", 35: "RPM", 36: "APM",
    37: "DD", 38: "TD", 39: "QD", 40: "MIN", 41: "GS", 42: "GP", 43: "TW", 44: "FGP"
  },
  fhl: {
    0: "G", 1: "A", 2: "PTS", 3: "+/-", 4: "PIM", 5: "PPG", 6: "PPA",
    7: "SHG", 8: "SHA", 9: "GWG", 10: "FOW", 11: "FOL", 12: "SOG", 13: "HIT",
    14: "BLK", 15: "DEF", 16: "PPP", 17: "SHP", 18: "TOI", 19: "GS", 20: "W",
    21: "L", 22: "GA", 23: "GAA", 24: "SA", 25: "SV", 26: "SV%", 27: "SO", 28: "OTL"
  },
  flb: {
    0: "AB", 1: "H", 2: "AVG", 3: "2B", 4: "3B", 5: "HR", 6: "XBH", 7: "1B",
    8: "TB", 9: "SLG", 10: "B_BB", 11: "IBB", 12: "HBP", 13: "SF", 14: "SH",
    15: "SAC", 16: "PA", 17: "OBP", 18: "OPS", 19: "RC", 20: "R", 21: "RBI",
    23: "SB", 24: "CS", 25: "SBN", 27: "B_SO", 34: "IP", 35: "P_H", 36: "P_R",
    37: "ER", 38: "P_HR", 39: "P_BB", 41: "WHIP", 45: "ERA", 47: "W",
    48: "K", 49: "L", 53: "SV", 57: "HD", 60: "QS", 62: "CG", 63: "SHO", 83: "SVHD"
  },
  ffl: {
    0: "PA", 1: "PC", 3: "PY", 4: "PTD", 20: "INT",
    23: "RA", 24: "RY", 25: "RTD",
    42: "REC", 43: "REY", 44: "RETD", 53: "REC",
    72: "FUM", 74: "FGM", 77: "FGA", 80: "XPM",
    89: "PA0", 95: "INT", 96: "FR", 99: "SCK", 101: "BLK", 102: "TD"
  }
};

export const state = {
  teams: [],
  activeTeam: null,
  allRows: [],
  chartInstance: null,
  currentTheme: localStorage.getItem("mp_theme") || "dark",
  currentSnapshotMeta: null,
  editingTeamId: null,
  leagueScheduleCache: null,
  currentView: "home",
  draggedTeamIndex: null
};

export function getCurrentSeason(sport) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (sport === "ffl") return m >= 7 ? y : y - 1;
  if (sport === "fba" || sport === "fhl") return m >= 9 ? y + 1 : y;
  return y;
}

export function getActiveMatchupPeriod(data) {
  if (data?.status?.currentMatchupPeriod != null) {
    return Number(data.status.currentMatchupPeriod);
  }
  const scoringType = data?.settings?.scoringSettings?.scoringType || "";
  const isSeasonLong = ["ROTO", "SEASON_POINTS", "POINTS"].includes(scoringType);
  if (isSeasonLong && data?.scoringPeriodId != null) {
    return Number(data.scoringPeriodId);
  }
  return 1;
}

export function parseUtcTimestamp(rawTs) {
  if (!rawTs || rawTs === "Live Now") return null;
  let d = null;
  const isoMatch = rawTs.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoMatch) {
    const [, yr, mo, dy, hr, mn, sc] = isoMatch;
    d = new Date(Date.UTC(Number(yr), Number(mo) - 1, Number(dy), Number(hr), Number(mn), Number(sc || 0)));
  } else {
    const parsed = new Date(rawTs + (rawTs.endsWith("Z") ? "" : " UTC"));
    if (!isNaN(parsed.getTime())) d = parsed;
  }
  return (d && !isNaN(d.getTime())) ? d : null;
}

export function formatLocalTimestamp(rawTs) {
  if (!rawTs) return "";
  if (rawTs === "Live Now") return "Live Now";
  const d = parseUtcTimestamp(rawTs);
  if (!d) return rawTs;

  const now = new Date();
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) {
    return `Today ${timePart}`;
  }
  const datePart = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return `${datePart}, ${timePart}`;
}

export function formatAxisTimestamp(rawTs, sameDayOnly = false) {
  if (!rawTs) return "";
  if (rawTs === "Live Now") return "Now";
  const d = parseUtcTimestamp(rawTs);
  if (!d) return rawTs;

  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDayOnly) return timePart;
  const dayPart = d.toLocaleDateString([], { weekday: "short" });
  return `${dayPart} ${timePart}`;
}

export function persistUpdatedTeam(teamObj) {
  if (!teamObj) return;
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const idx = saved.findIndex(t => t.id === teamObj.id);
  if (idx !== -1) {
    saved[idx] = { ...saved[idx], ...teamObj };
    localStorage.setItem("mp_user_teams", JSON.stringify(saved));
  }
}
