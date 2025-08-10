

import mongoose from "mongoose";

const SessionSchema = new mongoose.Schema(
    {
        waNumber: { type: String, required: true, unique: true, index: true }, // e.g. "447812392717"
        intent: { type: String, default: "start" }, // start|qualify_contact|qualify_occupancy|qualify_timeline|qualify_legal|qualify_employment|collect_preferences|search|book
        name: String, // optional convenience

        collected: {
            contact: {
                fullName: String,
                email: String
            },
            occupancy: {
                count: Number,
                relationship: String,
                childrenAges: [Number]
            },
            timeline: {
                desiredMoveIn: String,
                noticeNeeded: String
            },
            legal: {
                rightToRent: Boolean
            },
            employment: {
                jobTitle: String,
                employmentType: String, // permanent|temporary|self-employed|unemployed
                grossAnnualIncome: Number, // GBP (gross)
                monthsInCurrentRole: Number,
                selfEmployedYears: Number
            },
            preferences: {
                maxRent: Number,          // GBP/mo
                bedrooms: Number,
                areas: [String],
                features: {
                    parking: Boolean,
                    garden: Boolean,
                    furnished: String,      // furnished|unfurnished|either
                    pets: Boolean
                },
                propertyType: String
            }
        },

        qualification: {
            status: {
                type: String,
                enum: ["unknown", "approved", "rejected", "followup"],
                default: "unknown"
            },
            reason: String,
            approvedForMaxRent: Number // if approved, we store what rent they qualify for (income/36)
        },
        lastRecommended: { type: [String], default: [] }, // store Ref IDs like ["P002","P010","P034"]
        pendingBooking: {
            type: new mongoose.Schema(
                {
                    mode: { type: String, enum: ["create", "reschedule"], default: "create" },
                    propertyId: String,
                    // store the actual offered slot starts so user "1..N" maps reliably
                    slotStarts: [String],
                    existingBookingId: String // used for reschedule flow
                },
                { _id: false }
            ),
            default: null
        },
    },

    { timestamps: true }
);

export const Session = mongoose.model("Session", SessionSchema);
