export const updateChannels = ["release", "prerelease", "nightly"] as const;
export type UpdateChannel = (typeof updateChannels)[number];

// Stable maps to release, Beta to prerelease, Nightly to nightly on the update service.
export const updateChannelLabels: Record<UpdateChannel, string> = {
  release: "Stable",
  prerelease: "Beta",
  nightly: "Nightly",
};

export const updateChannelStorageKey = "irio.update.channel.v1";
export const updateChannelChangedEvent = "irio-update-channel-changed";

export function parseUpdateChannel(value: unknown): UpdateChannel {
  return typeof value === "string" && (updateChannels as readonly string[]).includes(value)
    ? value as UpdateChannel
    : "release";
}

export function readStoredUpdateChannel(storage?: Pick<Storage, "getItem"> | null): UpdateChannel {
  try {
    const source = storage === undefined ? (typeof localStorage === "undefined" ? null : localStorage) : storage;
    return parseUpdateChannel(source?.getItem(updateChannelStorageKey));
  } catch {
    return "release";
  }
}

export function writeStoredUpdateChannel(channel: UpdateChannel, storage?: Pick<Storage, "setItem"> | null) {
  try {
    const source = storage === undefined ? (typeof localStorage === "undefined" ? null : localStorage) : storage;
    const next = parseUpdateChannel(channel);
    source?.setItem(updateChannelStorageKey, next);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<UpdateChannel>(updateChannelChangedEvent, { detail: next }));
  } catch {
    // Ignore storage quota or privacy restrictions; selection still applies for this session.
  }
}
