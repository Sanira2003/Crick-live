// Cricket scoring utilities

export interface PlayerStats {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface BowlerStats {
  overs: number;
  balls: number;
  runs: number;
  wickets: number;
  economy: number;
}

export function calculateStrikeRate(runs: number, balls: number): number {
  if (balls === 0) return 0;
  return (runs / balls) * 100;
}

export function calculateEconomy(runs: number, balls: number): number {
  if (balls === 0) return 0;
  return (runs / balls) * 6; // Economy per 6 balls (1 over)
}

export function formatOvers(balls: number, ballsPerOver: number): string {
  const overs = Math.floor(balls / ballsPerOver);
  const remainingBalls = balls % ballsPerOver;
  return `${overs}.${remainingBalls}`;
}

export function shouldRotateStrike(runs: number): boolean {
  return runs % 2 === 1; // Rotate on odd runs (1, 3, 5)
}

export function isOverComplete(
  ballsInOver: number,
  ballsPerOver: number,
): boolean {
  return ballsInOver >= ballsPerOver;
}

export function calculateNRR(
  runsScored: number,
  oversScored: number,
  runsConceded: number,
  oversConceded: number,
): number {
  if (oversScored === 0 || oversConceded === 0) return 0;
  const runRate = runsScored / oversScored;
  const concededRate = runsConceded / oversConceded;
  return runRate - concededRate;
}

export function determineWinner(
  team1Runs: number,
  team1Wickets: number,
  team2Runs: number,
  team2Wickets: number,
  team1Name: string,
  team2Name: string,
): { winner: string | null; result: string } {
  if (team1Runs > team2Runs) {
    const margin = team1Runs - team2Runs;
    return {
      winner: team1Name,
      result: `${team1Name} won by ${margin} runs`,
    };
  } else if (team2Runs > team1Runs) {
    const wicketsRemaining = 10 - team2Wickets;
    return {
      winner: team2Name,
      result: `${team2Name} won by ${wicketsRemaining} wickets`,
    };
  } else {
    return {
      winner: null,
      result: "Match Tied",
    };
  }
}

export function getMatchStatus(
  currentInnings: number,
  innings1Complete: boolean,
  innings2Complete: boolean,
): "not-started" | "innings-1" | "innings-break" | "innings-2" | "completed" {
  if (!innings1Complete) return "innings-1";
  if (innings1Complete && !innings2Complete && currentInnings === 1)
    return "innings-break";
  if (innings1Complete && !innings2Complete && currentInnings === 2)
    return "innings-2";
  if (innings2Complete) return "completed";
  return "not-started";
}

export function calculateTarget(runs: number): number {
  return runs + 1;
}

export function calculateRequiredRunRate(
  target: number,
  currentRuns: number,
  ballsRemaining: number,
): number {
  if (ballsRemaining === 0) return 0;
  const runsNeeded = target - currentRuns;
  return (runsNeeded / ballsRemaining) * 6; // Per over
}
