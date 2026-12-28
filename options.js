'use strict';

// ─── DOM helpers ──────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);

// t, sleep, getCredentials, setCredentials, clearCredentials,
// originPatternFor, sameOrigin, serverBase, isAllowedServerUrl and detectBackend
// come from common.js.

// An empty URL field starts with this prefix so the user only has to type
// the host name.
const URL_PREFIX = 'https://';

// Cleans up what the user typed or pasted into the URL field:
// - a URL pasted behind the prefilled "https://" ("https://https://…") keeps
//   only the pasted scheme,
// - the bare prefix counts as empty,
// - a host name without a scheme gets "https://" in front.
function normalizeUrlInput(raw) {
  let v = raw.trim().replace(/^https?:\/\/(?=[a-z][a-z0-9+.-]*:\/\/)/i, '');
  if (/^https?:\/\/$/i.test(v)) return '';
  if (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = URL_PREFIX + v;
  return v;
}

// The URL as typed, normalized, trimmed and without a trailing slash.
function readServerUrl() {
  return serverBase(normalizeUrlInput($('nextcloudUrl').value));
}

// Puts the "https://" prefix into an empty URL field.
function prefillUrlField(url) {
  $('nextcloudUrl').value = url || URL_PREFIX;
}

// A pasted full URL replaces the prefilled prefix instead of being appended.
function onUrlInput(e) {
  const field = e.target;
  const fixed = field.value.replace(/^https?:\/\/(?=[a-z][a-z0-9+.-]*:\/\/)/i, '');
  if (fixed !== field.value) field.value = fixed;
}

// Focusing the field with only the prefix puts the cursor behind it.
function onUrlFocus(e) {
  const field = e.target;
  if (field.value === URL_PREFIX) {
    requestAnimationFrame(() => field.setSelectionRange(URL_PREFIX.length, URL_PREFIX.length));
  }
}

function showCloseButton() {
  const existing = $('closeTabBtn');
  if (existing) { existing.style.display = 'inline-flex'; return; }

  const btn = document.createElement('button');
  btn.id        = 'closeTabBtn';
  btn.className = 'btn btn-close-tab';
  btn.textContent = t('options_closeTab');
  btn.addEventListener('click', () => window.close());
  $('status').appendChild(btn);
}

function showStatus(message, type /* 'success' | 'error' | 'info' */, durationMs = 5000) {
  const wrap = $('status');
  const icon = $('statusIcon');
  const text = $('statusText');

  const icons = { success: '✓', error: '✕', info: '…' };

  icon.textContent = icons[type] ?? '•';
  text.textContent = message;
  wrap.className   = `status visible ${type}`;

  clearTimeout(showStatus._timer);
  if (durationMs > 0) {
    showStatus._timer = setTimeout(() => { wrap.className = 'status'; }, durationMs);
  }
}

// ─── Runtime host permission for the user's server ───────────────────────────
//
// host_permissions are only optional (manifest.json) instead of a standing
// <all_urls> grant — the extension requests exactly the origin the user
// configures as their server. This works here because the request is made
// from within a button click (user gesture).

async function ensureHostPermission(url) {
  const origin = originPatternFor(url);
  if (!origin) return false;
  // No permissions.contains() pre-check: request() resolves immediately
  // without a prompt when the permission is already granted. An await before
  // it would break the click's user gesture — Firefox requires an
  // uninterrupted gesture for permissions.request(), otherwise it throws
  // "permissions.request may only be called from a user input handler".
  return browser.permissions.request({ origins: [origin] });
}

// ─── Nextcloud Login Flow v2 ──────────────────────────────────────────────────
//
// The options page handles:
//   1. Ask the server which kind it is (detectBackend), then POST its Login Flow
//      v2 URL  →  { login, poll: { token, endpoint } } (initiateLogin)
//   2. Open the `login` URL in a new tab
//   3. Hand off polling to the background script — it survives the toolbar
//      popup closing when the new login tab takes focus
//   4. React to the result written to storage by the background script
//
// The one button logs in, cancels a running login and, once logged in, logs out.

// The settings open as a toolbar popup or in a tab.
const IN_POPUP = browser.extension.getViews({ type: 'popup' }).includes(window);

let _lfActive = false;
let _loggedIn = false;

function updateAccountButton() {
  const button = $('loginFlowBtn');
  button.classList.toggle('btn-logout', _loggedIn && !_lfActive);
  button.querySelector('span').textContent = t(
    _lfActive ? 'options_cancelLogin'
      : _loggedIn ? 'options_logoutButtonShort'
      : 'options_loginButtonStandalone');
  // Another server means logging out first.
  $('nextcloudUrl').readOnly = _loggedIn;
}

function setLoginFlowActive(active) {
  _lfActive = active;
  updateAccountButton();
}

function setLoggedIn(loggedIn) {
  _loggedIn = loggedIn;
  updateAccountButton();
}

function _lfReset() {
  setLoginFlowActive(false);
}

function cancelLoginFlow() {
  if (!_lfActive) return;
  _lfReset();
  browser.runtime.sendMessage({ type: 'merlin:cancelLoginPoll' }).catch(() => {});
  showStatus(t('options_loginCancelled'), 'info');
}

async function startLoginFlow() {
  // Toggle: clicking the button again cancels an in-progress flow
  if (_lfActive) { cancelLoginFlow(); return; }

  let url = readServerUrl();
  if (!url) {
    showStatus(t('options_enterUrlFirst'), 'error');
    $('nextcloudUrl').focus();
    return;
  }

  // Plain http:// only for localhost (local development). The check is
  // synchronous, so it does not break the user gesture.
  if (!isAllowedServerUrl(url)) {
    showStatus(t('options_httpBlocked'), 'error');
    $('nextcloudUrl').focus();
    return;
  }

  setLoginFlowActive(true);

  // ── Step 0: request access to this specific server only ────────────────────
  // Right at the start, before any await, so the request still happens
  // within the click gesture.
  const permission = ensureHostPermission(url);

  // Firefox shows its permission prompt behind the toolbar popup
  // (https://bugzilla.mozilla.org/show_bug.cgi?id=1798454). So the popup
  // closes while the prompt is open, and the background script goes on with
  // the login once access is granted. The prompt survives the popup.
  if (IN_POPUP && !(await browser.permissions.contains({ origins: [originPatternFor(url)] }))) {
    await browser.storage.local.set({ [PENDING_LOGIN_KEY]: { url, at: Date.now() } });
    window.close();
    return;
  }

  if (!(await permission)) {
    _lfReset();
    showStatus(t('options_needsPermission'), 'error');
    return;
  }
  await browser.storage.local.remove(PENDING_LOGIN_KEY);

  showStatus(t('options_connectingShort'), 'info', 0);

  // ── Steps 1 and 2: detect the server type and initiate ──────────────────────
  const login = await initiateLogin(url);
  if (!_lfActive) return;
  if (login.error) {
    _lfReset();
    showStatus(login.error, 'error');
    return;
  }
  const { backendKind, loginUrl, pollToken, pollEndpoint } = login;
  url = login.serverUrl;
  $('nextcloudUrl').value = url;

  // ── Step 3: open login tab ───────────────────────────────────────────────────
  let loginTabId = null;
  try {
    const tab = await browser.tabs.create({ url: loginUrl });
    loginTabId = tab.id;
  } catch (e) {
    _lfReset();
    showStatus(t('options_cannotOpenLogin', [e.message]), 'error');
    return;
  }
  showStatus(t('options_completeLogin'), 'info', 0);

  // ── Step 4: hand polling off to the background script ─────────────────────
  try {
    await browser.runtime.sendMessage({
      type:         'merlin:startLoginPoll',
      pollEndpoint,
      pollToken,
      serverUrl:    url,
      loginTabId,
      backendKind,
    });
  } catch (e) {
    _lfReset();
    showStatus(t('options_cannotStartPolling', [e.message]), 'error');
  }
}

// ── Step 5: react to background result ────────────────────────────────────────

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes._merlinLoginFlowResult) return;

  const result = changes._merlinLoginFlowResult.newValue;
  if (!result) return;

  // Clean up immediately so stale results don't fire on next open
  browser.storage.local.remove('_merlinLoginFlowResult').catch(() => {});

  _lfReset();

  if (result.cancelled) {
    return;
  }

  if (result.error) {
    showStatus(result.error, 'error');
    return;
  }

  if (result.success) {
    $('nextcloudUrl').value = result.serverUrl;
    showStatus(t('options_loggedInAs', [result.loginName]), 'success', 0);
    showCloseButton();
    setLoggedIn(true);
  }
});

