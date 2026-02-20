import { spawn } from "child_process";
import { createInterface } from "readline";

const BASE = process.env.API_BASE || "http://localhost:4000";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin1234";

const steps = [];
let socketProc = null;
const socketLines = [];
const socketCounts = {
  socketConnected: 0,
  matchUpdated: 0,
  tournamentUpdated: 0,
};
const tournamentChanged = [];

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

async function waitFor(predicate, label, timeoutMs = 3500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(50);
  }
  throw new Error(`Timeout waiting for ${label}`);
}

async function request(method, path, { token, body, expectedStatus, headers = {} } = {}) {
  const mergedHeaders = {
    "Content-Type": "application/json",
    ...headers,
  };

  if (token) mergedHeaders.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: mergedHeaders,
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

function startSocketListener() {
  socketProc = spawn("node", ["tests/socket-listener.js"], {
    cwd: process.cwd(),
    stdio: ["pipe", "pipe", "pipe"],
  });

  const outRl = createInterface({ input: socketProc.stdout });
  outRl.on("line", (line) => {
    socketLines.push(line);
    console.log(`[socket] ${line}`);

    if (line.startsWith("SOCKET_CONNECTED ")) {
      socketCounts.socketConnected = 1;
      return;
    }

    if (line.startsWith("MATCH_UPDATED ")) {
      const m = line.match(/^MATCH_UPDATED\s+(\d+)/);
      if (m) socketCounts.matchUpdated = Number(m[1]);
      return;
    }

    if (line.startsWith("TOURNAMENT_UPDATED ")) {
      const m = line.match(/^TOURNAMENT_UPDATED\s+(\d+)\s+changed=(.+)$/);
      if (m) {
        socketCounts.tournamentUpdated = Number(m[1]);
        tournamentChanged.push(String(m[2] || "null"));
      }
      return;
    }

    if (line.startsWith("COUNTS ")) {
      try {
        const parsed = JSON.parse(line.slice("COUNTS ".length));
        socketCounts.socketConnected = Number(parsed.socketConnected || 0);
        socketCounts.matchUpdated = Number(parsed.matchUpdated || 0);
        socketCounts.tournamentUpdated = Number(parsed.tournamentUpdated || 0);
      } catch (_err) {
        // ignore
      }
      return;
    }

    if (line.startsWith("CHANGED ")) {
      try {
        const parsed = JSON.parse(line.slice("CHANGED ".length));
        tournamentChanged.splice(0, tournamentChanged.length, ...(parsed || []));
      } catch (_err) {
        // ignore
      }
    }
  });

  const errRl = createInterface({ input: socketProc.stderr });
  errRl.on("line", (line) => {
    socketLines.push(`[stderr] ${line}`);
    console.log(`[socket:err] ${line}`);
  });
}

function sendSocketCommand(line) {
  if (!socketProc?.stdin || !socketProc.stdin.writable) return;
  socketProc.stdin.write(`${line}\n`);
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
  settleMs = 350,
}) {
  const beforeMatch = socketCounts.matchUpdated;
  const beforeTournament = socketCounts.tournamentUpdated;

  const result = await action();

  if (matchDelta > 0) {
    await waitFor(
      () => socketCounts.matchUpdated >= beforeMatch + matchDelta,
      `${label} matchUpdated`,
      3500,
    );
  } else {
    await sleep(settleMs);
  }

  if (tournamentDelta > 0) {
    await waitFor(
      () => socketCounts.tournamentUpdated >= beforeTournament + tournamentDelta,
      `${label} tournamentUpdated`,
      3500,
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
    startSocketListener();
    await waitFor(() => socketCounts.socketConnected === 1, "socket connected", 5000);
    record(true, "socket connected", `socketConnected=${socketCounts.socketConnected}`);

    const health = await request("GET", "/health", { expectedStatus: 200 });
    assert(health.json?.ok === true, "health response not ok");
    record(true, "GET /health");

    const createTournament = await expectEventDelta({
      label: "create-tournament",
      matchDelta: 0,
      tournamentDelta: 1,
      action: () =>
        request("POST", "/tournaments", {
          expectedStatus: 201,
          body: {
            name: `E2E Tournament ${runId}`,
            scorerPin: "1234",
          },
        }),
    });
    assert(createTournament.json?.ok === true, "tournament create failed");
    ids.tournamentId = createTournament.json.data._id;
    ids.ownerKey = createTournament.json.data.ownerKey;
    assert(ids.ownerKey, "ownerKey missing from create response");
    record(true, "POST /tournaments", `tournamentId=${ids.tournamentId}`);

    sendSocketCommand(`JOIN_TOURNAMENT ${ids.tournamentId}`);
    await sleep(250);

    const auth = await request("POST", `/tournaments/${ids.tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "1234" },
    });
    assert(auth.json?.ok === true, "tournament auth failed");
    ids.token = auth.json.data.token;
    assert(ids.token, "auth token missing");
    record(true, "POST /tournaments/:tid/auth");

    const teamAResp = await request("POST", `/tournaments/${ids.tournamentId}/teams`, {
      expectedStatus: 201,
      token: ids.token,
      body: {
        name: `Team A ${runId}`,
        logoUrl: "http://logo.test/a.png",
        players: ["A0", "A1", "A2", "A3", "A4", "A5", "A6"],
      },
    });
    assert(teamAResp.json?.ok === true, "team A create failed");
    const teamA = teamAResp.json.data;
    ids.teamAId = teamA._id;
    ids.A0 = teamA.players[0]._id;
    ids.A1 = teamA.players[1]._id;
    ids.A2 = teamA.players[2]._id;
    ids.battingPlayerIds = teamA.players.map((p) => p._id);
    record(true, "POST /tournaments/:tid/teams Team A", `teamAId=${ids.teamAId}`);

    const teamBResp = await request("POST", `/tournaments/${ids.tournamentId}/teams`, {
      expectedStatus: 201,
      token: ids.token,
      body: {
        name: `Team B ${runId}`,
        logoUrl: "http://logo.test/b.png",
        players: ["B0", "B1", "B2", "B3", "B4", "B5", "B6"],
      },
    });
    assert(teamBResp.json?.ok === true, "team B create failed");
    const teamB = teamBResp.json.data;
    ids.teamBId = teamB._id;
    ids.B0 = teamB.players[0]._id;
    ids.B1 = teamB.players[1]._id;
    ids.bowlingPlayerIds = teamB.players.map((p) => p._id);
    record(true, "POST /tournaments/:tid/teams Team B", `teamBId=${ids.teamBId}`);

    const matchResp = await expectEventDelta({
      label: "match-create",
      matchDelta: 0,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/tournaments/${ids.tournamentId}/matches`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            teamAId: ids.teamAId,
            teamBId: ids.teamBId,
            overs: 2,
            ballsPerOver: 6,
          },
        }),
    });
    assert(matchResp.json?.ok === true, "match create failed");
    ids.matchId = matchResp.json.data._id;
    record(true, "POST /tournaments/:tid/matches", `matchId=${ids.matchId}`);

    sendSocketCommand(`JOIN_MATCH ${ids.matchId}`);
    await sleep(250);

    await expectEventDelta({
      label: "toss",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/toss`, {
          expectedStatus: 200,
          token: ids.token,
          body: { tossWinnerTeamId: ids.teamAId, decision: "BAT" },
        }),
    });
    record(true, "POST /matches/:mid/toss");

    await expectEventDelta({
      label: "start-innings",
      matchDelta: 1,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/matches/${ids.matchId}/start-innings`, {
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
        }),
    });
    record(true, "POST /matches/:mid/start-innings");

    await expectEventDelta({
      label: "ball-single",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 1,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });

    await expectEventDelta({
      label: "ball-wide-0",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            extras: { type: "WIDE", base: 1, runs: 0 },
          },
        }),
    });

    await expectEventDelta({
      label: "ball-wide-1",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            extras: { type: "WIDE", base: 1, runs: 1 },
          },
        }),
    });

    await expectEventDelta({
      label: "ball-noball-2",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 2,
            extras: { type: "NOBALL", base: 1, runs: 0 },
          },
        }),
    });

    const runout = await expectEventDelta({
      label: "ball-runout",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 201,
          token: ids.token,
          body: {
            runsOffBat: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
            wicket: {
              kind: "RUNOUT",
              outRole: "NON_STRIKER",
              newBatterEnd: "NON_STRIKER_END",
            },
          },
        }),
    });
    assert(runout.json?.ok === true, "runout failed");
    const outBatterId = runout.json.data.match.currentState.awaiting?.outBatterId;
    assert(outBatterId, "runout outBatterId missing");
    record(true, "runout sets awaiting", `outBatterId=${outBatterId}`);

    await expectEventDelta({
      label: "set-batter-out-again-block",
      matchDelta: 0,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-batter`, {
          expectedStatus: 400,
          token: ids.token,
          body: { end: "NON_STRIKER_END", batterId: outBatterId },
        }),
    });
    record(true, "set-batter rejects out batter");

    await expectEventDelta({
      label: "set-batter-valid",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-batter`, {
          expectedStatus: 200,
          token: ids.token,
          body: { end: "NON_STRIKER_END", batterId: ids.A2 },
        }),
    });
    record(true, "set-batter valid");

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
              extras: { type: "NONE", base: 0, runs: 0 },
            },
          }),
      });
    }
    record(true, "finish over 1");

    await expectEventDelta({
      label: "blocked-awaiting-bowler",
      matchDelta: 0,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/ball`, {
          expectedStatus: 400,
          token: ids.token,
          body: {
            runsOffBat: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });
    record(true, "blocked while awaiting bowler");

    const matchViewAtOverEnd = await request("GET", `/matches/${ids.matchId}`, {
      expectedStatus: 200,
    });
    const lastOverBowlerId = matchViewAtOverEnd.json?.data?.currentState?.lastOverBowlerId;
    assert(lastOverBowlerId, "lastOverBowlerId missing");

    await expectEventDelta({
      label: "set-bowler-previous-over-block",
      matchDelta: 0,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-bowler`, {
          expectedStatus: 400,
          token: ids.token,
          body: { bowlerId: lastOverBowlerId },
        }),
    });
    record(true, "set-bowler blocks previous over bowler");

    const nextBowlerId = String(lastOverBowlerId) === String(ids.B0) ? ids.B1 : ids.B0;
    await expectEventDelta({
      label: "set-bowler-valid",
      matchDelta: 1,
      tournamentDelta: 0,
      action: () =>
        request("POST", `/matches/${ids.matchId}/set-bowler`, {
          expectedStatus: 200,
          token: ids.token,
          body: { bowlerId: nextBowlerId },
        }),
    });
    record(true, "set-bowler valid");

    let inningsBreakResp = null;
    for (let i = 1; i <= 6; i += 1) {
      inningsBreakResp = await expectEventDelta({
        label: `innings1-over2-dot-${i}`,
        matchDelta: 1,
        tournamentDelta: i === 6 ? 1 : 0,
        action: () =>
          request("POST", `/matches/${ids.matchId}/ball`, {
            expectedStatus: 201,
            token: ids.token,
            body: {
              runsOffBat: 0,
              extras: { type: "NONE", base: 0, runs: 0 },
            },
          }),
      });
    }
    assert(inningsBreakResp.json.data.match.status === "INNINGS_BREAK", "expected innings break");
    const innings1 = (inningsBreakResp.json.data.match.inningsSummaries || []).find((s) => s.inningsNo === 1);
    assert(innings1, "innings 1 summary missing");
    ids.innings1Runs = Number(innings1.runs);
    record(true, "innings break reached", `innings1Runs=${ids.innings1Runs}`);

    await expectEventDelta({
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
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
    });

    const completed = completeResp.json?.data?.match;
    assert(completed?.status === "COMPLETED", "match should be COMPLETED");
    assert(completed?.result?.completionReason, "completionReason missing");
    assert(completed?.result?.resultText, "resultText missing");
    record(true, "match completion result summary fields");

    const undoResp = await expectEventDelta({
      label: "undo-completed",
      matchDelta: 1,
      tournamentDelta: 1,
      action: () =>
        request("POST", `/matches/${ids.matchId}/undo`, {
          expectedStatus: 200,
          token: ids.token,
          body: {},
        }),
    });
    assert(undoResp.json?.data?.match?.status === "LIVE", "undo should revert to LIVE");
    assert(undoResp.json?.data?.match?.result == null, "undo should clear result");
    record(true, "undo from completed reverts status/result");

    await expectEventDelta({
      label: "delete-tournament-owner",
      matchDelta: 0,
      tournamentDelta: 1,
      action: () =>
        request("DELETE", `/tournaments/${ids.tournamentId}`, {
          expectedStatus: 200,
          token: ids.token,
        }),
    });
    record(true, "DELETE /tournaments/:tid with scorer token");

    const tournamentsAfterDelete = await request("GET", "/tournaments", { expectedStatus: 200 });
    assert(
      !(tournamentsAfterDelete.json.data || []).some((t) => String(t._id) === String(ids.tournamentId)),
      "deleted tournament still listed",
    );

    await request("GET", `/matches/${ids.matchId}`, { expectedStatus: 404 });
    record(true, "owner delete cascade verified");

    const secondCreate = await expectEventDelta({
      label: "create-second-tournament",
      matchDelta: 0,
      tournamentDelta: 1,
      action: () =>
        request("POST", "/tournaments", {
          expectedStatus: 201,
          body: {
            name: `E2E Admin Tournament ${runId}`,
            scorerPin: "9999",
          },
        }),
    });
    const secondTournamentId = secondCreate.json?.data?._id;
    assert(secondTournamentId, "second tournamentId missing");

    sendSocketCommand(`JOIN_TOURNAMENT ${secondTournamentId}`);
    await sleep(200);

    const adminLogin = await request("POST", "/admin/login", {
      expectedStatus: 200,
      body: { password: ADMIN_PASSWORD },
    });
    const adminToken = adminLogin.json?.data?.token;
    assert(adminToken, "admin token missing");
    record(true, "POST /admin/login");

    const adminList = await request("GET", "/admin/tournaments", {
      expectedStatus: 200,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(adminList.json?.ok === true, "admin list failed");
    assert(
      (adminList.json.data || []).some((t) => String(t._id) === String(secondTournamentId)),
      "admin list missing second tournament",
    );
    record(true, "GET /admin/tournaments");

    await expectEventDelta({
      label: "delete-second-super-admin",
      matchDelta: 0,
      tournamentDelta: 1,
      action: () =>
        request("DELETE", `/admin/tournaments/${secondTournamentId}`, {
          expectedStatus: 200,
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
    });
    record(true, "DELETE /admin/tournaments/:tid");

    const tournamentsFinal = await request("GET", "/tournaments", { expectedStatus: 200 });
    assert(
      !(tournamentsFinal.json.data || []).some((t) => String(t._id) === String(secondTournamentId)),
      "super-admin deleted tournament still listed",
    );
    record(true, "super-admin delete verified");

    assert(socketCounts.matchUpdated > 0, "expected matchUpdated events");
    assert(socketCounts.tournamentUpdated > 0, "expected tournamentUpdated events");

    const changedSet = new Set(tournamentChanged);
    assert(changedSet.has("tournamentCreated"), "missing tournamentCreated event");
    assert(changedSet.has("matchCompleted"), "missing matchCompleted event");
    assert(changedSet.has("undo"), "missing undo event");
    assert(changedSet.has("tournamentDeleted"), "missing tournamentDeleted event");
    record(true, "socket changed events validated", JSON.stringify(Array.from(changedSet)));

    console.log("\nFINAL_IDS", JSON.stringify(ids));
    console.log("SOCKET_COUNTS", JSON.stringify(socketCounts));
    console.log("SOCKET_CHANGED", JSON.stringify(tournamentChanged));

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
