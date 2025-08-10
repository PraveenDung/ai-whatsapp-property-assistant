// src/services/ranker.js
// Scores each property vs user preferences (0-100) and returns ranked list.

export function scoreMatch(pref, p) {
  let score = 0;
console.log(pref,p);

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

export function rankProperties(props, pref, occupancyCount = 1) {
  const filtered = props.filter(p => {
    // Hard filter: occupancy too high → exclude
    if (occupancyCount && p.Maximum_Occupants && occupancyCount > p.Maximum_Occupants) return false;
    // Keep near-miss over budget but only up to +£100
    if (pref?.maxRent && p.Monthly_Rent > pref.maxRent + 100) return false;
    return true;
  });

  return filtered
    .map(p => ({ p, score: scoreMatch(pref, p) }))
    .sort((a, b) => b.score - a.score);
}
