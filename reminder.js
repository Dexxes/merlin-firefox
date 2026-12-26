'use strict';

// The window of a due reminder, for Firefox and Thunderbird, whose
// notifications can't have buttons. It closes itself once the reminder is
// dismissed, here or on another device, or after its hour.

const ext = globalThis.browser ?? globalThis.chrome;
const params = new URLSearchParams(location.search);
const articleId = Number(params.get('id'));
const remindAt = Number(params.get('at'));

async function refresh() {
  const { _merlinReminders: list = {}, _merlinRemindersNotified: notified = {} } =
    await ext.storage.local.get(['_merlinReminders', '_merlinRemindersNotified']);
  if (notified[articleId] !== remindAt) {
    window.close();
    return;
  }
  const item = list[articleId];
  if (item) document.getElementById('title').textContent = item.title || item.url || 'Merlin';
}

async function act(action) {
  await ext.runtime.sendMessage({ type: 'merlin:reminderAction', action, articleId, remindAt });
  window.close();
}

document.getElementById('openBtn').addEventListener('click', () => act('open'));
document.getElementById('dismissBtn').addEventListener('click', () => act('dismiss'));
ext.storage.onChanged.addListener(refresh);
refresh();
