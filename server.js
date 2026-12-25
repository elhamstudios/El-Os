require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Persistent Disk State (survives server restarts & syncs across devices)
// ---------------------------------------------------------------------------
function readState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to read state.json:', err.message);
  }
  return { updatedAt: null, data: null };
}

function writeState(data) {
  const payload = { updatedAt: new Date().toISOString(), data };
  fs.writeFileSync(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

// ---------------------------------------------------------------------------
// 1. Health & Active Integrations Status
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
    serperConfigured: Boolean(process.env.SERPER_API_KEY),
    whatsappConfigured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID && process.env.OWNER_WHATSAPP),
    timestamp: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------------
// 2. Persistent State Sync
// ---------------------------------------------------------------------------
app.get('/api/state', (req, res) => {
  res.json(readState());
});

app.post('/api/state', (req, res) => {
  const saved = writeState(req.body);
  res.json({ ok: true, updatedAt: saved.updatedAt });
});

// ---------------------------------------------------------------------------
// 3. Real Groq AI Proxy (zero CORS errors, key stays hidden on server)
// ---------------------------------------------------------------------------
app.post('/api/ai', async (req, res) => {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    return res.status(400).json({ error: 'GROQ_API_KEY is not set in server .env' });
  }
  const { system, prompt, model } = req.body || {};
  if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: model || process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages: [
          { role: 'system', content: system || 'You are an executive AI agent at Elham Studios reporting directly to Mr Wayne. Be sharp, concrete, and revenue-focused.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.7,
        max_tokens: 900,
      }),
    });
    const text = await r.text();
    if (!r.ok) return res.status(r.status).json({ error: text.slice(0, 300) });
    const data = JSON.parse(text);
    res.json({ text: data?.choices?.[0]?.message?.content?.trim() || '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// 4. Real Server-Side Website Scraper (no browser CORS blocks!)
// ---------------------------------------------------------------------------
app.get('/api/scrape', async (req, res) => {
  const url = String(req.query.url || '').trim();
  if (!url.startsWith('https://') && !url.startsWith('http://')) {
    return res.status(400).json({ error: 'Provide a valid http/https URL' });
  }
  try {
    const t0 = Date.now();
    const r = await fetch(url, { headers: { 'User-Agent': 'EL-OS-Bot/1.0' } });
    if (!r.ok) return res.status(r.status).json({ error: `Target returned HTTP ${r.status}` });
    const html = await r.text();
    const $ = cheerio.load(html);

    const title = $('title').text().trim();
    const description = $('meta[name="description"]').attr('content') || '';
    const headings = $('h1, h2, h3').map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean).slice(0, 25);
    const links = $('a[href]').map((_, el) => ({
      text: $(el).text().replace(/\s+/g, ' ').trim(),
      href: $(el).attr('href'),
    })).get().filter(l => l.text && l.href).slice(0, 25);
    const paragraphs = $('p').map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().filter(t => t.length > 20).slice(0, 12);

    const waMatch = html.match(/wa\.me\/(\d{8,15})/i) || html.match(/phone=(\d{8,15})/i);
    const telMatch = html.match(/href=["']tel:([^"']+)["']/i);
    const whatsapp = waMatch ? waMatch[1] : (telMatch ? telMatch[1].replace(/[^\d]/g, '') : '');

    res.json({
      url,
      latencyMs: Date.now() - t0,
      title,
      description,
      headings,
      links,
      paragraphs,
      whatsapp,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// 5. Real Google Lead Scout via Serper API (optional key)
// ---------------------------------------------------------------------------
app.post('/api/leads/scout', async (req, res) => {
  const { niche = 'restaurants', location = 'Johannesburg' } = req.body || {};
  const serperKey = process.env.SERPER_API_KEY;
  if (!serperKey) {
    return res.json({
      live: false,
      message: 'Set SERPER_API_KEY in .env to auto-pull live Google results into Approval Gate.',
      googleUrl: `https://www.google.com/search?q=${encodeURIComponent(`${niche} in ${location} contact email`)}`,
      mapsUrl: `https://www.google.com/maps/search/${encodeURIComponent(`${niche} ${location}`)}`,
      leads: [],
    });
  }
  try {
    const r = await fetch('https://google.serper.dev/places', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': serperKey },
      body: JSON.stringify({ q: `${niche} in ${location}`, num: 8 }),
    });
    const data = await r.json();
    const leads = (data.places || []).map((p, i) => ({
      id: `serper-${Date.now()}-${i}`,
      name: p.title,
      niche,
      location: p.address || location,
      phone: p.phoneNumber || '',
      website: p.website || '',
      rating: p.rating || null,
      stage: 'approval',
      createdAt: new Date().toISOString(),
    }));
    res.json({ live: true, count: leads.length, leads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// 6. Real WhatsApp Business Cloud API Sender (sends straight to Mr Wayne)
// ---------------------------------------------------------------------------
async function sendOwnerWhatsapp(text) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const to = (process.env.OWNER_WHATSAPP || '').replace(/[^\d]/g, '');
  if (!token || !phoneId || !to) {
    return { sent: false, reason: 'WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, or OWNER_WHATSAPP missing in .env' };
  }
  const r = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    }),
  });
  const body = await r.text();
  if (!r.ok) return { sent: false, reason: `HTTP ${r.status}: ${body.slice(0, 200)}` };
  return { sent: true };
}

app.post('/api/whatsapp', async (req, res) => {
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Missing message' });
  try {
    const out = await sendOwnerWhatsapp(message);
    res.json(out);
  } catch (err) {
    res.status(500).json({ sent: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// 7. 24/7 Background Heartbeat (runs even when browser is closed!)
// ---------------------------------------------------------------------------
const HEARTBEAT_MS = 60 * 60 * 1000; // every hour
setInterval(async () => {
  console.log(`[${new Date().toISOString()}] EL OS 24/7 heartbeat running`);
  const urls = [process.env.ELHAM_URL, process.env.RESTAURANT_URL].filter(Boolean);
  for (const u of urls) {
    try {
      const r = await fetch(u, { method: 'HEAD' });
      console.log(`  Checked ${u} -> HTTP ${r.status}`);
    } catch (e) {
      console.warn(`  Failed ${u}: ${e.message}`);
    }
  }
}, HEARTBEAT_MS);

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`EL OS real backend running at http://localhost:${PORT}`);
});
