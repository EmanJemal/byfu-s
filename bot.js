require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const TelegramBot = require('node-telegram-bot-api');
const admin = require('firebase-admin');

// ─── Config & Setup ─────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const TOKEN = process.env.TOKEN;

const adminChats = [
  { id: process.env.ADMIN_1_CHAT_ID, code: '' },
  { id: process.env.ADMIN_2_CHAT_ID, code: '' }
];
const tsedi = [
 { id: process.env.ADMIN_3_CHAT_ID, code: '' }//113 si
];
const amana = [
  { id: process.env.ADMIN_2_CHAT_ID, code: '' }//58
];
const arafat = [
  { id: process.env.ADMIN_1_CHAT_ID, code: '' }//51
];

// ─── Small helpers (added) ──────────────────────────────────────
// Never log a raw error / raw response object — those can be huge,
// circular structures (this is what was flooding the Railway logs).
function logErr(label, err) {
  console.error(label, err?.message || err);
}

// Safe date formatter — avoids "Invalid Date" showing up in captions
function formatDate(value) {
  const d = new Date(value);
  if (isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString();
}

// Safely send a photo, falling back to text, and never throw/log raw objects
async function safeSendPhoto(chatId, photo, options) {
  try {
    if (photo) {
      await bot.sendPhoto(chatId, photo, options);
    } else {
      await bot.sendMessage(chatId, options.caption || '', {
        parse_mode: options.parse_mode
      });
    }
  } catch (err) {
    logErr(`❌ Failed to send photo/message to ${chatId}:`, err);
    try {
      await bot.sendMessage(chatId, options.caption || '(message failed to send)', {
        parse_mode: options.parse_mode
      });
    } catch (err2) {
      logErr(`❌ Fallback message also failed for ${chatId}:`, err2);
    }
  }
}

// ─── CORS Setup ────────────────────────────────────────────────
const allowedOrigins = [
  'https://byd-kappa.vercel.app', 
  'http://127.0.0.1:5500',
  'http://localhost:5500',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
];

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like curl or mobile apps)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    } else {
      return callback(new Error('Not allowed by CORS'));
    }
  },
  methods: ['GET', 'POST'],
  credentials: false
}));


app.use(bodyParser.json());

// ─── Firebase Setup ────────────────────────────────────────────
try {
  const base64 = process.env.FIREBASE_CONFIG_BASE64;
  const jsonStr = Buffer.from(base64, 'base64').toString('utf8');
  const serviceAccount = JSON.parse(jsonStr);

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: 'https://byd-furniture-36585-default-rtdb.firebaseio.com'
  });

  console.log("✅ Firebase initialized");
} catch (err) {
  console.error("❌ Firebase config error:", err.message);
  process.exit(1);
}

const db = admin.database();

const { createHash } = require('crypto');
const imageHash = require('image-hash');
const fetch = require('node-fetch');

function hashImageBuffer(buffer) {
  return new Promise((resolve, reject) => {
    imageHash.hash(buffer, 16, true, (err, hash) => {
      if (err) return reject(err);
      resolve(hash);
    });
  });
}

function hammingDistance(a, b) {
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) dist++;
  }
  return dist;
}

async function findMatchingProductByImage(buffer) {
  const uploadedHash = await hashImageBuffer(buffer);
  const snapshot = await db.ref('products').once('value');
  const products = snapshot.val();

  if (!products) return null;

  for (const [key, product] of Object.entries(products)) {
    if (product.imageHash) {
      const distance = hammingDistance(uploadedHash, product.imageHash);
      if (distance < 5) {
        return { key, product };
      }
    }
  }

  return null;
}


const purchaseStartTime = Date.now();

// ─── Location display helpers (added, includes Store 72) ───────
const LOCATION_LABELS = {
  suq: '🏪 Suq',
  store: '📦 Store',
  phoenix_suq: '🏪 Phoenix Suq',
  store_72: '🏬 Store 72'
};

const LOCATION_FIELD = {
  suq: 'amount_suq',
  store: 'amount_store',
  phoenix_suq: 'amount_phoenix_suq',
  store_72: 'amount_store_72'
};

// ─── Listen for new purchases ─────────────────────────────────────────────
db.ref('purchases').on('child_added', async (snapshot) => {
  const purchase = snapshot.val();
  const key = snapshot.key;

  if (!purchase || new Date(purchase.date).getTime() < purchaseStartTime) return;

  const {
    customerName,
    date,
    screenshotIds = [],
    products = [],
    dube,
    nameofseller,
    overallQabd
  } = purchase;

  // Some older records may use a different key name for this field —
  // fall back through the possibilities instead of leaving it undefined.
  const mobilebankamt =
    purchase.mobilebankamt ??
    purchase.mobileBankAmount ??
    purchase.mobileBankAmt ??
    0;

  for (let admin of adminChats) {
    const chatId = admin.id;

    for (let p of products) {
      try {
        // 🔄 Wait a tiny bit to make sure frontend pushed the update
        await new Promise(resolve => setTimeout(resolve, 500));

        // ✅ Re-fetch the product to get the latest quantity
        const productSnap = await db.ref(`products/${p.id}`).once('value');
        const product = productSnap.val();
        if (!product) continue;

        const qty = parseInt(p.qty) || 0;
        const locationKey = (p.choice || '').toLowerCase();
        const location = LOCATION_FIELD[locationKey] || 'amount_store';

        await new Promise(resolve => setTimeout(resolve, 800));
        const remaining = parseInt(product[location]) || 0;

        let caption = `🛒 *✅✅✅✅✅ አዲስ ሽያጭ*\n`;
        caption += `ስም: *${customerName}*\n`;
        caption += `የእቃ ስም: *${p.name}* (${p.choice})\n`;
        caption += `ብዛት: *${qty}*\n`;
        caption += `አጠቃላይ ዱቤ: *${dube || 0} Birr*\n`;
        caption += `አጠቃላይ ዋጋ: *${p.price}* Birr\n`;
        caption += `የሻጭ ስም: ${nameofseller}\n`;
        caption += `በ Mobile Bank የገባ: ${mobilebankamt} ብር\n`;

        if (overallQabd) caption += `💵 Qabd: *${overallQabd}* Birr\n`;
        caption += `${p.choice} የቀር : *${remaining}*\n`;
        caption += `📅 ${formatDate(date)}`;

        const photo = product.image?.startsWith('AgA') ? product.image : null;
        await safeSendPhoto(chatId, photo, { caption, parse_mode: "Markdown" });

      } catch (err) {
        logErr(`❌ Failed to process purchase item for product ${p?.id}:`, err);
      }
    }

    // Screenshots (same as before)
    for (let ssId of screenshotIds) {
      try {
        const ssSnap = await db.ref(`Screenshot_id/${ssId}`).once('value');
        const ssData = ssSnap.val();
        if (ssData?.image?.startsWith("AgA")) {
          await safeSendPhoto(chatId, ssData.image, {
            caption: `🧾 Payment Screenshot (ID: ${ssId})\n👤 *${customerName}*\n📅 ${ssData.date || "Unknown"}`,
            parse_mode: "Markdown"
          });
        }
      } catch (err) {
        logErr(`❌ Failed to send screenshot ${ssId}:`, err);
      }
    }
  }

  console.log(`✅ Notified admins about new purchase: ${key}`);
});


