import { DELVE_PROFILES } from '../content/delves';
import { simulateDelves, type DelveSimulation, type Distribution } from '../delves/simulate-delves';

function percent(count: number, total: number): string {
  return total ? `${((count / total) * 100).toFixed(1)}% (${count}/${total})` : '—';
}

function stats(value: Distribution | null): string {
  return value ? `${value.min} / ${value.median} / ${value.p90} / ${value.max}` : '—';
}

function print(report: DelveSimulation): void {
  const { profileId, seeds, treasure, novice, current, proposal } = report;
  console.log(`\n${profileId} · ${seeds} seeds (min / median / P90 / max)`);
  console.table(
    report.levels.map((level) => ({
      level: level.kind,
      boards: level.boards,
      squads: stats(level.squads),
      steps: stats(level.steps),
      Will: stats(level.will),
      attempts: stats(level.attempts),
      fallbacks: level.fallbacks,
    })),
  );
  console.table({
    'Levels per delve (levels: delves)': report.levelCounts
      .map(({ levels, delves }) => `${levels}: ${delves}`)
      .join(', '),
    'Chests per cave': percent(treasure.chests, treasure.caveLevels),
    'Guarded among cave chests': percent(treasure.guardedChests, treasure.chests),
    'Keys per cave': percent(treasure.keys, treasure.caveLevels),
    'Delves with a guarded chest': percent(treasure.delvesWithGuardedChest, seeds),
    'Delves with a key': percent(treasure.delvesWithKey, seeds),
    'Nominal Will from entrance to boss': stats(report.totalWill),
    'Nominal Will for the novice round trip': stats(novice.roundTripWill),
    'REQ-DELVE-019 (novice)': `${percent(novice.completed, seeds)} at ${novice.budget} Will, target ${novice.target * 100}%`,
    'Within current willTarget': percent(current.withinTarget, seeds),
    'recommendedCapacity (current → proposed)': `${current.recommendedCapacity} → ${proposal.recommendedCapacity}`,
    'willTarget (current → proposed)': `${current.willTarget.join('–')} → ${proposal.willTarget.join('–')}`,
  });
}

const seeds = process.argv[2] === undefined ? 500 : Number(process.argv[2]);
for (const { id } of DELVE_PROFILES) print(simulateDelves(id, { seeds }));
