import csv
import json
import math
import os
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

TEAMS_CONFIG_PATH = "teams.json"
LOGS_DIR = "logs"
CSV_HEADER = ["timestamp", "week", "my_live", "opp_live", "my_proj", "opp_proj", "win_pct"]

SCOREBOARD_URLS = {
    "ffl": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    "fba": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    "fhl": "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
    "flb": "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
}


def get_current_season(sport: str, now: datetime) -> int:
    year = now.year
    month = now.month
    if sport == "ffl":
        return year if month >= 7 else year - 1
    if sport in ("fba", "fhl"):
        return year + 1 if month >= 8 else year
    return year


def fetch_json(url: str) -> dict | None:
    req = Request(
        url,
        headers={
            "User-Agent": "MatchupPulseTracker/1.1",
            "Accept": "application/json",
        },
    )
    try:
        with urlopen(req, timeout=20) as resp:
            if resp.status != 200:
                return None
            return json.loads(resp.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as err:
        print(f"[WARN] Failed fetching {url}: {err}")
        return None


def get_sport_live_status(sport: str, now_utc: datetime) -> tuple[bool, int]:
    """
    Checks ESPN's public scoreboard for `sport` and returns:
      (should_poll_now, detected_season_year)
    Polls whenever at least one game in that specific sport is currently live ('in')
    OR within 45 minutes of start/finish so pre-game projections and final stat
    corrections are captured without burning Actions runs during dead hours.
    """
    fallback_season = get_current_season(sport, now_utc)
    sb_url = SCOREBOARD_URLS.get(sport)
    if not sb_url:
        return True, fallback_season

    sb = fetch_json(sb_url)
    if not sb:
        # Fail-open so a temporary scoreboard hiccup doesn't block tracking
        return True, fallback_season

    season = fallback_season
    leagues = sb.get("leagues") or []
    if leagues and leagues[0].get("season", {}).get("year"):
        season = int(leagues[0]["season"]["year"])

    events = sb.get("events") or []
    for ev in events:
        status_type = (ev.get("status") or {}).get("type") or {}
        state = status_type.get("state", "")
        if state == "in":
            return True, season

        # Check start time window (-20 min pre-kickoff to +4.5 hours post-start)
        date_str = ev.get("date", "")
        if date_str:
            try:
                start_dt = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
                delta_mins = (now_utc - start_dt).total_seconds() / 60.0
                if -20.0 <= delta_mins <= 270.0:
                    return True, season
            except ValueError:
                pass

    return False, season


def fetch_league_json(sport: str, season: int, league_id: str) -> dict | None:
    url = (
        f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/{sport}"
        f"/seasons/{season}/segments/0/leagues/{league_id}"
        "?view=mMatchupScore&view=mScoreboard&view=mSettings&view=mStandings&view=mTeam"
    )
    return fetch_json(url)


def estimate_h2h_points_win_prob(my_proj: float, opp_proj: float, my_live: float, opp_live: float) -> float:
    margin = my_proj - opp_proj
    scale = max(12.0, (abs(my_proj) + abs(opp_proj)) * 0.08)
    prob = 100.0 / (1.0 + math.exp(-margin / scale))
    return round(min(99.9, max(0.1, prob)), 1)


def estimate_h2h_cats_win_prob(wins: int, losses: int, ties: int, num_cats: int) -> float:
    diff = wins - losses
    scale = max(1.5, num_cats * 0.22)
    prob = 100.0 / (1.0 + math.exp(-diff / scale))
    return round(min(99.9, max(0.1, prob)), 1)


def estimate_roto_win_prob(my_pts: float, leader_pts: float, max_possible: float) -> float:
    if max_possible <= 0:
        return 50.0
    ratio = my_pts / max_possible
    return round(min(99.9, max(0.1, ratio * 100.0)), 1)


def extract_metrics(data: dict, team_id: int) -> tuple[int, float, float, float, float, float] | None:
    scoring_settings = data.get("settings", {}).get("scoringSettings", {})
    scoring_type = scoring_settings.get("scoringType", "H2H_POINTS")
    scoring_items = scoring_settings.get("scoringItems", [])
    num_cats = len(scoring_items) if scoring_items else 9

    status = data.get("status", {})
    current_matchup_period = status.get("currentMatchupPeriod") or data.get("scoringPeriodId") or 1
    current_scoring_period = data.get("scoringPeriodId") or current_matchup_period

    teams_list = data.get("teams", [])

    # 1. Roto & Season-Long Total Points Leagues
    if scoring_type in ("ROTO", "SEASON_POINTS", "POINTS"):
        me_team = next((t for t in teams_list if t.get("id") == team_id), None)
        if not me_team:
            return None
        my_pts = round(float(me_team.get("points", 0.0)), 1)
        others = [float(t.get("points", 0.0)) for t in teams_list if t.get("id") != team_id]
        leader_pts = round(max(others) if others else my_pts, 1)
        max_possible = (
            float(len(teams_list) * num_cats)
            if (scoring_type == "ROTO" and teams_list)
            else max(my_pts, leader_pts, 1.0)
        )
        win_pct = estimate_roto_win_prob(my_pts, leader_pts, max_possible)
        return int(current_scoring_period), my_pts, leader_pts, round(max_possible, 1), leader_pts, win_pct

    # 2. Head-to-Head Matchups
    schedule = data.get("schedule", [])
    target_matchup = None
    for m in schedule:
        mp_id = m.get("matchupPeriodId")
        if mp_id not in (current_matchup_period, current_scoring_period):
            continue
        h = m.get("home") or {}
        a = m.get("away") or {}
        if h.get("teamId") == team_id or a.get("teamId") == team_id:
            target_matchup = m
            if mp_id == current_matchup_period:
                break

    if not target_matchup:
        return None

    h = target_matchup.get("home") or {}
    a = target_matchup.get("away") or {}
    if h.get("teamId") is None or a.get("teamId") is None:
        return None

    me = h if h.get("teamId") == team_id else a
    opp = a if me is h else h
    period_num = int(target_matchup.get("matchupPeriodId") or current_matchup_period)

    # 2a. Head-to-Head Categories
    if "CATEGORY" in scoring_type:
        my_cum = me.get("cumulativeScore") or {}
        opp_cum = opp.get("cumulativeScore") or {}
        wins = int(my_cum.get("wins", 0))
        losses = int(my_cum.get("losses", opp_cum.get("wins", 0)))
        ties = int(my_cum.get("ties", 0))

        raw_wp = me.get("winProbability")
        if raw_wp is not None:
            win_pct = round(float(raw_wp) * 100.0 if float(raw_wp) <= 1.0 else float(raw_wp), 1)
        else:
            win_pct = estimate_h2h_cats_win_prob(wins, losses, ties, num_cats)

        my_proj_cats = round(wins + 0.5 * ties, 1)
        opp_proj_cats = round(losses + 0.5 * ties, 1)
        return period_num, float(wins), float(losses), my_proj_cats, opp_proj_cats, win_pct

    # 2b. Head-to-Head Points
    my_live = round(float(me.get("totalPointsLive") if me.get("totalPointsLive") is not None else me.get("totalPoints", 0.0)), 2)
    opp_live = round(float(opp.get("totalPointsLive") if opp.get("totalPointsLive") is not None else opp.get("totalPoints", 0.0)), 2)
    my_proj = round(float(me.get("totalProjectedPointsLive") if me.get("totalProjectedPointsLive") is not None else my_live), 2)
    opp_proj = round(float(opp.get("totalProjectedPointsLive") if opp.get("totalProjectedPointsLive") is not None else opp_live), 2)

    raw_wp = me.get("winProbability")
    if raw_wp is not None:
        win_pct = round(float(raw_wp) * 100.0 if float(raw_wp) <= 1.0 else float(raw_wp), 1)
    else:
        win_pct = estimate_h2h_points_win_prob(my_proj, opp_proj, my_live, opp_live)

    return period_num, my_live, opp_live, my_proj, opp_proj, win_pct


def should_append_row(csv_path: str, new_row: list, sport_is_live: bool) -> bool:
    if not os.path.exists(csv_path):
        return True
    try:
        with open(csv_path, "r", encoding="utf-8", newline="") as f:
            rows = list(csv.reader(f))
        if len(rows) <= 1:
            return True
        last = rows[-1]
        if len(last) >= 7:
            last_vals = [float(x) for x in last[1:7]]
            curr_vals = [float(x) for x in new_row[1:7]]
            # Always record a tick while games in this sport are live for true time-series spacing;
            # skip duplicate rows only once games are no longer live.
            if last_vals == curr_vals and not sport_is_live:
                return False
    except (OSError, ValueError):
        return True
    return True


def append_csv_row(csv_path: str, row: list) -> None:
    os.makedirs(os.path.dirname(csv_path), exist_ok=True)
    file_exists = os.path.exists(csv_path)
    with open(csv_path, "a", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        if not file_exists:
            writer.writerow(CSV_HEADER)
        writer.writerow(row)


def main() -> None:
    if not os.path.exists(TEAMS_CONFIG_PATH):
        print(f"[INFO] {TEAMS_CONFIG_PATH} not found. Nothing to track.")
        return

    with open(TEAMS_CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)

    teams = config if isinstance(config, list) else config.get("teams", [])
    if not teams:
        print("[INFO] No teams configured in teams.json.")
        return

    now_utc = datetime.now(timezone.utc)
    timestamp_str = now_utc.strftime("%Y-%m-%d %H:%M UTC")
    is_manual = os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"

    sport_status_cache: dict[str, tuple[bool, int]] = {}
    league_cache: dict[tuple[str, int, str], dict | None] = {}

    for entry in teams:
        sport = str(entry.get("sport", "ffl")).lower().strip()
        league_id = str(entry.get("leagueId", "")).strip()
        team_id = int(entry.get("teamId", 0))
        if not league_id or not team_id:
            continue

        if sport not in sport_status_cache:
            sport_status_cache[sport] = get_sport_live_status(sport, now_utc)
        sport_is_live, detected_season = sport_status_cache[sport]

        # Skip API calls during dead hours for this specific sport (unless manually dispatched)
        if not sport_is_live and not is_manual:
            print(f"[IDLE] {sport.upper()}: no live/recent games on ESPN scoreboard. Skipping {league_id}_{team_id}.")
            continue

        season = int(entry.get("season") or detected_season)
        cache_key = (sport, season, league_id)
        if cache_key not in league_cache:
            league_cache[cache_key] = fetch_league_json(sport, season, league_id)

        league_data = league_cache[cache_key]
        if not league_data:
            continue

        metrics = extract_metrics(league_data, team_id)
        if not metrics:
            print(f"[SKIP] {sport}_{league_id}_{team_id}: No active matchup (possibly on bye).")
            continue

        week, my_live, opp_live, my_proj, opp_proj, win_pct = metrics

        # Preserve explicit legacy csvFile if configured, otherwise archive cleanly by season
        legacy_path = os.path.join(LOGS_DIR, f"{sport}_{league_id}_{team_id}.csv")
        default_season_path = os.path.join(LOGS_DIR, f"{season}_{sport}_{league_id}_{team_id}.csv")
        csv_file = entry.get("csvFile") or (legacy_path if os.path.exists(legacy_path) else default_season_path)

        row = [timestamp_str, week, my_live, opp_live, my_proj, opp_proj, win_pct]

        if should_append_row(csv_file, row, sport_is_live):
            append_csv_row(csv_file, row)
            print(f"[LOGGED] {csv_file} -> Wk {week}: {my_live} vs {opp_live} ({win_pct}%)")
        else:
            print(f"[UNCHANGED] {csv_file} -> Wk {week}: post-game score already recorded.")


if __name__ == "__main__":
    main()
