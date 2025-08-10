
import { Session } from "../models/Session.js";
import { qualifyTenant } from "../services/qualificationService.js";
import { getById, allProperties } from "../services/propertyService.js";
import { rankProperties } from "../services/ranker.js";
import { propertyCard } from "../services/formatters.js";
import { Booking } from "../models/Booking.js";
import { getAvailableSlots, createViewing, updateViewing, cancelViewing } from "../services/calendarService.js";
import { aiExtract, aiPolishReply } from "../services/ai.js";

/**
 * Utility to safely create or fetch a session by WhatsApp number.
 */
// async function getOrCreateSession(waNumber) {
//     let s = await Session.findOne({ waNumber });
//     if (!s) s = await Session.create({ waNumber, intent: "start" });
//     return s;
// }

/**
 * Main entry to handle a text message from a user.
 * Returns the reply string to send back via WhatsApp Cloud API.
 */
export async function handleIncomingMessage(waNumber, text) {
    const botName = process.env.BOT_DISPLAY_NAME || "Praveen - Tranquility Homes";
    const msg = (text || "").trim();
    let s = await (await Session.findOne({ waNumber })) || (await Session.create({ waNumber, intent: "start" }));

    // --- Global commands ---
    if (/^(reset|restart|start over)\b/i.test(msg)) {
        await Session.deleteOne({ waNumber });
        s = await Session.create({ waNumber, intent: "start" });
        return `All set - starting fresh. I’m ${botName}. 👋\nPlease share your *full name* and *email address*.\nExample: Jane Smith, jane@example.com`;
    }

    if (/^start\b/i.test(msg)) {
        s.intent = "qualify_contact";
        // s.retries = 0;
        await s.save();
        return `Starting from the top. I’m ${botName}. 👋\nPlease share your *full name* and *email address*.\nExample: Jane Smith, jane@example.com`;
    }

    // NEW: cancel latest confirmed booking
    if (/^cancel\b/i.test(msg)) {
        const latest = await Booking.findOne({ waNumber, status: "confirmed" }).sort({ createdAt: -1 });
        if (!latest) return `I couldn’t find a confirmed viewing to cancel. If you just booked, try again in a moment or say “reschedule”.`;

        await cancelViewing(latest.calendarEventId);
        latest.status = "cancelled";
        await latest.save();

        return `Understood - your viewing for *${new Date(latest.startISO).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}* at ${latest.propertyAddress} has been *cancelled*.`;
    }

    // NEW: reschedule flow entry
    if (/^resched/i.test(msg)) {
        const latest = await Booking.findOne({ waNumber, status: "confirmed" }).sort({ createdAt: -1 });
        if (!latest) return `I couldn’t find a confirmed viewing to reschedule. If you haven’t booked yet, reply with a property *Ref* (e.g., P002).`;

        const slots = await getAvailableSlots({ days: 10 });
        if (!slots.length) return `We’re fully booked for the next few days — please try again later.`;

        s.pendingBooking = {
            mode: "reschedule",
            propertyId: latest.propertyId,
            existingBookingId: String(latest._id),
            slotStarts: slots.map(x => x.start)
        };
        s.intent = "book_pick_slot";
        await s.save();

        const list = slots.map((sl, i) =>
            `${i + 1}. ${new Date(sl.start).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`
        ).join("\n");

        return `Sure — here are the next available times:\n${list}\n\nReply with a number (1-${slots.length}).`;
    }

    // 1) START -> ask for contact
    if (s.intent === "start") {
        s.intent = "qualify_contact";
        await s.save();
        return `Hello! I’m ${botName}. I’d love to help you find a home in Leicester.\n\nCould you share your *full name* and *email address*?\nExample: Jane Smith, jane@example.com`;
    }

    // 2) CONTACT -> store name/email
    if (s.intent === "qualify_contact") {
        // AI-first
        const ai = await aiExtract("qualify_contact", msg);
        let fullName = ai?.full_name || null;
        let email = ai?.email || null;

        // Fallback regex if AI absent/failed
        if (!fullName || !email) {
            const parts = msg.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
            const looksLikeEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || "");
            if (parts.length >= 2 && looksLikeEmail(parts[1])) {
                fullName = fullName || parts[0];
                email = email || parts[1];
            }
        }
        if (!fullName || !email) {
            const raw = `Please share your *full name* and *email*. Example: Jane Smith, jane@example.com`;
            return aiPolishReply(raw);
        }
        s.collected.contact = { fullName, email };
        s.intent = "qualify_occupancy";
        await s.save();
        return aiPolishReply(`Thanks, ${fullName}! 👋\nHow many people will live in the property, and what's the relationship (single/couple/family/friends)?`);
    }

    // 3) OCCUPANCY -> store count + relationship
    if (s.intent === "qualify_occupancy") {
        const ai = await aiExtract("qualify_occupancy", msg);
        let count = ai?.occupants_count ?? null;
        let relationship = ai?.relationship || msg;

        // fallback to first number
        if (!count) {
            const m = msg.match(/(\d+)/);
            if (m) count = Number(m[1]);
        }
        if (!count || count < 1 || count > 12) {
            return aiPolishReply(`Please send occupants count and relationship. Example: *2, couple*`);
        }

        s.collected.occupancy = { count, relationship };
        s.intent = "qualify_timeline";
        await s.save();
        return aiPolishReply(`Got it. When would you like to move in, and do you have a notice period to serve?`);
    }

    // 4) TIMELINE -> store desired move-in + notice info
    if (s.intent === "qualify_timeline") {
        const ai = await aiExtract("qualify_timeline", msg);
        s.collected.timeline = {
            desiredMoveIn: ai?.desired_move_in || msg,
            noticeNeeded: ai?.notice_period || msg
        };
        s.intent = "qualify_legal";
        await s.save();
        return aiPolishReply(`A quick legal check: do you have *Right to Rent* in the UK? (yes/no)`);
    }

    // 5) LEGAL -> store rightToRent
    if (s.intent === "qualify_legal") {
        const ai = await aiExtract("qualify_legal", msg);
        let right = typeof ai?.right_to_rent === "boolean" ? ai.right_to_rent : /^y/i.test(msg);
        s.collected.legal = { rightToRent: right };
        s.intent = "qualify_employment";
        await s.save();
        return aiPolishReply(`Thanks. Please send: *employment type*, *job title*, *gross annual income* (before tax), *months in current role*.\nExample: permanent, Software Engineer, 36000, 8`);
    }

    // 6) EMPLOYMENT -> parse and store (type, title, income, months)
    if (s.intent === "qualify_employment") {
        const ai = await aiExtract("qualify_employment", msg);
        const employmentType = (ai?.employment_type || "").toLowerCase();
        const jobTitle = ai?.job_title || "";
        const gross = Number(ai?.gross_annual_income || 0);
        const months = Number(ai?.months_in_current_role || 0);

        const validType = ["permanent", "temporary", "self-employed", "unemployed"].includes(employmentType);
        if (!validType || !Number.isFinite(gross) || gross <= 0 || !Number.isFinite(months)) {
            return aiPolishReply(`Please send details like:\n*permanent, Software Engineer, 36000, 8*`);
        }

        s.collected.employment = {
            employmentType,
            jobTitle,
            grossAnnualIncome: gross,
            monthsInCurrentRole: months
        };

        const prelim = qualifyTenant(
            { employment: s.collected.employment, legal: s.collected.legal, occupancy: s.collected.occupancy }
        );
        s.qualification = prelim;
        s.intent = "collect_preferences";
        await s.save();

        if (prelim.status === "rejected") {
            const maxHint = Math.floor(gross / 36);
            return aiPolishReply(
                `Thanks for the info. Based on our criteria we can’t proceed.\nReason: ${prelim.reason}\nIf helpful, we can look around *£${maxHint}*/month instead.\nPlease share your preferences next: max rent, bedrooms, areas, and must-haves.`
            );
        }
        if (prelim.status === "followup") {
            return aiPolishReply(
                `Thanks! Note: ${prelim.reason}. We can proceed while documents are confirmed.\nNow your *preferences*: max rent, bedrooms, areas, and must-haves (parking/garden/furnished/unfurnished, pets?).`
            );
        }
        return aiPolishReply(
            `Brilliant—you meet our criteria so far. 🎉\nPlease share your *preferences*: max rent, bedrooms, areas, and must-haves (parking/garden/furnished/unfurnished, pets?).`
        );
    }

    // 7) PREFERENCES -> store and finish qualification step
    if (s.intent === "collect_preferences") {
        const ai = await aiExtract("collect_preferences", msg);

        const maxRent = Number(ai?.max_rent || 0);
        const bedrooms = Number(ai?.bedrooms || 0);
        const areas = Array.isArray(ai?.areas) ? ai.areas.filter(Boolean) : [];
        const f = ai?.features || {};
        const furnished =
            f?.furnished === "furnished" || f?.furnished === "unfurnished"
                ? f.furnished
                : "either";

        if (!Number.isFinite(maxRent) || maxRent <= 0 || !Number.isFinite(bedrooms) || bedrooms <= 0) {
            return aiPolishReply(
                `Please send preferences like:\n*800, 2, Stoneygate;Clarendon Park, parking,garden,unfurnished,no-pets*`
            );
        }

        s.collected.preferences = {
            maxRent,
            bedrooms,
            areas,
            features: {
                parking: !!f?.parking,
                garden: !!f?.garden,
                furnished,
                pets: !!f?.pets
            }
        };

        const finalQual = qualifyTenant(
            { employment: s.collected.employment, legal: s.collected.legal, occupancy: s.collected.occupancy },
            maxRent
        );
        s.qualification = finalQual;
        s.intent = "search";
        await s.save();

        if (finalQual.status === "rejected") {
            const needed = maxRent * 36;
            return aiPolishReply(
                `Thanks for the details. For a £${maxRent}/mo budget, income needs to be at least £${needed.toLocaleString()} gross/year. ` +
                `You can *reset* to try a different budget, or say “help”.`
            );
        }
        if (finalQual.status === "followup") {
            return aiPolishReply(`Great — preferences saved. Note: ${finalQual.reason}. Say “show options” for suitable homes.`);
        }
        return aiPolishReply(`Perfect! You’re qualified up to about *£${finalQual.approvedForMaxRent}*/month.\nSay “show options” to see your top matches.`);
    }

    // 8) Search phase placeholder (we’ll implement ranking in the next step)

    if (s.intent === "search") {
        // user explicitly asks to see options

        // If user sends a property Ref directly (e.g., "P002"), jump to slot offering
        const ref = (msg.match(/P\d{3}/i) || [])[0]?.toUpperCase();
        if (ref) {
            const chosen = getById(ref);
            if (!chosen) return `I couldn’t find ${ref}. Say “show options” to see top matches first.`;

            // Check they qualify for THIS property's rent
            const qual = qualifyTenant(
                { employment: s.collected?.employment, legal: s.collected?.legal, occupancy: s.collected?.occupancy },
                chosen.Monthly_Rent
            );
            if (qual.status !== "approved") {
                return `Thanks for your interest. For this property at £${chosen.Monthly_Rent}/mo, you’d need £${(chosen.Monthly_Rent * 36).toLocaleString()} gross/year.\nStatus: ${qual.status.toUpperCase()} — ${qual.reason}`;
            }

            // Offer slots
            const slots = await getAvailableSlots({ days: 10 });
            if (!slots.length) return `We’re fully booked for the next few days — please try again later.`;

            s.pendingBooking = {
                mode: "create",
                propertyId: chosen.Property_ID,
                slotStarts: slots.map(x => x.start)
            };
            s.intent = "book_pick_slot";
            await s.save();

            const list = slots.map((sl, i) =>
                `${i + 1}. ${new Date(sl.start).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`
            ).join("\n");

            return `Lovely choice!\n${propertyCard(chosen)}\n\nPlease pick a time:\n${list}\n\n(Reply with a number 1-${slots.length})`;
        }

        if (/show options|options|search/i.test(msg)) {
            const props = allProperties();
            const occ = s.collected?.occupancy?.count || 1;
            const pref = s.collected?.preferences || {};

            // rank and take top 3
            console.log(rankProperties(props, pref, occ));

            const ranked = rankProperties(props, pref, occ).slice(0, 5);

            if (!ranked.length) {
                return `I couldn’t find close matches in that budget/occupancy.\nWould you like me to broaden the budget by £100 and try again?`;
            }

            // remember which we sent (for booking later)
            s.lastRecommended = ranked.map(r => r.p.Property_ID);
            await s.save();

            const cards = ranked.map(r => propertyCard(r.p)).join(`\n\n—\n\n`);
            return `Here are your *top matches*:\n\n${cards}\n\nReply with the *Ref* (e.g., P002) if you want me to note your interest. (Booking comes next.)`;
        }

        // nudge if they typed something else
        return `Say “show options” to see your top matches, or *reset* to start over.`;
    }


    // 8) Slot selection handler
    if (s.intent === "book_pick_slot") {
        const idx = Number(msg) - 1;
        const starts = s.pendingBooking?.slotStarts || [];
        if (!Number.isInteger(idx) || idx < 0 || idx >= starts.length) {
            return `Please reply with a valid number between 1 and ${starts.length}.`;
        }

        const startISO = starts[idx];
        const endISO = new Date(new Date(startISO).getTime() + 60 * 60 * 1000).toISOString();

        if (s.pendingBooking.mode === "reschedule") {
            // RESCHEDULE existing event
            const existing = await Booking.findById(s.pendingBooking.existingBookingId);
            if (!existing || existing.status !== "confirmed") {
                s.pendingBooking = null;
                s.intent = "search";
                await s.save();
                return `I couldn’t find your current booking to reschedule. Please try again.`;
            }

            await updateViewing(existing.calendarEventId, { startISO, endISO });
            existing.startISO = startISO;
            existing.endISO = endISO;
            await existing.save();

            s.pendingBooking = null;
            s.intent = "search";
            await s.save();

            const when = new Date(startISO).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
            return `All set — your viewing has been *rescheduled* to *${when}*.`;
        }

        // CREATE new event
        const chosen = getById(s.pendingBooking.propertyId);
        if (!chosen) {
            s.pendingBooking = null;
            s.intent = "search";
            await s.save();
            return `Something changed with the selected property. Please say “show options” to pick again.`;
        }

        const ev = await createViewing({
            summary: `Viewing: ${chosen.Property_Address} (${chosen.Property_ID})`,
            description: `Prospect: ${s.collected?.contact?.fullName} (${s.collected?.contact?.email})\nWhatsApp: ${waNumber}`,
            startISO,
            endISO,
            location: chosen.Property_Address
        });

        // persist booking
        const booking = await Booking.create({
            waNumber,
            propertyId: chosen.Property_ID,
            propertyAddress: chosen.Property_Address,
            startISO,
            endISO,
            calendarEventId: ev.id,
            status: "confirmed"
        });

        s.pendingBooking = null;
        s.intent = "search";
        await s.save();

        const when = new Date(startISO).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        return `Brilliant! Your viewing is *booked* for *${when}* at:\n${chosen.Property_Address}\n\nIf you need to *reschedule* or *cancel*, just say so.`;
    }

    // Fallback
    return `I’m here to help you find a great home. You can say “start” to begin, or “show options” once qualified.`;
}