// ─── Listen for amount updates (now includes Store 72) ─────────────────
db.ref('products').on('child_changed', async (snapshot) => {
  const product = snapshot.val();
  const key = snapshot.key;

  if (!product) return;

  const changedFields = Object.keys(product);
  const watchedFields = ['amount_store', 'amount_suq', 'amount_phoenix_suq', 'amount_store_72'];
  if (!watchedFields.some(f => changedFields.includes(f))) {
    return; // Not an amount change
  }

  for (let admin of adminChats) {
    const chatId = admin.id;

    const storeAmount = parseInt(product.amount_store) || 0;
    const suqAmount = parseInt(product.amount_suq) || 0;
    const phoenixAmount = parseInt(product.amount_phoenix_suq) || 0;
    const store72Amount = parseInt(product.amount_store_72) || 0;

    let caption = `📦 *✅ እቃ ብዛት ተስተካክሏል*\n`;
    caption += `የእቃ ስም: *${product.name}*\n`;
    caption += `🏬 Store: *${storeAmount}*\n`;
    caption += `🏪 Suq: *${suqAmount}*\n`;
    caption += `🏪 Phoenix Suq: *${phoenixAmount}*\n`;
    caption += `🏬 Store 72: *${store72Amount}*\n`;
    caption += `📅 ${formatDate(Date.now())}`;

    const photo = product.image?.startsWith('AgA') ? product.image : null;
    await safeSendPhoto(chatId, photo, { caption, parse_mode: "Markdown" });
  }

  console.log(`✅ Notified admins about amount change: ${key}`);
});




// ─── Telegram Bot Setup ────────────────────────────────────────
const bot = new TelegramBot(TOKEN, { polling: true });

// Catch polling errors instead of letting them dump raw request objects
bot.on('polling_error', (err) => logErr('❌ Polling error:', err));

// ─── Send Code Endpoint ────────────────────────────────────────
app.post('/send-code', async (req, res) => {
  const { botCode, adminName } = req.body;
  console.log("📩 Received /send-code request for botCode:", botCode);

  if (!botCode || !adminName) {
    return res.status(400).json({ success: false, error: 'Missing botCode or adminName.' });
  }

  try {
    let targetList;
    if (adminName === "tsedi") targetList = tsedi;
    else if (adminName === "Amana") targetList = amana;
    else if (adminName === "Arafat") targetList = arafat;
    else return res.status(400).json({ success: false, error: 'Invalid admin selected.' });

    // 🧹 Clear old codes for this botCode
    await db.ref(`verification_codes/${botCode}`).remove();

    // ✅ Generate and send new codes
    for (let admin of targetList) {
      admin.code = Math.floor(100000 + Math.random() * 900000).toString();
      await bot.sendMessage(admin.id, `🔐 Login Attempt\nBot Code: ${botCode}\nYour Verification Code: ${admin.code}`);
    }

    // ✅ Store only new code
    await db.ref(`verification_codes/${botCode}`).set({
      codes: targetList.map(a => a.code),
      sentAt: Date.now()
    });

    console.log("✅ Sent & stored new code for", botCode);
    res.json({ success: true });

  } catch (err) {
    logErr("❌ Error in /send-code:", err);
    res.status(500).json({ success: false, error: 'Failed to send messages.' });
  }
});


// ─── Verify Code Endpoint ──────────────────────────────────────
app.post('/verify-code', async (req, res) => {
  const { botCode, verificationCode } = req.body;
  console.log("🔍 Verifying code for botCode:", botCode);
  console.log("🔢 Code entered by user:", verificationCode);

  if (!botCode || !verificationCode) {
    return res.status(400).json({ success: false, message: 'Missing botCode or verificationCode.' });
  }

  try {
    const snapshot = await db.ref(`verification_codes/${botCode}`).once('value');
    const data = snapshot.val();

    if (!data || !data.codes) {
      console.warn("⚠️ No codes found in DB for this botCode.");
      return res.json({ 
        success: false, 
        message: 'No codes found for this bot code',
        debug: { botCode, data }  // helpful for frontend debugging
      });
    }

    console.log("📦 Codes stored in DB:", data.codes);

    const isValid = data.codes.includes(verificationCode);
    console.log(`🔐 Code verification result: ${isValid}`);

    res.json({ success: isValid });

  } catch (err) {
    logErr('❌ Error in /verify-code:', err);
    res.status(500).json({ success: false, message: 'Internal server error.' });
  }
});


// ─── Telegram Image Proxy Endpoint ─────────────────────────────
app.get('/telegram-image/:fileId', async (req, res) => {
  const fileId = req.params.fileId;

  console.log("🔍 Requested fileId:", fileId);

  try {
    const file = await bot.getFile(fileId);

    const fileUrl =
      `https://api.telegram.org/file/bot${TOKEN}/${file.file_path}`;

    return res.redirect(fileUrl);

  } catch (err) {
    console.error("❌ BAD FILE ID:", fileId);
    logErr("❌ Telegram getFile error:", err);
    return res.status(404).send("Image not found");
  }
});

// ─── Start Server ──────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});



