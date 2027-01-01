'use strict';

// Lesestatistik von merlin-server: jedes Speichern nennt Gerät und Zeitpunkt; den Standort nur,
// wenn er in den Einstellungen eingeschaltet ist (storage.local.statsLocation, ab Werk aus).

function statsContext() {
  return {
    client: 'firefox',
    tzOffset: -new Date().getTimezoneOffset(),
    occurredAt: Math.floor(Date.now() / 1000),
  };
}

function currentPosition() {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
}

// Muss direkt aus dem Klick heraus aufgerufen werden.
function requestLocationAccess() {
  return browser.permissions.request({ permissions: ['geolocation'] });
}

// Reicht den Standort zum gerade gespeicherten Artikel nach. Scheitert still: die Speicherung
// selbst ist längst erledigt.
async function reportSaveLocation({ nextcloudUrl, authHeader, backendKind }, response) {
  try {
    const { statsLocation } = await browser.storage.local.get('statsLocation');
    if (statsLocation !== true) return;
    const data = await response.json();
    const articleId = Number(backendKind === 'standalone' ? data?.id : data?.item?.item_id);
    if (!articleId) return;
    const position = await currentPosition();
    if (!position) return;
    const prefix = backendKind === 'standalone' ? '/api' : '/index.php/apps/merlin/api';
    await fetch(`${serverBase(nextcloudUrl)}${prefix}/stats/events`, {
      method: 'POST',
      headers: { 'Authorization': authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [{
        type: 'locate', eventType: 'save', articleId, context: { ...statsContext(), ...position },
      }] }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    // Server ohne Statistik oder kein Standort.
  }
}

// Schalter auf der Einstellungsseite.
const statsPlaceToggle = typeof document === 'undefined' ? null : document.getElementById('statsPlace');
if (statsPlaceToggle) {
  browser.storage.local.get('statsLocation').then(({ statsLocation }) => {
    statsPlaceToggle.checked = statsLocation === true;
  });
  statsPlaceToggle.addEventListener('change', async () => {
    const allowed = statsPlaceToggle.checked && await requestLocationAccess();
    document.getElementById('statsPlaceDenied').hidden = allowed || !statsPlaceToggle.checked;
    statsPlaceToggle.checked = allowed;
    await browser.storage.local.set({ statsLocation: allowed });
  });
}
