/** The parts of an automation scenario the scenario dropdown needs. */
export interface ScenarioOption {
  key: string;
  feature: string;
  title: string;
  layer: 'UI' | 'API';
}

export interface ScenarioGroup<T extends ScenarioOption> {
  label: string;
  options: T[];
}

/** Feature names compare without regard to letter case or repeated spaces. */
const normalise = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Groups the allowlisted scenarios for the test case form's dropdown. Every
 * scenario is always offered; the ones whose feature matches the test case's
 * feature (ignoring case and spacing) come first. `matched` is false when a
 * feature was typed but no scenario belongs to it, so the form can say so.
 */
export function groupScenarioOptions<T extends ScenarioOption>(
  scenarios: readonly T[],
  feature: string,
): { groups: ScenarioGroup<T>[]; matched: boolean } {
  if (scenarios.length === 0) return { groups: [], matched: false };
  const wanted = normalise(feature);

  const byFeature = new Map<string, ScenarioGroup<T>>();
  for (const s of scenarios) {
    const group = byFeature.get(s.feature) ?? { label: s.feature, options: [] };
    group.options.push(s);
    byFeature.set(s.feature, group);
  }
  const groups = [...byFeature.values()];
  const first = wanted ? groups.find((g) => normalise(g.label) === wanted) : undefined;
  const rest = groups.filter((g) => g !== first).sort((a, b) => a.label.localeCompare(b.label));

  return { groups: first ? [first, ...rest] : rest, matched: !wanted || !!first };
}
