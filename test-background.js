"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");

// Exercise the actual background listeners with a deterministic browser/timer mock.
function createBrowser(tabs, settings = {}) {
  const listeners = {};
  const timers = new Map();
  const moves = [];
  const activations = [];
  const focuses = [];
  let nextTimerId = 0;
  const event = (name) => ({ addListener: (callback) => { listeners[name] = callback; } });
  const context = vm.createContext({
    URL,
    console,
    setTimeout(callback, delay) {
      const id = ++nextTimerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    browser: {
      action: {
        onClicked: event("clicked"),
        async setBadgeText() {},
        async setBadgeBackgroundColor() {},
        async setTitle() {}
      },
      storage: {
        local: { async get() { return { domainWindowRouterSettings: settings }; } },
        onChanged: event("settings")
      },
      tabs: {
        onCreated: event("created"),
        onUpdated: event("updated"),
        onRemoved: event("removed"),
        async get(id) { return { ...tabs.find((tab) => tab.id === id) }; },
        async query() { return tabs.map((tab) => ({ ...tab })); },
        async move(id, placement) {
          moves.push({ id, ...placement });
          const moving = tabs.find((tab) => tab.id === id);
          const sourceWindowId = moving.windowId;
          const remaining = tabs.filter((tab) => tab.id !== id);
          const target = remaining.filter((tab) => tab.windowId === placement.windowId)
            .sort((a, b) => a.index - b.index);
          const index = placement.index === -1 ? target.length : placement.index;
          assert.ok(index >= target.filter((tab) => tab.pinned).length);
          target.splice(index, 0, moving);
          moving.windowId = placement.windowId;
          target.forEach((tab, i) => { tab.index = i; });
          if (sourceWindowId !== placement.windowId) {
            remaining.filter((tab) => tab.windowId === sourceWindowId)
              .sort((a, b) => a.index - b.index)
              .forEach((tab, i) => { tab.index = i; });
          }
          return { ...moving };
        },
        async update(id, change) { activations.push({ id, ...change }); }
      },
      windows: { async update(id, change) { focuses.push({ id, ...change }); } }
    }
  });
  for (const file of ["settings.js", "background.js"]) {
    vm.runInContext(fs.readFileSync(`${__dirname}/${file}`, "utf8"), context);
  }

  async function flush() {
    // Let the event listener's async routing and settings load finish.
    await new Promise((resolve) => setImmediate(resolve));
  }

  return {
    tabs, moves, activations, focuses,
    async create(id) {
      listeners.created({ ...tabs.find((tab) => tab.id === id) });
      await this.runRouteTimers();
    },
    async update(id, changes) {
      Object.assign(tabs.find((tab) => tab.id === id), changes);
      listeners.updated(id, changes);
      await this.runRouteTimers();
    },
    async runRouteTimers() {
      await flush();
      const queued = [...timers].filter(([, timer]) => timer.delay === 50);
      for (const [id, timer] of queued) {
        timers.delete(id);
        timer.callback();
      }
      await flush();
    },
    async expireMoveProtection() {
      for (const [id, timer] of [...timers]) {
        if (timer.delay === 3000) {
          timers.delete(id);
          timer.callback();
        }
      }
      await flush();
    },
    async changeSettings(nextSettings) {
      listeners.settings({ domainWindowRouterSettings: { newValue: nextSettings } }, "local");
      await flush();
    },
    order(windowId) {
      return tabs.filter((tab) => tab.windowId === windowId)
        .sort((a, b) => a.index - b.index).map((tab) => tab.id);
    }
  };
}

function tab(id, windowId, index, url = "https://other.example/", extra = {}) {
  return { id, windowId, index, url, incognito: false, pinned: false, ...extra };
}

for (const sameWindow of [true, false]) {
  for (const startsBeforeMatch of [true, false]) {
    for (const position of ["beforeMatch", "afterMatch", "end"]) {
      test(`${position}: ${sameWindow ? "same" : "other"} window, new tab starts ${startsBeforeMatch ? "before" : "after"} match`, async () => {
        const existing = [tab(1, 1, 0), tab(2, 1, 1, "https://www.heise.de/"), tab(3, 1, 2)];
        const newTab = tab(4, sameWindow ? 1 : 2, startsBeforeMatch ? 0 : 3, "https://heise.de/newsticker", { active: true });
        if (sameWindow && startsBeforeMatch) existing.forEach((item) => { item.index += 1; });
        const sourceTabs = !sameWindow && !startsBeforeMatch
          ? [tab(5, 2, 0), tab(6, 2, 1), tab(7, 2, 2)] : [];
        const browser = createBrowser([...existing, ...sourceTabs, newTab], { targetTabPosition: position });
        await browser.create(4);
        const expected = position === "beforeMatch" ? [1, 4, 2, 3]
          : position === "afterMatch" ? [1, 2, 4, 3] : [1, 2, 3, 4];
        assert.deepEqual(browser.order(1), expected);
        assert.equal(browser.moves.length, sameWindow && position === "end" && !startsBeforeMatch ? 0 : 1);
      });
    }
  }
}

test("current matching window wins even if another window has more matches", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1),
    tab(3, 1, 2, "https://heise.de/new", { active: true }),
    tab(4, 2, 0, "https://heise.de/"), tab(5, 2, 1, "https://heise.de/old")
  ]);
  await browser.create(3);
  assert.deepEqual(browser.order(1), [1, 3, 2]);
  assert.deepEqual(browser.order(2), [4, 5]);
});

