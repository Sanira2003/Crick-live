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
  if (!player) {
    throw new Error(`Player ${name} not found in ${team.name}`);
  }
  return String(player._id);
}

async function main() {
  const runId = Date.now();
  let tournamentId = null;
  let token = null;

  try {
    const createTournament = await request("POST", "/tournaments", {
      expectedStatus: 201,
      body: {
        name: `Normal E2E ${runId}`,
        scorerPin: "1234",
      },
    });
    tournamentId = String(createTournament.json.data._id);
    record(true, "create tournament", `tournamentId=${tournamentId}`);

    const auth = await request("POST", `/tournaments/${tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "1234" },
    });
    token = auth.json.data.token;
    assert(token, "missing scorer token");
    record(true, "auth tournament");

    const teamABody = {
      name: `Team A ${runId}`,
      players: [
        { name: "A_G1", gender: "F" },
        { name: "A_G2", gender: "F" },
        { name: "A_B1", gender: "M" },
        { name: "A_B2", gender: "M" },
        { name: "A_B3", gender: "M" },
        { name: "A_B4", gender: "M" },
      ],
    };

    const teamBBody = {
      name: `Team B ${runId}`,
      players: [
        { name: "B_G1", gender: "F" },
        { name: "B_G2", gender: "F" },
        { name: "B_B1", gender: "M" },
        { name: "B_B2", gender: "M" },
        { name: "B_B3", gender: "M" },
        { name: "B_B4", gender: "M" },
      ],
    };

    const teamARes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: teamABody,
    });
    const teamBRes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: teamBBody,
    });

    const teamA = teamARes.json.data;
    const teamB = teamBRes.json.data;
    record(true, "create teams", `${teamA.name} & ${teamB.name}`);

    const matchRes = await request("POST", `/tournaments/${tournamentId}/matches`, {
      token,
      expectedStatus: 201,
      body: {
        teamAId: String(teamA._id),
        teamBId: String(teamB._id),
        overs: 1,
        ballsPerOver: 6,
        girlsOverEnabled: false,
      },
    });
    const matchId = String(matchRes.json.data._id);
    record(true, "create normal match", `matchId=${matchId}`);

    await request("POST", `/matches/${matchId}/toss`, {
      token,
      expectedStatus: 200,
      body: {
        tossWinnerTeamId: String(teamA._id),
        decision: "BAT",
      },
    });
    record(true, "do toss");

    const battingIds = (teamA.players || []).map((p) => String(p._id));
    const bowlingIds = (teamB.players || []).map((p) => String(p._id));

    const invalidStart = await request("POST", `/matches/${matchId}/start-innings`, {
      token,
      expectedStatus: 400,
      body: {
        battingTeamId: String(teamA._id),
        bowlingTeamId: String(teamB._id),
        battingPlayerIds: battingIds,
        bowlingPlayerIds: bowlingIds,
        strikerId: findPlayer(teamA, "A_G1"),
        nonStrikerId: findPlayer(teamA, "A_B1"),
        bowlerId: findPlayer(teamB, "B_B1"),
      },
    });
    assert(invalidStart.json?.ok === false, "girl striker should be rejected in normal match");
    record(true, "backend rejects girl striker in normal mode");

    await request("POST", `/matches/${matchId}/start-innings`, {
      token,
      expectedStatus: 200,
      body: {
        battingTeamId: String(teamA._id),
        bowlingTeamId: String(teamB._id),
        battingPlayerIds: battingIds,
        bowlingPlayerIds: bowlingIds,
        strikerId: findPlayer(teamA, "A_B1"),
        nonStrikerId: findPlayer(teamA, "A_B2"),
        bowlerId: findPlayer(teamB, "B_B1"),
      },
    });
    record(true, "start innings 1");

    const runoutSingle = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 1,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: {
          kind: "RUNOUT",
          outBatterId: findPlayer(teamA, "A_B1"),
          outRole: "STRIKER",
          newBatterEnd: "NON_STRIKER_END",
        },
      },
    });
    const runoutSingleState = runoutSingle.json.data.match.currentState;
    assert(runoutSingleState.wickets === 1, "runout + single should add wicket");
    assert(
      String(runoutSingleState.strikerId) === findPlayer(teamA, "A_B2"),
      "runout should remove selected out batter and keep survivor at correct end",
    );
    assert(
      runoutSingleState.awaiting?.end === "NON_STRIKER_END",
      "runout awaiting end should honor scorer-selected newBatterEnd",
    );
    assert(
      Number(runoutSingleState.strikerStats?.runs || 0) === 0,
      "active striker after runout should be the surviving batter",
    );
    assert(
      String(runoutSingleState.awaiting?.outBatterId || "") ===
        findPlayer(teamA, "A_B1"),
      "runout awaiting out batter should match selected out player",
    );
    assert(
      Number(runoutSingleState.runs || 0) === 1,
      "runout + single should still add scoring runs",
    );
    record(true, "runout + bat single keeps striker and credits run");

    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: {
        end: "NON_STRIKER_END",
        batterId: findPlayer(teamA, "A_B3"),
      },
    });
    record(true, "set batter after runout + single");

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 400,
      body: {
        runsOffBat: 4,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: {
          kind: "RUNOUT",
          outRole: "STRIKER",
          newBatterEnd: "STRIKER_END",
        },
      },
    });
    record(true, "backend rejects runout + boundary");

    const runoutWide = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "WIDE", base: 1, runs: 0 },
        wicket: {
          kind: "RUNOUT",
          outBatterId: findPlayer(teamA, "A_B3"),
          outRole: "NON_STRIKER",
          newBatterEnd: "NON_STRIKER_END",
        },
      },
    });
    assert(runoutWide.json.data.match.currentState.wickets === 2, "runout + wide should add wicket");
    record(true, "runout + wide allowed");

    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: {
        end: "NON_STRIKER_END",
        batterId: findPlayer(teamA, "A_B4"),
      },
    });
    record(true, "set batter after runout + wide");

    const noBall = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 1,
        extras: { type: "NOBALL", base: 1, runs: 0 },
      },
    });
    const noBallState = noBall.json.data.match.currentState;
    const aB2Id = findPlayer(teamA, "A_B2");
    const aB2Stats =
      String(noBallState.strikerId) === aB2Id
        ? noBallState.strikerStats
        : noBallState.nonStrikerStats;
    assert(noBallState.balls === 1, "no-ball should not increase legal ball count");
    assert(
      Number(aB2Stats?.runs || 0) === 1,
      "no-ball run off bat should be added to batter",
    );
    assert(
      Number(aB2Stats?.balls || 0) === 1,
      "no-ball should count as batter ball faced",
    );
    record(true, "no-ball counts batter run and ball faced");

    for (let i = 0; i < 5; i += 1) {
      await request("POST", `/matches/${matchId}/ball`, {
        token,
        expectedStatus: 201,
        body: {
          runsOffBat: 0,
          extras: { type: "NONE", base: 0, runs: 0 },
        },
      });
    }
    const inningsBreak = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(inningsBreak.json.data.status === "INNINGS_BREAK", "expected innings break");
    record(true, "complete innings 1");

    await request("POST", `/matches/${matchId}/start-innings-2`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamB, "B_B1"),
        nonStrikerId: findPlayer(teamB, "B_B2"),
        bowlerId: findPlayer(teamA, "A_B1"),
      },
    });
    record(true, "start innings 2");

    const chaseBallOne = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 4,
        extras: { type: "NONE", base: 0, runs: 0 },
      },
    });
    let completedMatch = chaseBallOne.json.data.match;
    if (completedMatch.status !== "COMPLETED") {
      const chaseBallTwo = await request("POST", `/matches/${matchId}/ball`, {
        token,
        expectedStatus: 201,
        body: {
          runsOffBat: 1,
          extras: { type: "NONE", base: 0, runs: 0 },
        },
      });
      completedMatch = chaseBallTwo.json.data.match;
    }
    assert(completedMatch.status === "COMPLETED", "expected match completed");
    record(true, "complete match");

    const dashboard = await request("GET", `/tournaments/${tournamentId}/dashboard`, {
      expectedStatus: 200,
    });
    assert(Array.isArray(dashboard.json.data.standings), "standings missing");
    assert(dashboard.json.data.standings.length >= 2, "standings should include both teams");
    assert(Array.isArray(dashboard.json.data.topBatters), "top batters missing");
    record(true, "verify dashboard standings/stats");

    await request("DELETE", `/tournaments/${tournamentId}`, {
      token,
      expectedStatus: 200,
    });
    record(true, "cleanup tournament delete");
  } catch (err) {
    record(false, "e2e-normal", err.message || String(err));
    throw err;
  } finally {
    const failed = steps.filter((s) => !s.ok).length;
    console.log(`SUMMARY PASS=${steps.length - failed} FAIL=${failed}`);
  }
}

main().catch(() => process.exit(1));
