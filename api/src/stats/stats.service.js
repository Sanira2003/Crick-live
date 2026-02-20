function toNumber(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function buildPlayerMeta(teams) {
  const map = new Map();

  for (const team of teams || []) {
    for (const player of team.players || []) {
      map.set(String(player._id), {
        playerId: String(player._id),
        playerName: player.name,
        teamId: String(team._id),
        teamName: team.name,
      });
    }
  }

  return map;
}

function batterRow(meta, playerId) {
  return {
    playerId,
    playerName: meta?.playerName || `Player ${playerId}`,
    teamId: meta?.teamId || null,
    teamName: meta?.teamName || null,
    runs: 0,
    fours: 0,
    sixes: 0,
  };
}

function bowlerRow(meta, playerId) {
  return {
    playerId,
    playerName: meta?.playerName || `Player ${playerId}`,
    teamId: meta?.teamId || null,
    teamName: meta?.teamName || null,
    wickets: 0,
    runsConceded: 0,
    oversBowled: 0,
    economy: 0,
  };
}

export function computeTopStats(teams, matches, deliveries) {
  const playerMeta = buildPlayerMeta(teams);
  const ballsPerOverByMatchId = new Map(
    (matches || []).map((m) => [String(m._id), toNumber(m.ballsPerOver) || 6]),
  );

  const batters = new Map();
  const bowlers = new Map();
  const extrasSummary = {
    total: 0,
    wide: 0,
    noball: 0,
    bye: 0,
    legBye: 0,
  };

  for (const delivery of deliveries || []) {
    if (delivery.kind !== "BALL") continue;

    const matchId = String(delivery.matchId);
    const bpo = ballsPerOverByMatchId.get(matchId) || 6;

    const runsOffBat = toNumber(delivery.runsOffBat);
    const overthrowRuns = toNumber(delivery.overthrowRuns);
    const extrasBase = toNumber(delivery.extras?.base);
    const extrasRuns = toNumber(delivery.extras?.runs);
    const extrasType = String(delivery.extras?.type || "NONE");

    const totalRuns = runsOffBat + overthrowRuns + extrasBase + extrasRuns;
    const batterRuns = runsOffBat + overthrowRuns;

    const strikerId = delivery.strikerId ? String(delivery.strikerId) : null;
    if (strikerId) {
      if (!batters.has(strikerId)) {
        batters.set(
          strikerId,
          batterRow(playerMeta.get(strikerId), strikerId),
        );
      }

      const batter = batters.get(strikerId);
      batter.runs += batterRuns;

      if (batterRuns === 4) batter.fours += 1;
      if (batterRuns === 6) batter.sixes += 1;
    }

    const bowlerId = delivery.bowlerId ? String(delivery.bowlerId) : null;
    if (bowlerId) {
      if (!bowlers.has(bowlerId)) {
        bowlers.set(
          bowlerId,
          bowlerRow(playerMeta.get(bowlerId), bowlerId),
        );
      }

      const bowler = bowlers.get(bowlerId);
      bowler.runsConceded += totalRuns;
      if (delivery.legal) {
        bowler.oversBowled += 1 / bpo;
      }
      if (delivery.wicket?.creditedToBowler) {
        bowler.wickets += 1;
      }
    }

    const extrasTotal = extrasBase + extrasRuns;
    extrasSummary.total += extrasTotal;
    if (extrasType === "WIDE") extrasSummary.wide += extrasTotal;
    if (extrasType === "NOBALL") extrasSummary.noball += extrasTotal;
    if (extrasType === "BYE") extrasSummary.bye += extrasTotal;
    if (extrasType === "LEG_BYE") extrasSummary.legBye += extrasTotal;
  }

  const topBatters = Array.from(batters.values())
    .sort((a, b) => {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (b.sixes !== a.sixes) return b.sixes - a.sixes;
      if (b.fours !== a.fours) return b.fours - a.fours;
      return a.playerName.localeCompare(b.playerName);
    })
    .slice(0, 10);

  const topBowlers = Array.from(bowlers.values())
    .map((b) => ({
      ...b,
      economy: b.oversBowled > 0 ? b.runsConceded / b.oversBowled : 0,
    }))
    .sort((a, b) => {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (a.economy !== b.economy) return a.economy - b.economy;
      return a.playerName.localeCompare(b.playerName);
    })
    .slice(0, 10);

  return { topBatters, topBowlers, extrasSummary };
}
