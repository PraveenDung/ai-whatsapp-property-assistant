// src/services/propertyService.js
// Loads properties from CSV once at boot, normalizes fields, and exposes accessors.

import fs from "fs";
import { parse } from "csv-parse/sync";

// helper: "£795" or "£900.00" -> 795 (number)
function parsePounds(val) {
  if (val == null) return null;
  const cleaned = String(val).replace(/[£,\s]/g, "");
  return Number(parseFloat(cleaned));
}

// cache in-memory after boot
let PROPERTIES = [];

// Normalize Yes/No -> boolean; Furnished -> "furnished"/"unfurnished"
function normalizeRow(r) {
  const yesNo = (s) => String(s).trim().toLowerCase() === "yes";
  return {
    Property_ID: r.Property_ID,
    Property_Address: r.Property_Address,
    Number_of_Bedrooms: Number(r.Number_of_Bedrooms),
    Monthly_Rent: parsePounds(r.Monthly_Rent),
    Maximum_Occupants: Number(r.Maximum_Occupants),
    Area: r.Area,
    Garden: yesNo(r.Garden),
    Driveway_Parking: yesNo(r.Driveway_Parking),
    Furnished: String(r.Furnished || "").trim().toLowerCase(), // furnished|unfurnished
    Property_Type: r.Property_Type,
    Closest_Train_Station: r.Closest_Train_Station,
    Move_In_Date: r.Move_In_Date, // keep as YYYY-MM-DD string
    Pet_Friendly: yesNo(r.Pet_Friendly),
    Description: r.Description
  };
}

// Load from CSV path
export async function loadPropertiesFromCsv(path = "src/data/properties.csv") {
  const csv = fs.readFileSync(path, "utf8");
  const records = parse(csv, { columns: true, skip_empty_lines: true });
  PROPERTIES = records.map(normalizeRow);
  
  console.log(`[properties] loaded ${PROPERTIES.length} properties from CSV`);
}

export function allProperties() {
  return PROPERTIES;
}

export function getById(ref) {
  return PROPERTIES.find(p => p.Property_ID === ref);
}