test("about:blank followed by a URL routes once, completion does not move again", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1), tab(3, 1, 2, "about:blank")
  ]);
  await browser.create(3);
  assert.equal(browser.moves.length, 0);
  await browser.update(3, { url: "https://heise.de/new" });
  assert.deepEqual(browser.order(1), [1, 3, 2]);
  await browser.update(3, { status: "complete" });
  assert.equal(browser.moves.length, 1);
});

test("no matching tab means no move (new tab cannot match itself)", async () => {
  const browser = createBrowser([tab(1, 1, 0), tab(2, 2, 0, "https://heise.de/new")]);
  await browser.create(2);
  assert.equal(browser.moves.length, 0);
});

test("private and normal windows remain separate", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/", { incognito: true }),
    tab(2, 2, 0, "https://heise.de/new")
  ]);
  await browser.create(2);
  assert.equal(browser.moves.length, 0);
});

for (const sameWindow of [true, false]) {
  test(`before pinned match respects pinned boundary (${sameWindow ? "same" : "other"} window)`, async () => {
    const browser = createBrowser([
      tab(1, 1, 0, "https://heise.de/", { pinned: true }),
      tab(2, 1, 1), tab(3, sameWindow ? 1 : 2, 2, "https://heise.de/new")
    ], { targetTabPosition: "beforeMatch" });
    await browser.create(3);
    assert.deepEqual(browser.order(1), [1, 3, 2]);
  });
}

test("already correctly placed tab does not move or steal focus", async () => {
  const browser = createBrowser([tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1, "https://heise.de/new")]);
  await browser.create(2);
  assert.equal(browser.moves.length, 0);
  assert.equal(browser.activations.length, 0);
  assert.equal(browser.focuses.length, 0);
});

test("existing tab reload is not repositioned by default", async () => {
  const browser = createBrowser([tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1), tab(3, 1, 2, "https://heise.de/new")]);
  await browser.update(3, { status: "complete" });
  assert.equal(browser.moves.length, 0);
});

test("legacy reload opt-out cannot route an already-open tab", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 2, 0, "https://heise.de/new")
  ], { neverRouteReloadedTabs: false });
  await browser.update(2, { status: "loading" });
  await browser.update(2, { status: "complete" });
  assert.equal(browser.moves.length, 0);
  assert.deepEqual(browser.order(2), [2]);
});

test("reload after manual repositioning stays put even after temporary protection expires", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1),
    tab(3, 2, 0, "https://heise.de/new")
  ], { neverRouteReloadedTabs: false });
  await browser.create(3);
  assert.deepEqual(browser.order(1), [1, 3, 2]);
  await browser.expireMoveProtection();
  // Simulate the user moving the routed tab back to their preferred window.
  browser.tabs.find((item) => item.id === 3).windowId = 2;
  browser.tabs.find((item) => item.id === 3).index = 0;
  browser.tabs.find((item) => item.id === 2).index = 1;
  await browser.update(3, { status: "loading" });
  await browser.update(3, { status: "complete" });
  await browser.update(3, { url: "https://heise.de/another-page" });
  assert.equal(browser.moves.length, 1);
  assert.deepEqual(browser.order(2), [3]);
});

test("an initially unmatched tab stays put when a match appears before a reload", async () => {
  const browser = createBrowser([tab(1, 1, 0, "https://heise.de/new"), tab(2, 1, 1)], {
    neverRouteReloadedTabs: false
  });
  await browser.create(1);
  browser.tabs.push(tab(3, 2, 0, "https://heise.de/"));
  await browser.update(1, { status: "loading" });
  await browser.update(1, { status: "complete" });
  assert.equal(browser.moves.length, 0);
});

test("reload preserves a manually changed position within the matching window", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 1, 1), tab(3, 1, 2, "https://heise.de/new")
  ], { neverRouteReloadedTabs: false });
  await browser.create(3);
  await browser.expireMoveProtection();
  browser.tabs.find((item) => item.id === 2).index = 1;
  browser.tabs.find((item) => item.id === 3).index = 2;
  await browser.update(3, { status: "loading" });
  await browser.update(3, { status: "complete" });
  assert.equal(browser.moves.length, 1);
  assert.deepEqual(browser.order(1), [1, 2, 3]);
});

test("tabs opened while routing is disabled stay put after enabling and reloading", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://heise.de/"), tab(2, 2, 0, "https://heise.de/new")
  ], { enabled: false });
  await browser.create(2);
  await browser.changeSettings({ enabled: true, neverRouteReloadedTabs: false });
  await browser.update(2, { status: "complete" });
  assert.equal(browser.moves.length, 0);
});

