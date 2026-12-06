export const REPO_RAW = "https://raw.githubusercontent.com/matchup-pulse/matchup-pulse.github.io/refs/heads/main";
export const REGISTER_WORKER_URL = "https://matchup-pulse-register.whi1201.workers.dev";

export const SPORT_LABELS = {
  ffl: "🏈 Fantasy Football",
  fba: "🏀 Fantasy Basketball",
  fhl: "🏒 Fantasy Hockey",
  flb: "⚾ Fantasy Baseball"
};

export const SPORT_ICONS = {
  ffl: "🏈",
  fba: "🏀",
  fhl: "🏒",
  flb: "⚾"
};

export const SCOREBOARD_ENDPOINTS = {
  ffl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  fba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
  fhl: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
  flb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard"
};

export const ESPN_STAT_LABELS = {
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

export const state = {
  teams: [],
  activeTeam: null,
  currentView: "home",
  editingTeamId: null,
  draggedTeamIndex: null,
  allRows: [],
  leagueScheduleCache: null,
  proScoreboardCache: {},
  chartInstance: null,
  currentSnapshotMeta: null,
  currentTheme: localStorage.getItem("mp_theme") || "dark"
};

export function getCurrentSeason(sport) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  if (sport === "ffl") return m >= 7 ? y : y - 1;
  if (sport === "fba" || sport === "fhl") return m >= 8 ? y + 1 : y;
  return y;
}

export function getActiveMatchupPeriod(data) {
  return data?.status?.currentMatchupPeriod || data?.scoringPeriodId || 1;
}

export function parseUtcTimestamp(rawTs) {
  if (!rawTs) return null;
  if (rawTs === "Live Now") return new Date();
  const utcMatch = rawTs.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?:\s*UTC)?$/i);
  if (!utcMatch) return null;
  const d = new Date(`${utcMatch[1]}T${utcMatch[2]}:00Z`);
  return isNaN(d.getTime()) ? null : d;
}

export function formatLocalTimestamp(rawTs) {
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

export function persistUpdatedTeam(updated) {
  const saved = JSON.parse(localStorage.getItem("mp_user_teams") || "[]");
  const idx = saved.findIndex(t => t.id === updated.id);
  if (idx !== -1) {
    saved[idx] = updated;
    localStorage.setItem("mp_user_teams", JSON.stringify(saved));
  }
}