console.log('✅ Bot is up and running...');

  // ✅ Convert string IDs from .env to numbers
  const allowedUsers = [
    parseInt(process.env.ADMIN_CHAT_ID),
    parseInt(process.env.ADMIN_1_CHAT_ID),
    parseInt(process.env.ADMIN_2_CHAT_ID),
    parseInt(process.env.ADMIN_3_CHAT_ID)  ];

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const firstName = msg.from.first_name || 'there';


  // ✅ Check if user is allowed
  if (!allowedUsers.includes(chatId)) {
    console.log(`❌ Unauthorized user attempted to /start: ${chatId}`);
    return; // Stop here — do not respond
  }

  // ✅ Save to Realtime Database
  await db.ref('users/' + chatId).set({
    firstName: firstName,
    chatId: chatId,
    joinedAt: Date.now()
  });

  // ✅ Send welcome message
  bot.sendMessage(chatId, `👋 Hello ${firstName}!\nYou're now connected to the bot.`);
});

const userStates = {};

bot.onText(/\/store/, (msg) => {
  const chatId = msg.chat.id;

  // ✅ Check if user is allowed
  if (!allowedUsers.includes(chatId)) {
    console.log(`❌ Unauthorized user attempted to /start: ${chatId}`);
    return; // Stop here — do not respond
  }

  userStates[chatId] = { step: 'awaiting_image', data: {} };
  bot.sendMessage(chatId, '📸 Photo ላክ');
});
const awaitingPhoto = {};

const axios = require('axios');
const fs = require('fs');
const path = require('path');

