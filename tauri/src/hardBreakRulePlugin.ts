import { createRootEditorSubscription$, realmPlugin } from "@mdxeditor/editor";
import { $createHorizontalRuleNode } from "@lexical/react/LexicalHorizontalRuleNode";
import {
  $createParagraphNode, $getSelection, $isLineBreakNode, $isParagraphNode,
  $isRangeSelection, $isRootNode, $isTextNode, COMMAND_PRIORITY_HIGH,
  KEY_ENTER_COMMAND, TextNode,
} from "lexical";

const ruleMarker = /^(?:-{3,}|\*{3,}|_{3,})$/;

function convertRule(node: TextNode, requireTrailingSpace: boolean) {
  const paragraph = node.getParent();
  const lineBreak = node.getPreviousSibling();
  const marker = node.getTextContent();
  if (
    !$isParagraphNode(paragraph) || !$isRootNode(paragraph.getParent()) ||
    !$isLineBreakNode(lineBreak) || node.getNextSibling() !== null ||
    !node.isSimpleText() || node.getFormat() !== 0 ||
    (requireTrailingSpace && !marker.endsWith(" ")) || !ruleMarker.test(marker.trimEnd())
  ) return false;

  const rule = $createHorizontalRuleNode();
  const next = $createParagraphNode();
  node.remove();
  lineBreak.remove();
  paragraph.insertAfter(rule);
  rule.insertAfter(next);
  next.selectStart();
  return true;
}

export const hardBreakRulePlugin = realmPlugin({
  init(realm) {
    realm.pub(createRootEditorSubscription$, (editor) => {
      const unregisterTransform = editor.registerNodeTransform(TextNode, (node) => {
        if (editor.isComposing()) return;
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
        if (selection.anchor.key === node.getKey() && selection.anchor.offset === node.getTextContentSize()) {
          convertRule(node, true);
        }
      });
      const unregisterEnter = editor.registerCommand(KEY_ENTER_COMMAND, (event) => {
        if (!event?.shiftKey || event.isComposing || editor.isComposing()) return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
        const node = selection.anchor.getNode();
        if (!$isTextNode(node) || selection.anchor.offset !== node.getTextContentSize() || !convertRule(node, false)) return false;
        event.preventDefault();
        return true;
      }, COMMAND_PRIORITY_HIGH);
      return () => {
        unregisterTransform();
        unregisterEnter();
      };
    });
  },
});
