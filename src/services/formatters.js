// src/services/formatters.js
// Builds compact, readable text "cards" for WhatsApp.

export function propertyCard(p) {
  return (
`🏠 *${p.Property_Type}* — ${p.Number_of_Bedrooms} bed
📍 ${p.Property_Address}
💷 *£${p.Monthly_Rent}/mo*
👥 Max: ${p.Maximum_Occupants}   🌳 Garden: ${p.Garden ? "Yes" : "No"}   🚗 Parking: ${p.Driveway_Parking ? "Yes" : "No"}
🛋️ ${p.Furnished === "furnished" ? "Furnished" : "Unfurnished"}   🐾 Pets: ${p.Pet_Friendly ? "Yes" : "No"}
🗓️ From: ${p.Move_In_Date}
—
${p.Description}
Ref: ${p.Property_ID}`
  );
}