// /phot command
bot.onText(/\/photo/, async (msg) => {
  const chatId = msg.chat.id;
  const imageUrl = 'https://firebasestorage.googleapis.com/v0/b/YOUR_PROJECT_ID/o/Screenshot_id%2Fsome_image_id.jpg?alt=media';

  try {
    // Get file name from URL (you can change this logic)
    const fileName = 'downloaded_image.jpg';
    const filePath = path.join(__dirname, fileName);

    const response = await axios({
      method: 'get',
      url: imageUrl,
      responseType: 'stream'
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    writer.on('finish', () => {
      bot.sendPhoto(chatId, filePath)
        .then(() => {
          fs.unlinkSync(filePath); // optional: remove file after sending
        })
        .catch((err) => {
          logErr('❌ Error sending photo:', err);
          bot.sendMessage(chatId, 'Failed to send image.');
        });
    });

    writer.on('error', (err) => {
      logErr('❌ Error writing image file:', err);
      bot.sendMessage(chatId, 'Failed to write image.');
    });

  } catch (error) {
    logErr('❌ Failed to process image:', error);
    bot.sendMessage(chatId, 'Something went wrong while fetching the image.');
  }
});



const screenshotSessions = {};

// Handle /screenshot command
bot.onText(/\/screenshot/, async (msg) => {
  const chatId = msg.chat.id;

    // ✅ Check if user is allowed
    if (!allowedUsers.includes(chatId)) {
      console.log(`❌ Unauthorized user attempted to /start: ${chatId}`);
      return; // Stop here — do not respond
    }

  bot.sendMessage(chatId, `📷 Please send the 4-digit Screenshot ID:`);

  screenshotSessions[chatId] = { step: 'awaiting_id' };
});




const editSessions = {};


bot.onText(/\/edit/, (msg) => {
  const chatId = msg.chat.id;
    // Check if user is admin, otherwise ignore
  if (!allowedUsers.includes(chatId)) {
    console.log(`❌ Unauthorized user attempted to /start: ${chatId}`);
    return; // Stop here — do not respond
  }
 
  editSessions[chatId] = { step: 'awaiting_code', data: {}, key: null };
  bot.sendMessage(chatId, '🔎 product code አስገቡ.');
});


function sendEditMenu(chatId, product) {
    const menu = `
  ✏️ መቀየር የምትፈልጉትን ቁጥር ምርጥ:
  
  1) ስም: ${product.name}
  2) Code: ${product.code}
  3) የተገዛበት ዋጋ: ${product.cost || 'N/A'}
  4) የሚሸጥበት ዋጋ: ${product.selling || 'N/A'}
  5) Store ያለ ፈሬ: ${product.amount_store || 'N/A'}
  6) Suq ያለ ፈሬ: ${product.amount_suq || 'N/A'}
  7) Phoenix Suq ያለ ፈሬ: ${product.amount_phoenix_suq || 'N/A'}
  8) Store 72 ያለ ፈሬ: ${product.amount_store_72 || 'N/A'}
  9) 🖼️ Image
  10) ✅ Finish Editing
    `.trim();
  
    bot.sendMessage(chatId, menu);
  }

  
  const addProductSessions = {}; // ✅ Declare once globally at the top of your file

  bot.on('callback_query', async (callbackQuery) => {
    const chatId = callbackQuery.message.chat.id;
    const data = callbackQuery.data;
  
    // ✅ Admin Edit Product Button
    if (data.startsWith('admin_edit_')) {
      if (!allowedUsers.includes(chatId)) return;
  
      const productCode = data.replace('admin_edit_', '');
      const snapshot = await db.ref('products').once('value');
      const products = snapshot.val();
      let foundKey = null;
      let foundProduct = null;
  
      for (let key in products) {
        if (products[key].code === productCode) {
          foundKey = key;
          foundProduct = products[key];
          break;
        }
      }
  
      if (!foundKey) {
        return bot.answerCallbackQuery(callbackQuery.id, { text: '❌ Product not found.', show_alert: true });
      }
  
      editSessions[chatId] = {
        key: foundKey,
        original: foundProduct,
        data: { ...foundProduct },
        step: 'menu'
      };
  
      bot.answerCallbackQuery(callbackQuery.id);
      sendEditMenu(chatId, foundProduct);
      return bot.sendPhoto(chatId, foundProduct.image, { caption: `9) 🖼️ Current Image` });
    }
  
    // ✅ Admin Add Product Button

    if (data === 'transfer_stock') {
      const session = addProductSessions[chatId];
      if (!session) return;
    
      session.step = 'awaiting_transfer_direction';
    
      bot.answerCallbackQuery(callbackQuery.id);
      return bot.sendMessage(chatId, `🔁 Transfer from which location?`, {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🏪 Suq ➡️ 📦 Store', callback_data: 'transfer_suq_to_store' },
              { text: '📦 Store ➡️ 🏪 Suq', callback_data: 'transfer_store_to_suq' }
            ],
            [
              { text: '🏬 Store 72 ➡️ 📦 Store', callback_data: 'transfer_store72_to_store' },
              { text: '📦 Store ➡️ 🏬 Store 72', callback_data: 'transfer_store_to_store72' }
            ]
          ]
        }
      });
    }
    
    if (data.startsWith('admin_add_product_')) {
      if (!allowedUsers.includes(chatId)) return;
  
      const productCode = data.replace('admin_add_product_', '');
      const snapshot = await db.ref('products').once('value');
      const products = snapshot.val();
      let foundKey = null;
      let foundProduct = null;
  
      for (let key in products) {
        if (products[key].code === productCode) {
          foundKey = key;
          foundProduct = products[key];
          break;
        }
      }
  
      if (!foundKey) {
        return bot.answerCallbackQuery(callbackQuery.id, { text: '❌ Product not found.', show_alert: true });
      }
  
      addProductSessions[chatId] = {
        key: foundKey,
        data: foundProduct,
        step: 'choose_location'
      };
  
      bot.answerCallbackQuery(callbackQuery.id);
      return bot.sendMessage(chatId, `📍 Where did the new items go?`, {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🏪 Suq', callback_data: 'add_to_suq' },
              { text: '📦 Store', callback_data: 'add_to_store' }
            ],
            [
              { text: '🏪 Phoenix Suq', callback_data: 'add_to_phoenix_suq' },
              { text: '🏬 Store 72', callback_data: 'add_to_store_72' }
            ],
            [
              { text: '🔁 Transfer', callback_data: 'transfer_stock' }
            ]
          ]
        }
      });
    }
  

    // ✅ Handle Suq / Store / Phoenix / Store 72 choice, or a transfer direction
    if (
      data === 'add_to_suq' ||
      data === 'add_to_store' ||
      data === 'add_to_phoenix_suq' ||
      data === 'add_to_store_72' ||
      data === 'transfer_suq_to_store' ||
      data === 'transfer_store_to_suq' ||
      data === 'transfer_store72_to_store' ||
      data === 'transfer_store_to_store72'
    ) {
      const session = addProductSessions[chatId];
      if (!session) return;
    
      bot.answerCallbackQuery(callbackQuery.id);
    
        if (data === 'add_to_suq') {
          session.location = 'suq';
        }
        else if (data === 'add_to_store') {
          session.location = 'store';
        }
        else if (data === 'add_to_phoenix_suq') {
          session.location = 'phoenix_suq';
        }
        else if (data === 'add_to_store_72') {
          session.location = 'store_72';
        }
    
      if (data.startsWith('transfer_')) {
        let from, to;
        if (data === 'transfer_suq_to_store') { from = 'suq'; to = 'store'; }
        else if (data === 'transfer_store_to_suq') { from = 'store'; to = 'suq'; }
        else if (data === 'transfer_store72_to_store') { from = 'store_72'; to = 'store'; }
        else if (data === 'transfer_store_to_store72') { from = 'store'; to = 'store_72'; }

        session.transfer = { from, to };
        session.step = 'awaiting_transfer_amount';
    
        return bot.sendMessage(
          chatId,
          `🔁 How many items do you want to transfer from ${LOCATION_LABELS[from]} to ${LOCATION_LABELS[to]}?`
        );
      }
    }
    
    
  });

  
  bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const session = addProductSessions[chatId];
  
    if (!session) return;
  
    // ✅ Transfer flow (now supports Store 72 too)
    if (session.step === 'awaiting_transfer_amount') {
      const amount = parseInt(msg.text);
      if (isNaN(amount) || amount <= 0) {
        return bot.sendMessage(chatId, '❌ Please enter a valid number greater than 0.');
      }
    
      try {
        const productRef = db.ref(`products/${session.key}`);
        const snapshot = await productRef.once('value');
        const product = snapshot.val();
    
        const fromField = LOCATION_FIELD[session.transfer.from];
        const toField = LOCATION_FIELD[session.transfer.to];

        const fromAmount = parseInt(product[fromField]) || 0;
        const toAmount = parseInt(product[toField]) || 0;
        
        if (fromAmount < amount) {
          return bot.sendMessage(chatId, `🚫 Not enough items in ${LOCATION_LABELS[session.transfer.from]} to transfer.`);
        }
    
        const newFrom = fromAmount - amount;
        const newTo = toAmount + amount;
    
        // ✅ Update Firebase
        await productRef.update({
          [fromField]: newFrom,
          [toField]: newTo,
        });
    
        delete addProductSessions[chatId];
    
        return bot.sendMessage(chatId,
          `✅ Transferred ${amount} items from ${LOCATION_LABELS[session.transfer.from]} to ${LOCATION_LABELS[session.transfer.to]}.\n\n` +
          `${LOCATION_LABELS[session.transfer.from]}: ${newFrom}\n` +
          `${LOCATION_LABELS[session.transfer.to]}: ${newTo}`
        );
        
    
      } catch (err) {
        logErr('❌ Transfer failed:', err);
        return bot.sendMessage(chatId, '❌ Failed to complete the transfer. Please try again.');
      }
    }
    
  });

  

  bot.onText(/\/list/, async (msg) => {
    const chatId = msg.chat.id;
  
    // ✅ Check if user is allowed
    if (!allowedUsers.includes(chatId)) {
      console.log(`❌ Unauthorized user attempted to /list: ${chatId}`);
      return;
    }
  
    try {
      const snapshot = await db.ref('products').once('value');
      const products = snapshot.val();
  
      if (!products) {
        return bot.sendMessage(chatId, '📦 No products found.');
      }
  
      // ✅ Convert object to array and sort by numeric code
      const sortedProducts = Object.values(products).sort((a, b) => {
        const codeA = parseInt(a.code);
        const codeB = parseInt(b.code);
        return codeA - codeB;
      });
  
      // ✅ Send each product in order
      for (const p of sortedProducts) {
        const text = `
  🛋️ <b>${p.name || 'Unnamed Product'}</b>
  📦 Code: <code>${p.code}</code>
  💰 የተገዛበት ዋጋ: ${p.cost || 'N/A'}
  💵 የሚሸጥበት ዋጋ: ${p.selling || 'N/A'}
  🏢 Store ያለ ፈሬ: ${p.amount_store || 0}
  🛍️ Suq ያለ ፈሬ: ${p.amount_suq || 0}
  🏬 Store 72 ያለ ፈሬ: ${p.amount_store_72 || 0}
        `.trim();
  
        const opts = {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[
              {
                text: '✏️ Edit Product',
                callback_data: `admin_edit_${p.code}`
              },
              {
                text: '🗑️ Add Product',
                callback_data: `admin_add_product_${p.code}`
              }
            ]]
          }
        };
  
        try {
          if (p.image) {
            await bot.sendPhoto(chatId, p.image, {
              caption: text,
              ...opts
            });
          } else {
            await bot.sendMessage(chatId, text, opts);
          }
        } catch (sendErr) {
          logErr(`❌ Failed to send product ${p.code} in /list:`, sendErr);
        }
      }
  
    } catch (err) {
        logErr("❌ LIST ERROR:", err);
        bot.sendMessage(chatId, `❌ Failed to load product list.\n\n${err.message}`);
    }
  });
  
  bot.onText(/\/specific/, async (msg) => {
    const chatId = msg.chat.id;
  
    if (!allowedUsers.includes(chatId)) {
      console.log(`❌ Unauthorized user attempted to /byorder: ${chatId}`);
      return;
    }
  
    try {
      const snapshot = await db.ref('products').once('value');
      const products = snapshot.val();
  
      if (!products) {
        return bot.sendMessage(chatId, '📦 No products found.');
      }
  
      const codeTypes = {
        '00': '🛋️ Sofas',
        '02': '🍽️ Dining Tables',
        '03': '🪑 Chairs',
        '04': '🪞 Center Tables',
        '05': '🛏️ Beds',
        '06': '🚗 Gari',
        '07': '☕ Coffee Tables',
        '08': '🖼️ Photo Frames',
        '09': '📚 Mentafs',
        '10': '💡 Mabrat',
        '20': '🛋️ Consoles',
        '30': '📺 TV Stands',
        '40': '🎭 Ababa Maskemecha',
        '50': '🛏️ Ferash',
        '60': '🛋️ Fur',
        '70': '🖥 Desks',
        '80': '🛏 Bedside',
        '90': '🛏 Comforts',
      };
  
      // Build inline buttons for available groups
      const grouped = {};
  
      for (let key in products) {
        const p = products[key];
        if (!p.code || p.code.length < 2) continue;
        const prefix = p.code.substring(0, 2);
        if (!grouped[prefix]) grouped[prefix] = [];
        grouped[prefix].push(p);
      }
  
      const keyboard = [];
  
      for (const prefix of Object.keys(codeTypes)) {
        if (!grouped[prefix]) continue;
  
        const label = `List All ${codeTypes[prefix]}`;
        keyboard.push([{
          text: label,
          callback_data: `list_prefix_${prefix}`
        }]);
      }
  
      await bot.sendMessage(chatId, '📂 Choose a product category:', {
        reply_markup: {
          inline_keyboard: keyboard
        }
      });
  
    } catch (err) {
      logErr('❌ /specific failed:', err);
      bot.sendMessage(chatId, '❌ Failed to load product categories.');
    }
  });

  
  bot.on('callback_query', async (query) => {
    const chatId = query.message.chat.id;
    const data = query.data;
  
    if (data.startsWith('list_prefix_')) {
      const prefix = data.replace('list_prefix_', '');
  
      try {
        const snapshot = await db.ref('products').once('value');
        const products = snapshot.val();
  
        if (!products) {
          return bot.sendMessage(chatId, '📦 No products found.');
        }
  
        const filtered = Object.values(products).filter(p => p.code?.startsWith(prefix));
  
        if (filtered.length === 0) {
          return bot.sendMessage(chatId, '🚫 No products found for this category.');
        }
  
        for (const p of filtered) {
          const text = `
  <b>${p.name || 'Unnamed Product'}</b>
  📦 Code: <code>${p.code}</code>
  💰 Cost: ${p.cost || 'N/A'}
  💵 Selling: ${p.selling || 'N/A'}
🏢 Store: ${p.amount_store || 0}
🛍️ Suq: ${p.amount_suq || 0}
🏪 Phoenix Suq: ${p.amount_phoenix_suq || 0}
🏬 Store 72: ${p.amount_store_72 || 0}
          `.trim();
  
          const opts = {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[
                { text: '✏️ Edit Product', callback_data: `admin_edit_${p.code}` },
                { text: '🗑️ Add Product', callback_data: `admin_add_product_${p.code}` }
              ]]
            }
          };
  
          if (p.image) {
            try {
              await bot.sendPhoto(chatId, p.image, {
                caption: text,
                ...opts
              });
            } catch (err) {
              logErr(`❌ BAD IMAGE for product ${p.name}:`, err);
              await bot.sendMessage(
                chatId,
                `❌ Bad image for product: ${p.name}`
              );
            }
          } else {
            await bot.sendMessage(chatId, text, opts);
          }
        }
      } catch (err) {
        logErr('❌ list_prefix failed:', err);
        bot.sendMessage(chatId, '❌ Failed to list products.');
      }
    }
  });
  

  bot.onText(/\/byorder/, async (msg) => {
    const chatId = msg.chat.id;
  
    if (!allowedUsers.includes(chatId)) {
      console.log(`❌ Unauthorized user attempted to /byorder: ${chatId}`);
      return;
    }
  
    try {
      const snapshot = await db.ref('products').once('value');
      const products = snapshot.val();
  
      if (!products) {
        return bot.sendMessage(chatId, '📦 No products found.');
      }
  
      const codeTypes = {
        '00': '🛋️ List of Sofas',
        '02': '🍽️ List of Dining Tables',
        '03': '🪑 List of Chairs',
        '04': '🪞 List of Center Tables',
        '05': '🛏️ List of Beds',
        '06': '🚗 List of Gari',
        '07': '☕ List of Coffee Tables',
        '08': '🖼️ List of Photo Frames',
        '09': '📚 List of Mentafs',
        '10': '💡 List of Mabrat',
        '20': '🛋️ List of Consoles',
        '30': '📺 List of TV Stands',
        '40': '🎭 List of Ababa Maskemecha',
        '50': '🛏️ List of Ferash',
        '60': '🛋️ List of Fur',
        '70': '🖥 List of desks',
        '80': ' List of bed side',
        '90': ' List of comforts',
      };
  
      // Group codes by type
      const grouped = {};
  
      for (let key in products) {
        const p = products[key];
        if (!p.code || p.code.length < 2) continue;
        const prefix = p.code.substring(0, 2);
        if (!grouped[prefix]) grouped[prefix] = [];
        grouped[prefix].push(p.code);
      }
  
      // Send each group
      for (const prefix of Object.keys(codeTypes)) {
        const codes = grouped[prefix];
        if (!codes || codes.length === 0) continue;
  
        const title = `<b>${codeTypes[prefix]}</b>`;
        const codeList = codes.join('\n');
  
        await bot.sendMessage(chatId, `${title}\n<code>${codeList}</code>`, {
          parse_mode: 'HTML'
        });
      }
  
    } catch (err) {
      logErr('❌ /byorder failed:', err);
      bot.sendMessage(chatId, '❌ Failed to load product codes.');
    }
  });
  


  bot.onText(/\/cancel/, (msg) => {
    const chatId = msg.chat.id;
  
    let cancelled = false;
  
    if (userStates[chatId]) {
      delete userStates[chatId];
      cancelled = true;
    }
  
    if (editSessions[chatId]) {
      delete editSessions[chatId];
      cancelled = true;
    }
  
    if (addProductSessions[chatId]) {
      delete addProductSessions[chatId];
      cancelled = true;
    }
  
    if (cancelled) {
      bot.sendMessage(chatId, '❌ Operation cancelled.');
    } else {
      bot.sendMessage(chatId, 'ℹ️ No active operation to cancel.');
    }
  });
  

  bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
  
