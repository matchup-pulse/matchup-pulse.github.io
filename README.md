# Matchup Pulse

Real-time win probability momentum timelines and live matchup projections for ESPN Fantasy Football, Basketball, Hockey, and Baseball.

**Live App:** [https://matchup-pulse.github.io/](https://matchup-pulse.github.io/)

## How It Works
- **Frontend (`index.html`):** Client-side dashboard storing each visitor's saved teams in `localStorage` and rendering weekly momentum charts from `logs/{sport}_{leagueId}_{teamId}.csv`.
- **Registration (`worker.js` + `.github/workflows/register-team.yml`):** Registers newly added public ESPN teams into `teams.json` via GitHub `repository_dispatch`.
- **Automated Logger (`tracker.py` + `.github/workflows/track.yml`):** Polls live ESPN matchup endpoints during active game windows and appends timestamped win-probability snapshots per week.