// ─── Load saved settings ──────────────────────────────────────────────────────

async function loadSettings() {
  const { nextcloudUrl, username, appPassword } = await getCredentials();

  // A URL whose permission prompt was not granted (yet) stays in the field.
  const { [PENDING_LOGIN_KEY]: pending } = await browser.storage.local.get(PENDING_LOGIN_KEY);
  prefillUrlField(nextcloudUrl || pending?.url);

  // Show welcome hint when the page is opened and no credentials are stored yet
  if (!nextcloudUrl && !username && !appPassword) {
    showStatus(t('options_welcomeStandalone'), 'info', 0);
  }

  setLoggedIn(!!(username && appPassword));

  // Restore in-progress UI state if the background is still polling
  const { _merlinLoginFlow } = await browser.storage.local.get('_merlinLoginFlow');
  // An expired flow (e.g. because Firefox unloaded the background page) no
  // longer counts as active; the background script cleans it up on its next
  // alarm.
  if (_merlinLoginFlow?.active && Date.now() <= (_merlinLoginFlow.deadline ?? 0)) {
    setLoginFlowActive(true);
    showStatus(t('options_completeLogin'), 'info', 0);
  }
}

// ─── Logout ───────────────────────────────────────────────────────────────────

async function logout() {
  await clearCredentials();

  // Reset the UI to the "not connected" state of a first start
  prefillUrlField('');
  setLoggedIn(false);
  showStatus(t('options_loggedOutWelcomeStandalone'), 'info', 0);
}

