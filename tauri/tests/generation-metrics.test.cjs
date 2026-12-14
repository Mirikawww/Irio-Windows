const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const metrics = {};
const source = fs.readFileSync(path.join(__dirname, "../src/generationMetrics.ts"), "utf8");
new Function("exports", ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)(metrics);

assert.deepEqual(metrics.responseSpeed({ text: "hello", outputTokens: 101, decodeMs: 2000 }), { value: "50.0", estimated: false });
assert.deepEqual(metrics.responseSpeed({ text: "abcdefgh", decodeMs: 1000 }), { value: "1.0", estimated: true });
assert.deepEqual(metrics.responseSpeed({ text: "你好世界你好", elapsedMs: 2000 }), { value: "2.0", estimated: true });
assert.deepEqual(metrics.responseSpeed({ text: "hello", outputTokens: 10, decodeMs: 0, elapsedMs: 2000 }), { value: "5.0", estimated: true });
assert.deepEqual(metrics.responseSpeed({ text: "a", outputTokens: 1, elapsedMs: 1000 }), { value: "1.0", estimated: true });
assert.deepEqual(metrics.responseSpeed({ text: "hello", outputTokens: 0, elapsedMs: 1000 }), { value: "2.0", estimated: true });
assert.equal(metrics.responseSpeed({ text: "", elapsedMs: 1000 }), null);
assert.equal(metrics.responseSpeed({ text: "old message" }), null);
assert.equal(metrics.responseSpeed({ text: "hello", elapsedMs: 0 }), null);
assert.equal(metrics.responseSpeed({ text: "hello", decodeMs: Infinity, elapsedMs: NaN }), null);
console.log("PASS reported usage, missing usage, CJK estimates, buffered replies, single tokens and legacy messages");
