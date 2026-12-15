const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const source = fs.readFileSync(path.join(__dirname, "../src/App.tsx"), "utf8");
const ast = ts.createSourceFile("App.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let clickHandler;
function visit(node) {
  if (ts.isJsxOpeningElement(node)) {
    const attributes = node.attributes.properties;
    const className = attributes.find((attribute) => attribute.name?.getText(ast) === "className");
    if (className?.initializer?.text === "composer-send") {
      clickHandler = attributes.find((attribute) => attribute.name?.getText(ast) === "onClick").initializer.expression;
    }
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert(clickHandler, "Composer action must have a click handler");
const compiled = ts.transpileModule("const handler = " + clickHandler.getText(ast) + ";", {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const pendingConversations = new Set(["chat"]);
let prevented = false;
let stopped = 0;
const handler = new Function("pendingConversations", "conversation", "stopCurrentGeneration", compiled + "\nreturn handler;")(
  pendingConversations, { id: "chat" }, () => {
    assert(prevented, "Cancel click submission before stopping changes the button type");
    pendingConversations.delete("chat");
    stopped++;
  },
);
handler({ preventDefault() { prevented = true; } });
assert.equal(stopped, 1);
assert.equal(prevented, true);
prevented = false;
handler({ preventDefault() { prevented = true; } });
assert.equal(stopped, 1);
assert.equal(prevented, false, "Normal send clicks retain form submission");
console.log("PASS stop cancels default submission before changing button type and send remains available");
