import { io } from "socket.io-client";

const BASE = process.env.API_BASE || "http://localhost:4000";

const steps = [];

function record(ok, name, detail = "") {
  steps.push({ ok, name, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(40);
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
  const json = text ? JSON.parse(text) : null;

  if (typeof expectedStatus === "number") {
    assert(
      res.status === expectedStatus,
      `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`,
    );
  }

  return { status: res.status, json, raw: text };
}

async function main() {
  const runId = Date.now();
  let socket = null;
  let token = null;
  let tournamentId = null;

  const events = {
    matchUpdated: 0,
    tournamentUpdated: 0,
  };
  const tournamentChanges = [];

  try {
    socket = io(BASE, {
      transports: ["websocket"],
      timeout: 6000,
    });

    await waitFor(() => socket.connected, "socket connected", 6000);
    record(true, "socket connected", socket.id);

    const tournamentRes = await request("POST", "/tournaments", {
      expectedStatus: 201,
      body: { name: `Socket Test ${runId}`, scorerPin: "1122" },
    });
    tournamentId = String(tournamentRes.json.data._id);

    const auth = await request("POST", `/tournaments/${tournamentId}/auth`, {
      expectedStatus: 200,
      body: { pin: "1122" },
    });
    token = auth.json.data.token;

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

    socket.emit("joinTournament", { tournamentId });
    socket.emit("joinMatch", { matchId });

    socket.on("matchUpdated", (match) => {
      if (String(match?._id) !== String(matchId)) return;
      events.matchUpdated += 1;
    });

    socket.on("tournamentUpdated", (payload) => {
      if (String(payload?.tournamentId || "") !== String(tournamentId)) return;
      events.tournamentUpdated += 1;
      tournamentChanges.push(String(payload?.changed || "null"));
    });

    await sleep(300);

    async function expectDelta(label, minMatch, minTournament, action) {
      const beforeMatch = events.matchUpdated;
      const beforeTournament = events.tournamentUpdated;

      await action();

      if (minMatch > 0) {
        await waitFor(
          () => events.matchUpdated >= beforeMatch + minMatch,
          `${label} matchUpdated`,
        );
      }

      if (minTournament > 0) {
        await waitFor(
          () => events.tournamentUpdated >= beforeTournament + minTournament,
          `${label} tournamentUpdated`,
        );
      }

      record(
        true,
        label,
        `match +${events.matchUpdated - beforeMatch}, tournament +${events.tournamentUpdated - beforeTournament}`,
      );
    }

    await expectDelta("toss write emits", 1, 1, () =>
      request("POST", `/matches/${matchId}/toss`, {
        token,
        expectedStatus: 200,
        body: { tossWinnerTeamId: String(teamA._id), decision: "BAT" },
      }),
    );

    await expectDelta("start innings emits", 1, 1, () =>
      request("POST", `/matches/${matchId}/start-innings`, {
        token,
        expectedStatus: 200,
        body: {
          battingTeamId: String(teamA._id),
          bowlingTeamId: String(teamB._id),
          battingPlayerIds: (teamA.players || []).map((p) => String(p._id)),
          bowlingPlayerIds: (teamB.players || []).map((p) => String(p._id)),
          strikerId: String(teamA.players.find((p) => p.name === "A_B1")._id),
          nonStrikerId: String(teamA.players.find((p) => p.name === "A_B2")._id),
          bowlerId: String(teamB.players.find((p) => p.name === "B_B1")._id),
        },
      }),
    );

    for (let i = 0; i < 6; i += 1) {
      await expectDelta(`ball ${i + 1} emits`, 1, 1, () =>
        request("POST", `/matches/${matchId}/ball`, {
          token,
          expectedStatus: 201,
          body: {
            runsOffBat: 0,
            extras: { type: "NONE", base: 0, runs: 0 },
          },
        }),
      );
    }

    await expectDelta("start innings 2 emits", 1, 1, () =>
      request("POST", `/matches/${matchId}/start-innings-2`, {
        token,
        expectedStatus: 200,
        body: {
          strikerId: String(teamB.players.find((p) => p.name === "B_B1")._id),
          nonStrikerId: String(teamB.players.find((p) => p.name === "B_B2")._id),
          bowlerId: String(teamA.players.find((p) => p.name === "A_B1")._id),
        },
      }),
    );

    await expectDelta("match completion emits", 1, 1, () =>
      request("POST", `/matches/${matchId}/ball`, {
        token,
        expectedStatus: 201,
        body: {
          runsOffBat: 1,
          extras: { type: "NONE", base: 0, runs: 0 },
        },
      }),
    );

    await expectDelta("undo emits", 1, 1, () =>
      request("POST", `/matches/${matchId}/undo`, {
        token,
        expectedStatus: 200,
        body: {},
      }),
    );

    const changed = new Set(tournamentChanges);
    assert(changed.has("matchStatusChanged"), "missing matchStatusChanged tournamentUpdated event");
    assert(changed.has("matchCompleted"), "missing matchCompleted tournamentUpdated event");
    assert(changed.has("undo"), "missing undo tournamentUpdated event");
    record(true, "tournamentUpdated changed types", JSON.stringify(Array.from(changed)));

    await request("DELETE", `/tournaments/${tournamentId}`, {
      token,
      expectedStatus: 200,
    });
    record(true, "cleanup tournament");
  } catch (err) {
    record(false, "socket-listener", err.message || String(err));
    throw err;
  } finally {
    if (socket) {
      socket.removeAllListeners();
      socket.close();
    }
    const failed = steps.filter((s) => !s.ok).length;
    console.log(`SUMMARY PASS=${steps.length - failed} FAIL=${failed}`);
  }
}

main().catch(() => process.exit(1));
