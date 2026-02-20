import { spawn } from "child_process";
import { createInterface } from "readline";

const BASE = process.env.API_BASE || "http://localhost:4000";

const steps = [];
let socketProc = null;
let socketLines = [];
const socketCounts = {
  socketConnected: 0,
  matchUpdated: 0,
  tournamentUpdated: 0,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function record(ok, name, detail = "") {
  steps.push({ ok, name, detail });
  const prefix = ok ? "PASS" : "FAIL";
  console.log(`${prefix} ${name}${detail ? ` :: ${detail}` : ""}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(predicate, label, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(50);
  }
  throw new Error(`Timeout waiting for ${label}`);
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
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_err) {
    json = { raw: text };
  }

  if (typeof expectedStatus === "number") {
    assert(
      res.status === expectedStatus,
      `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`,
    );
  }

  return { status: res.status, json, raw: text };
}

function startSocketListener(matchId, tournamentId) {
  socketProc = spawn("node", ["tests/socket-listener.js", matchId, tournamentId], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });

  const outRl = createInterface({ input: socketProc.stdout });
  outRl.on("line", (line) => {
    socketLines.push(line);
    console.log(`[socket] ${line}`);

    if (line.startsWith("SOCKET_CONNECTED ")) {
      socketCounts.socketConnected = 1;
    } else if (line.startsWith("MATCH_UPDATED ")) {
      const m = line.match(/^MATCH_UPDATED\s+(\d+)/);
      if (m) socketCounts.matchUpdated = Number(m[1]);
    } else if (line.startsWith("TOURNAMENT_UPDATED ")) {
      const m = line.match(/^TOURNAMENT_UPDATED\s+(\d+)/);
      if (m) socketCounts.tournamentUpdated = Number(m[1]);
    } else if (line.startsWith("COUNTS ")) {
      try {
        const parsed = JSON.parse(line.slice("COUNTS ".length));
        socketCounts.socketConnected = Number(parsed.socketConnected || 0);
        socketCounts.matchUpdated = Number(parsed.matchUpdated || 0);
        socketCounts.tournamentUpdated = Number(parsed.tournamentUpdated || 0);
      } catch (_err) {
        // ignore parse errors
      }
    }
  });

  const errRl = createInterface({ input: socketProc.stderr });
  errRl.on("line", (line) => {
    socketLines.push(`[stderr] ${line}`);
    console.log(`[socket:err] ${line}`);
  });
}

async function stopSocketListener() {
  if (!socketProc) return;
  await new Promise((resolve) => {
    const proc = socketProc;
    socketProc = null;
    proc.once("exit", () => resolve());
    proc.kill("SIGTERM");
    setTimeout(() => {
      if (!proc.killed) proc.kill("SIGKILL");
      resolve();
    }, 1200);
  });
}

async function expectEventDelta({
  label,
  matchDelta,
  tournamentDelta,
  action,
  settleMs = 450,
}) {
  const beforeMatch = socketCounts.matchUpdated;
  const beforeTournament = socketCounts.tournamentUpdated;

  const result = await action();

  if (matchDelta > 0) {
    await waitFor(
      () => socketCounts.matchUpdated >= beforeMatch + matchDelta,
      `${label} matchUpdated`,
      3000,
    );
  } else {
    await sleep(settleMs);
  }

  if (tournamentDelta > 0) {
    await waitFor(
      () => socketCounts.tournamentUpdated >= beforeTournament + tournamentDelta,
      `${label} tournamentUpdated`,
      3000,
    );
  } else {
    await sleep(settleMs);
  }

  const actualMatchDelta = socketCounts.matchUpdated - beforeMatch;
  const actualTournamentDelta = socketCounts.tournamentUpdated - beforeTournament;

  assert(
    actualMatchDelta === matchDelta,
    `${label}: expected matchUpdated +${matchDelta}, got +${actualMatchDelta}`,
  );
  assert(
    actualTournamentDelta === tournamentDelta,
    `${label}: expected tournamentUpdated +${tournamentDelta}, got +${actualTournamentDelta}`,
  );

  return result;
}

async function main() {
  const runId = Date.now();
  const ids = {};

  try {
    const health = await request("GET", "/health", { expectedStatus: 200 });
    assert(health.json?.ok === true, "health response not ok");
    record(true, "GET /health");

    const createTournament = await request("POST", "/tournaments", {
      expectedStatus: 201,
      body: {
        name: `E2E Tournament ${runId}`,
        logoUrl: "http://logo.test/t.png",
        pin: "1234",
      },
    });
    assert(createTournament.json?.ok === true, "tournament create failed");
    ids.tournamentId = createTournament.json.data._id;
    record(true, "POST /tournaments", `tournamentId=${ids.tournamentId}`);

    const auth = await request("POST", `/tournaments/${ids.tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "1234" },
    });
    assert(auth.json?.ok === true, "tournament auth failed");
    ids.token = auth.json.data.token;
    assert(ids.token, "auth token missing");
    record(true, "POST /tournaments/:tid/auth");

    const teamAResp = await request(
      "POST",
      `/tournaments/${ids.tournamentId}/teams`,
      {
        expectedStatus: 201,
        token: ids.token,
        body: {
          name: `Team A ${runId}`,
          logoUrl: "http://logo.test/a.png",
          players: ["A0", "A1", "A2", "A3", "A4", "A5", "A6"],
        },
      },
    );
    assert(teamAResp.json?.ok === true, "team A create failed");
    const teamA = teamAResp.json.data;
    ids.teamAId = teamA._id;
    ids.A0 = teamA.players[0]._id;
    ids.A1 = teamA.players[1]._id;
    ids.A2 = teamA.players[2]._id;
    ids.battingPlayerIds = teamA.players.map((p) => p._id);
    record(true, "POST /tournaments/:tid/teams Team A", `teamAId=${ids.teamAId}`);

    const teamBResp = await request(
      "POST",
      `/tournaments/${ids.tournamentId}/teams`,
      {
        expectedStatus: 201,
        token: ids.token,
        body: {
          name: `Team B ${runId}`,
          logoUrl: "http://logo.test/b.png",
          players: ["B0", "B1", "B2", "B3", "B4", "B5", "B6"],
        },
      },
    );
    assert(teamBResp.json?.ok === true, "team B create failed");
    const teamB = teamBResp.json.data;
    ids.teamBId = teamB._id;
    ids.B0 = teamB.players[0]._id;
    ids.B1 = teamB.players[1]._id;
    ids.bowlingPlayerIds = teamB.players.map((p) => p._id);
    record(true, "POST /tournaments/:tid/teams Team B", `teamBId=${ids.teamBId}`);

    const matchResp = await request(
      "POST",
      `/tournaments/${ids.tournamentId}/matches`,
      {
        expectedStatus: 201,
        token: ids.token,
        body: {
          teamAId: ids.teamAId,
          teamBId: ids.teamBId,
          overs: 2,
          ballsPerOver: 6,
        },
      },
    );
    assert(matchResp.json?.ok === true, "match create failed");
    ids.matchId = matchResp.json.data._id;
    record(true, "POST /tournaments/:tid/matches", `matchId=${ids.matchId}`);

    startSocketListener(ids.matchId, ids.tournamentId);
    await waitFor(() => socketCounts.socketConnected === 1, "socket connection", 5000);
    record(true, "socket connected", `socketConnected=${socketCounts.socketConnected}`);

    await expectEventDelta({
      label: "toss",
      matchDelta: 1,
      tournamentDelta: 0,
      action: async () => {
        const resp = await request("POST", `/matches/${ids.matchId}/toss`, {
          expectedStatus: 200,
          token: ids.token,
          body: { tossWinnerTeamId: ids.teamAId, decision: "BAT" },
        });
        assert(resp.json?.ok === true, "toss failed");
        return resp;
      },
    });
    record(true, "POST /matches/:mid/toss");

    const startInnings = await expectEventDelta({
      label: "start-innings",
      matchDelta: 1,
      tournamentDelta: 1,
      action: async () => {
        const resp = await request("POST", `/matches/${ids.matchId}/start-innings`, {
          expectedStatus: 200,
          token: ids.token,
          body: {
            battingTeamId: ids.teamAId,
            bowlingTeamId: ids.teamBId,
            battingPlayerIds: ids.battingPlayerIds,
            bowlingPlayerIds: ids.bowlingPlayerIds,
            strikerId: ids.A0,
            nonStrikerId: ids.A1,
            bowlerId: ids.B0,
          },
        });
        assert(resp.json?.ok === true, "start-innings failed");
        return resp;
      },
    });
    assert(startInnings.json.data.status === "LIVE", "start innings status not LIVE");
    record(true, "POST /matches/:mid/start-innings");

    const ballSingle = await expectEventDelta({
      label: "ball-single",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 1,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });
    const s1 = ballSingle.json.data.match.currentState;
    assert(s1.runs === 1 && s1.balls === 1, "single score/balls incorrect");
    assert(s1.strikerId === ids.A1 && s1.nonStrikerId === ids.A0, "single strike swap incorrect");
    record(true, "ball single rules");

    const ballWide0 = await expectEventDelta({
      label: "ball-wide-0",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            overthrowRuns: 0,
            extras: { type: "WIDE", base: 1, runs: 0 },
          },
        }),
    });
    const s2 = ballWide0.json.data.match.currentState;
    assert(s2.runs === 2 && s2.balls === 1, "wide base scoring incorrect");
    assert(s2.strikerId === ids.A1 && s2.nonStrikerId === ids.A0, "wide base strike should not swap");
    record(true, "ball wide base=1 runs=0 rules");

    const ballWide1 = await expectEventDelta({
      label: "ball-wide-1",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            overthrowRuns: 0,
            extras: { type: "WIDE", base: 1, runs: 1 },
          },
        }),
    });
    const s3 = ballWide1.json.data.match.currentState;
    assert(s3.runs === 4 && s3.balls === 1, "wide+1 scoring incorrect");
    assert(s3.strikerId === ids.A0 && s3.nonStrikerId === ids.A1, "wide+1 strike swap incorrect");
    record(true, "ball wide+1 strike swap");

    const ballNoBall2 = await expectEventDelta({
      label: "ball-noball-bat2",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 2,
            overthrowRuns: 0,
            extras: { type: "NOBALL", base: 1, runs: 0 },
          },
        }),
    });
    const s4 = ballNoBall2.json.data.match.currentState;
    assert(s4.runs === 7 && s4.balls === 1, "noball bat2 scoring incorrect");
    assert(s4.strikerId === ids.A0 && s4.nonStrikerId === ids.A1, "noball bat2 strike should not swap");
    record(true, "ball noball base=1 bat2 rules");

    const runout = await expectEventDelta({
      label: "ball-runout-nonstriker",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
            wicket: {
              kind: "RUNOUT",
              outRole: "NON_STRIKER",
              newBatterEnd: "NON_STRIKER_END",
            },
          },
        }),
    });
    const s5 = runout.json.data.match.currentState;
    assert(s5.wickets === 1, "runout wicket not counted");
    assert(s5.awaiting?.end === "NON_STRIKER_END", "awaiting not set for non-striker end");
    record(true, "runout + awaiting state");

    await expectEventDelta({
      label: "blocked-ball-awaiting",
      matchDelta: 0,
      tournamentDelta: 0,
      action: async () => {
        const resp = await request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 400,
          token: ids.token,
          body: {
            runsOffBat: 0,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        });
        assert(resp.json?.ok === false, "blocked ball should fail");
        return resp;
      },
    });
    record(true, "blocked when awaiting batter");

    const setBatter = await expectEventDelta({
      label: "set-batter",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-batter`, {
          expectedStatus: 200,
          token: ids.token,
          body: { end: "NON_STRIKER_END", batterId: ids.A2 },
        }),
    });
    assert(setBatter.json.data.currentState.awaiting == null, "set-batter did not clear awaiting");
    record(true, "POST /matches/:mid/set-batter");

    for (let i = 1; i <= 4; i += 1) {
      await expectEventDelta({
        label: `finish-over-dot-${i}`,
        matchDelta: 1,
        tournamentDelta: 0,
        action: () =>
          request("POST", `/matches/${ids.matchId}/ball`, {
            expectedStatus: 201,
            token: ids.token,
            body: {
              runsOffBat: 0,
              overthrowRuns: 0,
              extras: { type: "NONE", base: 0, runs: 0 },
            },
          }),
      });
    }
    const deliveriesAfterOver = await request("GET", `/matches/${ids.matchId}/deliveries?inningsNo=1`, {
      expectedStatus: 200,
    });
    assert(deliveriesAfterOver.json?.ok === true, "deliveries fetch failed");
    record(true, "finish first over");

    await expectEventDelta({
      label: "blocked-ball-awaitingBowler",
      matchDelta: 0,
      tournamentDelta: 0,
      action: async () => {
        const resp = await request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 400,
          token: ids.token,
          body: {
            runsOffBat: 0,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        });
        assert(resp.json?.ok === false, "ball should fail while awaiting bowler");
        return resp;
      },
    });
    record(true, "blocked when awaiting bowler");

    const setBowler = await expectEventDelta({
      label: "set-bowler",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-bowler`, {
          expectedStatus: 200,
          token: ids.token,
          body: { bowlerId: ids.B1 },
        }),
    });
    assert(setBowler.json.data.currentState.awaitingBowler === false, "set-bowler did not clear awaitingBowler");
    record(true, "POST /matches/:mid/set-bowler");

    let breakResp = null;
    for (let i = 1; i <= 6; i += 1) {
      breakResp = await expectEventDelta({
        label: `innings1-second-over-dot-${i}`,
        matchDelta: 1,
        tournamentDelta: i === 6 ? 1 : 0,
        action: () =>
          request("POST", `/matches/${ids.matchId}/ball`, {
            expectedStatus: 201,
            token: ids.token,
            body: {
              runsOffBat: 0,
              overthrowRuns: 0,
              extras: { type: "NONE", base: 0, runs: 0 },
            },
          }),
      });
    }
    assert(breakResp.json.data.match.status === "INNINGS_BREAK", "match did not enter innings break");
    const i1Summary = (breakResp.json.data.match.inningsSummaries || []).find((s) => s.inningsNo === 1);
    assert(!!i1Summary, "innings 1 summary missing");
    ids.innings1Runs = Number(i1Summary.runs);
    record(true, "innings break + summary", `innings1Runs=${ids.innings1Runs}`);

    const startInnings2 = await expectEventDelta({
      label: "start-innings-2",
      matchDelta: 1,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/matches/${ids.matchId}/start-innings-2`, {
          expectedStatus: 200,
          token: ids.token,
          body: {
            strikerId: ids.B0,
            nonStrikerId: ids.B1,
            bowlerId: ids.A0,
          },
        }),
    });
    const s6 = startInnings2.json.data.currentState;
    assert(s6.inningsNo === 2, "innings 2 not started");
    assert(s6.target === ids.innings1Runs + 1, "target is incorrect");
    assert(startInnings2.json.data.innings.current === 2, "innings.current not synced to 2");
    record(true, "POST /matches/:mid/start-innings-2");

    await expectEventDelta({
      label: "innings2-six-1",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 6,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });

    const completeResp = await expectEventDelta({
      label: "innings2-six-2-complete",
      matchDelta: 1,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 6,
            overthrowRuns: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });
    const completedMatch = completeResp.json.data.match;
    assert(completedMatch.status === "COMPLETED", "match should be COMPLETED");
    assert(completedMatch.result?.winnerTeamId === ids.teamBId, "chasing team should win");
    record(true, "match completion + result");

    const dashboard1 = await request("GET", `/tournaments/${ids.tournamentId}/dashboard`, {
      expectedStatus: 200,
    });
    assert(dashboard1.json?.ok === true, "dashboard fetch failed");
    const d1 = dashboard1.json.data;
    assert(Array.isArray(d1.standings) && d1.standings.length >= 2, "standings missing");
    const rowA = d1.standings.find((r) => r.teamId === ids.teamAId);
    const rowB = d1.standings.find((r) => r.teamId === ids.teamBId);
    assert(rowA && rowB, "standings rows missing for teams");
    assert(rowB.points === 2 && rowB.won === 1, "team B standings incorrect after completion");
    assert(rowA.lost === 1, "team A standings incorrect after completion");
    assert(
      Number.isFinite(Number(rowA.netRunRate)) &&
        Number.isFinite(Number(rowB.netRunRate)),
      "NRR values missing/invalid",
    );
    assert(Array.isArray(d1.topBatters), "topBatters missing");
    assert(Array.isArray(d1.topBowlers), "topBowlers missing");
    const batterTeams = new Set((d1.topBatters || []).map((p) => p.teamId));
    const bowlerTeams = new Set((d1.topBowlers || []).map((p) => p.teamId));
    assert(
      batterTeams.has(ids.teamAId) && batterTeams.has(ids.teamBId),
      "topBatters should include both teams",
    );
    assert(
      bowlerTeams.has(ids.teamAId) && bowlerTeams.has(ids.teamBId),
      "topBowlers should include both teams",
    );
    record(true, "GET /tournaments/:tid/dashboard (completed)");

    const undoResp = await expectEventDelta({
      label: "undo",
      matchDelta: 1,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/matches/${ids.matchId}/undo`, {
          expectedStatus: 200,
          token: ids.token,
          body: {},
        }),
    });
    assert(undoResp.json?.ok === true, "undo failed");
    assert(undoResp.json.data.match.status === "LIVE", "undo should move match back to LIVE");
    assert(undoResp.json.data.match.result == null, "undo should clear result");
    record(true, "POST /matches/:mid/undo revert completion");

    const dashboard2 = await request("GET", `/tournaments/${ids.tournamentId}/dashboard`, {
      expectedStatus: 200,
    });
    assert(dashboard2.json?.ok === true, "dashboard after undo failed");
    const d2 = dashboard2.json.data;
    const rowA2 = d2.standings.find((r) => r.teamId === ids.teamAId);
    const rowB2 = d2.standings.find((r) => r.teamId === ids.teamBId);
    assert(rowA2 && rowB2, "standings rows missing after undo");
    assert(rowA2.played === 0 && rowB2.played === 0, "standings should roll back after undo");
    record(true, "GET /tournaments/:tid/dashboard (after undo)");

    console.log("\nFINAL_IDS", JSON.stringify(ids));
    console.log("SOCKET_COUNTS", JSON.stringify(socketCounts));

    const failed = steps.filter((s) => !s.ok).length;
    console.log(`SUMMARY PASS=${steps.length - failed} FAIL=${failed}`);
  } catch (err) {
    record(false, "E2E", err.message);
    throw err;
  } finally {
    await stopSocketListener();
    console.log("SOCKET_LOG_START");
    for (const line of socketLines) {
      console.log(line);
    }
    console.log("SOCKET_LOG_END");
  }
}

main().catch((err) => {
  console.error(`E2E_FAILED ${err.message}`);
  process.exit(1);
});
