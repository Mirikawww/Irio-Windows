import { fromMarkdown } from "mdast-util-from-markdown";

const visibleCharacter = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u;

type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
};

function hasVisibleContent(node: MarkdownNode): boolean {
  if (node.type === "thematicBreak" || node.type === "image" || node.type === "imageReference") return true;
  if (node.value !== undefined) return visibleCharacter.test(node.value);
  return node.children?.some(hasVisibleContent) ?? false;
}

export function hasComposerContent(markdown: string): boolean {
  // The editor can serialize spaces and line breaks as Markdown character references.
  return visibleCharacter.test(markdown) && hasVisibleContent(fromMarkdown(markdown));
}
