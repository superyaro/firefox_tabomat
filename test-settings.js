"use strict";

const assert = require("assert/strict");

require("./settings.js");

const {
  SETTINGS_LIMITS,
  TARGET_TAB_POSITIONS,
  compileRoutingRules,
  compileRulePattern,
  findMatchingRuleRoute,
  getRegistrableDomain,
  normalizeSettings
} = globalThis.DomainWindowRouterSettings;

const gitProjectRule = {
  id: "git-projects",
  enabled: true,
  pattern: "https://github.com/gorhill/!/*",
  caseSensitivePath: false
};

const trackIssueRule = {
  id: "youtrack-issues",
  enabled: true,
  pattern: "https://youtrack.jetbrains.com/issue/!-*",
  caseSensitivePath: false
};

assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/gorhill/uBlock"),
    [gitProjectRule]
  ).routeKey,
  "github.com/gorhill/ublock"
);

const compiledGitProjectRules = compileRoutingRules([gitProjectRule]);
assert.equal(compiledGitProjectRules.invalidRules.length, 0);
assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/gorhill/uBlock"),
    compiledGitProjectRules.compiledRules
  ).routeKey,
  "github.com/gorhill/ublock"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/gorhill/uBlock/"),
    [gitProjectRule]
  ).routeKey,
  "github.com/gorhill/ublock"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/gorhill/uBlock/issues"),
    [gitProjectRule]
  ).routeKey,
  "github.com/gorhill/ublock"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/gorhill/uMatrix"),
    [gitProjectRule]
  ).routeKey,
  "github.com/gorhill/umatrix"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://github.com/other/uBlock"),
    [gitProjectRule]
  ),
  null
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://youtrack.jetbrains.com/issue/IDEA-380201/Open-browser-run-configuration-doesnt-launch-the-browser-JBoss-server"),
    [trackIssueRule]
  ).routeKey,
  "youtrack.jetbrains.com/issue/idea"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://youtrack.jetbrains.com/issue/IDEA-380201"),
    [trackIssueRule]
  ).routeKey,
  "youtrack.jetbrains.com/issue/idea"
);

assert.equal(
  findMatchingRuleRoute(
    new URL("https://youtrack.jetbrains.com/issue/WI-12345/Another-title"),
    [trackIssueRule]
  ).routeKey,
  "youtrack.jetbrains.com/issue/wi"
);

assert.equal(getRegistrableDomain("www.heise.de"), "heise.de");

assert.equal(normalizeSettings({}).targetTabPosition, TARGET_TAB_POSITIONS.AFTER_MATCH);
// The old opt-out must no longer survive normalization.
assert.equal(
  Object.hasOwn(normalizeSettings({ neverRouteReloadedTabs: false }), "neverRouteReloadedTabs"),
  false
);
assert.equal(
  normalizeSettings({ targetTabPosition: "beforeMatch" }).targetTabPosition,
  TARGET_TAB_POSITIONS.BEFORE_MATCH
);
assert.equal(
  normalizeSettings({ targetTabPosition: "end" }).targetTabPosition,
  TARGET_TAB_POSITIONS.END
);
assert.equal(
  normalizeSettings({ targetTabPosition: "invalid" }).targetTabPosition,
  TARGET_TAB_POSITIONS.AFTER_MATCH
);

assert.equal(
  normalizeSettings({
    routingRules: Array.from({ length: SETTINGS_LIMITS.maxRoutingRules + 1 }, () => gitProjectRule)
  }).routingRules.length,
  SETTINGS_LIMITS.maxRoutingRules
);

assert.equal(
  compileRulePattern("https://example.com/foo*bar", false).ok,
  false
);

assert.equal(
  compileRulePattern("https://example.com/foo**", false).ok,
  false
);

assert.equal(
  compileRulePattern("https://example.com/!-*", false).ok,
  true
);

console.log("settings tests passed");