const phoenixSession = phoenixFillSessions[chatId];

if (phoenixSession) {

  if (!msg.text || isNaN(msg.text)) {
    return bot.sendMessage(chatId, "❌ Please enter a valid number.");
  }

  const amount = parseInt(msg.text);
  const current = phoenixSession.list[phoenixSession.index];

  await db.ref(`products/${current.key}`).update({
    amount_phoenix_suq: amount
  });

  phoenixSession.index++;

  if (phoenixSession.index >= phoenixSession.list.length) {
    delete phoenixFillSessions[chatId];
    return bot.sendMessage(chatId, "🎉 Done! All Phoenix stock updated.");
  }

  const next = phoenixSession.list[phoenixSession.index];

  const caption = `✅ Updated ${current.name}

📦 Product ${phoenixSession.index + 1}/${phoenixSession.list.length}

🛋️ ${next.name}
🔢 Code: ${next.code}

🏪 Enter Phoenix stock amount:`;

  try {

    if (
      next.image &&
      typeof next.image === "string" &&
      next.image.startsWith("AgA")
    ) {

      await bot.sendPhoto(chatId, next.image, {
        caption
      });

    } else {

      await bot.sendMessage(chatId, caption);

    }

  } catch (err) {

    logErr("❌ NEXT PRODUCT PHOTO ERROR:", err);

    await bot.sendMessage(
      chatId,
      `${caption}

⚠️ Image could not be loaded`
    );

  }

  return;
}

