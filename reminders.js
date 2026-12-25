'use strict';

// Reminders, shared by the background script, the save dialog and the options
// page. The Merlin server holds the list; every device schedules its own
// notifications. This extension re-reads the list every few minutes while the
// browser runs. The file is identical in merlin-chromium and merlin-firefox.
//
// Uses serverBase(), basicAuthHeader(), isAllowedServerUrl(), getCredentials()
// and t() from common.js.

const reminderExt = globalThis.browser ?? globalThis.chrome;

const REMINDER_PREFIX         = 'merlin-reminder:'; // alarm and notification IDs
const REMINDER_SYNC_ALARM     = 'merlin-reminders-sync';
const REMINDER_SYNC_MINUTES   = 5;
const REMINDER_HINT_MS        = 30 * 60 * 1000;
const REMINDER_TIMEOUT_MS     = 10_000;

const REMINDER_TIME_DEFAULTS = {
  reminderEveningTime:  '18:00',
  reminderMorningTime:  '09:00',
  reminderWeekendTime:  '10:00',
  reminderNextWeekTime: '09:00',
};

// ─── Quick choices ────────────────────────────────────────────────────────────
// Same rules as the web app and the mobile apps: "this evening" disappears once
// the time has passed, "weekend" is the next Saturday whose time is still ahead,
// "next week" the next Monday after today.

function quickReminderChoices(times, now = new Date()) {
  const settings = { ...REMINDER_TIME_DEFAULTS, ...times };
  const at = (dayOffset, time) => {
    const [hours, minutes] = String(time).split(':').map(Number);
    const date = new Date(now);
    date.setDate(date.getDate() + dayOffset);
    date.setHours(hours, minutes, 0, 0);
    return date;
  };
  const day = now.getDay();
  const toSaturday = (6 - day + 7) % 7;
  let weekend = at(toSaturday, settings.reminderWeekendTime);
  if (weekend <= now) weekend = at(toSaturday + 7, settings.reminderWeekendTime);
  return [
    { key: 'tonight',  date: at(0, settings.reminderEveningTime) },
    { key: 'tomorrow', date: at(1, settings.reminderMorningTime) },
    { key: 'weekend',  date: weekend },
    { key: 'nextWeek', date: at((1 - day + 7) % 7 || 7, settings.reminderNextWeekTime) },
  ].filter(choice => choice.date > now);
}

// ─── Server ───────────────────────────────────────────────────────────────────

function reminderCredentialsComplete(creds) {
  return Boolean(creds.nextcloudUrl && creds.username && creds.appPassword
    && isAllowedServerUrl(creds.nextcloudUrl));
}

function reminderWebBase(creds) {
  const base = serverBase(creds.nextcloudUrl);
  return creds.backendKind === 'standalone' ? base : `${base}/index.php/apps/merlin`;
}

