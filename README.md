# EL OS — Real 24/7 Backend + Frontend Package

This package turns the browser-only **EL OS** front end (`public/index.html`) into a real always-on Node.js server you can run locally or deploy 24/7 to **Render** / **Railway**.

## Quick Start (Local)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your real keys:
   - `GROQ_API_KEY` (required for live AI replies & ad generation)
   - `SERPER_API_KEY` (optional, for real Google Maps/Search lead cards)
   - `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `OWNER_WHATSAPP` (optional, for automatic WhatsApp Cloud API alerts)
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3000`.

## Deploy 24/7 on Render
1. Push this folder to a **private** GitHub repository.
2. Create a new **Web Service** on Render pointing to that repo.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add your environment variables from `.env.example` inside Render's **Environment** tab (never commit `.env`).

## Real API Endpoints Provided
- `GET /api/health` — live server & integration status
- `GET /api/state` & `POST /api/state` — disk-persisted state (`data/state.json`)
- `POST /api/ai` — CORS-free server proxy for your `GROQ_API_KEY`
- `GET /api/scrape?url=...` — server-side website extractor for Elham Studios & EL Restaurant OS (auto-extracts title, headings, links, and WhatsApp numbers)
- `POST /api/leads/scout` — real Google Places lead discovery via Serper API
- `POST /api/whatsapp` — real WhatsApp Business Cloud API sender