// ✅ Check if user is allowed
if (!allowedUsers.includes(chatId)) {
  console.log(`❌ Unauthorized user attempted to use bot: ${chatId}`);
  return;
}

// ───── 📸 Screenshot Upload Flow ─────────────────────
const screenshotSession = screenshotSessions[chatId];

if (screenshotSession) {
  console.log('📸 Screenshot flow');

  if (screenshotSession.step === 'awaiting_id' && msg.text) {

    const id = msg.text.trim();

    if (!/^\d{4}$/.test(id)) {
      return bot.sendMessage(chatId, `❌ Screenshot ID must be exactly 4 digits. Try again.`);
    }

    const snapshot = await db.ref(`Screenshot_id/${id}`).once('value');

    if (snapshot.exists()) {
      return bot.sendMessage(
        chatId,
        `❌ Screenshot ID *${id}* is already taken. Try a different one:`,
        { parse_mode: 'Markdown' }
      );
    }

    screenshotSession.screenshotId = id;
    screenshotSession.step = 'awaiting_photo';

    return bot.sendMessage(
      chatId,
      `✅ Screenshot ID set to *${id}*\n📤 Now send the screenshot photo:`,
      { parse_mode: 'Markdown' }
    );
  }

  if (screenshotSession.step === 'awaiting_photo') {

    if (msg.photo) {

      const fileId = msg.photo[msg.photo.length - 1].file_id;

      await db.ref(`Screenshot_id/${screenshotSession.screenshotId}`).set({
        image: fileId,
        date: new Date().toISOString()
      });

      delete screenshotSessions[chatId];

      return bot.sendMessage(
        chatId,
        `✅ Screenshot saved under ID *${screenshotSession.screenshotId}*`,
        { parse_mode: 'Markdown' }
      );
    }

    if (msg.text && !msg.text.startsWith('/')) {
      return bot.sendMessage(chatId, `❌ Please send a valid photo.`);
    }
  }

  return;
}
const addSession = addProductSessions[chatId];
if (addSession && msg.text && !isNaN(msg.text)) {
  console.log('➕ Add Product flow');
  const amountToAdd = parseInt(msg.text);

  const locationField = LOCATION_FIELD[addSession.location] || 'amount_store';

  const current = parseInt(addSession.data[locationField] || '0');
  const newAmount = current + amountToAdd;

  await db.ref(`products/${addSession.key}`).update({
    [locationField]: newAmount.toString()
  });

  await db.ref('added_product').push({
    name: addSession.data.name,
    code: addSession.data.code,
    amount_added: amountToAdd,
    date_added: Date.now(),
    new_amount: newAmount,
    location: addSession.location
  });

  await bot.sendMessage(chatId, `✅ Updated ${LOCATION_LABELS[addSession.location] || addSession.location.toUpperCase()} quantity.\nNew total: ${newAmount}`);
  delete addProductSessions[chatId];
  return;
}
    // ───── ✏️ Edit Product Flow ─────────────────────
    const editSession = editSessions[chatId];
    if (editSession) {
      console.log('✏️ Edit Product flow');
  
      const updateAndReturn = (field, value) => {
        editSession.data[field] = value;
        editSession.step = 'menu';
        sendEditMenu(chatId, editSession.data);
        bot.sendPhoto(chatId, editSession.data.image, { caption: `9) 🖼️ Current Image` });
      };
  
      if (editSession.step === 'awaiting_code' && msg.text) {
        const code = msg.text.trim();
        const products = (await db.ref('products').once('value')).val();
        let foundKey = null;
  
        for (let key in products) {
          if (products[key].code === code) {
            foundKey = key;
            break;
          }
        }
  
        if (!foundKey) {
          delete editSessions[chatId];
          return bot.sendMessage(chatId, '❌ Product code check አርጉ.');
        }
  
        editSession.key = foundKey;
        editSession.original = products[foundKey];
        editSession.data = { ...products[foundKey] };
        editSession.step = 'menu';
  
        sendEditMenu(chatId, editSession.data);
        return bot.sendPhoto(chatId, editSession.data.image, { caption: `9) 🖼️ Current Image` });
      }
  
      if (editSession.step === 'menu' && msg.text) {
        switch (msg.text.trim()) {
          case '1': editSession.step = 'edit_name'; return bot.sendMessage(chatId, `✏️ Enter new name:`);
          case '2': editSession.step = 'edit_code'; return bot.sendMessage(chatId, `✏️ Enter new code:`);
          case '3': editSession.step = 'edit_cost'; return bot.sendMessage(chatId, `✏️ Enter new cost price:`);
          case '4': editSession.step = 'edit_selling'; return bot.sendMessage(chatId, `✏️ Enter new selling price:`);
          case '5': editSession.step = 'edit_store'; return bot.sendMessage(chatId, `✏️ Enter new store amount:`);
          case '6': editSession.step = 'edit_suq'; return bot.sendMessage(chatId, `✏️ Enter new suq amount:`);
          case '7': editSession.step = 'edit_phoenix'; return bot.sendMessage(chatId, `✏️ Enter new Phoenix Suq amount:`);
          case '8': editSession.step = 'edit_store72'; return bot.sendMessage(chatId, `✏️ Enter new Store 72 amount:`);
          case '9': editSession.step = 'edit_image'; return bot.sendMessage(chatId, `📸 Send new photo:`);
  
          case '10':
            await db.ref('products/' + editSession.key).update({
              ...editSession.data,
              updatedAt: Date.now()
            });
  
            const adminText = `
  ✏️ Product Updated:
  
  1) ስም: ${editSession.data.name}
  2) የተገዛበት ዋጋ: ${editSession.data.cost || 'N/A'}
  3) የሚሸጥበት ዋጋ: ${editSession.data.selling || 'N/A'}
  4) Store: ${editSession.data.amount_store || 'N/A'}
  5) Suq: ${editSession.data.amount_suq || 'N/A'}
  6) Phoenix Suq: ${editSession.data.amount_phoenix_suq || 'N/A'}
  7) Store 72: ${editSession.data.amount_store_72 || 'N/A'}
  👤 Edited by: @${msg.from.username || msg.from.first_name}
            `.trim();
  
            await bot.sendPhoto(process.env.ADMIN_CHAT_ID, editSession.data.image, {
              caption: adminText,
              reply_markup: {
                inline_keyboard: [[
                  { text: '✏️ Edit Product', callback_data: `admin_edit_${editSession.data.code}` },
                  { text: '🗑️ Add Product', callback_data: `admin_add_product_${editSession.data.code}` }
                ]]
              }
            });
  
            bot.sendMessage(chatId, '✅ Product updated successfully.');
            delete editSessions[chatId];
            return;
  
          default:
            if (!msg.text.startsWith('/')) {
              return bot.sendMessage(chatId, '❌ Invalid choice. Type a number from 1 to 10.');
            }
            return;
        }
      }
  
      if (editSession.step === 'edit_name' && msg.text) return updateAndReturn('name', msg.text);
      if (editSession.step === 'edit_code' && msg.text) return updateAndReturn('code', msg.text);
      if (editSession.step === 'edit_cost' && msg.text) return updateAndReturn('cost', msg.text);
      if (editSession.step === 'edit_selling' && msg.text) return updateAndReturn('selling', msg.text);
      if (editSession.step === 'edit_store' && msg.text) return updateAndReturn('amount_store', msg.text);
      if (editSession.step === 'edit_suq' && msg.text) return updateAndReturn('amount_suq', msg.text);
      if (editSession.step === 'edit_phoenix' && msg.text) return updateAndReturn('amount_phoenix_suq', msg.text);
      if (editSession.step === 'edit_store72' && msg.text) return updateAndReturn('amount_store_72', msg.text);
      if (editSession.step === 'edit_image' && msg.photo) {
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        return updateAndReturn('image', fileId);
      }
  
      return;
    }
  
    // ───── 🆕 New Product Creation Flow ─────────────────────
    const userSession = userStates[chatId];
    if (userSession) {
        if (msg.text && msg.text.startsWith('/')) {
    delete userStates[chatId];
    return bot.sendMessage(chatId, '🚫 Flow cancelled.');
  }
      console.log('🆕 Add New Product flow');
  
      const step = userSession.step;
      const text = msg.text;
  
      if (step === 'awaiting_image') {
        if (msg.photo) {
          // Sent as photo
          userSession.data.image = msg.photo[msg.photo.length - 1].file_id;
        } else if (msg.document && msg.document.mime_type && msg.document.mime_type.startsWith('image/')) {
          // Sent as document
          userSession.data.image = msg.document.file_id;
        } else {
          return bot.sendMessage(chatId, '❌ Please send a valid image.');
        }
      
        userSession.step = 'awaiting_name';
        return bot.sendMessage(chatId, '📝 Send product name:');
      }
      
  
      if (step === 'awaiting_name' && text) {
        userSession.data.name = text;
        userSession.step = 'awaiting_code';
        return bot.sendMessage(chatId, '🔢 Send product code:');
      }
  
      if (step === 'awaiting_code' && text) {
        userSession.data.code = text;
        userSession.step = 'awaiting_cost';
        return bot.sendMessage(chatId, '💰 Send cost price or type Skip:');
      }
  
      if (step === 'awaiting_cost' && text) {
        userSession.data.cost = text.toLowerCase() === 'skip' ? null : text;
        userSession.step = 'awaiting_selling';
        return bot.sendMessage(chatId, '💵 Send selling price or type Skip:');
      }
  
      if (step === 'awaiting_selling' && text) {
        userSession.data.selling = text.toLowerCase() === 'skip' ? null : text;
        userSession.step = 'awaiting_store';
        return bot.sendMessage(chatId, '📦 Enter store amount or Skip:');
      }
  if (step === 'awaiting_store' && text) {
  userSession.data.amount_store =
    text.toLowerCase() === 'skip' ? null : text;

  userSession.step = 'awaiting_suq';
  return bot.sendMessage(chatId, '🏪 Enter Suq amount or Skip:');
}

if (step === 'awaiting_suq' && text) {
  userSession.data.amount_suq =
    text.toLowerCase() === 'skip' ? null : text;

  userSession.step = 'awaiting_phoenix_suq';
  return bot.sendMessage(chatId, '🏪 Enter Phoenix Suq amount or Skip:');
}

if (step === 'awaiting_phoenix_suq' && text) {
  userSession.data.amount_phoenix_suq =
    text.toLowerCase() === 'skip' ? null : text;

  userSession.step = 'awaiting_store_72';
  return bot.sendMessage(chatId, '🏬 Enter Store 72 amount or Skip:');
}

if (step === 'awaiting_store_72' && text) {
  userSession.data.amount_store_72 =
    text.toLowerCase() === 'skip' ? null : text;

  const newRef = db.ref('products').push();

  await newRef.set({
    ...userSession.data,
    createdBy: chatId,
    createdAt: Date.now()
  });

  const adminMsg = `
🆕 አዲስ እቃ ተመዝግቧል:

📝 ስም: ${userSession.data.name}
🔢 Code: ${userSession.data.code}
💰 Cost: ${userSession.data.cost || 'N/A'}
💵 Selling: ${userSession.data.selling || 'N/A'}
📦 Store: ${userSession.data.amount_store || 'N/A'}
🏪 Suq: ${userSession.data.amount_suq || 'N/A'}
🏪 Phoenix Suq: ${userSession.data.amount_phoenix_suq || 'N/A'}
🏬 Store 72: ${userSession.data.amount_store_72 || 'N/A'}
👤 From: @${msg.from.username || msg.from.first_name}
  `.trim();

  await bot.sendPhoto(process.env.ADMIN_CHAT_ID, userSession.data.image, {
    caption: adminMsg,
    reply_markup: {
      inline_keyboard: [[
        {
          text: '✏️ Edit Product',
          callback_data: `admin_edit_${userSession.data.code}`
        },
        {
          text: '🗑️ Add Product',
          callback_data: `admin_add_product_${userSession.data.code}`
        }
      ]]
    }
  });

  bot.sendMessage(chatId, '✅ Product added and sent to admin.');
  delete userStates[chatId];
  return;
}
    }
  
  });
  
  



