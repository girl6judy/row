// =============================================================
// Google Calendar iCal proxy (Vercel serverless function).
//
// Browsers can't read Google's private iCal feed directly (no CORS), so the
// Calendar page POSTs the feed link here and gets the .ics text back.
//
// Safety: only Google Calendar iCal links are accepted, so this can't be used
// to fetch other sites. The link arrives in the POST body (not the URL), so it
// doesn't end up in request logs, and nothing is stored or cached.
// =============================================================
const GOOGLE_ICAL = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/\s?#]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/;
const MAX_BYTES = 8 * 1024 * 1024;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const url = body && typeof body.url === 'string' ? body.url.trim() : '';
  if (!GOOGLE_ICAL.test(url)) {
    return res.status(400).json({ error: 'Only Google Calendar iCal links (ending in /basic.ics) are allowed.' });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'dashboard-ical-proxy' } });
    if (!/^https:\/\/([a-z0-9-]+\.)*google\.com\//.test(r.url || url)) {
      return res.status(502).json({ error: 'Unexpected redirect from Google.' });
    }
    if (!r.ok) {
      return res.status(502).json({ error: r.status === 404 ? 'Google says this calendar link was not found. It may have been reset.' : 'Google returned an error (' + r.status + ').' });
    }
    const text = await r.text();
    if (text.length > MAX_BYTES) return res.status(413).json({ error: 'That calendar feed is too large.' });
    if (text.indexOf('BEGIN:VCALENDAR') === -1) return res.status(502).json({ error: "That link didn't return a calendar." });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(text);
  } catch (e) {
    return res.status(502).json({ error: e && e.name === 'AbortError' ? 'Google Calendar took too long to respond.' : 'Could not reach Google Calendar.' });
  } finally {
    clearTimeout(timer);
  }
};
