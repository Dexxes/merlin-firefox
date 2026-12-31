# Merlin for Firefox

[![Merlin – Get the extension](store/get-extension-en.svg)](https://addons.mozilla.org/firefox/addon/merlin-leseliste/)

A Firefox extension for saving links and pages to Merlin, a
cross-platform read-it-later app backed by either a Nextcloud instance
([`merlin-nextcloud`](https://github.com/Dexxes/merlin-nextcloud/)) or an independent standalone
server ([`merlin-standalone-server`](https://github.com/Dexxes/merlin-standalone-server)).

Save the page you're viewing, or a link on it, to your Merlin reading list via the
right-click context menu — no separate reader UI, just a fast, one-click save tool.

## Features

- **Two context-menu entries**: "Save" and "+ Save with tags/reminder". They save the
  link you right-clicked, otherwise the current page
- Works against either backend: a Nextcloud instance running the Merlin app, or a
  [`merlin-standalone-server`](https://github.com/Dexxes/merlin-standalone-server)
- **Nextcloud Login Flow v2** support — connect without typing an app password by hand
  (reimplemented identically for the standalone backend)
- Sends the rendered page HTML along with page saves, so paywalled or JS-rendered pages
  don't need a second server-side fetch
- Credentials are stored in `storage.sync` (end-to-end encrypted by Firefox Sync's own
  infrastructure), with a `storage.local` fallback if no Firefox Account is signed in
- Host access to your Merlin server is requested at runtime, scoped to that one origin —
  no standing `<all_urls>` permission
- Server URLs must use `https://`; plain `http://` is only accepted for `localhost`
- Animated in-page toast reports save progress/success/failure, with a desktop
  notification fallback on privileged pages (`about:*`, PDF viewer, etc.)
- Localized UI (English, German)

## Requirements

- Firefox 140 or later (Manifest V3, built-in data collection consent)
- A reachable Merlin backend: either a Nextcloud instance with the
  [`merlin-nextcloud`](https://github.com/Dexxes/merlin-nextcloud/) app installed, or a
  [`merlin-standalone-server`](https://github.com/Dexxes/merlin-standalone-server) instance

## Installation

Install from [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/merlin-leseliste/), or load unpacked for development:

1. Open `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…**
3. Select `manifest.json` in this directory

## Setup

Open the extension's settings page (toolbar icon), enter the server URL, and click
**Log in**. The extension finds out by itself whether a Nextcloud or a standalone
server answers there. On the
first save (or the first login), Firefox will prompt for permission to access that one
server — this is expected and only needs to be granted once.

## Architecture

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3, optional host permissions) |
| `common.js` | Shared helpers: i18n shorthand, credential storage, URL checks, server type detection, 401 handling |
| `background.js` | Context menu, save flow, tag resolution, Nextcloud Login Flow polling, in-page toast injection |
| `options.html` / `options.js` | Settings UI: URL and login |
| `save-dialog.html` / `save-dialog.js` | Popup dialog for entering/selecting tags before saving |
| `i18n.js` | Localization helper |
| `_locales/` | Translated strings (`en`, `de`) |

## Notes

- No persistent content script runs on visited pages — the save toast (`renderFlyout`)
  and the HTML capture (`document.documentElement.outerHTML`) are injected on demand via
  `browser.scripting.executeScript`, only in direct response to a context-menu click.
- Host permission for the configured Merlin server is requested at runtime
  (`optional_host_permissions` + `browser.permissions.request`), not granted at install
  time — see the comments in `background.js` and `options.js`.
- `storage.sync` is preferred over `storage.local` for credentials: Firefox Sync
  encrypts it server-side end-to-end per Firefox Account, so no extension-local
  encryption layer is needed (unlike `merlin-chrome`/`merlin-thunderbird`, which lack an
  equivalent E2E-encrypted sync channel).

## Localization

`_locales/<lang>/messages.json` is generated, not edited by hand. The source strings
live in [`merlin-translations`](https://github.com/Dexxes/merlin-translations) under
the `webext.*` namespace of `en.json` / `de.json`. To change a text, edit it there and
regenerate with:

```sh
# with merlin-translations and merlin-firefox checked out side by side
python3 merlin-translations/export.py --platform webext
```

The `_locales` files are shared with the Chrome and Thunderbird extensions, so they
contain some messages this extension does not use.

## Data handling

The extension declares `browsingActivity` and `websiteContent` in
`data_collection_permissions`. It only talks to the Merlin server you configured:

- **When you save**, it sends the URL, for page saves also the rendered HTML, and
  the tags and reminder time you picked. Pages and links are never sent without a
  context-menu click.
- **In the background**, while you are logged in, it syncs reminders and their
  quick-pick times with your server every 5 minutes.

See [PRIVACY.md](PRIVACY.md) (German) for the full privacy policy.

## License

AGPL-3.0-or-later — see [LICENCE.md](LICENCE.md) and [LICENSE](LICENSE).
