export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: cors });

    const token = (env.GH_TOKEN || "").trim();
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: "Missing GH_TOKEN" }), {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    const { sport, leagueId, teamId, name } = await request.json();
    if (!["ffl", "fba", "fhl", "flb"].includes(sport) || !/^\d+$/.test(String(leagueId)) || !Number.isInteger(Number(teamId))) {
      return new Response("Invalid team payload", { status: 400, headers: cors });
    }

    const ghRes = await fetch("https://api.github.com/repos/matchup-pulse/matchup-pulse.github.io/dispatches", {
      method: "POST",
      headers: {
        "Authorization": `token ${token}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "MatchupPulse-Registrar"
      },
      body: JSON.stringify({
        event_type: "register-team",
        client_payload: {
          sport,
          leagueId: String(leagueId),
          teamId: Number(teamId),
          name: String(name || `Team #${teamId}`).slice(0, 40)
        }
      })
    });

    return new Response(JSON.stringify({ ok: ghRes.ok, status: ghRes.status }), {
      status: ghRes.ok ? 200 : 502,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  },

  async scheduled(event, env, ctx) {
    const token = (env.GH_TOKEN || "").trim();
    if (!token) return;
    await fetch("https://api.github.com/repos/matchup-pulse/matchup-pulse.github.io/actions/workflows/track.yml/dispatches", {
      method: "POST",
      headers: {
        "Authorization": `token ${token}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "MatchupPulse-Cron"
      },
      body: JSON.stringify({ ref: "main" })
    });
  }
};