// A 401 here is deliberately not counted by recordAuthFailure(): this runs
// unattended every few minutes and must not log the user out on its own.
function reminderFetch(creds, path, { method = 'GET', body } = {}) {
  const headers = { 'Authorization': basicAuthHeader(creds.username, creds.appPassword) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${reminderWebBase(creds)}/api${path}`, {
    method,
    headers,
    body:   body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REMINDER_TIMEOUT_MS),
  });
}

// ─── Sync ─────────────────────────────────────────────────────────────────────

// One sync at a time, so two callers can't notify twice.
let _reminderQueue = Promise.resolve();

function syncReminders() {
  _reminderQueue = _reminderQueue.then(_syncReminders).catch(() => false);
  return _reminderQueue;
}

// Returns true when the list was read from the server.
async function _syncReminders() {
  const creds = await getCredentials();
  if (!reminderCredentialsComplete(creds)) {
    await clearReminders();
    return false;
  }

  const response = await reminderFetch(creds, '/reminders');
  if (response.status === 404) {
    // Older server without reminders.
    await reminderExt.storage.local.set({ _merlinRemindersSupported: false });
    return false;
  }
  if (!response.ok) return false;
  const { reminders } = await response.json();
  if (!Array.isArray(reminders)) return false;

  const { _merlinReminders: previous = {} } = await reminderExt.storage.local.get('_merlinReminders');
  const next = {};
  for (const item of reminders) next[item.articleId] = item;
  await reminderExt.storage.local.set({ _merlinReminders: next, _merlinRemindersSupported: true });

  for (const alarm of await reminderExt.alarms.getAll()) {
    if (alarm.name.startsWith(REMINDER_PREFIX) && !next[alarm.name.slice(REMINDER_PREFIX.length)]) {
      await reminderExt.alarms.clear(alarm.name);
    }
  }
  for (const item of Object.values(next)) {
    if (item.remindAt * 1000 > Date.now()) {
      reminderExt.alarms.create(`${REMINDER_PREFIX}${item.articleId}`, { when: item.remindAt * 1000 });
    } else if (previous[item.articleId]?.remindAt === item.remindAt) {
      // Fell due while the browser was closed. Reminders first seen after
      // their time are not shown.
      await showReminder(item);
    }
  }

  await loadReminderTimes(creds);
  return true;
}

async function loadReminderTimes(creds) {
  const response = await reminderFetch(creds, '/settings');
  if (!response.ok) return;
  const settings = await response.json();
  const times = {};
  for (const key of Object.keys(REMINDER_TIME_DEFAULTS)) {
    if (typeof settings[key] === 'string' && /^\d{2}:\d{2}$/.test(settings[key])) times[key] = settings[key];
  }
  await reminderExt.storage.local.set({ _merlinReminderTimes: times });
}

async function getReminderState() {
  const { _merlinReminderTimes: times = {}, _merlinRemindersSupported: supported = false } =
    await reminderExt.storage.local.get(['_merlinReminderTimes', '_merlinRemindersSupported']);
  return { times: { ...REMINDER_TIME_DEFAULTS, ...times }, supported };
}

// Stores a reminder on the server and schedules it here. `date` is a timestamp
// in milliseconds. Returns false when it could not be saved.
async function setReminder(creds, articleId, date, { title = '', url = '' } = {}) {
  const remindAt = Math.floor(date / 1000);
  try {
    const response = await reminderFetch(creds, `/articles/${encodeURIComponent(articleId)}/reminder`, {
      method: 'PUT',
      body:   { remindAt },
    });
    if (!response.ok) return false;
  } catch {
    return false;
  }
  const { _merlinReminders: list = {} } = await reminderExt.storage.local.get('_merlinReminders');
  list[articleId] = { articleId, title, url, remindAt };
  await reminderExt.storage.local.set({ _merlinReminders: list, _merlinRemindersSupported: true });
  reminderExt.alarms.create(`${REMINDER_PREFIX}${articleId}`, { when: remindAt * 1000 });
  return true;
}

async function clearReminders() {
  for (const alarm of await reminderExt.alarms.getAll()) {
    if (alarm.name.startsWith(REMINDER_PREFIX)) await reminderExt.alarms.clear(alarm.name);
  }
  await reminderExt.storage.local.remove(
    ['_merlinReminders', '_merlinRemindersNotified', '_merlinReminderTimes', '_merlinRemindersSupported']);
}

// ─── Notifications ────────────────────────────────────────────────────────────

async function showReminder(item) {
  const { _merlinRemindersNotified: notified = {} } =
    await reminderExt.storage.local.get('_merlinRemindersNotified');
  if (notified[item.articleId] === item.remindAt) return;
  notified[item.articleId] = item.remindAt;
  await reminderExt.storage.local.set({ _merlinRemindersNotified: notified });

  const id = `${REMINDER_PREFIX}${item.articleId}`;
  const options = {
    type:    'basic',
    iconUrl: reminderExt.runtime.getURL('icons/icon-128.png'),
    title:   item.title || item.url || 'Merlin',
    message: t('reminders_notificationMessage'),
  };
  try {
    // Keeps the notification up until it is dismissed. Firefox rejects the
    // property.
    await reminderExt.notifications.create(id, { ...options, requireInteraction: true });
  } catch {
    await reminderExt.notifications.create(id, options);
  }
}

async function onReminderAlarm(alarm) {
  if (alarm.name === REMINDER_SYNC_ALARM) {
    await syncReminders();
    return;
  }
  if (!alarm.name.startsWith(REMINDER_PREFIX)) return;
  // Sync first: the reminder may have been removed or moved on another device.
  // Offline, the stored entry is used.
  await syncReminders();
  const { _merlinReminders: list = {} } = await reminderExt.storage.local.get('_merlinReminders');
  const item = list[alarm.name.slice(REMINDER_PREFIX.length)];
  if (item && item.remindAt * 1000 <= Date.now() + 60_000) await showReminder(item);
}

// A click opens the article in the Merlin web reader.
async function onReminderNotificationClick(id) {
  if (!id.startsWith(REMINDER_PREFIX)) return;
  const creds = await getCredentials();
  if (!creds.nextcloudUrl) return;
  await reminderExt.tabs.create({ url: `${reminderWebBase(creds)}/#article-${id.slice(REMINDER_PREFIX.length)}` });
  await reminderExt.notifications.clear(id);
}

async function scheduleReminderSync() {
  // Firefox drops alarms on restart, so this runs on every background start.
  if (!(await reminderExt.alarms.get(REMINDER_SYNC_ALARM))) {
    reminderExt.alarms.create(REMINDER_SYNC_ALARM, { delayInMinutes: 0.5, periodInMinutes: REMINDER_SYNC_MINUTES });
  }
}

// Called once by the background script.
function registerReminderListeners() {
  reminderExt.alarms.onAlarm.addListener(onReminderAlarm);
  reminderExt.notifications.onClicked.addListener(onReminderNotificationClick);
  reminderExt.runtime.onStartup.addListener(syncReminders);
  reminderExt.runtime.onInstalled.addListener(syncReminders);
  scheduleReminderSync().catch(() => {});
}