// ─── Wire everything up ───────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();

  $('loginFlowBtn').addEventListener('click', () => (_loggedIn && !_lfActive ? logout() : startLoginFlow()));
  $('nextcloudUrl').addEventListener('input', onUrlInput);
  $('nextcloudUrl').addEventListener('focus', onUrlFocus);
  // Enter logs in. Nothing happens while logged in or during a login.
  $('nextcloudUrl').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !_lfActive && !_loggedIn) startLoginFlow();
  });
});

// ─── Reminder times ───────────────────────────────────────────────────────────

// The section shows up once connected to a server that supports reminders.
async function refreshReminderSettings() {
  await syncReminders();
  const { times, supported } = await getReminderState();
  $('reminderSection').hidden = !supported;
  for (const [key, value] of Object.entries(times)) $(key).value = value;
}

async function saveReminderTime(input) {
  if (!input.value) return;
  const creds = await getCredentials();
  try {
    const response = await reminderFetch(creds, '/settings', { method: 'PUT', body: { [input.id]: input.value } });
    if (!response.ok) throw new Error();
    await loadReminderTimes(creds);
  } catch {
    showStatus(t('reminders_settingsSaveFailed'), 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  for (const key of Object.keys(REMINDER_TIME_DEFAULTS)) {
    $(key).addEventListener('change', event => saveReminderTime(event.target));
  }
  refreshReminderSettings();
});

// Login and logout change what the section may show.
browser.storage.onChanged.addListener((changes) => {
  if (changes._merlinLoginFlowResult?.newValue?.success || changes.username || changes.appPassword) {
    refreshReminderSettings();
  }
});
