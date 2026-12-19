const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../node_modules/typescript");
const source = fs.readFileSync(path.join(__dirname, "../src/PersonalSettings.tsx"), "utf8");
const ast = ts.createSourceFile("PersonalSettings.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "PersonalSettings");
const saveFunction = component.body.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "save");
const compile = (text) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
let alert;
function visit(node) {
  if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(ast) === "Alert") alert = node;
  ts.forEachChild(node, visit);
}
visit(component);
assert.ok(alert, "Personal settings uses the shared Alert component");
assert.ok(!source.includes("personal-notice"), "No error notice remains below the card");
assert.ok(!source.includes("personal-name-save-hint"), "Input save status labels are removed");
assert.ok(!source.includes("savingFields"), "Presentation-only saving state is removed");
assert.ok(!source.includes('result: "saved" }'), "Successful text saves do not create notices");
const attribute = (name) => alert.attributes.properties.find((node) => node.name?.text === name).initializer.expression.getText(ast);
const noticesFor = new Function("notice", "copy", compile("return " + attribute("notices")));
const dismissWith = new Function("setNotice", compile("return " + attribute("onDismiss")));
async function main() {
  let notice = null;
  let sequence = 0;
  let writes = 0;
  let busy = false;
  const setNotice = (value) => { notice = typeof value === "function" ? value(notice) : value; };
  const save = new Function("setBusy", "setNotice", "beginProfileWrite", "endProfileWrite", "crypto",
    compile(saveFunction.getText(ast)) + "\nreturn save;")(
    (value) => { busy = value; }, setNotice, () => { writes++; }, () => { writes--; },
    { randomUUID: () => `notice-${++sequence}` },
  );
  const copy = { saved: "Saved", failed: "Could not save", invalid: "Invalid image" };
  await save("avatar", async () => {});
  assert.deepEqual(noticesFor(notice, copy), [], "Successful avatar save stays silent");
  await save("avatar", async () => "invalid");
  const first = notice;
  assert.deepEqual(noticesFor(notice, copy), [{ id: first.id, kind: "invalid", message: copy.invalid }]);
  await save("avatar", async () => "invalid");
  assert.notEqual(notice.id, first.id, "Repeated errors get fresh Alert identifiers");
  const second = notice;
  dismissWith(setNotice)(first.id);
  assert.equal(notice, second, "An earlier alert cannot dismiss a newer error");
  dismissWith(setNotice)(second.id);
  assert.equal(notice, null, "Closing the current alert clears it");
  for (const field of ["avatar", "gender"]) {
    await save(field, async () => { throw new Error("save failed"); });
    assert.equal(noticesFor(notice, copy)[0].message, copy.failed);
  }
  for (const field of ["name", "email", "occupation"]) {
    assert.equal(noticesFor({ id: field, field, result: "failed" }, copy)[0].kind, "failed");
    assert.deepEqual(noticesFor({ id: field, field, result: "saved" }, copy), [], "Success must not appear as an Alert");
  }
  assert.equal(busy, false);
  assert.equal(writes, 0);
  console.log("PASS profile errors use Alert, repeated failures have fresh IDs, stale dismissal is safe, and successful saves stay out of Alert");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
