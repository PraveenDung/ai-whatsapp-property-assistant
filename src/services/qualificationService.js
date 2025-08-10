// src/services/qualificationService.js
// Purpose: Implement UK screening rules provided in the brief.
// Key points:
// - Right to Rent must be true
// - Employment must be permanent (temporary -> reject; self-employed allowed with 1+ year tax returns)
// - Income must be >= 3x monthly rent (gross)
// - If qualifying independent of a specific property, compute max affordable rent = floor(income/36)

function requiredAnnualIncome(monthlyRent) {
  // 3x monthly rent -> 36x monthly rent as annual gross
  return monthlyRent * 36;
}

/**
 * Qualify tenant based on provided answers.
 * @param {object} collected - { employment, legal, occupancy }
 * @param {number | undefined} chosenMonthlyRent - optional: if verifying for a specific property rent
 * @returns {{status: 'approved'|'rejected'|'followup', reason?:string, approvedForMaxRent?:number}}
 */
export function qualifyTenant(collected, chosenMonthlyRent) {
  const legal = collected?.legal || {};
  const employment = collected?.employment || {};
  const rightToRent = !!legal.rightToRent;

  // Normalize employment flags
  const type = (employment.employmentType || "").toLowerCase();
  const permanent = type === "permanent";
  const temporary = type === "temporary";
  const selfEmployed = type === "self-employed";
  const unemployed = type === "unemployed";

  const gross = Number(employment.grossAnnualIncome || 0);
  const monthsRole = Number(employment.monthsInCurrentRole || 0);
  const selfYears = Number(employment.selfEmployedYears || 0);

  // Hard stops
  if (!rightToRent) {
    return { status: "rejected", reason: "Right to Rent not confirmed" };
  }
  if (temporary || unemployed) {
    return { status: "rejected", reason: "Temporary or unemployed status is not accepted" };
  }
  if (selfEmployed && selfYears < 1) {
    return { status: "followup", reason: "Self-employed requires 1+ years of tax returns" };
  }
  if (permanent && monthsRole < 3) {
    // As per guide, very recent role -> follow-up (not hard reject)
    return { status: "followup", reason: "Less than 3 months in current role" };
  }

  // If checking against specific property rent
  if (typeof chosenMonthlyRent === "number") {
    const needed = requiredAnnualIncome(chosenMonthlyRent);
    if (gross >= needed) {
      return { status: "approved", approvedForMaxRent: chosenMonthlyRent };
    }
    return {
      status: "rejected",
      reason: `Income below 3× requirement (needs £${needed.toLocaleString()} gross for £${chosenMonthlyRent}/mo)`
    };
  }

  // Otherwise approve up to a computed max rent
  const maxRent = Math.floor(gross / 36); // 3× monthly
  if (maxRent > 0) {
    return { status: "approved", approvedForMaxRent: maxRent };
  }
  return { status: "rejected", reason: "Income too low for available properties" };
}
