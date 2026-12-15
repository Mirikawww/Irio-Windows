import { addImportVisitor$, addMdastExtension$, addSyntaxExtension$, realmPlugin } from "@mdxeditor/editor";
import type { Nodes } from "mdast";
import type { MdastImportVisitor } from "@mdxeditor/editor";
import { $createParagraphNode, $createTextNode, $isRootNode } from "lexical";
import { mathFromMarkdown } from "mdast-util-math";
import { math } from "micromark-extension-math";

export const composerMathPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addSyntaxExtension$]: math(),
      [addMdastExtension$]: mathFromMarkdown(),
      [addImportVisitor$]: {
        testNode: (node) => node.type === "math" || node.type === "inlineMath",
        visitNode({ mdastNode, lexicalParent, actions }) {
          if (mdastNode.type !== "math" && mdastNode.type !== "inlineMath") return;
          const block = mdastNode.type === "math";
          const span = (mdastNode.position?.end.offset ?? 0) - (mdastNode.position?.start.offset ?? 0);
          const delimiter = block ? "$$" : "$".repeat(Math.max(1, Math.floor((span - mdastNode.value.length) / 2)));
          const text = delimiter + (block ? "\n" : "") + mdastNode.value + (block ? "\n" : "") + delimiter;
          const node = $createTextNode(text).setFormat(actions.getParentFormatting());
          if ($isRootNode(lexicalParent)) lexicalParent.append($createParagraphNode().append(node));
          else actions.addAndStepInto(node);
        },
      } satisfies MdastImportVisitor<Nodes>,
    });
  },
});
