/*
  screenshot-ocr-frontend.js

  Integration guide for purchase_list.html (or wherever the byd-furniture
  admin page lives). This is not a standalone file to include via <script src>
  — copy the pieces below into your existing <script> block.
*/

// ---------------------------------------------------------------------
// 1) Add this constant near your other globals (top of the script)
// ---------------------------------------------------------------------
const OCR_ENDPOINT = "https://byfu-production-fe07.up.railway.app/api/ocr-screenshot";

// ---------------------------------------------------------------------
// 2) In loadPurchases(), REPLACE the existing "screenshots" block:
//
//    const screenshots = (purchase.screenshotIds || []).map(id => {
//      const code = screenshotMap[id];
//      if (!code) return '';
//      const src = `https://byfu-production-fe07.up.railway.app/telegram-image/${code.image}`;
//      return `<img src="${src}" class="screenshot-img" alt="screenshot" />`;
//    }).join("");
//
//    WITH THIS:
// ---------------------------------------------------------------------
const screenshots = (purchase.screenshotIds || []).map(id => {
  const code = screenshotMap[id];
  if (!code) return '';
  const src = `https://byfu-production-fe07.up.railway.app/telegram-image/${code.image}`;
  const cached = code.ocrResult; // set once runOcr() has run for this screenshot

  return `
    <div class="screenshot-entry">
      <img src="${src}" class="screenshot-img" alt="screenshot" />
      <div class="screenshot-ocr" id="ocr-${id}">
        ${cached
          ? renderOcrDetails(cached)
          : `<button type="button" class="ocrBtn" onclick="runOcr('${id}','${code.image}')">🔍 Read details</button>`}
      </div>
    </div>
  `;
  // Note: .screenshot-entry is now a row (image left, details/button right) —
  // see the updated CSS below.
}).join("");

// ---------------------------------------------------------------------
// 3) Add these two new functions anywhere in the script (e.g. right
//    after loadPurchases)
// ---------------------------------------------------------------------
function renderOcrDetails(r) {
  if (!r) return '';
  return `
    <div class="ocr-details">
      ${r.amount ? `<p><strong>Amount:</strong> ${r.amount}</p>` : ''}
      ${r.sender_name ? `<p><strong>Sender:</strong> ${r.sender_name}</p>` : ''}
      ${r.receiver_name ? `<p><strong>Receiver:</strong> ${r.receiver_name}</p>` : ''}
      ${r.bank_name ? `<p><strong>Bank:</strong> ${r.bank_name}</p>` : ''}
      ${r.transaction_reference ? `<p><strong>Ref:</strong> ${r.transaction_reference}</p>` : ''}
      ${r.date ? `<p><strong>Date:</strong> ${r.date}</p>` : ''}
      ${r.raw_text ? `<details><summary>Full text</summary><p>${r.raw_text}</p></details>` : ''}
    </div>
  `;
}

async function runOcr(screenshotId, imageCode) {
  const container = document.getElementById(`ocr-${screenshotId}`);
  container.innerHTML = "⏳ Reading...";
  try {
    const res = await fetch(OCR_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: imageCode })
    });
    if (!res.ok) throw new Error(`OCR request failed: ${res.status}`);
    const data = await res.json();

    container.innerHTML = renderOcrDetails(data.result);

    // Cache the result on the Screenshot_id node so we don't re-run OCR
    // next time this page loads.
    db.ref(`Screenshot_id/${screenshotId}/ocrResult`).set(data.result);
  } catch (err) {
    console.error("OCR error:", err);
    container.innerHTML = `⚠️ Failed to read screenshot <button type="button" class="ocrBtn" onclick="runOcr('${screenshotId}','${imageCode}')">Retry</button>`;
  }
}

// ---------------------------------------------------------------------
// 4) Add this CSS to your <style> block
// ---------------------------------------------------------------------
/*
.screenshot-entry {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin: 8px;
  max-width: 480px;
}
.screenshot-entry .screenshot-img {
  flex-shrink: 0;
  width: 160px;
  height: auto;
  border-radius: 8px;
}
.screenshot-ocr {
  flex: 1;
  min-width: 180px;
}
.ocrBtn {
  padding: 6px 12px;
  background-color: #007bff;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
}
.ocrBtn:hover {
  background-color: #0056b3;
}
.ocr-details {
  font-size: 13px;
  background: #f9f9f9;
  border-radius: 6px;
  padding: 8px;
  text-align: left;
}
.ocr-details p {
  margin: 3px 0;
}
.ocr-details details summary {
  cursor: pointer;
  color: #555;
}

@media (max-width: 480px) {
  .screenshot-entry {
    flex-direction: column;
  }
  .screenshot-entry .screenshot-img {
    width: 130px;
  }
}
*/