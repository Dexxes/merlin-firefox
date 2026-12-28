'use strict';

// ─── Shared helpers ───────────────────────────────────────────────────────────
//
// Loaded before background.js (manifest "background.scripts") and before the
// page scripts of options.html and save-dialog.html. Everything here is a
// plain global so the classic (non-module) scripts can use it.

// i18n shorthand: reads localized strings from _locales/<lang>/messages.json
// (generated from merlin-translations via export.py --platform webext).
// `subs` maps onto the $1/$2 placeholders of the message.
const t = (key, subs) => browser.i18n.getMessage(key, subs);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Server URL checks ────────────────────────────────────────────────────────

function originPatternFor(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}

function sameOrigin(a, b) {
  try { return new URL(a).origin === new URL(b).origin; } catch { return false; }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// Credentials, URLs and page content must only travel encrypted. Plain
// http:// is accepted solely for loopback addresses (local development),
// where nothing leaves the machine.
function isAllowedServerUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

// ─── Server type detection ────────────────────────────────────────────────────
//
// The user only enters a URL. Whether a Nextcloud with the Merlin app or a
// standalone Merlin server answers there is asked from the server itself; the
// result is stored as `backendKind` next to the URL.

const DETECT_TIMEOUT_MS = 10_000;

// The URL as entered and, if it was copied from the address bar of a logged-in
// Nextcloud (…/index.php/apps/merlin, …/apps/files, …/login), also without
// that tail. Query and fragment are dropped.
function serverUrlCandidates(url) {
  const u = new URL(url);
  const entered = serverBase(`${u.origin}${u.pathname}`);
  const trimmed = serverBase(`${u.origin}${u.pathname.replace(/\/(index\.php|apps|login)(\/.*)?$/, '')}`);
  return [...new Set([entered, trimmed])];
}

// JSON body of a public GET endpoint, or null if there is no such endpoint.
// Network errors are thrown.
async function probeJson(url) {
  const response = await fetch(url, {
    credentials: 'omit',
    signal:      AbortSignal.timeout(DETECT_TIMEOUT_MS),
  });
  if (!response.ok) return null;
  try { return await response.json(); } catch { return null; }
}

// Returns { url, backendKind } or null when no Merlin server answers at `url`.
// Requires the host permission for its origin.
async function detectBackend(url) {
  for (const base of serverUrlCandidates(url)) {
    const nextcloud = await probeJson(`${base}/index.php/apps/merlin/api/capabilities`);
    if (nextcloud?.backend === 'nextcloud') return { url: base, backendKind: 'nextcloud' };

    const standalone = await probeJson(`${base}/api/capabilities`);
    if (standalone?.backend === 'standalone') return { url: base, backendKind: 'standalone' };

  }
  return null;
}

// ─── Login Flow v2: start ─────────────────────────────────────────────────────

// Finds out which server answers at `url` and starts a login there. Returns
// what opening the login page and polling need, or { error } with a message
// for the user. Requires the host permission for the origin of `url`.
async function initiateLogin(url) {
  let detected;
  try {
    detected = await detectBackend(url);
  } catch (e) {
    return { error: t('options_cannotReach', [e.message]) };
  }
  if (!detected) return { error: t('options_noMerlinServer') };
  const { url: serverUrl, backendKind } = detected;

  // merlin-server mirrors Nextcloud's Login Flow v2 JSON exactly (see
  // merlin-server/src/Controller/LoginFlowController.php) — only the start
  // URL differs, polling and parsing stay the same.
  let data;
  try {
    const loginFlowPath = backendKind === 'standalone' ? '/login/v2' : '/index.php/login/v2';
    const r = await fetch(`${serverUrl}${loginFlowPath}`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    data = await r.json();
  } catch (e) {
    return { error: t('options_cannotReach', [e.message]) };
  }
  const loginUrl     = data?.login;
  const pollToken    = data?.poll?.token;
  const pollEndpoint = data?.poll?.endpoint;

  // Validate the response: the login page must be encrypted (or localhost),
  // and the poll token may only go back to the server the user entered —
  // the poll response carries the new app password.
  if (typeof pollToken !== 'string' || !pollToken
      || !isAllowedServerUrl(loginUrl)
      || !isAllowedServerUrl(pollEndpoint) || !sameOrigin(pollEndpoint, serverUrl)) {
    return { error: t('options_loginInvalidResponse') };
  }
  return { serverUrl, backendKind, loginUrl, pollToken, pollEndpoint };
}

// A login waiting for the answer to Firefox's permission prompt, see
// startLoginFlow() in options.js.
const PENDING_LOGIN_KEY    = '_merlinPendingLogin';
const PENDING_LOGIN_MAX_MS = 5 * 60 * 1000;

// ─── Server API helpers ───────────────────────────────────────────────────────

function serverBase(url) {
  return url.replace(/\/$/, '');
}

function basicAuthHeader(username, appPassword) {
  return `Basic ${btoa(`${username}:${appPassword}`)}`;
}

// The tag list lives under a different prefix per backend: the Nextcloud app
// serves it below /index.php/apps/merlin/api, merlin-server below /api.
function tagsEndpoint(url, backendKind) {
  const prefix = backendKind === 'standalone' ? '/api' : '/index.php/apps/merlin/api';
  return `${serverBase(url)}${prefix}/tags`;
}

// Domain of `url` if the server lists it as unsupported, else null. Such a URL
// is not sent at all, only a save with the page's HTML is. If the list cannot
// be loaded, the server still rejects the save.
async function unsupportedDomain({ nextcloudUrl, username, appPassword, backendKind }, url) {
  const prefix = backendKind === 'standalone' ? '/api' : '/index.php/apps/merlin/api';
  try {
    const response = await fetch(`${serverBase(nextcloudUrl)}${prefix}/unsupported-sites`, {
      headers: { 'Authorization': basicAuthHeader(username, appPassword) },
      signal:  AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const { domains } = await response.json();
    // Matched like the server does: without "www.", exactly or through a
    // wildcard entry "_.<parent domain>".
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    const labels = host.split('.');
    const candidates = [host, ...labels.slice(1, -1).map((_, i) => `_.${labels.slice(i + 1).join('.')}`)];
    return candidates.some(c => domains.includes(c)) ? host : null;
  } catch {
    return null;
  }
}

// The tag API may answer with a bare array or wrap it in { tags } / { data }.
function normalizeTagList(data) {
  if (Array.isArray(data)) return data;
  return data?.tags ?? data?.data ?? [];
}

function showNotification(title, message) {
  return browser.notifications.create({
    type:    'basic',
    iconUrl: browser.runtime.getURL('icons/icon-48.png'),
    title,
    message,
  });
}

// ─── Credential storage ───────────────────────────────────────────────────────
//
// storage.sync is preferred: Firefox Sync encrypts it end-to-end per Firefox
// Account, so the app password can be distributed to all devices without an
// extension-specific encryption layer. Without a signed-in Firefox Account,
// storage.local is the fallback.

const CREDENTIAL_KEYS = ['nextcloudUrl', 'username', 'appPassword', 'backendKind'];

async function getCredentials() {
  try {
    const synced = await browser.storage.sync.get(CREDENTIAL_KEYS);
    if (synced.nextcloudUrl || synced.username || synced.appPassword) return synced;
  } catch { /* storage.sync may be unavailable */ }
  return browser.storage.local.get(CREDENTIAL_KEYS);
}

async function setCredentials(fields) {
  try {
    await browser.storage.sync.set(fields);
  } catch {
    await browser.storage.local.set(fields);
  }
}

async function clearCredentials() {
  const keys = ['nextcloudUrl', 'username', 'appPassword'];
  try { await browser.storage.sync.remove(keys); } catch { /* ignore */ }
  await browser.storage.local.remove([...keys, '_merlinAuthFailures']);
}

// ─── Auth failure handling ────────────────────────────────────────────────────
//
// A single HTTP 401 can have harmless causes (a misconfigured reverse proxy,
// a short server hiccup). Clearing the
// credentials right away would log the user out on every synced device, so
// they are only cleared after two consecutive 401s. Any successful request
// resets the counter.

const AUTH_FAILURE_LIMIT = 2;

// Returns true when the credentials were cleared.
async function recordAuthFailure() {
  const { _merlinAuthFailures = 0 } = await browser.storage.local.get('_merlinAuthFailures');
  const count = _merlinAuthFailures + 1;
  if (count < AUTH_FAILURE_LIMIT) {
    await browser.storage.local.set({ _merlinAuthFailures: count });
    return false;
  }
  await clearCredentials();
  await showNotification(t('notification_authFailedTitle'), t('notification_authFailedMessage'));
  return true;
}

async function resetAuthFailures() {
  await browser.storage.local.remove('_merlinAuthFailures');
}
