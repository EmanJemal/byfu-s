// ocrScreenshotRoute.js
//
// Add this route to your existing Railway/Express app (byfu-production-fe07).
// Uses Tesseract.js — free, open-source, runs entirely on your own server,
// no API key and no per-request cost. Tradeoff: noticeably weaker than a
// paid vision model on messy phone screenshots and on Amharic script.
//
// Setup:
//   1. npm install tesseract.js
//   2. In your main server file:
//         require('./ocrScreenshotRoute')(app);
//   3. First run per language pair downloads traineddata files
//      (eng.traineddata, amh.traineddata) from a CDN, so Railway needs
//      outbound internet access the first time. They're cached to disk
//      after that (see TESSDATA_CACHE_DIR below) so it's only a one-time
//      cost, not per-request.

const { createWorker } = require('tesseract.js');
const path = require('path');

// Where Tesseract caches the downloaded language files between requests/
// deploys. On Railway's ephemeral filesystem this re-downloads on every
// fresh deploy (not every request) — fine for this use case.
const TESSDATA_CACHE_DIR = path.join(__dirname, '.tessdata');

// TODO: replace this with whatever your existing /telegram-image/:code
// handler uses internally to get the image bytes for a given code.
async function getTelegramImageBuffer(code) {
  throw new Error('getTelegramImageBuffer not implemented - wire this to your existing telegram image fetch logic');
}

// ---- Best-effort structured extraction from raw OCR text ----
// Tesseract only gives you raw text, not fields, so these are simple
// heuristics for common Ethiopian bank/mobile-money receipt wording.
// Expect to tune these regexes against your real screenshots.

function extractAmount(text) {
  const m = text.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:ETB|Birr|birr|ብር)/i);
  return m ? m[1].replace(/,/g, '') : null;
}

function extractReference(text) {
  const m = text.match(/(?:Ref(?:erence)?(?:\s*No)?|Transaction\s*(?:ID|No)?)[\s:.\-]*([A-Za-z0-9]{6,})/i);
  return m ? m[1] : null;
}

function extractDate(text) {
  // Matches things like 12/09/2026, 2026-09-12, 12 Sep 2026
  const m = text.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/);
  return m ? m[1] : null;
}

function parseReceiptText(raw) {
  return {
    amount: extractAmount(raw),
    sender_name: null,       // no reliable generic heuristic — leave null
    receiver_name: null,      // no reliable generic heuristic — leave null
    bank_name: null,          // no reliable generic heuristic — leave null
    transaction_reference: extractReference(raw),
    date: extractDate(raw),
    raw_text: raw.trim()
  };
}

let workerPromise = null;
async function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker(['eng', 'amh'], undefined, {
      cachePath: TESSDATA_CACHE_DIR
    });
  }
  return workerPromise;
}

module.exports = function registerOcrRoute(app) {
  // CORS: your admin page is served from a different origin (localhost while
  // developing, your real domain in production) than this Railway API, so the
  // browser needs these headers on both the actual response AND the preflight
  // OPTIONS request it sends first for a JSON POST.
  //
  // For production, replace '*' with your actual admin page's origin(s) —
  // e.g. 'https://your-admin-domain.com' — so random sites can't call this
  // endpoint from a user's browser.
  const ALLOWED_ORIGIN = '*';

  app.options('/api/ocr-screenshot', (req, res) => {
    res.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.sendStatus(204);
  });

  app.post('/api/ocr-screenshot', async (req, res) => {
    res.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    try {
      const { code } = req.body;
      if (!code) return res.status(400).json({ error: 'code is required' });

      const buffer = await getTelegramImageBuffer(code);

      const worker = await getWorker();
      const { data: { text } } = await worker.recognize(buffer);

      const parsed = parseReceiptText(text || '');

      res.json({ code, result: parsed });
    } catch (err) {
      console.error('OCR error:', err);
      res.status(500).json({ error: 'OCR failed' });
    }
  });
};