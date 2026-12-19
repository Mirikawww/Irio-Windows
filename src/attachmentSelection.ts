export const maxChatAttachments = 15;

export type AttachmentFeedback = {
  limit: boolean;
  overflow: boolean;
  duplicate: boolean;
  readError: boolean;
};

const comparisonChunkSize = 1024 * 1024;

async function hasSameContent(file: File, other: File) {
  if (file.size !== other.size) return false;

  for (let offset = 0; offset < file.size; offset += comparisonChunkSize) {
    const end = offset + comparisonChunkSize;
    const [left, right] = await Promise.all([
      file.slice(offset, end).arrayBuffer(),
      other.slice(offset, end).arrayBuffer(),
    ]);
    const bytes = new Uint8Array(right);
    if (!new Uint8Array(left).every((byte, index) => byte === bytes[index])) return false;
  }

  return true;
}

export async function selectAttachments(existing: File[], selected: File[]) {
  const accepted: File[] = [];
  let duplicate = false;
  let overflow = false;
  let readError = false;

  for (const file of selected) {
    let match = false;
    try {
      for (const other of [...existing, ...accepted]) {
        if (await hasSameContent(file, other)) {
          match = true;
          break;
        }
      }
    } catch {
      readError = true;
      continue;
    }
    if (match) {
      duplicate = true;
    } else if (existing.length + accepted.length >= maxChatAttachments) {
      overflow = true;
    } else {
      accepted.push(file);
    }
  }

  return { accepted, overflow, duplicate, readError };
}
