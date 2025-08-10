# Tranquility Homes — AI WhatsApp Property Assistant
**YourName - Tranquility Homes**

MVP assistant that qualifies tenants, recommends Leicester properties, and books/reschedules/cancels viewings — all via **WhatsApp Business Cloud API**. It uses a **deterministic ranker** (fast & explainable) with an optional **AI re-rank nudge**. Conversations are persisted in **MongoDB** and bookings are created in **Google Calendar**.

---

## Features
- **WhatsApp Cloud API** webhook (Meta): real-time chat
- **Qualification flow** (Right to Rent, employment type, 3× income, occupancy, timeline)
- **Property matching** from CSV (50 Leicester properties)
- **Ranking**
  - Deterministic: budget, bedrooms, area, features
  - Optional AI nudge on top-N (`final = (1-w)*det + w*ai`), toggle via env
- **Bookings**: one-tap slot list, create/reschedule/cancel in Google Calendar
- **Session persistence**: MongoDB (survives restarts)
- **Nice UX**: reset/help, friendly copy; optional AI reply polishing

---

## Tech Stack
- **Node.js + Express**
- **WhatsApp Business Cloud API (Meta)**
- **MongoDB (Mongoose)**
- **Google Calendar API** (Service Account)
- **OpenAI** (field extraction + optional reply polish + optional re-rank)
- CSV parsing via `csv-parse`

Directory (simplified):
```
src/
  bot/flow.js
  config/{google.js,mongo.js}
  data/properties.csv
  models/{Session.js,Booking.js}
  routes/{whatsappCloudWebhook.js,admin.js?}
  services/{whatsappCloud.js,propertyService.js,ranker.js,calendarService.js,ai.js,formatters.js}
```

---

## Prerequisites
- Node.js 18+ and npm
- MongoDB (local or Atlas)
- WhatsApp Business Cloud API setup (phone number, app, token)
- Google Cloud Service Account with Calendar API enabled
- OpenAI API key

---

## 1) Environment
Create `.env` (copy from `.env.example`) and fill the values:

```bash
# Server
PORT=3000
BOT_DISPLAY_NAME="YourName - Tranquility Homes"

# WhatsApp Cloud API (Meta)
WHATSAPP_VERIFY_TOKEN=your_webhook_verify_token
WHATSAPP_ACCESS_TOKEN=EAAB-...long_app_token...
WHATSAPP_PHONE_NUMBER_ID=123456789012345
GRAPH_API_VERSION=v19.0

# Mongo
MONGODB_URI=mongodb://localhost:27017/tranquility_demo

# Google Calendar (Service Account)
GOOGLE_CLIENT_EMAIL=service-account@your-project.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
GOOGLE_CALENDAR_ID=primary
BOOKING_TZ=Europe/London

# AI (optional but recommended for parsing/polish)
OPENAI_API_KEY=sk-...
AI_MODEL=gpt-4o-mini
AI_POLISH_REPLIES=false

# Hybrid AI re-rank (optional)
AI_RERANK_ENABLED=false
AI_RERANK_TOP_N=15
AI_RERANK_WEIGHT=0.25

```

> Ensure your service account email has **write access** to the target calendar. For Atlas, use your SRV connection string in `MONGODB_URI`.

---

## 2) Install & Run
```bash
npm i
npm run dev
```
Expose locally for Meta with ngrok (or similar):
```bash
ngrok http 3000
```

---

## 3) WhatsApp Cloud API Setup
1. In **Meta for Developers → WhatsApp**, set Webhook:
   - **Callback URL**: `https://<ngrok>/webhook`
   - **Verify Token**: value from `.env` (`WHATSAPP_VERIFY_TOKEN`)
   - Subscribe to **messages** (and optionally `message_template_status_update`).
2. Send a message from your phone to your **WhatsApp Business** number — you should get a reply.

(Optional) Implement **signature verification** using `X-Hub-Signature-256` for production.

---

