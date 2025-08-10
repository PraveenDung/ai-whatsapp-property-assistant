
import "dotenv/config";
import express from "express";
import bodyParser from "body-parser";
import { whatsappCloudRouter } from "./routes/whatsappCloudWebhook.js";
import { connectMongo } from "./config/mongo.js";
import { loadPropertiesFromCsv } from "./services/propertyService.js";

const app = express();

// Meta sends JSON payloads
app.use(bodyParser.json());

// Health
app.get("/", (_req, res) => res.send("Tranquility Homes — WhatsApp Cloud API webhook is up ✅"));

// Webhook mount
app.use("/webhook", whatsappCloudRouter);

// Start
const PORT = process.env.PORT || 3000;
(async () => {
    await connectMongo();
    await loadPropertiesFromCsv(); // preload dataset
    app.listen(PORT, () => {
        console.log(`HTTP server listening on http://localhost:${PORT}`);
    });
})();
