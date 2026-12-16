"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./settings.js");
const { compileRulePattern, compileRoutingRules, findMatchingRuleRoute } = globalThis.DomainWindowRouterSettings;

function route(pattern, url, caseSensitivePath = false) {
  const compiled = compileRoutingRules([{ id: "host-rule", pattern, caseSensitivePath }]);
  assert.deepEqual(compiled.invalidRules, [], `Valid pattern: ${pattern}`);
  return findMatchingRuleRoute(new URL(url), compiled.compiledRules)?.routeKey ?? null;
}

for (const subdomain of ["dev", "test", "stage", "www"]) {
  test(`fixed domain: ${subdomain} has its own host group`, () => {
    const host = `${subdomain}.staatsballett-berlin.de`;
    assert.equal(route("https://!.staatsballett-berlin.de/*", `https://${host}/a/b`), host);
  });
}

for (const host of ["dev.staatsballett-berlin.de", "test.staatsballett-berlin.de", "dev.other-project.de", "test.other-project.de", "dev.project.co.uk"]) {
  test(`generic host: preserve full hostname ${host}`, () => {
    assert.equal(route("https://!.*/*", `https://${host}/some/page`), host);
    assert.equal(route("https://!.*/*", `http://${host}/another/page`), host);
  });
}

test("host capture consumes exactly one nonempty DNS label", () => {
  for (const host of ["staatsballett-berlin.de", "api.dev.staatsballett-berlin.de", "dev.staatsballett-berlin.de.evil.example", "dev..staatsballett-berlin.de"]) {
    assert.equal(route("https://!.staatsballett-berlin.de/*", `https://${host}/`), null);
  }
});

test("trailing host wildcard consumes one or more nonempty labels", () => {
  assert.equal(route("https://dev.*/*", "https://dev.project.de/"), "dev.project.de");
  assert.equal(route("https://dev.*/*", "https://dev.project.co.uk/"), "dev.project.co.uk");
  assert.equal(route("https://dev.*/*", "https://test.project.de/"), null);
  assert.equal(route("https://dev.*/*", "https://dev/"), null);
  assert.equal(route("https://dev.*/*", "https://dev../"), null);
});

test("generic host rules keep www and the bare domain in separate groups", () => {
  assert.equal(route("https://!.*/*", "https://www.example.com/"), "www.example.com");
  assert.equal(route("https://!.*/*", "https://example.com/"), "example.com");
});

test("host matching normalizes case, trailing dots and international domain names", () => {
  assert.equal(route("https://!.EXAMPLE.com/*", "https://DEV.example.COM./"), "dev.example.com");
  assert.equal(route("https://!.bücher.de/*", "https://test.bücher.de/"), "test.xn--bcher-kva.de");
});

test("host captures combine with existing path captures", () => {
  const pattern = "https://!.example.com/projects/!/*";
  assert.equal(route(pattern, "https://dev.example.com/projects/Alpha/issues"), "dev.example.com/projects/alpha");
  assert.equal(route(pattern, "https://test.example.com/projects/Alpha/issues"), "test.example.com/projects/alpha");
  assert.equal(route(pattern, "https://dev.example.com/projects/Beta/issues"), "dev.example.com/projects/beta");
  assert.equal(route(pattern, "https://dev.example.com/projects/Alpha", true), "dev.example.com/projects/Alpha");
  assert.equal(route(pattern, "https://dev.example.com/other/Alpha"), null);
});

test("host rules work without a scheme and with multiple captured labels", () => {
  assert.equal(route("!.example.com/*", "https://dev.example.com/"), "dev.example.com");
  assert.equal(route("https://!.!.example.com/*", "https://api.dev.example.com/"), "api.dev.example.com");
});

test("literal host rules retain existing www normalization and IP support", () => {
  assert.equal(route("https://www.example.com/*", "https://example.com/a"), "example.com");
  assert.equal(route("https://example.com/*", "https://www.example.com/a"), "example.com");
  assert.equal(route("https://127.0.0.1/*", "http://127.0.0.1/a"), "127.0.0.1");
  assert.equal(route("http://[::1]/*", "http://[::1]/a"), "[::1]");
});

test("generic DNS host rules do not match IP addresses or single-label hosts", () => {
  for (const url of ["https://127.0.0.1/", "https://[::1]/", "https://localhost/"]) {
    assert.equal(route("https://!.*/*", url), null);
  }
});

test("first matching rule still wins over a later generic host rule", () => {
  const rules = [
    { id: "projects", pattern: "https://dev.example.com/projects/!/*" },
    { id: "hosts", pattern: "https://!.*/*" }
  ];
  const match = findMatchingRuleRoute(new URL("https://dev.example.com/projects/Alpha/issues"), rules);
  assert.equal(match.ruleId, "projects");
  assert.equal(match.routeKey, "dev.example.com/projects/alpha");
});

for (const pattern of ["https://*.example.com/*", "https://dev*.example.com/*", "https://dev!.example.com/*", "https://!!.example.com/*", "https://!.example..com/*", "https://!.*.com/*", "https://!.*.*/*"]) {
  test(`reject malformed host pattern ${pattern}`, () => {
    assert.equal(compileRulePattern(pattern, false).ok, false);
  });
}
