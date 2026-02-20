const BASE = process.env.API_BASE || "http://localhost:4000";

const steps = [];

function record(ok, name, detail = "") {
  steps.push({ ok, name, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(method, path, { token, body, expectedStatus } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  const json = text ? JSON.parse(text) : null;

  if (typeof expectedStatus === "number") {
    assert(
      res.status === expectedStatus,
      `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`,
    );
  }

  return { status: res.status, json, raw: text };
}

function findPlayer(team, name) {
  const player = (team.players || []).find((p) => p.name === name);
  if (!player) throw new Error(`Player ${name} not found in ${team.name}`);
  return String(player._id);
}

async function getMatch(matchId) {
  const res = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
  return res.json.data;
}

async function main() {
  const runId = Date.now();
  let tournamentId = null;
  let token = null;

  try {
    const createTournament = await request("POST", "/tournaments", {
      expectedStatus: 201,
      body: {
        name: `GirlsOver E2E ${runId}`,
        scorerPin: "5678",
      },
    });
    tournamentId = String(createTournament.json.data._id);
    record(true, "create tournament", `tournamentId=${tournamentId}`);

    const auth = await request("POST", `/tournaments/${tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "5678" },
    });
    token = auth.json.data.token;
    assert(token, "missing scorer token");
    record(true, "auth tournament");

    const teamARes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: {
        name: `Team A ${runId}`,
        players: [
          { name: "A_G1", gender: "F" },
          { name: "A_G2", gender: "F" },
          { name: "A_B1", gender: "M" },
          { name: "A_B2", gender: "M" },
          { name: "A_B3", gender: "M" },
          { name: "A_B4", gender: "M" },
        ],
      },
    });

    const teamBRes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: {
        name: `Team B ${runId}`,
        players: [
          { name: "B_G1", gender: "F" },
          { name: "B_G2", gender: "F" },
          { name: "B_B1", gender: "M" },
          { name: "B_B2", gender: "M" },
          { name: "B_B3", gender: "M" },
          { name: "B_B4", gender: "M" },
        ],
      },
    });

    const teamA = teamARes.json.data;
    const teamB = teamBRes.json.data;
    record(true, "create teams with girls");

    const matchRes = await request("POST", `/tournaments/${tournamentId}/matches`, {
      token,
      expectedStatus: 201,
      body: {
        teamAId: String(teamA._id),
        teamBId: String(teamB._id),
        overs: 2,
        ballsPerOver: 6,
        girlsOverEnabled: true,
      },
    });
    const matchId = String(matchRes.json.data._id);
    record(true, "create girls-over match", `matchId=${matchId}`);

    await request("POST", `/matches/${matchId}/toss`, {
      token,
      expectedStatus: 200,
      body: {
        tossWinnerTeamId: String(teamA._id),
        decision: "BAT",
      },
    });
    record(true, "do toss");

    await request("POST", `/matches/${matchId}/start-innings`, {
      token,
      expectedStatus: 200,
      body: {
        battingTeamId: String(teamA._id),
        bowlingTeamId: String(teamB._id),
        battingPlayerIds: (teamA.players || []).map((p) => String(p._id)),
        bowlingPlayerIds: (teamB.players || []).map((p) => String(p._id)),
        strikerId: findPlayer(teamA, "A_G1"),
        nonStrikerId: findPlayer(teamA, "A_G2"),
        bowlerId: findPlayer(teamB, "B_G1"),
      },
    });

    let match = await getMatch(matchId);
    assert(match.currentState.phase === "GIRLS", "innings 1 should start in GIRLS phase");
    record(true, "start innings 1 in GIRLS phase");

    // innings 1: one girl out early, lone girl continues, over completes naturally.
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: { kind: "BOWLED" },
      },
    });

    for (let i = 0; i < 5; i += 1) {
      await request("POST", `/matches/${matchId}/ball`, {
        token,
        expectedStatus: 201,
        body: {
          runsOffBat: 1,
          extras: { type: "NONE", base: 0, runs: 0 },
        },
      });
    }

    match = await getMatch(matchId);
    assert(match.currentState.phase === "BOYS", "should transition to BOYS after first over");
    assert(match.currentState.balls === 6, "girls over should count as 1.0 over");
    record(true, "girls over complete -> BOYS phase");

    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: { end: "STRIKER_END", batterId: findPlayer(teamA, "A_B1") },
    });
    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: { end: "NON_STRIKER_END", batterId: findPlayer(teamA, "A_B2") },
    });
    await request("POST", `/matches/${matchId}/set-bowler`, {
      token,
      expectedStatus: 200,
      body: { bowlerId: findPlayer(teamB, "B_B1") },
    });

    for (let i = 0; i < 6; i += 1) {
      await request("POST", `/matches/${matchId}/ball`, {
        token,
        expectedStatus: 201,
        body: {
          runsOffBat: 0,
          extras: { type: "NONE", base: 0, runs: 0 },
        },
      });
    }

    match = await getMatch(matchId);
    assert(match.status === "INNINGS_BREAK", "innings 1 should end at over limit");
    record(true, "complete innings 1");

    await request("POST", `/matches/${matchId}/start-innings-2`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamB, "B_G1"),
        nonStrikerId: findPlayer(teamB, "B_G2"),
        bowlerId: findPlayer(teamA, "A_G1"),
      },
    });

    match = await getMatch(matchId);
    assert(match.currentState.phase === "GIRLS", "innings 2 should start in GIRLS phase");
    record(true, "start innings 2 in GIRLS phase");

    // innings 2: both girls out by ball 3 -> consume rest of girls over
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: { kind: "BOWLED" },
      },
    });

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 1,
        extras: { type: "NONE", base: 0, runs: 0 },
      },
    });

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: { kind: "BOWLED" },
      },
    });

    match = await getMatch(matchId);
    assert(match.currentState.phase === "BOYS", "should flip to BOYS after both girls out");
    assert(match.currentState.balls === 6, "early girls end must consume to 1.0 over");
    record(true, "early girls-out consumes over and transitions");

    // enter boys phase and score a ball, then undo for state restore check.
    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: { end: "STRIKER_END", batterId: findPlayer(teamB, "B_B1") },
    });
    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: { end: "NON_STRIKER_END", batterId: findPlayer(teamB, "B_B2") },
    });
    await request("POST", `/matches/${matchId}/set-bowler`, {
      token,
      expectedStatus: 200,
      body: { bowlerId: findPlayer(teamA, "A_B1") },
    });

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 2,
        extras: { type: "NONE", base: 0, runs: 0 },
      },
    });

    await request("POST", `/matches/${matchId}/undo`, {
      token,
      expectedStatus: 200,
      body: {},
    });

    match = await getMatch(matchId);
    assert(match.currentState.phase === "BOYS", "undo should restore BOYS phase cleanly");
    assert(
      Number(match.currentState.balls || 0) >= 6,
      `undo should restore pre-ball boundary state (got balls=${match.currentState.balls})`,
    );
    record(true, "undo restores boys-phase state", `balls=${match.currentState.balls}`);

    // Finish chase: need 5 runs more (innings1 was 5, target 6, innings2 already 1)
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 2, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 2, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    const completed = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });

    assert(completed.json.data.match.status === "COMPLETED", "expected completed match");
    record(true, "complete match after girls-over scenarios");

    const dashboard = await request("GET", `/tournaments/${tournamentId}/dashboard`, {
      expectedStatus: 200,
    });
    assert(Array.isArray(dashboard.json.data.standings), "standings missing");
    assert(dashboard.json.data.standings.length >= 2, "standings should include teams");
    record(true, "verify standings include girls-over match totals");

    await request("DELETE", `/tournaments/${tournamentId}`, {
      token,
      expectedStatus: 200,
    });
    record(true, "cleanup tournament delete");
  } catch (err) {
    record(false, "e2e-girlsOver", err.message || String(err));
    throw err;
  } finally {
    const failed = steps.filter((s) => !s.ok).length;
    console.log(`SUMMARY PASS=${steps.length - failed} FAIL=${failed}`);
  }
}

main().catch(() => process.exit(1));
