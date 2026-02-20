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

async function scoreDot(matchId, token) {
  await request("POST", `/matches/${matchId}/ball`, {
    token,
    expectedStatus: 201,
    body: {
      runsOffBat: 0,
      extras: { type: "NONE", base: 0, runs: 0 },
    },
  });
}

async function main() {
  const runId = Date.now();
  let tournamentId = null;
  let token = null;

  try {
    const createTournament = await request("POST", "/tournaments", {
      expectedStatus: 201,
      body: { name: `SuperOver E2E ${runId}`, scorerPin: "1234" },
    });
    tournamentId = String(createTournament.json.data._id);
    record(true, "create tournament", `tournamentId=${tournamentId}`);

    const auth = await request("POST", `/tournaments/${tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "1234" },
    });
    token = auth.json.data.token;
    record(true, "auth tournament");

    const teamARes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: {
        name: `Team A ${runId}`,
        players: [
          { name: "A_B1", gender: "M" },
          { name: "A_B2", gender: "M" },
          { name: "A_B3", gender: "M" },
          { name: "A_B4", gender: "M" },
          { name: "A_B5", gender: "M" },
          { name: "A_B6", gender: "M" },
        ],
      },
    });
    const teamBRes = await request("POST", `/tournaments/${tournamentId}/teams`, {
      token,
      expectedStatus: 201,
      body: {
        name: `Team B ${runId}`,
        players: [
          { name: "B_B1", gender: "M" },
          { name: "B_B2", gender: "M" },
          { name: "B_B3", gender: "M" },
          { name: "B_B4", gender: "M" },
          { name: "B_B5", gender: "M" },
          { name: "B_B6", gender: "M" },
        ],
      },
    });
    const teamA = teamARes.json.data;
    const teamB = teamBRes.json.data;
    record(true, "create teams");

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
    record(true, "create match", `matchId=${matchId}`);

    await request("POST", `/matches/${matchId}/toss`, {
      token,
      expectedStatus: 200,
      body: { tossWinnerTeamId: String(teamA._id), decision: "BAT" },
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
        strikerId: findPlayer(teamA, "A_B1"),
        nonStrikerId: findPlayer(teamA, "A_B2"),
        bowlerId: findPlayer(teamB, "B_B1"),
      },
    });
    record(true, "start innings 1");

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 1,
        extras: { type: "NONE", base: 0, runs: 0 },
      },
    });
    for (let i = 0; i < 5; i += 1) {
      await scoreDot(matchId, token);
    }
    const inningsBreak = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(inningsBreak.json.data.status === "INNINGS_BREAK", "expected innings break after innings 1");
    record(true, "finish innings 1");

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

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 1,
        extras: { type: "NONE", base: 0, runs: 0 },
      },
    });
    for (let i = 0; i < 5; i += 1) {
      await scoreDot(matchId, token);
    }
    const tiedRegular = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(tiedRegular.json.data.status === "INNINGS_BREAK", "regular tie should move to super-over break");
    assert(tiedRegular.json.data.currentState?.awaitingSuperOverStart, "super over should be pending");
    assert(Number(tiedRegular.json.data.currentState?.superOverRound) === 1, "super over round should be 1");
    record(true, "tie triggers super over pending");

    await request("POST", `/matches/${matchId}/start-super-over`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamB, "B_B1"),
        nonStrikerId: findPlayer(teamB, "B_B2"),
        bowlerId: findPlayer(teamA, "A_B1"),
      },
    });
    const superStartOne = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(superStartOne.json.data.status === "LIVE", "super over innings 1 should start");
    assert(superStartOne.json.data.currentState?.isSuperOver, "state should be super over");
    assert(Number(superStartOne.json.data.currentState?.inningsNo) === 3, "expected innings 3");
    record(true, "start super over round 1 innings 1");

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    for (let i = 0; i < 4; i += 1) {
      await scoreDot(matchId, token);
    }
    const superBreakOne = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(superBreakOne.json.data.status === "INNINGS_BREAK", "super innings 1 should end in break");
    assert(Number(superBreakOne.json.data.currentState?.superOverInningsNo) === 2, "should await super over innings 2");
    record(true, "super over round 1 innings 1 complete");

    await request("POST", `/matches/${matchId}/start-super-over`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamA, "A_B1"),
        nonStrikerId: findPlayer(teamA, "A_B2"),
        bowlerId: findPlayer(teamB, "B_B1"),
      },
    });
    record(true, "start super over round 1 innings 2");

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    for (let i = 0; i < 4; i += 1) {
      await scoreDot(matchId, token);
    }
    const superRoundTwoPending = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(superRoundTwoPending.json.data.status === "INNINGS_BREAK", "tied super over should continue");
    assert(Number(superRoundTwoPending.json.data.currentState?.superOverRound) === 2, "expected round 2");
    assert(Number(superRoundTwoPending.json.data.currentState?.superOverInningsNo) === 1, "round 2 should await innings 1");
    record(true, "tied super over triggers next round");

    await request("POST", `/matches/${matchId}/start-super-over`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamA, "A_B1"),
        nonStrikerId: findPlayer(teamA, "A_B2"),
        bowlerId: findPlayer(teamB, "B_B1"),
      },
    });
    const superRoundTwoStart = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(
      String(superRoundTwoStart.json.data.currentState?.battingTeamId) === String(teamA._id),
      "round 2 first batting should be previous round's second batting team",
    );
    record(true, "round 2 batting order alternates");

    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: { kind: "BOWLED" },
      },
    });
    await request("POST", `/matches/${matchId}/set-batter`, {
      token,
      expectedStatus: 200,
      body: {
        end: "STRIKER_END",
        batterId: findPlayer(teamA, "A_B3"),
      },
    });
    await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: { runsOffBat: 1, extras: { type: "NONE", base: 0, runs: 0 } },
    });
    const superRoundTwoBreak = await request("POST", `/matches/${matchId}/ball`, {
      token,
      expectedStatus: 201,
      body: {
        runsOffBat: 0,
        extras: { type: "NONE", base: 0, runs: 0 },
        wicket: { kind: "BOWLED" },
      },
    });
    assert(
      superRoundTwoBreak.json.data.match.status === "INNINGS_BREAK",
      "super over innings should end at 2 wickets",
    );
    assert(
      Number(superRoundTwoBreak.json.data.match.currentState?.superOverInningsNo) === 2,
      "should now await round 2 innings 2",
    );
    record(true, "super over innings ends at 2 wickets");

    await request("POST", `/matches/${matchId}/start-super-over`, {
      token,
      expectedStatus: 200,
      body: {
        strikerId: findPlayer(teamB, "B_B1"),
        nonStrikerId: findPlayer(teamB, "B_B2"),
        bowlerId: findPlayer(teamA, "A_B1"),
      },
    });
    for (let i = 0; i < 6; i += 1) {
      await scoreDot(matchId, token);
    }
    const completed = await request("GET", `/matches/${matchId}`, { expectedStatus: 200 });
    assert(completed.json.data.status === "COMPLETED", "match should complete after decisive super over");
    assert(
      String(completed.json.data.result?.winnerTeamId) === String(teamA._id),
      "team A should win super over round 2",
    );
    assert(completed.json.data.result?.decidedBySuperOver, "result should indicate super over decision");
    record(true, "complete match via super over winner");

    await request("DELETE", `/tournaments/${tournamentId}`, {
      token,
      expectedStatus: 200,
    });
    record(true, "cleanup tournament delete");
  } catch (err) {
    record(false, "e2e-superOver", err.message || String(err));
    throw err;
  } finally {
    const failed = steps.filter((s) => !s.ok).length;
    console.log(`SUMMARY PASS=${steps.length - failed} FAIL=${failed}`);
  }
}

main().catch(() => process.exit(1));
