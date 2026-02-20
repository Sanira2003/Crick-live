function toNumber(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function toOversFloat(balls, ballsPerOver) {
  const b = toNumber(balls);
  const bpo = toNumber(ballsPerOver);
  if (b <= 0 || bpo <= 0) return 0;
  return b / bpo;
}

function baseRow(team) {
  return {
    teamId: String(team._id),
    teamName: team.name,
    played: 0,
    won: 0,
    lost: 0,
    tie: 0,
    points: 0,
    runsFor: 0,
    ballsFaced: 0,
    oversFaced: 0,
    runsAgainst: 0,
    ballsBowled: 0,
    oversBowled: 0,
    netRunRate: 0,
  };
}

function applyInningsBatting(row, summary) {
  if (!row || !summary) return;
  row.runsFor += toNumber(summary.runs);
  row.ballsFaced += toNumber(summary.balls);
  row.oversFaced += toOversFloat(summary.balls, summary.ballsPerOver);
}

function applyInningsBowling(row, summary) {
  if (!row || !summary) return;
  row.runsAgainst += toNumber(summary.runs);
  row.ballsBowled += toNumber(summary.balls);
  row.oversBowled += toOversFloat(summary.balls, summary.ballsPerOver);
}

export function computeStandings(teams, matches) {
  const map = new Map();
  for (const team of teams || []) {
    map.set(String(team._id), baseRow(team));
  }

  for (const match of matches || []) {
    if (match.status !== "COMPLETED") continue;

    const summaries = match.inningsSummaries || [];
    const i1 = summaries.find((s) => Number(s.inningsNo) === 1);
    const i2 = summaries.find((s) => Number(s.inningsNo) === 2);
    if (!i1 || !i2) continue;

    const i1BatTeamId = String(i1.battingTeamId);
    const i2BatTeamId = String(i2.battingTeamId);
    const i1Batting = map.get(i1BatTeamId);
    const i2Batting = map.get(i2BatTeamId);
    if (!i1Batting || !i2Batting) continue;

    i1Batting.played += 1;
    i2Batting.played += 1;

    applyInningsBatting(i1Batting, i1);
    applyInningsBatting(i2Batting, i2);
    applyInningsBowling(i1Batting, i2);
    applyInningsBowling(i2Batting, i1);

    const winnerTeamId = match.result?.winnerTeamId
      ? String(match.result.winnerTeamId)
      : null;

    if (!winnerTeamId) {
      i1Batting.tie += 1;
      i2Batting.tie += 1;
      i1Batting.points += 1;
      i2Batting.points += 1;
      continue;
    }

    if (winnerTeamId === i1BatTeamId) {
      i1Batting.won += 1;
      i1Batting.points += 2;
      i2Batting.lost += 1;
    } else if (winnerTeamId === i2BatTeamId) {
      i2Batting.won += 1;
      i2Batting.points += 2;
      i1Batting.lost += 1;
    } else {
      i1Batting.tie += 1;
      i2Batting.tie += 1;
      i1Batting.points += 1;
      i2Batting.points += 1;
    }
  }

  const standings = Array.from(map.values()).map((row) => {
    const scoredRate =
      row.oversFaced > 0 ? row.runsFor / row.oversFaced : 0;
    const concededRate =
      row.oversBowled > 0 ? row.runsAgainst / row.oversBowled : 0;

    return {
      ...row,
      netRunRate:
        row.oversFaced > 0 && row.oversBowled > 0
          ? scoredRate - concededRate
          : 0,
    };
  });

  standings.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.netRunRate !== a.netRunRate) return b.netRunRate - a.netRunRate;
    if (b.runsFor !== a.runsFor) return b.runsFor - a.runsFor;
    return a.teamName.localeCompare(b.teamName);
  });

  return standings;
}
