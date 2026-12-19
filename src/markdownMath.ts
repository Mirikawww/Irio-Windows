const displayMathOpen = /^\s*(\\\[|\[)\s*$/;
const displayMathClose = /^\s*(\\\]|\])\s*$/;
const mathCommand = /\\[a-zA-Z]+/;
const codeFence = /^\s*(`{3,}|~{3,})/;

function findDisplayMathClose(lines: string[], start: number): number {
  for (let index = start + 1; index < lines.length; index++) {
    if (codeFence.test(lines[index])) return -1;
    if (displayMathClose.test(lines[index])) return index;
  }

  return -1;
}

export function normalizeDisplayMathDelimiters(markdown: string): string {
  const lines = markdown.split("\n");
  const normalized: string[] = [];
  let fenceCharacter: string | null = null;
  let fenceLength = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = line.match(codeFence)?.[1];
    if (fenceCharacter) {
      normalized.push(line);
      if (fence && fence[0] === fenceCharacter && fence.length >= fenceLength) {
        fenceCharacter = null;
        fenceLength = 0;
      }
      continue;
    }
    if (fence) {
      normalized.push(line);
      fenceCharacter = fence[0];
      fenceLength = fence.length;
      continue;
    }
    if (!displayMathOpen.test(line)) {
      normalized.push(line);
      continue;
    }

    const closingIndex = findDisplayMathClose(lines, index);
    if (closingIndex < 0 || !mathCommand.test(lines.slice(index + 1, closingIndex).join("\n"))) {
      normalized.push(line);
      continue;
    }

    normalized.push("$$", ...lines.slice(index + 1, closingIndex), "$$");
    index = closingIndex;
  }

  return normalized.join("\n");
}
