// All views use the same zero-based match index and one-based round number.
export type MatchFocus = { round: number; match: number };

export function stageForMatch(size: number, focus: MatchFocus): number {
  if (size < 32) return 0;
  return focus.round > 4 ? size / 16 : Math.floor(focus.match / (16 / 2 ** focus.round));
}

export function matchesInStage(size: number, stage: number): MatchFocus[] {
  const regional = size >= 32 && stage < size / 16;
  const firstRound = size >= 32 && !regional ? 5 : 1;
  const lastRound = regional ? 4 : Math.log2(size);
  const matches: MatchFocus[] = [];
  for (let round = firstRound; round <= lastRound; round++) {
    const count = (regional ? 16 : size) / 2 ** round;
    const offset = regional ? stage * count : 0;
    for (let local = 0; local < count; local++) matches.push({round, match: offset + local});
  }
  return matches;
}

export function firstStageMatch(size: number, stage: number, isPicked: (focus: MatchFocus) => boolean): MatchFocus {
  const matches = matchesInStage(size, stage);
  return matches.find(focus => !isPicked(focus)) ?? matches[0] ?? {round: 1, match: 0};
}
