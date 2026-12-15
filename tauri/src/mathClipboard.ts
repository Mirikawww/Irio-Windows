export function selectedMathSource(selection: Selection, root: HTMLElement): string | null {
  if (selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0).cloneRange();
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const formulas = Array.from(root.querySelectorAll(".katex"))
    .filter((formula) => range.intersectsNode(formula));
  if (!formulas.length) return null;

  for (const formula of formulas) {
    if (formula.contains(range.startContainer)) range.setStartBefore(formula);
    if (formula.contains(range.endContainer)) range.setEndAfter(formula);
  }
  const fragment = range.cloneContents();
  fragment.querySelectorAll(".assistant-status, .assistant-message-footer, .user-message-meta, .markdown-codeblock-header, button")
    .forEach((element) => element.remove());
  fragment.querySelectorAll(".katex").forEach((formula, index) => {
    const source = formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (source === undefined || source === null) return;
    const display = formula.closest(".katex-display");
    const delimiter = formulas[index].closest(".katex-display") ? "$$" : "$";
    (display ?? formula).replaceWith(document.createTextNode(delimiter + source + delimiter));
  });
  return clipboardText(fragment).replace(/\n+$/, "");
}

function clipboardText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  const text = Array.from(node.childNodes, clipboardText).join("");
  if (!(node instanceof Element)) return text;
  if (node.tagName === "BR") return "\n";
  if (/^(P|DIV|PRE|LI|BLOCKQUOTE|H[1-6]|TR)$/.test(node.tagName)) return text + "\n";
  if (/^(TD|TH)$/.test(node.tagName)) return text + "\t";
  return text;
}
