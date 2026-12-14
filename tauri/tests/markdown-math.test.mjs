import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import typescript from "typescript";

const module = { exports: {} };
const sourcePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/markdownMath.ts");
const sourceCode = fs.readFileSync(sourcePath, "utf8");
const compiled = typescript.transpileModule(sourceCode, {
  compilerOptions: { target: typescript.ScriptTarget.ES2022, module: typescript.ModuleKind.CommonJS },
}).outputText;
new Function("module", "exports", compiled)(module, module.exports);
const { normalizeDisplayMathDelimiters } = module.exports;

const source = [
  "Inline $x^2 + y^2 = z^2$",
  "",
  "$$",
  String.raw`\int_0^1 x^2 \, dx = \frac{1}{3}`,
  "$$",
].join("\n");
const bracketMath = [
  "Before",
  "[",
  String.raw`\int_{0}^{\infty} e^{-x^2}\,\mathrm{d}x = \frac{\sqrt{\pi}}{2}`,
  "]",
].join("\n");
const html = renderToStaticMarkup(
  React.createElement(Markdown, {
    remarkPlugins: [remarkGfm, remarkMath],
    rehypePlugins: [rehypeKatex],
  }, `${source}\n\n${normalizeDisplayMathDelimiters(bracketMath)}`),
);

assert.equal((html.match(/class="katex"/g) ?? []).length, 3);
assert.match(html, /<math/);
assert.match(html, /katex-display/);
const standardBracketMath = [String.raw`\[`, String.raw`\alpha^2`, String.raw`\]`].join("\n");
assert.equal(normalizeDisplayMathDelimiters(standardBracketMath), ["$$", String.raw`\alpha^2`, "$$"].join("\n"));
const fencedText = ["```text", "[", String.raw`\alpha`, "]", "```"].join("\n");
assert.equal(normalizeDisplayMathDelimiters(fencedText), fencedText);
console.log("PASS inline and display LaTeX render through KaTeX");
