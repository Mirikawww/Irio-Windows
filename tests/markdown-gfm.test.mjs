import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

const source = "| 姓名 | 年龄 |\n| --- | ---: |\n| 张三 | 28 |";
const html = renderToStaticMarkup(
  React.createElement(Markdown, { remarkPlugins: [remarkGfm] }, source),
);

assert.match(html, /<table>/);
assert.match(html, /<th>姓名<\/th>/);
assert.match(html, /<td>张三<\/td>/);
console.log("PASS GFM tables render as HTML tables");
