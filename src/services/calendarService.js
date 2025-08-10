// src/services/calendarService.js
// Generates viewable slots (weekday 17–19, weekend 09–18), filters out clashes,
// and creates/updates/deletes events in Google Calendar.

import { getGoogleCalendar } from "../config/google.js";

// generate candidate 1h slots for the next N days (default 14)
export async function getAvailableSlots({ fromISO, days = 14, durationMins = 60 }) {
  const { calendar, calendarId, tz } = getGoogleCalendar();

  const startBase = fromISO ? new Date(fromISO) : new Date();
  const candidates = [];

  for (let d = 0; d < days; d++) {
    const day = new Date(startBase);
    day.setDate(startBase.getDate() + d);

    const weekday = day.getDay(); // Sun=0 ... Sat=6
    let starts = [];

    if (weekday === 0 || weekday === 6) {
      // weekend: 09:00–18:00 → starts 09..17 (inclusive) to make 1h slots
      for (let h = 9; h <= 17; h++) starts.push(h);
    } else {
      // weekdays: 17:00–19:00 → starts 17..18
      for (let h = 17; h <= 18; h++) starts.push(h);
    }

    for (const h of starts) {
      const s = new Date(day);
      s.setHours(h, 0, 0, 0);
      const e = new Date(s);
      e.setMinutes(e.getMinutes() + durationMins);

      // Only future slots
      if (s <= new Date()) continue;

      candidates.push({
        start: s.toISOString(),
        end: e.toISOString()
      });
    }
  }

  if (!candidates.length) return [];

  // Pull existing events to exclude clashes
  const timeMin = candidates[0].start;
  const timeMax = candidates[candidates.length - 1].end;

  const { data } = await calendar.events.list({
    calendarId,
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime"
  });

  const busy = (data.items || []).map(ev => ({
    start: new Date(ev.start.dateTime || ev.start.date).getTime(),
    end: new Date(ev.end.dateTime || ev.end.date).getTime()
  }));

  const free = candidates.filter(s => {
    const sStart = new Date(s.start).getTime();
    const sEnd = new Date(s.end).getTime();
    // keep only those that do not overlap any busy interval
    return !busy.some(b => !(sEnd <= b.start || sStart >= b.end));
  });

  // cap to 8 suggestions to keep UX tidy
  return free.slice(0, 16);
}

export async function createViewing({ summary, description, startISO, endISO, location }) {
  const { calendar, calendarId, tz } = getGoogleCalendar();
  const res = await calendar.events.insert({
    calendarId,
    requestBody: {
      summary,
      description,
      location,
      start: { dateTime: startISO, timeZone: tz },
      end: { dateTime: endISO, timeZone: tz }
    }
  });
  return res.data; // contains id
}

export async function updateViewing(eventId, { startISO, endISO }) {
  const { calendar, calendarId, tz } = getGoogleCalendar();
  const res = await calendar.events.patch({
    calendarId,
    eventId,
    requestBody: {
      start: { dateTime: startISO, timeZone: tz },
      end: { dateTime: endISO, timeZone: tz }
    }
  });
  return res.data;
}

export async function cancelViewing(eventId) {
  const { calendar, calendarId } = getGoogleCalendar();
  await calendar.events.delete({ calendarId, eventId });
}
