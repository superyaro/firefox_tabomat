# Tabomat — URL-to-Window Router for Firefox

**[Get Tabomat for Firefox](https://addons.mozilla.org/en-US/firefox/addon/tab-o-mat-url-to-window-router/)**

[![CI](https://github.com/superyaro/firefox_tabomat/actions/workflows/ci.yml/badge.svg)](https://github.com/superyaro/firefox_tabomat/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Firefox normally opens external links in the last active window. That gets
messy when you switch between projects or topics during the day.

URL-to-Window Router keeps related links together: when a new HTTP(S) tab opens,
it looks for an existing Firefox window with a matching project, repository,
issue group, or domain and moves the tab there.

By default, the route is the simple registrable domain:

- `https://www.heise.de/newsticker` routes like `heise.de`.
- `https://m.heise.de/...` routes like `heise.de`.
- `https://news.ycombinator.com/...` routes like `ycombinator.com`.

The extension only moves tabs. It does not redirect URLs, change URLs, use
`webRequest`, or reload pages.

## Settings

Open the extension preferences from `about:addons` to configure:

- routing enabled/disabled,
- fallback routing by domain,
- whether moved tabs are activated,
- whether the target window is focused,
- where a moved tab is inserted in the target window,
- whether private tabs are routed within private windows,
- ignored domains,
- ordered custom routing rules.

The toolbar button toggles routing on and off. It shows a green `on` badge when
routing is enabled and a red `off` badge when routing is disabled.

## Custom Routing Rules

Custom rules split routing more specifically than the default domain route.
Rules are checked from top to bottom. The first matching rule wins.

Pattern syntax:

- Use `!` to capture one path segment for the window group and `*` as the final
  segment for the rest of the URL.
- Inside one path segment, `!` captures part of the segment. For example,
  `!-*` captures the part before the dash.
- If no custom rule matches, the extension falls back to domain routing when
  that option is enabled.

### Generic Host Patterns

To keep development, test, and other environments in separate windows, add:

```text
https://!.staatsballett-berlin.de/*
```

In a hostname, `!` matches exactly one nonempty DNS label. This rule groups all
pages on `dev.staatsballett-berlin.de` together, while `test.staatsballett-berlin.de`
and `stage.staatsballett-berlin.de` each form their own group. It does not match
the bare domain or deeper hosts such as `api.dev.staatsballett-berlin.de`.

For the same separation across all domains, use:

```text
https://!.*/*
```

The final host `*` matches one or more remaining DNS labels. Every full matching
hostname is a separate group: `dev.project-a.de`, `test.project-a.de`, and
`dev.project-b.de` never merge. The pattern also matches bare multi-label domains
and `www` hosts, which remain separate with host-pattern rules. IP addresses do
not match these generic DNS patterns. No public-suffix lookup is needed because
the complete hostname is used.

Host placeholders must occupy whole labels, and a host `*` must be last:
`dev.*` and `!.!.example.com` are valid; `dev*.example.com` and `*.example.com`
are not. A trailing dot and hostname case do not affect matching. Existing
literal-host rules retain their `www`/bare-domain equivalence. As with existing
rules, the scheme in a pattern accepts both HTTP and HTTPS.

Host and path patterns can be combined, for example
`https://!.example.com/projects/!/*` separates both environments and projects.
Put specific project rules above a generic host rule, since the first matching
rule wins. The extension uses existing matching windows; open one tab for each
desired environment in a separate window first. Reloads and navigation in an
already routed tab never trigger another move.

### Path Pattern Examples

Example:

```text
https://github.com/gorhill/!/*
```

This routes repositories under the same GitHub account separately because the
repository segment is captured. For example,
[gorhill/uBlock](https://github.com/gorhill/uBlock) routes as its own window
group:

- `https://github.com/gorhill/uBlock/...` routes with
  `github.com/gorhill/uBlock`.
- `https://github.com/gorhill/uMatrix/...` routes with
  `github.com/gorhill/uMatrix`.

So each repository can keep its own Firefox window even though all URLs share
`github.com`.

GitLab SaaS example:

```text
https://gitlab.com/gitlab-org/!/-/issues/*
```

This routes GitLab issue URLs by project:

- `https://gitlab.com/gitlab-org/gitlab/-/issues/12345` routes with
  `gitlab.com/gitlab-org/gitlab`.
- `https://gitlab.com/gitlab-org/omnibus-gitlab/-/issues/12345` routes with
  `gitlab.com/gitlab-org/omnibus-gitlab`.

## Dev Install

1. Open Firefox.
2. Go to `about:debugging`.
3. Open `This Firefox`.
4. Click `Load Temporary Add-on...`.
5. Select `manifest.json` from this directory.

Temporary add-ons are removed when Firefox exits.

After changing extension files, return to `about:debugging` and click `Reload`
for the extension. After changing settings, click `Save Settings` in the
extension preferences.

## Build and sign locally

For everyday use, install Tabomat from Mozilla Add-ons using the link above.
If you download an XPI from GitHub, check the release notes to confirm that
Mozilla signed it. Older unsigned packages are for development only.

Follow these steps if you want to build and sign your own copy.
Firefox release and beta builds require Mozilla-signed extensions.

Create an unsigned local package from the repository root:

```sh
./scripts/package.sh
```

Then submit that XPI for signing through Mozilla Add-ons. For personal
self-distribution, choose the unlisted/self-distributed signing path. Install
the signed XPI in Firefox via `about:addons`, the gear menu, and
`Install Add-on From File...`.

Unsigned XPI files are only suitable for temporary development loading, or for
Firefox Developer Edition, Nightly, ESR, or unbranded builds configured to allow
unsigned extensions.

## Test Cases

Run the settings and background-routing regression tests locally (Node.js 18+):

```sh
node test-settings.js
node --test test-background.js test-host-patterns.js
```

The background tests use a simulated browser API and cover placement in the
current window and across windows, delayed URLs, private windows, pinned tabs,
reload protection, and combined host/path-based rules. Host-pattern tests cover
domain separation, normalization, validation, and compatibility with older rules.

### Domain Routing

1. Open window A with `https://www.heise.de`.
2. Open window B.
3. In window B, open `https://www.heise.de/newsticker`.
4. Expected: the new tab moves to window A.

### Tab Position for External Links

1. In preferences, select `Before the matching tab` and save settings.
2. Open window A with an existing `https://www.heise.de` tab and several
   unrelated tabs to its right.
3. Keep window A focused and open `https://www.heise.de/newsticker` from an
   external app. Expected: the new tab appears immediately before the match,
   even though Firefox already opened it in the matching window.
4. Repeat with `After the matching tab` and `End of target window`.
5. Repeat all three options with an unrelated window B focused before opening
   the external link. The tab should move to window A at the selected position.

### Reload Protection

1. Open an external link and let the extension route the new tab.
2. Move the tab manually to a different position or window.
3. Wait at least three seconds, then reload it (including a hard reload).
4. Expected: the tab stays exactly where you put it.
5. Follow another link in that same tab. Its window and position stay unchanged.

### Environment Routing by Host

1. Add `https://!.*/*` in preferences and save settings. Keep it below any more
   specific project rules.
2. Open window A with `https://dev.staatsballett-berlin.de` and window B with
   `https://test.staatsballett-berlin.de`.
3. Open new links to each host from an external app. Expected: dev links go to A,
   test links go to B, irrespective of the path.
4. Open `https://dev.other-domain.de` in window C. Subsequent links to that host
   should go to C, separately from the first domain's dev environment.
5. Manually move one routed tab to another window and reload it after three
   seconds. Expected: it stays where you put it.

### Path Rule Routing

1. Open the extension preferences.
2. Add this rule: `https://github.com/gorhill/!/*`.
3. Save settings.
4. Open window A with `https://github.com/gorhill/uBlock`.
5. Open window B with `https://github.com/gorhill/uMatrix`.
6. Open `https://github.com/gorhill/uBlock/issues` from another window
   or app.
7. Expected: the new tab moves to window A.
8. Open `https://github.com/gorhill/uMatrix/issues` from another
   window or app.
9. Expected: the new tab moves to window B.

## Behavior

- Only `http:` and `https:` tabs are routed.
- Internal URLs such as `about:`, `moz-extension:`, `chrome:`, `file:`, and
  `view-source:` are ignored.
- If a tab starts as `about:blank` or `about:newtab`, the background script waits
  briefly and also listens for `tabs.onUpdated`.
- Each tab is considered for routing only once, on its first usable HTTP(S) URL.
  Reloads and later navigation never change its window or position, even if no
  match existed initially or the user has since moved the tab manually. This
  protection is always enabled; old settings cannot disable it. Tabs that were
  already open when the extension started are also left alone. The update
  listener only handles newly-created tabs whose URL arrives after creation.
- Private tabs are only compared with private tabs. Normal and private windows
  are never mixed.
- Pinned, hidden, and discarded tabs are not moved.
- A moved tab is temporarily marked so it is not moved repeatedly.
- New tabs are positioned at the end of the matching window, after the matching
  tab, or before it, including when Firefox already opened them in that window.
  An existing match in the current window takes priority over other windows.
  With `Before the matching tab`, new tabs are inserted before the leftmost
  matching tab. Successive new tabs appear in reverse opening order at the
  start of the matches. With `After the matching tab`, the active matching tab
  is preferred, then pinned matches, then the rightmost match. Unpinned tabs
  stay after the pinned area.
- The moved tab is activated and the target window is focused by default. Both
  options can be changed in the extension preferences.

## Manifest Choice

This extension uses Manifest V3 for Firefox with a script-based background page:

```json
"background": {
  "scripts": ["settings.js", "background.js"]
}
```

Firefox does not use `background.service_worker` for this extension.

## Known Limitations

- External app links are routed after Firefox opens the tab, not before.
- Domain detection is intentionally simple for the MVP: it lowercases the
  hostname, removes a leading `www.`, and uses the last two labels. This is not
  correct for public suffix cases such as `example.co.uk`.
- Custom rules and ignored-domain settings have size limits so corrupted or
  oversized settings cannot make every tab event expensive to process.
- Firefox may initialize temporary extensions after the very first browser-start
  tabs have already opened.

## License

Apache-2.0. See [LICENSE](LICENSE).