const { authenticator } = require('otplib');
const qrcode = require('qrcode');

// Generate QR for admin to scan (run this once)
app.get('/totp/send-setup', async (req, res) => {
  const adminId = req.query.admin;
  const ref = db.ref(`admin_secrets/${adminId}`);
  const dataSnap = await ref.once('value');
  const data = dataSnap.val();

  if (data?.secret) {
    // Secret exists, reuse it
    const otpauth = authenticator.keyuri(adminId, 'BYD-Furniture', data.secret);
    qrcode.toDataURL(otpauth, (err, imageUrl) => {
      if (err) return res.status(500).json({ success: false });
      return res.json({ success: true, qrImage: imageUrl });
    });
  } else {
    // No secret yet, generate & save
    const secret = authenticator.generateSecret();
    await ref.set({ secret, setupComplete: false, setupTime: Date.now() });

    const otpauth = authenticator.keyuri(adminId, 'BYD-Furniture', secret);
    qrcode.toDataURL(otpauth, (err, imageUrl) => {
      if (err) return res.status(500).json({ success: false });
      res.json({ success: true, qrImage: imageUrl });
    });
  }
});


app.post('/totp/verify', async (req, res) => {
  const { adminId, code } = req.body;
  const ref = db.ref(`admin_secrets/${adminId}`);
  const snapshot = await ref.once('value');
  const data = snapshot.val();

  if (!data?.secret) {
    return res.status(400).json({ success: false, message: 'No secret found' });
  }

  // Check for re-use
  if (data.lastUsedCode === code) {
    return res.status(403).json({ success: false, message: 'Code already used' });
  }

  // Validate TOTP code
  const isValid = authenticator.check(code, data.secret);

  if (isValid) {
    // Save the used code to prevent replay
    await ref.update({ lastUsedCode: code, lastUsedAt: Date.now() });
    return res.json({ success: true });
  } else {
    return res.status(403).json({ success: false, message: 'Invalid code' });
  }
});


