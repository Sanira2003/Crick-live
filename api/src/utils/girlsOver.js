const PHASE_GIRLS = "GIRLS";
const PHASE_BOYS = "BOYS";

function asStringArray(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => (item == null ? "" : String(item)))
    .filter(Boolean);
}

function unique(list) {
  return Array.from(new Set(asStringArray(list)));
}

export function normalizeGender(value) {
  const gender = String(value || "M").trim().toUpperCase();
  return gender === "F" ? "F" : "M";
}

export function normalizeTeamPlayersInput(players) {
  if (!Array.isArray(players)) return [];

  return players
    .map((player) => {
      if (typeof player === "string") {
        const name = player.trim();
        if (!name) return null;
        return { name, gender: "M" };
      }

      if (!player || typeof player !== "object") return null;

      const name =
        typeof player.name === "string" ? player.name.trim() : "";
      if (!name) return null;

      return {
        name,
        gender: normalizeGender(player.gender),
      };
    })
    .filter(Boolean);
}

export function countGirls(players) {
  return normalizeTeamPlayersInput(players).filter((player) => player.gender === "F").length;
}

export function girlsPhaseForMatch(match) {
  return !!match?.girlsOverEnabled ? PHASE_GIRLS : PHASE_BOYS;
}

export function inningsGenderBuckets(innings) {
  const battingPlayerIds = unique(innings?.battingPlayerIds);
  const bowlingPlayerIds = unique(innings?.bowlingPlayerIds);

  const battingMalePlayerIds = unique(
    innings?.battingMalePlayerIds?.length ? innings.battingMalePlayerIds : battingPlayerIds,
  );
  const battingFemalePlayerIds = unique(innings?.battingFemalePlayerIds || []);

  const bowlingMalePlayerIds = unique(
    innings?.bowlingMalePlayerIds?.length ? innings.bowlingMalePlayerIds : bowlingPlayerIds,
  );
  const bowlingFemalePlayerIds = unique(innings?.bowlingFemalePlayerIds || []);

  return {
    battingPlayerIds,
    bowlingPlayerIds,
    battingMalePlayerIds,
    battingFemalePlayerIds,
    bowlingMalePlayerIds,
    bowlingFemalePlayerIds,
  };
}

export function eligibleBattersForPhase(match, phase) {
  const buckets = inningsGenderBuckets(match?.innings);
  if (phase === PHASE_GIRLS && match?.girlsOverEnabled) {
    return buckets.battingFemalePlayerIds;
  }
  return buckets.battingMalePlayerIds;
}

export function eligibleBowlersForPhase(match, phase) {
  const buckets = inningsGenderBuckets(match?.innings);
  if (phase === PHASE_GIRLS && match?.girlsOverEnabled) {
    return buckets.bowlingFemalePlayerIds;
  }
  return buckets.bowlingMalePlayerIds;
}

export function isGirlsPhase(state) {
  return !!state?.girlsOverEnabled && state?.phase === PHASE_GIRLS;
}

export function collectBattedPlayerIds({ records, starts }) {
  const set = new Set();

  if (starts?.strikerId) set.add(String(starts.strikerId));
  if (starts?.nonStrikerId) set.add(String(starts.nonStrikerId));

  for (const record of records || []) {
    if (record?.kind === "BALL") {
      if (record.strikerId) set.add(String(record.strikerId));
      if (record.nonStrikerId) set.add(String(record.nonStrikerId));
      continue;
    }

    if (record?.kind === "SET_BATTER" && record.batterId) {
      set.add(String(record.batterId));
    }
  }

  return set;
}

export function countMaleWickets(records, malePlayerIds) {
  const males = new Set(asStringArray(malePlayerIds));
  if (!males.size) return 0;

  let wickets = 0;
  for (const record of records || []) {
    if (record?.kind !== "BALL") continue;
    const outBatterId = record?.wicket?.outBatterId
      ? String(record.wicket.outBatterId)
      : "";
    if (!outBatterId) continue;
    if (males.has(outBatterId)) wickets += 1;
  }

  return wickets;
}

export { PHASE_GIRLS, PHASE_BOYS };
