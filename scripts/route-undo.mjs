import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { cf, api, pages } from "./cloud-cli.mjs";
import { inventory, inverseArgs, reversal } from "./route-journal.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { check: { type: "boolean" }, apply: { type: "boolean" } },
});
assert.ok(
  positionals.length === 1 && !!values.check !== !!values.apply,
  "Use domain:undo --check or --apply JOURNAL",
);
const journal = JSON.parse(readFileSync(positionals[0], "utf8")),
  scope = journal.scope;
assert.equal(journal.version, 1, "Unknown journal format");
const identity = api("zones", "list", "--name", scope.zoneName);
assert.ok(
  identity.some((z) => z.id === scope.zone),
  "The active profile does not own the recorded zone",
);
const plan = () => reversal(journal, inventory(scope));
const changes = plan();
function checkRouting() {
  if (!changes.length || !scope.activation) return;
  const rules = pages(["email-routing", "rules", "list-account", "--zone", scope.zone]);
  const catchAll = api("email-routing", "rules", "catch-all", "get", "--zone", scope.zone);
  assert.ok(
    !rules.some(
      (r) => r.enabled && r.matchers.some((m) => m.value?.endsWith("@" + scope.domain)),
    ) && !(catchAll.enabled && catchAll.actions.some((a) => a.type !== "drop")),
    "Disconnect active receiving rules before undoing Routing DNS",
  );
}
checkRouting();
for (const change of changes) {
  console.log(
    JSON.stringify({ resource: change.id, current: change.after, restore: change.before }),
  );
  cf([...inverseArgs(scope, change), "--dry-run"]);
}
if (scope.activation && changes.some((c) => c.after?.type === "MX")) {
  const unlock = ["email-routing", "dns", "unlock", "--zone", scope.zone, "--name", scope.domain];
  cf([...unlock, "--dry-run"]);
  if (values.apply) {
    checkRouting();
    plan();
    cf(unlock);
  }
}
if (values.apply)
  for (const change of changes) {
    checkRouting();
    if (plan().some((c) => c.id === change.id)) cf(inverseArgs(scope, change));
  }
if (values.apply) assert.equal(plan().length, 0, "Live rollback readback differs");
console.log(changes.length + " changes " + (values.apply ? "restored" : "in preview"));
