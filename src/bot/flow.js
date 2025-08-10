
import { Session } from "../models/Session.js";
import { qualifyTenant } from "../services/qualificationService.js";

/**
 * Utility to safely create or fetch a session by WhatsApp number.
 */
// async function getOrCreateSession(waNumber) {
//   let s = await Session.findOne({ waNumber });
//   if (!s) s = await Session.create({ waNumber, intent: "start" });
//   return s;
// }

// helper: remove any existing session for a number (hard reset)
async function hardResetSession(waNumber) {
    await Session.deleteOne({ waNumber });              // nuke old state
    return Session.create({ waNumber, intent: "start" }); // fresh doc
}

/**
 * Main entry to handle a text message from a user.
 * Returns the reply string to send back via WhatsApp Cloud API.
 */
export async function handleIncomingMessage(waNumber, text) {
    const botName = process.env.BOT_DISPLAY_NAME || "Praveen - Tranquility Homes";
    const msg = (text || "").trim();
    //   const s = await getOrCreateSession(waNumber);

    // NEW: hard reset keywords (case-insensitive)
    if (/^(reset|restart|start over)\b/i.test(msg)) {
        const s = await hardResetSession(waNumber);
        return `All set — starting fresh. I’m ${botName}. 👋\nPlease share your *full name* and *email address*.\nExample: Jane Smith, jane@example.com`;
    }

    // Allow user to restart at any time
    if (/^start\b/i.test(msg)) {
        const s = (await Session.findOne({ waNumber }))
            || (await Session.create({ waNumber, intent: "start" })); // only creates if missing
        s.intent = "start";
        await s.save();
    }

    // 1) START -> ask for contact
    if (s.intent === "start") {
        s.intent = "qualify_contact";
        await s.save();
        return `Hello! I’m ${botName}. I’d love to help you find a home in Leicester.\n\nCould you share your *full name* and *email address*?\nExample: Jane Smith, jane@example.com`;
    }

    // 2) CONTACT -> store name/email
    if (s.intent === "qualify_contact") {
        const parts = msg.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
        if (parts.length < 2) {
            return `Please send: *Full Name, Email*\nExample: Jane Smith, jane@example.com`;
        }
        const [fullName, email] = parts;
        s.collected.contact = { fullName, email };
        s.intent = "qualify_occupancy";
        await s.save();
        return `Thanks, ${fullName}! 👋\nHow many people will live in the property, and what’s the relationship (single/couple/family/friends)?`;
    }

    // 3) OCCUPANCY -> store count + relationship
    if (s.intent === "qualify_occupancy") {
        // Pull the first number we see as the count, fallback to 1
        const countMatch = msg.match(/(\d+)/);
        const count = countMatch ? Number(countMatch[1]) : 1;
        s.collected.occupancy = { count, relationship: msg };
        s.intent = "qualify_timeline";
        await s.save();
        return `Got it. When would you like to move in, and do you have a notice period to serve?`;
    }

    // 4) TIMELINE -> store desired move-in + notice info
    if (s.intent === "qualify_timeline") {
        s.collected.timeline = { desiredMoveIn: msg, noticeNeeded: msg };
        s.intent = "qualify_legal";
        await s.save();
        return `A quick legal check: Do you have *Right to Rent* in the UK? (yes/no)`;
    }

    // 5) LEGAL -> store rightToRent
    if (s.intent === "qualify_legal") {
        const yes = /^y/i.test(msg);
        s.collected.legal = { rightToRent: yes };
        s.intent = "qualify_employment";
        await s.save();
        return `Thanks. Could you share your *employment type* (permanent / temporary / self-employed / unemployed), *job title*, *gross annual income* (before tax), and *months in current role*?\nExample: permanent, Software Engineer, 36000, 8`;
    }

    // 6) EMPLOYMENT -> parse and store (type, title, income, months)
    if (s.intent === "qualify_employment") {
        // Expect a CSV-ish line: "permanent, Software Engineer, 36000, 8"
        const parts = msg.split(/[,\n]/).map(x => x.trim());
        // Handle short inputs gracefully
        const employmentType = (parts[0] || "").toLowerCase();
        const jobTitle = parts[1] || "";
        const gross = Number(parts[2] || 0);
        const months = Number(parts[3] || 0);

        s.collected.employment = {
            employmentType,
            jobTitle,
            grossAnnualIncome: gross,
            monthsInCurrentRole: months
        };

        // We’ll gather preferences next
        s.intent = "collect_preferences";
        await s.save();

        // Compute a preliminary qualification to set expectations (max affordable rent)
        const prelim = qualifyTenant({ employment: s.collected.employment, legal: s.collected.legal, occupancy: s.collected.occupancy });
        s.qualification = prelim;
        await s.save();

        if (prelim.status === "rejected") {
            const maxHint = Math.floor((s.collected.employment?.grossAnnualIncome || 0) / 36);
            return `Thank you for the info. Unfortunately, based on our criteria we can’t proceed right now.\nReason: ${prelim.reason}\nIf you’d like, I can still show options around *£${maxHint}*/month if that helps your search.`;
        }

        if (prelim.status === "followup") {
            return `Thanks! Quick note: ${prelim.reason}. We can proceed while documents are confirmed.\n\nLastly, please share your *preferences*:\n• Max monthly rent\n• Bedrooms\n• Preferred areas (comma-separated)\n• Must-haves: parking/garden/furnished/unfurnished, pets?\nExample:\n800, 2, Stoneygate;Clarendon Park, parking,garden,unfurnished,no-pets`;
        }

        // approved
        return `Brilliant! you meet our criteria so far. 🎉\nNow, your *preferences* please:\n• Max monthly rent\n• Bedrooms\n• Preferred areas (comma-separated)\n• Must-haves: parking/garden/furnished/unfurnished, pets?\nExample:\n800, 2, Stoneygate;Clarendon Park, parking,garden,unfurnished,no-pets`;
    }

    // 7) PREFERENCES -> store and finish qualification step
    if (s.intent === "collect_preferences") {
        // Example input:
        // "800, 2, Stoneygate;Clarendon Park, parking,garden,unfurnished,no-pets"
        // We’ll parse flexibly—spaces or semicolons are fine for areas.
        const chunks = msg.split("\n").join(",").split(",").map(x => x.trim()).filter(Boolean);

        // Pick sensible defaults if some fields are missing.
        const maxRent = Number(chunks[0] || 0);
        const bedrooms = Number(chunks[1] || 0);

        // Areas may be in chunk[2] (single) or semicolon-separated—normalize to array
        let areasRaw = chunks[2] || "";
        let areas = areasRaw.split(";").map(x => x.trim()).filter(Boolean);
        if (!areas.length && areasRaw) areas = [areasRaw];

        // Features may span the remaining chunks
        const featuresStr = chunks.slice(3).join(",").toLowerCase();
        const furnished =
            featuresStr.includes("unfurnished") ? "unfurnished" :
                featuresStr.includes("furnished") ? "furnished" : "either";

        const prefs = {
            maxRent,
            bedrooms,
            areas,
            features: {
                parking: featuresStr.includes("parking"),
                garden: featuresStr.includes("garden"),
                furnished,
                pets: featuresStr.includes("pets") && !featuresStr.includes("no-pets")
            }
        };

        s.collected.preferences = prefs;

        // Finalize qualification up to a max rent (we’ll verify against specific property rent in the next step)
        const finalQual = qualifyTenant(
            { employment: s.collected.employment, legal: s.collected.legal, occupancy: s.collected.occupancy },
            prefs.maxRent || undefined
        );
        s.qualification = finalQual;

        // Move to the next phase (search) for the next step of the build
        s.intent = "search";
        await s.save();

        if (finalQual.status === "rejected") {
            const needed = (prefs.maxRent || 0) * 36;
            return `Thanks for sharing your preferences. Unfortunately, your income would need to be at least £${needed.toLocaleString()} gross for a £${prefs.maxRent}/mo budget.\nWould you like me to suggest a budget that fits your current income?`;
        }

        if (finalQual.status === "followup") {
            return `Great, I’ve saved your preferences. Note: ${finalQual.reason}.\nWhen you’re ready, say “show options” and I’ll share suitable homes.`;
        }

        // approved
        return `Perfect! You’re qualified up to about *£${finalQual.approvedForMaxRent}*/month.\nSay “show options” and I’ll share the top matches next.`;
    }

    // 8) Search phase placeholder (we’ll implement ranking in the next step)
    if (s.intent === "search") {
        // user might say “show options” too early (we’ll add real results next)
        if (/show options|options|search/i.test(msg)) {
            return `Awesome! I’m ready to find properties for you. In the next step, I’ll plug in the dataset and show your top matches.`;
        }
        return `You’re all set. Say “show options” whenever you’d like to see matching homes.`;
    }

    // Fallback
    return `I’m here to help you find a great home. You can say “start” to begin, or “show options” once qualified.`;
}
