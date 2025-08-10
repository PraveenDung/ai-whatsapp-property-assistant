import express from "express";
import { sendText } from "../services/whatsappCloud.js";
import { handleIncomingMessage } from "../bot/flow.js";


export const whatsappCloudRouter = express.Router();

// 1) Verification endpoint (Meta calls this when you set up the webhook)
whatsappCloudRouter.get("/", (req, res) => {
  // Meta will send ?hub.mode=subscribe&hub.verify_token=XYZ&hub.challenge=12345
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;

  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === verifyToken) {
    // Token matches — return the challenge to confirm webhook
    return res.status(200).send(challenge);
  }
  // Token mismatch — reject
  return res.sendStatus(403);
});

// 2) Inbound message webhook
whatsappCloudRouter.post("/", async (req, res) => {
  try {
    // Always ACK quickly to stop retries
    res.sendStatus(200);

    // Safely extract the message
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;

    const messages = value?.messages;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      // Typically statuses or non-message webhooks can arrive; ignore silently
      return;
    }

    // We'll handle just the first message for simplicity
    const msg = messages[0];

    // Only respond to text messages in this minimal step
    if (msg.type !== "text") return;

    const from = msg.from; 
    const body = msg.text?.body || ""; // the message text the user sent

    const reply = await handleIncomingMessage(from, body);

    // Send the reply
    await sendText(from, reply);
  } catch (err) {
    // We purposely don't fail the webhook — just log the error for now
    console.error("[whatsapp webhook] error", err?.response?.data || err.message || err);
  }
});
