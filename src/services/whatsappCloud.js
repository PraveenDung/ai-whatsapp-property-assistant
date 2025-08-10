// src/services/whatsappCloud.js
//
// Tiny helper to send WhatsApp messages via Meta's Cloud API.
// - Reads ACCESS_TOKEN and PHONE_NUMBER_ID from env
// - Uses axios to POST to Graph API /{PHONE_NUMBER_ID}/messages
// - Provides a safe "mock" mode when tokens are missing (useful before wiring secrets)

import axios from "axios";

function getConfig() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const graphVersion = process.env.GRAPH_API_VERSION || "v19.0";

  return { token, phoneNumberId, graphVersion };
}

/**
 * Send a simple text message to a WhatsApp user.
 * @param {string} to - WhatsApp number in international format WITHOUT "whatsapp:" (e.g., "447812392717")
 * @param {string} body - Message text
 */
export async function sendText(to, body) {
  const { token, phoneNumberId, graphVersion } = getConfig();

  // Mock mode: missing creds
  if (!token || !phoneNumberId) {
    console.log(`[MOCK SEND] to=${to}\n${body}`);
    return { mock: true };
  }

  const url = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

  // Build Cloud API payload
  const payload = {
    messaging_product: "whatsapp",
    to,                 // Example: "447812392717" (no 'whatsapp:' prefix)
    type: "text",
    text: { body }
  };

  // POST with Authorization header
  const res = await axios.post(url, payload, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  });

  return res.data;
}
