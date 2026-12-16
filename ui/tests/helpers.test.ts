import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeBase64Utf8,
  encodeBase64Utf8,
  extractCronFromWorkflowYaml,
  normalizeRepoInput,
  parseTargetReposVar,
  updateCronInWorkflowYaml,
} from "../src/lib/helpers.ts";

test("normalizeRepoInput parses full URLs, .git suffixes, and slugs", () => {
  assert.equal(normalizeRepoInput("https://github.com/ritvikindupuri/AssumeBound"), "ritvikindupuri/AssumeBound");
  assert.equal(normalizeRepoInput("https://github.com/ritvikindupuri/my-checkov-policies.git/"), "ritvikindupuri/my-checkov-policies");
  assert.equal(normalizeRepoInput("  ritvikindupuri/secbox "), "ritvikindupuri/secbox");
});

test("UTF-8 base64 round-trip preserves emoji and unicode", () => {
  const sample = "# SecBox Cron ✓\n- cron: \"30 1 * * *\"\n";
  assert.equal(decodeBase64Utf8(encodeBase64Utf8(sample)), sample);
});

test("parseTargetReposVar splits comma and whitespace lists", () => {
  assert.deepEqual(
    parseTargetReposVar("ritvikindupuri/AssumeBound, ritvikindupuri/my-checkov-policies@master\ninvalid"),
    ["ritvikindupuri/AssumeBound", "ritvikindupuri/my-checkov-policies@master"]
  );
});

test("extractCronFromWorkflowYaml & updateCronInWorkflowYaml update cron safely", () => {
  const yaml = "on:\n  schedule:\n    - cron: \"30 1 * * *\"\n";
  assert.equal(extractCronFromWorkflowYaml(yaml), "30 1 * * *");
  const updated = updateCronInWorkflowYaml(yaml, "0 3 * * 1-5");
  assert.equal(extractCronFromWorkflowYaml(updated), "0 3 * * 1-5");
  assert.throws(() => updateCronInWorkflowYaml(yaml, "bad cron"), /exactly 5 fields/);
});