bot.onText(/\/help/, (msg) => {
  const chatId = msg.chat.id;

  // ✅ Check if user is allowed
  if (!allowedUsers.includes(chatId)) {
    console.log(`❌ Unauthorized user attempted to /help: ${chatId}`);
    return;
  }

  const helpText = `
      📖 *Bot Commands Guide*

      /start - Connect to the bot
      /store - Add a new product
      /edit - Edit an existing product
      /list - View all products
      /specific - View products by category
      /byorder - View product codes by category
      /screenshot - Upload payment screenshot
      /photo - Test sending an image
      /cancel - Cancel current operation

      ⚙️ *Extra Features*
      • Add stock / transfer stock via buttons (now including Store 72)
      • Real-time purchase notifications
      • Automatic stock updates

      💡 Tip: Always use /cancel if you get stuck in a process.
        `;

  bot.sendMessage(chatId, helpText, {
    parse_mode: "Markdown"
  });
});


const phoenixFillSessions = {};

bot.onText(/\/fill_phoenix_stock/, async (msg) => {
  const chatId = msg.chat.id;

  if (!allowedUsers.includes(chatId)) return;

  const snapshot = await db.ref('products').once('value');
  const products = snapshot.val() || {};

  const list = Object.entries(products)
    .filter(([_, p]) =>
      p.amount_phoenix_suq === undefined ||
      p.amount_phoenix_suq === null ||
      p.amount_phoenix_suq === "" ||
      isNaN(p.amount_phoenix_suq)
    )
    .map(([key, p]) => ({
      key,
      ...p
    }));

  if (list.length === 0) {
    return bot.sendMessage(
      chatId,
      "✅ All products already have Phoenix stock."
    );
  }

  phoenixFillSessions[chatId] = {
    list,
    index: 0
  };

  const current = list[0];

  const caption = `📦 Product 1/${list.length}

🛋️ ${current.name}
🔢 Code: ${current.code}

🏪 Enter Phoenix stock amount:`;

  try {
    if (
      current.image &&
      typeof current.image === "string" &&
      current.image.startsWith("AgA")
    ) {
      await bot.sendPhoto(chatId, current.image, {
        caption
      });
    } else {
      await bot.sendMessage(chatId, caption);
    }
  } catch (err) {
    logErr("❌ PHOTO ERROR:", err);

    await bot.sendMessage(
      chatId,
      `${caption}

⚠️ Image could not be loaded`
    );
  }
});