// src/models/Booking.js
// Stores confirmed viewings so we can reschedule/cancel later.

import mongoose from "mongoose";

const BookingSchema = new mongoose.Schema(
  {
    waNumber: { type: String, index: true, required: true },
    propertyId: { type: String, required: true },
    propertyAddress: String,

    startISO: { type: String, required: true },
    endISO: { type: String, required: true },

    calendarEventId: { type: String, index: true },
    status: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" }
  },
  { timestamps: true }
);

export const Booking = mongoose.model("Booking", BookingSchema);
