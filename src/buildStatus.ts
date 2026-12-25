export type WindowsBuildStatusValue = "queued" | "running" | "success" | "failure" | "cancelled";

export type WindowsBuildStatus = {
  status: WindowsBuildStatusValue;
  phase: string;
  progress: number;
  version: string | null;
};

export type BuildStage = {
  start: number;
  end: number;
  weight: number;
  minWidth: number;
  zh: string;
  en: string;
};

// Five stages including Release Note; segment widths follow measured relative durations.
export const buildStages: readonly BuildStage[] = [
  { start: 0, end: 12, weight: 16, minWidth: 44, zh: "拉取代码", en: "Fetch" },
  { start: 12, end: 18, weight: 20, minWidth: 68, zh: "Release Note", en: "Release Note" },
  { start: 18, end: 68, weight: 270, minWidth: 44, zh: "交叉编译", en: "Compile" },
  { start: 68, end: 82, weight: 40, minWidth: 46, zh: "生成 MSI", en: "Build MSI" },
  { start: 82, end: 100, weight: 32, minWidth: 44, zh: "上传发布", en: "Publish" },
];
export const buildStageCount = buildStages.length;

const labels: Record<WindowsBuildStatusValue, Record<"zh" | "en", string>> = {
  queued: { zh: "排队中", en: "Queued" },
  running: { zh: "构建中", en: "Building" },
  success: { zh: "构建成功", en: "Build succeeded" },
  failure: { zh: "构建失败", en: "Build failed" },
  cancelled: { zh: "已取消", en: "Cancelled" },
};

export function clampBuildProgress(progress: number) {
  if (!Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(100, progress));
}

export function buildProgressFraction(progress: number) {
  return clampBuildProgress(progress) / 100;
}

export function buildSegmentFill(progress: number, index: number) {
  const stage = buildStages[index];
  if (!stage) return 0;
  return Math.max(0, Math.min(1, (clampBuildProgress(progress) - stage.start) / (stage.end - stage.start)));
}

export function buildStageIndex(progress: number) {
  const value = clampBuildProgress(progress);
  for (let index = 0; index < buildStages.length; index += 1) {
    if (value < buildStages[index].end) return index;
  }
  return buildStages.length - 1;
}

export function buildStageLabel(index: number, language: "zh" | "en") {
  return buildStages[index]?.[language] ?? "";
}

export function isBuildActive(status: WindowsBuildStatusValue) {
  return status === "queued" || status === "running";
}

export function buildStatusLabel(status: WindowsBuildStatusValue, language: "zh" | "en") {
  return labels[status]?.[language] ?? status;
}

export function buildStatusText(build: Pick<WindowsBuildStatus, "status" | "progress">, language: "zh" | "en") {
  const label = buildStatusLabel(build.status, language);
  return isBuildActive(build.status) ? `${label} ${Math.round(clampBuildProgress(build.progress))}%` : label;
}

export function buildStatusDetail(build: WindowsBuildStatus, language: "zh" | "en") {
  const lines = [buildStatusText(build, language)];
  if (build.status === "running" && build.phase) lines.push(build.phase);
  if (build.version) lines.push(build.version);
  return lines.join("\n");
}

export function buildArtifactDownloadUrl(version: string | null) {
  if (version && /^[0-9A-Za-z.-]+$/.test(version)) {
    return `https://api.relithy.space/windows-build/artifacts/${encodeURIComponent(`Irio for Windows-${version}.msi`)}`;
  }
  return "https://api.relithy.space/windows-build";
}
