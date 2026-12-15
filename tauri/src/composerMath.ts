import { fromMarkdown } from "mdast-util-from-markdown";
import { mathFromMarkdown } from "mdast-util-math";
import { defaultHandlers } from "mdast-util-to-markdown";
import type { Handle } from "mdast-util-to-markdown";
import { math } from "micromark-extension-math";
import type { Nodes } from "mdast";

export function mathSourceRanges(value: string): { start: number; end: number }[] {
  const root = fromMarkdown(value, { extensions: [math()], mdastExtensions: [mathFromMarkdown()] });
  const ranges: { start: number; end: number }[] = [];
  function visit(node: Nodes) {
    if (node.type === "math" || node.type === "inlineMath") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) ranges.push({ start, end });
    } else if ("children" in node) node.children.forEach(visit);
  }
  visit(root);
  return ranges;
}

export const composerTextHandler: Handle = (node, parent, state, info) => {
  if (node.type !== "text") return defaultHandlers.text(node, parent, state, info);
  const ranges = mathSourceRanges(node.value);
  if (!ranges.length) return defaultHandlers.text(node, parent, state, info);
  let result = "";
  let offset = 0;
  for (const range of ranges) {
    const before = node.value.slice(offset, range.start);
    if (before) result += defaultHandlers.text({ type: "text", value: before }, parent, state, { ...info, before: offset === 0 ? info.before : "$", after: "$" });
    result += node.value.slice(range.start, range.end);
    offset = range.end;
  }
  const after = node.value.slice(offset);
  if (after) result += defaultHandlers.text({ type: "text", value: after }, parent, state, { ...info, before: "$" });
  return result;
};
