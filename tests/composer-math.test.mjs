import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import * as lexical from "lexical";
import * as fromMarkdown from "mdast-util-from-markdown";
import * as mathMdast from "mdast-util-math";
import * as toMarkdown from "mdast-util-to-markdown";
import * as mathSyntax from "micromark-extension-math";
import { importMarkdownToLexical } from "../node_modules/@mdxeditor/editor/dist/importMarkdownToLexical.js";
import { exportMarkdownFromLexical } from "../node_modules/@mdxeditor/editor/dist/exportMarkdownFromLexical.js";
import { MdastRootVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/MdastRootVisitor.js";
import { MdastParagraphVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/MdastParagraphVisitor.js";
import { MdastTextVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/MdastTextVisitor.js";
import { LexicalRootVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/LexicalRootVisitor.js";
import { LexicalParagraphVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/LexicalParagraphVisitor.js";
import { LexicalTextVisitor } from "../node_modules/@mdxeditor/editor/dist/plugins/core/LexicalTextVisitor.js";
const editorApi = { realmPlugin: (config) => config, addImportVisitor$: "visitor", addMdastExtension$: "mdast", addSyntaxExtension$: "syntax" };
const modules = { lexical, "@mdxeditor/editor": editorApi, "mdast-util-from-markdown": fromMarkdown, "mdast-util-math": mathMdast, "mdast-util-to-markdown": toMarkdown, "micromark-extension-math": mathSyntax };
function load(name) {
  const source = fs.readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8");
  const result = {};
  new Function("exports", "require", ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)(result, (id) => modules[id]);
  return result;
}
const { composerTextHandler } = load("composerMath");
let plugin;
load("composerMathPlugin").composerMathPlugin.init({ pubIn(value) { plugin = value; } });
const editor = lexical.createEditor({ onError(error) { throw error; } });
const formula = String.raw`\int_{-\infty}^{+\infty}e^{-x^2}\,dx=\sqrt{\pi}`;
for (const source of ["$$" + formula + "$$", "$" + formula + "$", "Before $x_1=2$ after", "$$\n" + formula + "\n$$"]) {
  editor.update(() => {
    const root = lexical.$getRoot();
    root.clear();
    importMarkdownToLexical({ root, markdown: source, visitors: [MdastRootVisitor, MdastParagraphVisitor, MdastTextVisitor, plugin.visitor], syntaxExtensions: [plugin.syntax], mdastExtensions: [plugin.mdast] });
    const output = exportMarkdownFromLexical({ root, visitors: [LexicalRootVisitor, LexicalParagraphVisitor, LexicalTextVisitor], toMarkdownOptions: { handlers: { text: composerTextHandler } }, toMarkdownExtensions: [], jsxComponentDescriptors: [], jsxIsAvailable: false }).trim();
    assert.equal(output, source);
  }, { discrete: true });
}
assert.equal(toMarkdown.toMarkdown({ type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: "$$" + formula + "$$" }] }] }, { handlers: { text: composerTextHandler } }).trim(), "$$" + formula + "$$");
console.log("PASS LaTeX source survives plain text, editor import/export, inline math and display math");
