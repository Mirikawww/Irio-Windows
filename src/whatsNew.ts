import releaseManifest from "./releases/whats-new.json";

export type LocalizedText = { zh: string; en: string };
export type ReleaseFeature = { id: string; title: LocalizedText; description: LocalizedText; preview: "conversation" | "providers" | "markdown" };
export type ReleaseStats = { commits?: number | null; issues?: number | null; pullRequests?: number | null };
export type ReleaseActivityKind = "commits" | "issues" | "pullRequests";
export type ReleaseActivityEntry = { id: string; title: string; detail?: string | null; date: string; url: string };
export type ReleaseActivityData = {
  stats: ReleaseStats;
  entries: Record<ReleaseActivityKind, ReleaseActivityEntry[]>;
  fromDate: string;
  toDate: string;
};
export type ReleaseRecord = { version: string };
export type ReleaseNotes = { version: string; activity?: { fromCommit: string; toCommit: string }; features: ReleaseFeature[] };
export type ReleasePage = { kind: "updated" } | { kind: "stats" } | { kind: "feature"; feature: ReleaseFeature } | { kind: "cloud" } | { kind: "notes" };
export const releaseHistory = releaseManifest as ReleaseRecord[];
export const releaseStateKey = "irio.whats-new.state.v1";
export type ReleaseState = { version: string; pending: boolean; previousVersion?: string };

// Semantic versions compare prereleases before the corresponding stable release.
export function compareVersions(first: string, second: string): number | null {
  const parse = (value: string) => /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value);
  const a = parse(first), b = parse(second);
  if (!a || !b) return null;
  for (let index = 1; index <= 3; index++) {
    if (BigInt(a[index]) !== BigInt(b[index])) return BigInt(a[index]) > BigInt(b[index]) ? 1 : -1;
  }
  if (a[4] === b[4]) return 0;
  if (!a[4]) return 1;
  if (!b[4]) return -1;
  const left = a[4].split("."), right = b[4].split(".");
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    if (left[index] === undefined) return -1;
    if (right[index] === undefined) return 1;
    if (left[index] === right[index]) continue;
    const numericA = /^\d+$/.test(left[index]), numericB = /^\d+$/.test(right[index]);
    if (numericA && numericB) return BigInt(left[index]) > BigInt(right[index]) ? 1 : -1;
    if (numericA !== numericB) return numericA ? -1 : 1;
    return left[index] > right[index] ? 1 : -1;
  }
  return 0;
}

export function nextReleaseState(previous: unknown, version: string): ReleaseState {
  if (previous && typeof previous === "object" && "version" in previous && typeof previous.version === "string"
    && "pending" in previous && typeof previous.pending === "boolean") {
    const comparison = compareVersions(version, previous.version);
    if (comparison === 0) {
      const from = "previousVersion" in previous ? previous.previousVersion : null;
      return typeof from === "string" && compareVersions(version, from) === 1
        ? { version, pending: previous.pending, previousVersion: from }
        : { version, pending: previous.pending };
    }
    if (comparison === 1) return { version, pending: true, previousVersion: previous.version };
  }
  return { version, pending: false };
}

export function visibleReleaseStats(stats: ReleaseStats = {}) {
  return (["commits", "issues", "pullRequests"] as const).flatMap((key) => {
    const count = stats[key];
    return typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? [{ key, count }] : [];
  });
}

export function releasePages(release: ReleaseNotes | null, fetchedStats?: ReleaseStats): ReleasePage[] {
  const pages: ReleasePage[] = [{ kind: "updated" }];
  if (!release) pages.push({ kind: "cloud" });
  else {
    const showStats = !!release.activity && (fetchedStats === undefined || visibleReleaseStats(fetchedStats).length > 0);
    if (showStats) pages.push({ kind: "stats" });
    pages.push(...release.features.map((feature): ReleasePage => ({ kind: "feature", feature })));
  }
  pages.push({ kind: "notes" });
  return pages;
}
