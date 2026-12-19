const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const css = fs.readFileSync(path.join(__dirname, "../src/ProviderSettings.css"), "utf8");
function declarations(selector) {
  const start = css.indexOf(selector + " {");
  assert.ok(start >= 0, `Missing selector ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}
function themeColors(rule, property) {
  const value = rule.match(new RegExp(property + ": light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)"));
  assert.ok(value, `Missing explicit theme pair for ${property}`);
  return value.slice(1);
}
function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return rgb.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}
function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const selector = ".provider-delete-dialog .provider-confirm-delete.personal-button";
const normal = declarations(selector);
const foregrounds = themeColors(normal, "color");
for (const [state, rule] of [
  ["normal", normal],
  ["hover", declarations(selector + ":enabled:hover")],
  ["active", declarations(selector + ":enabled:active")],
]) {
  for (const [index, background] of themeColors(rule, "background").entries()) {
    const theme = index === 0 ? "light" : "dark";
    const textRatio = contrast(foregrounds[index], background);
    assert.ok(textRatio >= 4.5, `${theme} ${state} text contrast ${textRatio}`);
    const canvas = index === 0 ? "#ffffff" : "#121212";
    assert.ok(contrast(background, canvas) >= 3, `${theme} ${state} control contrast`);
    console.log(`PASS ${theme} ${state} delete button text contrast ${textRatio.toFixed(2)}:1`);
  }
}
const buttons = declarations(".provider-delete-dialog .personal-button");
assert.ok(buttons.includes("align-items: center;") && buttons.includes("justify-content: center;"));
assert.ok(buttons.includes("min-block-size: 34px;"));
assert.ok(buttons.includes("padding: 5px 8px;"));
assert.ok(!buttons.includes("min-inline-size:"));
assert.ok(declarations(".provider-delete-dialog p").includes("margin: 0;"));
assert.ok(declarations(".provider-delete-dialog .provider-form-actions").includes("margin-block-start: 8px;"));
assert.ok(css.includes("@media (forced-colors: active)"));
console.log("PASS confirmation dialog button alignment, spacing and forced-colors rules");
