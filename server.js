// server.js — Smart Drug Dispenser Backend (FINAL FIXED VERSION)

require('dotenv').config();

const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const nodemailer = require('nodemailer');
const qrcode = require('qrcode');
const fs = require('fs');
const path = require('path');
const morgan = require('morgan');

const app = express();

/* ===================== MIDDLEWARE ===================== */
app.use(bodyParser.json({ limit: '200kb' }));
app.use(cors());
app.use(morgan('dev'));

/* ===================== ENV ===================== */
const PORT = process.env.PORT || 3001;
const SENDER_EMAIL = process.env.SENDER_EMAIL;
const APP_PASSWORD = process.env.APP_PASSWORD;
const FROM_NAME = process.env.FROM_NAME || 'Smart Drug Dispenser';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';

/* ---- ENV CHECK ---- */
console.log("EMAIL:", SENDER_EMAIL);
console.log("PASS :", APP_PASSWORD ? "LOADED" : "MISSING");

if (!SENDER_EMAIL || !APP_PASSWORD) {
  console.error("❌ Missing email credentials in .env");
  process.exit(1);
}

/* ===================== STATIC UIs ===================== */
app.use('/patient', express.static(path.join(__dirname, 'patient-ui')));
app.use('/operator', express.static(path.join(__dirname, 'operator-ui')));
app.get('/', (req, res) => res.redirect('/patient'));

/* ===================== MEDICINES ===================== */
const MEDICINE_MAP = {
  Paracetamol: "Paracetamol 500mg",
  Azithromycin: "Azithromycin 250mg",
  Cetirizine: "Cetirizine 10mg"
};

/* ===================== STOCK ===================== */
const STOCK_FILE = path.join(__dirname, 'stock.json');

function loadStock() {
  if (!fs.existsSync(STOCK_FILE)) {
    const init = {};
    Object.keys(MEDICINE_MAP).forEach(k => init[k] = 10);
    fs.writeFileSync(STOCK_FILE, JSON.stringify(init, null, 2));
    return init;
  }
  return JSON.parse(fs.readFileSync(STOCK_FILE, 'utf8'));
}

function saveStock(stock) {
  fs.writeFileSync(STOCK_FILE, JSON.stringify(stock, null, 2));
}

/* ===================== MAIL ===================== */
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: SENDER_EMAIL,
    pass: APP_PASSWORD
  }
});

/* ---- SMTP VERIFY ---- */
transporter.verify((err) => {
  if (err) {
    console.error("❌ SMTP VERIFY FAILED");
    console.error(err);
  } else {
    console.log("✅ SMTP READY (Gmail authenticated)");
  }
});

/* ===================== SEND PRESCRIPTION ===================== */
app.post('/send-prescription', async (req, res) => {
  try {
    const { email, items, raw } = req.body;

    if (!email || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: 'Invalid request' });
    }

    const payload = JSON.stringify({ email, items, raw });
    const qrBuffer = await qrcode.toBuffer(payload, { width: 400 });

    let medicineText = '';
    items.forEach(i => {
      const name = i.replace(/\d+$/, '');
      const qty = parseInt(i.match(/\d+$/)?.[0] || 1, 10);
      medicineText += `- ${MEDICINE_MAP[name] || name} : ${qty}\n`;
    });

    const info = await transporter.sendMail({
      from: `"${FROM_NAME}" <${SENDER_EMAIL}>`,
      to: email,
      subject: 'Your Prescription QR Code',
      text:
`Hello,

Your prescription from ${FROM_NAME}:

${medicineText}

Scan the QR at the dispenser.

Regards,
${FROM_NAME}`,
      attachments: [{
        filename: 'prescription_qr.png',
        content: qrBuffer
      }]
    });

    console.log("✅ Email sent:", info.messageId);
    res.json({ ok: true });

  } catch (err) {
    console.error("❌ SEND MAIL ERROR");
    console.error(err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ===================== STOCK APIs ===================== */

/* ---- GET STOCK ---- */
app.get('/api/stock', (req, res) => {
  res.json({ ok: true, stock: loadStock() });
});

/* ---- REFILL (INCREMENT) ---- */
app.post('/api/stock/refill', (req, res) => {
  const { token, qty, admin_password } = req.body;

  if (admin_password !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const addQty = parseInt(qty, 10);
  if (!token || isNaN(addQty) || addQty <= 0) {
    return res.status(400).json({ ok: false, error: 'Invalid refill data' });
  }

  const stock = loadStock();
  const currentQty = parseInt(stock[token] || 0, 10);
  const newQty = currentQty + addQty;

  stock[token] = newQty;
  saveStock(stock);

  console.log(`🔄 Refilled ${token}: ${currentQty} + ${addQty} = ${newQty}`);

  res.json({
    ok: true,
    token,
    oldQty: currentQty,
    added: addQty,
    newQty
  });
});

/* ---- DECREMENT AFTER DISPENSE ---- */
app.post('/api/stock/decrement', (req, res) => {
  const { token, amount } = req.body;

  const decQty = parseInt(amount, 10);
  if (!token || isNaN(decQty) || decQty <= 0) {
    return res.status(400).json({ ok: false, error: 'Invalid decrement data' });
  }

  const stock = loadStock();
  if (!(token in stock)) {
    return res.status(400).json({ ok: false, error: 'Unknown medicine' });
  }

  const currentQty = parseInt(stock[token], 10);
  const newQty = Math.max(0, currentQty - decQty);

  stock[token] = newQty;
  saveStock(stock);

  console.log(`⬇ Dispensed ${token}: ${currentQty} - ${decQty} = ${newQty}`);

  res.json({ ok: true, token, newQty });
});

/* ===================== START ===================== */
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
