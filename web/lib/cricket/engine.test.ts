import { describe, expect, it } from "vitest";
import { replayMatch } from "./engine";
import { ReplayInput } from "./types";

function makeInput(deliveries: ReplayInput["deliveries"]): ReplayInput {
  return {
    config: {
      teamAId: "TEAM_A",
      teamBId: "TEAM_B",
      overs: 2,
      ballsPerOver: 6,
    },
    inningsSetups: {
      1: {
        inningsNo: 1,
        battingTeamId: "TEAM_A",
        bowlingTeamId: "TEAM_B",
        battingPlayerIds: ["A1", "A2", "A3", "A4", "A5", "A6"],
        bowlingPlayerIds: ["B1", "B2", "B3", "B4", "B5", "B6"],
        strikerId: "A1",
        nonStrikerId: "A2",
        currentBowlerId: "B1",
      },
    },
    deliveries,
  };
}

describe("replayMatch", () => {
  it("handles runout +1 with striker end dismissal correctly", () => {
    const snapshot = replayMatch(
      makeInput([
        {
          seq: 1,
          inningsNo: 1,
          runsOffBat: 1,
          extras: { type: "NONE", extraRuns: 0, runsCompleted: 1 },
          wicket: {
            isWicket: true,
            type: "RUN_OUT",
            playerOutId: "A2",
            runoutEnd: "STRIKER_END",
            runsCompleted: 1,
          },
          newBatterId: "A3",
        },
      ]),
    );

    expect(snapshot.innings1.runs).toBe(1);
    expect(snapshot.innings1.wickets).toBe(1);
    expect(snapshot.innings1.legalBalls).toBe(1);
    expect(snapshot.innings1.strikerId).toBe("A3");
    expect(snapshot.innings1.nonStrikerId).toBe("A1");
  });

  it("handles runout +1 with non-striker end dismissal correctly", () => {
    const snapshot = replayMatch(
      makeInput([
        {
          seq: 1,
          inningsNo: 1,
          runsOffBat: 1,
          extras: { type: "NONE", extraRuns: 0, runsCompleted: 1 },
          wicket: {
            isWicket: true,
            type: "RUN_OUT",
            playerOutId: "A1",
            runoutEnd: "NON_STRIKER_END",
            runsCompleted: 1,
          },
          newBatterId: "A3",
        },
      ]),
    );

    expect(snapshot.innings1.runs).toBe(1);
    expect(snapshot.innings1.wickets).toBe(1);
    expect(snapshot.innings1.legalBalls).toBe(1);
    expect(snapshot.innings1.strikerId).toBe("A2");
    expect(snapshot.innings1.nonStrikerId).toBe("A3");
  });

  it("handles wide + runout with no legal ball increment", () => {
    const snapshot = replayMatch(
      makeInput([
        {
          seq: 1,
          inningsNo: 1,
          runsOffBat: 0,
          extras: { type: "WIDE", extraRuns: 2, runsCompleted: 1 },
          wicket: {
            isWicket: true,
            type: "RUN_OUT",
            playerOutId: "A1",
            runoutEnd: "NON_STRIKER_END",
            runsCompleted: 1,
          },
          newBatterId: "A3",
        },
      ]),
    );

    expect(snapshot.innings1.runs).toBe(2);
    expect(snapshot.innings1.wickets).toBe(1);
    expect(snapshot.innings1.legalBalls).toBe(0);
    expect(snapshot.innings1.overs).toBe("0.0");
    expect(snapshot.innings1.strikerId).toBe("A2");
    expect(snapshot.innings1.nonStrikerId).toBe("A3");
  });

  it("handles no-ball + boundary correctly", () => {
    const snapshot = replayMatch(
      makeInput([
        {
          seq: 1,
          inningsNo: 1,
          runsOffBat: 4,
          extras: { type: "NOBALL", extraRuns: 1, runsCompleted: 0 },
        },
      ]),
    );

    expect(snapshot.innings1.runs).toBe(5);
    expect(snapshot.innings1.legalBalls).toBe(0);
    expect(snapshot.innings1.batsmanStats.A1.runs).toBe(4);
    expect(snapshot.innings1.batsmanStats.A1.fours).toBe(1);
    expect(snapshot.innings1.bowlerStats.B1.runs).toBe(5);
    expect(snapshot.innings1.bowlerStats.B1.balls).toBe(0);
  });

  it("applies end-of-over strike swap and bowler change flag", () => {
    const deliveries = Array.from({ length: 6 }).map((_, idx) => ({
      seq: idx + 1,
      inningsNo: 1 as const,
      runsOffBat: 1,
      extras: { type: "NONE" as const, extraRuns: 0, runsCompleted: 1 },
    }));

    const snapshot = replayMatch(makeInput(deliveries));

    expect(snapshot.innings1.legalBalls).toBe(6);
    expect(snapshot.innings1.overs).toBe("1.0");
    expect(snapshot.innings1.needsBowlerChange).toBe(true);
    expect(snapshot.innings1.strikerId).toBe("A2");
    expect(snapshot.innings1.nonStrikerId).toBe("A1");
  });

  it("supports undo by replaying remaining deliveries", () => {
    const firstBall = {
      seq: 1,
      inningsNo: 1 as const,
      runsOffBat: 2,
      extras: { type: "NONE" as const, extraRuns: 0, runsCompleted: 2 },
    };

    const secondBall = {
      seq: 2,
      inningsNo: 1 as const,
      runsOffBat: 1,
      extras: { type: "NONE" as const, extraRuns: 0, runsCompleted: 1 },
    };

    const withTwoBalls = replayMatch(makeInput([firstBall, secondBall]));
    const afterUndo = replayMatch(makeInput([firstBall]));
    const expected = replayMatch(makeInput([firstBall]));

    expect(withTwoBalls.innings1.runs).toBe(3);
    expect(afterUndo.innings1.runs).toBe(2);
    expect(afterUndo.innings1.legalBalls).toBe(1);
    expect(afterUndo.innings1.strikerId).toBe("A1");
    expect(afterUndo).toEqual(expected);
  });
});