test("path rules position next to the matching project, not just the same domain", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://github.com/org/project-a/issues"),
    tab(2, 1, 1, "https://github.com/org/project-b/issues"),
    tab(3, 1, 2, "https://github.com/org/project-a/pulls", { active: true })
  ], { routingRules: [{ id: "projects", pattern: "https://github.com/org/!/*" }] });
  await browser.create(3);
  assert.deepEqual(browser.order(1), [1, 3, 2]);
});

for (const sameWindow of [true, false]) {
  for (const startsBeforeMatches of [true, false]) {
    test(`beforeMatch uses the leftmost pattern hit (${sameWindow ? "same" : "other"} window, new tab ${startsBeforeMatches ? "before" : "after"})`, async () => {
      const existing = [
        tab(1, 1, 0, "https://github.com/org/other-project/issues"),
        tab(2, 1, 1, "https://github.com/org/project/issues/1"),
        tab(3, 1, 2),
        tab(4, 1, 3, "https://github.com/org/project/pulls/2", { active: true }),
        tab(5, 1, 4, "https://github.com/org/project/issues/3"),
        tab(6, 1, 5, "https://github.com/org/project/issues/4"),
        tab(7, 1, 6, "https://github.com/org/project/issues/5")
      ];
      const newTab = tab(8, sameWindow ? 1 : 2,
        sameWindow && !startsBeforeMatches ? 7 : 0,
        "https://github.com/org/project/issues/new");
      if (sameWindow && startsBeforeMatches) existing.forEach((item) => { item.index += 1; });
      // Query results need not be sorted by index. Active/rightmost hits must not win.
      const browser = createBrowser([...existing.reverse(), newTab], {
        targetTabPosition: "beforeMatch",
        routingRules: [{ id: "projects", pattern: "https://github.com/org/!/*" }]
      });
      await browser.create(8);
      assert.deepEqual(browser.order(1), [1, 8, 2, 3, 4, 5, 6, 7]);
      await browser.expireMoveProtection();
      await browser.update(8, { status: "complete" });
      assert.equal(browser.moves.length, 1);
      assert.deepEqual(browser.order(1), [1, 8, 2, 3, 4, 5, 6, 7]);
    });
  }
}

test("successive new tabs prepend to matching domain tabs in reverse opening order", async () => {
  const browser = createBrowser([
    tab(1, 1, 0), tab(2, 1, 1, "https://heise.de/1"),
    tab(3, 1, 2, "https://heise.de/2", { active: true }),
    tab(4, 2, 0, "https://heise.de/new")
  ], { targetTabPosition: "beforeMatch" });
  await browser.create(4);
  browser.tabs.push(tab(5, 2, 0, "https://heise.de/newer"));
  await browser.create(5);
  assert.deepEqual(browser.order(1), [1, 5, 4, 2, 3]);
});

for (const pattern of ["https://!.staatsballett-berlin.de/*", "https://!.*/*"]) {
  test(`host routing separates dev and test with ${pattern}`, async () => {
    const browser = createBrowser([
      tab(1, 1, 0, "https://dev.staatsballett-berlin.de/page-a"),
      tab(2, 2, 0, "https://test.staatsballett-berlin.de/page-a"),
      tab(3, 2, 1, "https://test.staatsballett-berlin.de/page-b", { active: true }),
      tab(4, 3, 0, "https://dev.other-domain.de/page-a"),
      tab(5, 2, 2, "https://dev.staatsballett-berlin.de/page-new")
    ], { targetTabPosition: "beforeMatch", routingRules: [{ id: "hosts", pattern }] });
    await browser.create(5);
    assert.deepEqual(browser.order(1), [5, 1]);
    assert.deepEqual(browser.order(2), [2, 3]);
    assert.deepEqual(browser.order(3), [4]);
    // Once loaded, even navigation from dev to test must not reroute this tab.
    await browser.expireMoveProtection();
    await browser.update(5, { status: "loading" });
    await browser.update(5, { url: "https://test.staatsballett-berlin.de/page-new" });
    await browser.update(5, { status: "complete" });
    assert.equal(browser.moves.length, 1);
    assert.deepEqual(browser.order(1), [5, 1]);
  });
}

test("generic host routing keeps a new domain separate until that exact host has a match", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://dev.project-a.de/"),
    tab(2, 2, 0, "https://test.project-b.de/"),
    tab(3, 3, 0, "https://dev.project-b.de/new")
  ], { routingRules: [{ id: "hosts", pattern: "https://!.*/*" }] });
  await browser.create(3);
  assert.equal(browser.moves.length, 0);
  browser.tabs.push(tab(4, 2, 1, "https://dev.project-b.de/next"));
  await browser.create(4);
  assert.deepEqual(browser.order(3), [3, 4]);
  assert.deepEqual(browser.order(1), [1]);
  assert.deepEqual(browser.order(2), [2]);
});

test("generic host routes respect private-window isolation", async () => {
  const browser = createBrowser([
    tab(1, 1, 0, "https://dev.example.com/", { incognito: true }),
    tab(2, 2, 0, "https://dev.example.com/new")
  ], { routingRules: [{ id: "hosts", pattern: "https://!.*/*" }] });
  await browser.create(2);
  assert.equal(browser.moves.length, 0);
});
