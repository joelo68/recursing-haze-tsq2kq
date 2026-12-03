import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(
  new URL("../functions/package.json", import.meta.url)
);
const { FieldValue } = require("firebase-admin/firestore");

test("Activity writers use the actual Firestore Admin SDK timestamp API", () => {
  assert.equal(typeof FieldValue.serverTimestamp, "function");
  assert.ok(FieldValue.serverTimestamp());

  for (const name of [
    "activityPlanAuthority.js",
    "activityQuantityAuthority.js",
  ]) {
    const source = readFileSync(
      new URL(`../functions/${name}`, import.meta.url),
      "utf8"
    );

    assert.match(source, /FieldValue\.serverTimestamp\(\)/);
    assert.doesNotMatch(source, /admin\.firestore\.FieldValue/);
  }
});