## 4) Google Calendar Setup
- Create a **Service Account**, enable **Calendar API**, and download JSON key.
- Put `GOOGLE_CLIENT_EMAIL` and `GOOGLE_PRIVATE_KEY` in `.env` (keep `\n` escapes).
- Share your calendar with that service account email (writer access).
- Booking windows: **Weekdays 17:00–19:00**, **Weekends 09:00–18:00** (1h slots).

---

## 5) Data
- Save your dataset as: `src/data/properties.csv`  
  Paste the 50-row Leicester table (keep header row).  
- It is loaded at server start by `loadPropertiesFromCsv()`.

---

## 6) How It Works (Flow)
1. **start** → collect contact  
2. **occupancy** → people & relationship  
3. **timeline** → desired move-in & notice  
4. **legal** → Right to Rent (yes/no)  
5. **employment** → type, job title, gross income, months in role  
6. **preferences** → budget, bedrooms, areas, must-haves  
7. **search** → user types **“show options”**, bot returns **top 3** cards  
8. **book** → send **Ref** (e.g., `P002`) → pick a slot → **Calendar event** created  
9. **reschedule** → type **“reschedule”** → pick a new slot  
10. **cancel** → type **“cancel”**

Utility commands:  
- **start** (soft restart), **reset/restart/start over** (fresh session).

---

## 7) Ranking — Deterministic + Optional AI
- **Filter**: max occupants, budget (≤ maxRent + £100), must-haves (pets/furnished/parking/garden).
- **Deterministic score (0–100)**: budget, bedrooms, area, features, pets.
- **Optional AI nudge**: top-N items are scored by AI (0–100) using listing **descriptions** and nuance; blended with weight `w`:
  ```
  final = (1 - w) * deterministic + w * aiScore
  ```
  Turn it on/off with `.env`:
  ```bash
  AI_RERANK_ENABLED=true
  AI_RERANK_TOP_N=15
  AI_RERANK_WEIGHT=0.25
  ```

---

## 8) Demo Script
1. “Hi” → walk the prompts (use realistic values)
2. Ensure **Right to Rent: yes**, **employment: permanent**, **income ≥ 3× rent**
3. `show options` → top 5 cards
4. Send `P002` → choose slot → booking confirmed
5. `reschedule` → choose new slot → confirmation
6. `cancel` → cancellation confirmation
7. `reset` (fresh run)

---

## 9) Troubleshooting
- **Calendar event not created**: calendar not shared with service account, or wrong key format (keep `\\n` newlines).
- **No WhatsApp replies**: webhook URL not verified/subscribed, wrong token, or server not reachable.
- **Mongo errors**: URI wrong / DB down. Start Mongo or use Atlas.
- **AI parse flaky**: the rule engine has fallbacks; you can disable AI by removing API key or setting env flags to false.

---

## 9) Cost Estimate (per month)
| Service | Est. Cost |
|---|---|
| WhatsApp Cloud API | Meta conversation-based pricing |
| OpenAI | £20–£60 (volume dependent; small prompts) |
| MongoDB Atlas (M2) | ~$9 |
| Hosting (Render/Fly/AWS t4g.nano) | $7–$15 |
| Google Calendar API | Included with Google Workspace |

MVP total: **~$40–$90** depending on usage.

---

## 11) Architecture (high-level)
- **Webhook (Express)** ←→ **WhatsApp Cloud API**  
- **Flow engine** (stateful, Mongo)  
- **Qualification rules** (deterministic: Right to Rent, employment, 3× income)  
- **Property service** (CSV → normalized in-memory)  
- **Ranker** (deterministic) + **AI re-rank (optional)**  
- **Calendar service** (slots + create/patch/delete events)  
- **Formatters** (WhatsApp cards)  

---

## 12) Useful Commands
Enable AI re-rank + patch flow call (already wired if you used the scaffold):
```bash
printf "\nAI_RERANK_ENABLED=true\nAI_RERANK_TOP_N=15\nAI_RERANK_WEIGHT=0.25\n" >> .env
```

Restart:
```bash
npm run dev
```

---

## License
Demo code provided for assessment purposes.
