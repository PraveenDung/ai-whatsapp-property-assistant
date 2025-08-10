// src/services/ai.js
// Purpose: 1) Extract structured fields from free-form user text using an LLM
//          2) Optionally polish bot replies to sound more natural.
// Notes:
// - We keep schemas narrow per step so extraction is reliable.
// - If AI fails or is disabled, the flow falls back to regex parsing.

import OpenAI from "openai";

const MODEL = process.env.AI_MODEL || "gpt-4o-mini";
const API_KEY = process.env.OPENAI_API_KEY || "";
const POLISH = String(process.env.AI_POLISH_REPLIES || "false").toLowerCase() === "true";

// Lazy client (so tests without key don’t crash)
function getClient() {
  if (!API_KEY) return null;
  return new OpenAI({ apiKey: API_KEY });
}

// ---- Schemas for each step (kept small, strings/numbers/booleans only) ----
const STEP_SCHEMAS = {
  qualify_contact: {
    instruction:
      "Extract full_name and email from the user's message. If missing, return null for that field.",
    shape: { full_name: "string|null", email: "string|null" }
  },
  qualify_occupancy: {
    instruction:
      "Extract occupants_count (integer), relationship (single/couple/family/friends/other) and optional children_ages array.",
    shape: { occupants_count: "number|null", relationship: "string|null", children_ages: "number[]|null" }
  },
  qualify_timeline: {
    instruction:
      "Extract desired_move_in (string, may be a date or phrase) and notice_period (string).",
    shape: { desired_move_in: "string|null", notice_period: "string|null" }
  },
  qualify_legal: {
    instruction: "Return right_to_rent as boolean. Infer true for yes/yep/affirmative.",
    shape: { right_to_rent: "boolean|null" }
  },
  qualify_employment: {
    instruction:
      "Extract employment_type (permanent|temporary|self-employed|unemployed), job_title (string), gross_annual_income (number, GBP), months_in_current_role (number).",
    shape: {
      employment_type: "string|null",
      job_title: "string|null",
      gross_annual_income: "number|null",
      months_in_current_role: "number|null"
    }
  },
  collect_preferences: {
    instruction:
      "Extract max_rent (number GBP/month), bedrooms (number), areas (array of strings), and features: parking (bool), garden (bool), furnished ('furnished'|'unfurnished'|'either'), pets (bool). " +
      "If unspecified, set furnished='either'.",
    shape: {
      max_rent: "number|null",
      bedrooms: "number|null",
      areas: "string[]|null",
      features: {
        parking: "boolean|null",
        garden: "boolean|null",
        furnished: "string|null",
        pets: "boolean|null"
      }
    }
  }
};

// Minimal JSON-only instruction to keep parsing simple
function buildMessages(step, text) {
  const cfg = STEP_SCHEMAS[step];
  return [
    {
      role: "system",
      content:
        "You extract structured fields from user text for a UK lettings assistant. " +
        "Return ONLY a strict JSON object with the requested keys. Do not include any prose."
    },
    {
      role: "user",
      content:
        `STEP: ${step}\n` +
        `GUIDE: ${cfg.instruction}\n` +
        `TEXT: """${text}"""\n` +
        `SCHEMA: ${JSON.stringify(cfg.shape)}\n` +
        `Return JSON now.`
    }
  ];
}

export async function aiExtract(step, text) {
  const client = getClient();
  if (!client) return null; // AI disabled -> caller should fallback

  const messages = buildMessages(step, text);
  try {
    // Using Chat Completions for broad compatibility
    const resp = await client.chat.completions.create({
      model: MODEL,
      messages,
      temperature: 0.1, // extraction should be deterministic
    });
    const raw = resp.choices?.[0]?.message?.content || "";
    const jsonStart = raw.indexOf("{");
    const jsonEnd = raw.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) return null;
    const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
    return parsed;
  } catch (_e) {
    return null; // on parse or API error, just signal fallback
  }
}

export async function aiPolishReply(text, context = "You are a warm, professional UK lettings assistant in Leicester.") {
  if (!POLISH) return text;
  const client = getClient();
  if (!client) return text;

  try {
    const resp = await client.chat.completions.create({
      model: MODEL,
      temperature: 0.4,
      messages: [
        { role: "system", content: context + " Keep it concise and helpful." },
        { role: "user", content: "Rewrite naturally:\n" + text }
      ]
    });
    return resp.choices?.[0]?.message?.content?.trim() || text;
  } catch {
    return text;
  }
}

export async function aiRerank(userPref, candidates) {
  const client = getClient();
  if (!client) return null;

  const prompt = [
    { role: "system", content: "You score rental listings for fit (0–100). Be consistent and concise JSON only." },
    { role: "user", content:
      "User preferences:\n" + JSON.stringify(userPref, null, 2) +
      "\n\nListings (array of {id, rent, beds, area, furnished, garden, parking, pets, description}):\n" +
      JSON.stringify(candidates, null, 2) +
      "\n\nReturn JSON: [{id:string, ai_score:number}] with scores 0–100." }
  ];

  const r = await client.chat.completions.create({ model: MODEL, messages: prompt, temperature: 0.2 });
  const raw = r.choices?.[0]?.message?.content || "[]";
  try { return JSON.parse(raw); } catch { return null; }
}
