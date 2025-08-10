// src/config/google.js
// Creates an authenticated Google Calendar client using a Service Account.
// NOTE: Share the target calendar with GOOGLE_CLIENT_EMAIL.

import { google } from "googleapis";

export function getGoogleCalendar() {
  const email = process.env.GOOGLE_CLIENT_EMAIL;
  const key = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");

  if (!email || !key) {
    throw new Error("Google service account credentials missing (GOOGLE_CLIENT_EMAIL/GOOGLE_PRIVATE_KEY)");
  }

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/calendar"]
  });

  const calendar = google.calendar({ version: "v3", auth });
  const calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
  const tz = process.env.BOOKING_TZ || "Europe/London";

  return { calendar, calendarId, tz, auth };
}
