// src/services/ranker.js
// Scores each property vs user preferences (0-100) and returns ranked list.
import { aiRerank } from "./ai.js";

export function scoreMatch(pref, p) {
    let score = 0;
    console.log(pref, p);

    // Budget proximity (under budget = best)
    if (pref?.maxRent) {
        const diff = p.Monthly_Rent - pref.maxRent;
        if (diff <= 0) score += 40;       // within budget
        else if (diff <= 50) score += 25; // slightly over
        else if (diff <= 100) score += 10;
    }
    console.log(score);


    // Bedrooms
    if (pref?.bedrooms) {
        if (p.Number_of_Bedrooms === pref.bedrooms) score += 25;
        else if (p.Number_of_Bedrooms === pref.bedrooms + 1) score += 15;
    }

    console.log(score);
    // Areas
    if (pref?.areas?.length) {
        const wanted = pref.areas.map(a => a.toLowerCase());
        if (wanted.includes(String(p.Area).toLowerCase())) score += 15;
    }

    console.log(score);
    // Features
    const f = pref?.features || {};
    if (f.parking && p.Driveway_Parking) score += 6;
    if (f.garden && p.Garden) score += 6;

    console.log(score);
    // Furnishing
    if (f.furnished && f.furnished !== "either") {
        if (f.furnished === p.Furnished) score += 6;
    } else {
        score += 3; // flexible = slight boost
    }

    console.log(score);
    // Pets
    if (f.pets && p.Pet_Friendly) score += 4;
    if (!f.pets && !p.Pet_Friendly) score += 2;

    console.log(score);
    // Property type (optional)
    if (pref?.propertyType && p.Property_Type.toLowerCase() === pref.propertyType.toLowerCase()) {
        score += 6;
    }

    console.log(score);
    return Math.min(100, score);
}

export async function rankWithHybrid(props, pref, occupancyCount = 1) {
    // 1) deterministic filter + score
    const base = props
        .filter(p => !(occupancyCount && p.Maximum_Occupants && occupancyCount > p.Maximum_Occupants))
        .filter(p => !(pref?.maxRent && p.Monthly_Rent > pref.maxRent + 100))
        .map(p => ({ p, baseScore: scoreMatch(pref, p) }))
        .sort((a, b) => b.baseScore - a.baseScore);

    const enabled = String(process.env.AI_RERANK_ENABLED || "false").toLowerCase() === "true";
    if (!enabled) return base.map(x => ({ p: x.p, score: x.baseScore }));

    // 2) send top N to AI
    const topN = Number(process.env.AI_RERANK_TOP_N || 15);
    const weight = Number(process.env.AI_RERANK_WEIGHT || 0.25);
    const slice = base.slice(0, topN);

    const payload = slice.map(x => ({
        id: x.p.Property_ID,
        rent: x.p.Monthly_Rent,
        beds: x.p.Number_of_Bedrooms,
        area: x.p.Area,
        furnished: x.p.Furnished,
        garden: x.p.Garden,
        parking: x.p.Driveway_Parking,
        pets: x.p.Pet_Friendly,
        description: x.p.Description
    }));

    const aiScores = await aiRerank(pref, payload) || [];
    const aiMap = new Map(aiScores.map(r => [r.id, Number(r.ai_score) || 0]));

    // 3) combine: final = (1-weight)*base + weight*ai
    const combined = slice.map(x => {
        const ai = aiMap.get(x.p.Property_ID) ?? x.baseScore;
        return { p: x.p, score: (1 - weight) * x.baseScore + weight * ai };
    });

    // add the rest unchanged
    const rest = base.slice(topN).map(x => ({ p: x.p, score: x.baseScore }));
    return combined.concat(rest).sort((a, b) => b.score - a.score);
}
