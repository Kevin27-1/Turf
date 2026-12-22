import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import admin from 'firebase-admin';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { query, getDbEngine, getDbDiagnostics, withTransaction } from './db.js';
import { seedSlots, ensureSlotsForDate } from './seed.js';
import { authenticateUser, authenticateUserOptional } from './auth.js';
import rateLimit from 'express-rate-limit';

dotenv.config();

// Cashfree PG Setup
const CASHFREE_APP_ID = process.env.CASHFREE_APP_ID || '';
const CASHFREE_SECRET_KEY = process.env.CASHFREE_SECRET_KEY || '';
const CASHFREE_API_VERSION = process.env.CASHFREE_API_VERSION || '2023-08-01';

const isCashfreeTest = (process.env.CASHFREE_ENV || (CASHFREE_APP_ID.startsWith('TEST') ? 'TEST' : 'PROD')).toUpperCase() === 'TEST';
const CASHFREE_BASE_URL = isCashfreeTest 
  ? 'https://sandbox.cashfree.com/pg' 
  : 'https://api.cashfree.com/pg';

async function createCashfreeOrder({ orderId, orderAmount, customerId, customerName, customerEmail, customerPhone, orderNote, slotId, origin }) {
  const url = `${CASHFREE_BASE_URL}/orders`;
  const sanitizedPhone = (customerPhone || '').replace(/[^0-9]/g, '').slice(-10);
  if (!sanitizedPhone || sanitizedPhone.length !== 10) {
    throw new Error('A valid 10-digit customer phone number is required to create a payment order.');
  }
  const sanitizedCustomerId = (customerId || 'guest_player').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 45);

  // Cashfree production requires a valid HTTPS return_url
  let baseUrl = origin || process.env.FRONTEND_URL;
  if (!isCashfreeTest) {
    if (!baseUrl || !baseUrl.startsWith('https://')) {
      baseUrl = (process.env.FRONTEND_URL && process.env.FRONTEND_URL.startsWith('https://'))
        ? process.env.FRONTEND_URL
        : 'https://goldenarm.in';
    }
  } else {
    if (!baseUrl || (!baseUrl.startsWith('https://') && !baseUrl.startsWith('http://localhost') && !baseUrl.startsWith('http://127.0.0.1'))) {
      baseUrl = 'http://localhost:5173';
    }
  }

  const cleanBaseUrl = baseUrl.replace(/\/$/, '');
  const returnUrl = `${cleanBaseUrl}/?order_id=${orderId}`;

  const orderMeta = {
    return_url: returnUrl
  };

  const notifyBase = process.env.BACKEND_URL || (cleanBaseUrl.startsWith('https://') ? cleanBaseUrl : null);
  if (notifyBase && (notifyBase.startsWith('https://') || isCashfreeTest)) {
    orderMeta.notify_url = `${notifyBase.replace(/\/$/, '')}/api/webhooks/cashfree`;
  }

  const payload = {
    order_id: orderId,
    order_amount: Number(orderAmount),
    order_currency: 'INR',
    customer_details: {
      customer_id: sanitizedCustomerId,
      customer_name: customerName || 'Golden Arm Player',
      customer_email: customerEmail || 'player@goldenarm.in',
      customer_phone: sanitizedPhone
    },
    order_meta: orderMeta,
    order_tags: {
      slot_id: String(slotId || ''),
      user_id: String(customerId || ''),
      customer_name: String(customerName || 'Player').substring(0, 50),
      customer_phone: String(sanitizedPhone || '').substring(0, 15)
    },
    order_note: orderNote || 'Advance payment for Golden Arm Turf reservation'
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'x-client-id': CASHFREE_APP_ID,
      'x-client-secret': CASHFREE_SECRET_KEY,
      'x-api-version': CASHFREE_API_VERSION,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Cashfree failed to create order session');
  }
  return data;
}

async function verifyCashfreeOrder(orderId) {
  const url = `${CASHFREE_BASE_URL}/orders/${orderId}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'x-client-id': CASHFREE_APP_ID,
      'x-client-secret': CASHFREE_SECRET_KEY,
      'x-api-version': CASHFREE_API_VERSION
    }
  });

  const orderData = await res.json();
  if (!res.ok) {
    throw new Error(orderData.message || 'Failed to verify Cashfree order');
  }

  let paymentId = null;
  let paymentMethod = null;
  try {
    const payRes = await fetch(`${CASHFREE_BASE_URL}/orders/${orderId}/payments`, {
      method: 'GET',
      headers: {
        'x-client-id': CASHFREE_APP_ID,
        'x-client-secret': CASHFREE_SECRET_KEY,
        'x-api-version': CASHFREE_API_VERSION
      }
    });
    if (payRes.ok) {
      const payments = await payRes.json();
      if (Array.isArray(payments) && payments.length > 0) {
        const successPay = payments.find(p => p.payment_status === 'SUCCESS') || payments[0];
        paymentId = String(successPay.cf_payment_id || successPay.payment_id || '');
        paymentMethod = successPay.payment_method ? Object.keys(successPay.payment_method)[0] : 'Online';
      }
    }
  } catch (e) {
    console.warn('Could not fetch Cashfree payments list:', e.message);
  }

  return {
    orderStatus: orderData.order_status,
    orderAmount: orderData.order_amount,
    paymentId: paymentId || `cf_pay_${orderId}`,
    paymentMethod,
    orderTags: orderData.order_tags || {},
    customerId: orderData.customer_details?.customer_id,
    customerName: orderData.customer_details?.customer_name,
    customerPhone: orderData.customer_details?.customer_phone,
    raw: orderData
  };
}

async function getAdminSettings() {
  try {
    const res = await query('SELECT * FROM admin_settings LIMIT 1');
    if (res.rows && res.rows.length > 0) {
      const row = res.rows[0];
      return {
        ...row,
        price_per_slot_day: row.price_per_slot_day ?? row.price_per_slot ?? 1200,
        price_per_slot_night: row.price_per_slot_night ?? row.price_per_slot ?? 1500
      };
    }
  } catch (err) {
    console.error('Failed to load admin settings from DB, using fallback defaults:', err.message);
  }
  return {
    turf_name: 'GOLDEN ARM',
    operating_hours_start: '00:00',
    operating_hours_end: '24:00',
    slot_duration_minutes: 60,
    price_per_slot: 1200,
    price_per_slot_day: 1200,
    price_per_slot_night: 1500,
    advance_payment_percentage: 40,
    cancellation_window_hours: 4,
    sport_types_offered: 'Football, Cricket'
  };
}


// Initialize Firebase Admin SDK if not already initialized by db.js
if (getApps().length === 0) {
  initializeApp({
    projectId: process.env.FIREBASE_PROJECT_ID || 'turf-d68e9'
  });
}

const app = express();
const PORT = process.env.PORT || 3001;

app.disable('x-powered-by');

// Global API rate limiter (sane burst)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // Limit each IP to 500 requests per 15 minutes
  standardHeaders: true, 
  legacyHeaders: false, 
  message: { error: 'Too many requests from this IP, please try again after 15 minutes' }
});

// Apply rate limiter to all API routes
app.use('/api/', apiLimiter);

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:3001',
  'https://goldenarm.in',
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL.replace(/\/$/, '')] : [])
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || origin.startsWith('http://localhost:')) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true
}));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "default-src 'self' http: https: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' http://localhost:3001 ws: wss: https:; img-src 'self' data: https: blob:;");
  next();
});

app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// Log active database engine on startup
console.log(`Express server is using database engine: ${getDbEngine()}`);

const JWT_SECRET = process.env.JWT_SECRET || 'turf-booking-secret-key-123';

// In-memory login attempt rate limiter
const loginAttempts = new Map(); // phone -> { count: number, lockUntil: number }

function checkRateLimit(phone) {
  const attempts = loginAttempts.get(phone);
  if (!attempts) return { allowed: true };
  if (attempts.lockUntil && attempts.lockUntil > Date.now()) {
    const remainingSecs = Math.ceil((attempts.lockUntil - Date.now()) / 1000);
    return { allowed: false, message: `Too many failed login attempts. Please wait ${remainingSecs} seconds before trying again.` };
  }
  return { allowed: true };
}

function recordFailedAttempt(phone) {
  const attempts = loginAttempts.get(phone) || { count: 0, lockUntil: 0 };
  attempts.count += 1;
  if (attempts.count >= 5) {
    attempts.lockUntil = Date.now() + 15 * 60 * 1000; // 15 minutes lockout
  }
  loginAttempts.set(phone, attempts);
}

function resetRateLimit(phone) {
  loginAttempts.delete(phone);
}

// POST /api/auth/signup/check-phone (Verify phone availability before OTP)
app.post('/api/auth/signup/check-phone', async (req, res) => {
  const { phone } = req.body;
  if (!phone || !phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');

  try {
    const userCheck = await query('SELECT id FROM users WHERE phone = $1', [cleanPhone]);
    if (userCheck.rows.length > 0) {
      return res.status(400).json({ error: 'Phone number is already registered. Please log in instead.' });
    }
    res.json({ success: true, available: true });
  } catch (err) {
    console.error('Failed to check phone availability:', err);
    res.status(500).json({ error: 'Failed to verify phone number availability' });
  }
});

// POST /api/auth/signup (Register new user with Name, Phone, Password, and verified Firebase OTP Token)
app.post('/api/auth/signup', async (req, res) => {
  const { name, phone, password, firebaseToken } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Full name is required' });
  }
  if (!phone || !phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long' });
  }
  if (!firebaseToken) {
    return res.status(400).json({ error: 'Phone OTP verification is required' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');

  try {
    // 1. Verify Firebase ID token for phone OTP verification
    const decodedToken = await getAuth().verifyIdToken(firebaseToken);
    const phoneWithCode = decodedToken.phone_number;
    if (!phoneWithCode) {
      return res.status(400).json({ error: 'Firebase phone verification code invalid' });
    }
    const firebaseCleanPhone = phoneWithCode.replace(/^\+91/, '').replace(/\D/g, '');
    if (firebaseCleanPhone !== cleanPhone) {
      return res.status(400).json({ error: 'Verified phone number does not match request phone number' });
    }

    // 2. Double check phone uniqueness
    const userCheck = await query('SELECT id FROM users WHERE phone = $1', [cleanPhone]);
    if (userCheck.rows.length > 0) {
      return res.status(400).json({ error: 'Phone number is already registered. Please log in instead.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    await query(
      'INSERT INTO users (id, name, phone, password_hash, created_at) VALUES ($1, $2, $3, $4, $5)',
      [userId, name.trim(), cleanPhone, passwordHash, createdAt]
    );

    const user = { id: userId, name: name.trim(), phone: cleanPhone, created_at: createdAt };
    const token = jwt.sign({ id: userId, name: user.name, phone: user.phone }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({ success: true, user, token });
  } catch (err) {
    console.error('Failed to sign up user:', err);
    res.status(500).json({ error: 'Failed to verify phone OTP or complete registration: ' + err.message });
  }
});

// POST /api/auth/login (Log in existing user with Phone and Password)
app.post('/api/auth/login', async (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required' });
  }
  if (!password) {
    return res.status(400).json({ error: 'Password is required' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');

  const rateCheck = checkRateLimit(cleanPhone);
  if (!rateCheck.allowed) {
    return res.status(429).json({ error: rateCheck.message });
  }

  try {
    const userCheck = await query('SELECT id, name, phone, password_hash, created_at FROM users WHERE phone = $1', [cleanPhone]);
    
    if (userCheck.rows.length === 0) {
      recordFailedAttempt(cleanPhone);
      return res.status(404).json({ error: 'No account found — Sign Up instead?' });
    }

    const user = userCheck.rows[0];

    if (!user.password_hash) {
      return res.status(400).json({ error: 'Account password not set. Please use "Forgot Password?" to set your password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      recordFailedAttempt(cleanPhone);
      return res.status(401).json({ error: 'Incorrect password' });
    }

    resetRateLimit(cleanPhone);

    const token = jwt.sign({ id: user.id, name: user.name, phone: user.phone }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      success: true,
      user: { id: user.id, name: user.name, phone: user.phone, email: user.email || '', created_at: user.created_at },
      token
    });
  } catch (err) {
    console.error('Error logging in:', err);
    res.status(500).json({ error: 'Failed to process login request' });
  }
});

// POST /api/auth/google (Verify Firebase Google ID token. If existing user with phone, log in; if new or no phone, prompt phone verification)
app.post('/api/auth/google', async (req, res) => {
  const { idToken } = req.body;
  if (!idToken) {
    return res.status(400).json({ error: 'Firebase ID token is required' });
  }

  try {
    const decodedToken = await getAuth().verifyIdToken(idToken);
    const { email, name, picture } = decodedToken;

    if (!email) {
      return res.status(400).json({ error: 'Google account must have an associated email address' });
    }

    const cleanEmail = email.toLowerCase().trim();

    // Check if user already exists with this email
    const userCheck = await query('SELECT id, name, phone, email, created_at FROM users WHERE email = $1', [cleanEmail]);
    const user = userCheck.rows && userCheck.rows.length > 0 ? userCheck.rows[0] : null;

    // If user exists and already has a verified phone number, log in directly
    if (user && user.phone && user.phone.trim().length >= 10) {
      const token = jwt.sign(
        { id: user.id, name: user.name, phone: user.phone, email: user.email || '' },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.json({
        success: true,
        needsPhone: false,
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          picture: picture || null,
          created_at: user.created_at
        },
        token
      });
    }

    // Otherwise, first-time user (or existing without phone) MUST verify phone number and OTP
    return res.json({
      success: true,
      needsPhone: true,
      googleUser: {
        email: cleanEmail,
        name: name || cleanEmail.split('@')[0],
        picture: picture || null
      }
    });
  } catch (err) {
    console.error('Failed to verify Google token:', err);
    res.status(401).json({ error: 'Failed to verify Google account: ' + err.message });
  }
});

// POST /api/auth/google/complete (Complete registration for Google user by verifying phone OTP token)
app.post('/api/auth/google/complete', async (req, res) => {
  const { googleToken, phoneToken, name, phone } = req.body;

  if (!googleToken || !phoneToken) {
    return res.status(400).json({ error: 'Both Google token and Phone verification token are required' });
  }
  if (!phone || !phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');
  if (cleanPhone.length < 10) {
    return res.status(400).json({ error: 'Please provide a valid 10-digit phone number' });
  }

  try {
    // 1. Verify Google token
    const decodedGoogle = await getAuth().verifyIdToken(googleToken);
    const email = decodedGoogle.email ? decodedGoogle.email.toLowerCase().trim() : null;
    const picture = decodedGoogle.picture || null;
    if (!email) {
      return res.status(400).json({ error: 'Google account missing verified email' });
    }

    // 2. Verify Phone OTP token
    const decodedPhone = await getAuth().verifyIdToken(phoneToken);
    const verifiedPhoneNumber = decodedPhone.phone_number;
    if (!verifiedPhoneNumber) {
      return res.status(400).json({ error: 'Invalid phone OTP verification token' });
    }

    const firebaseCleanPhone = verifiedPhoneNumber.replace(/^\+91/, '').replace(/\D/g, '');
    if (firebaseCleanPhone !== cleanPhone) {
      return res.status(400).json({ error: 'Verified phone number does not match submitted phone number' });
    }

    // 3. Ensure phone is not registered to ANOTHER user with a different email
    const phoneCheck = await query('SELECT id, email FROM users WHERE phone = $1', [cleanPhone]);
    if (phoneCheck.rows.length > 0) {
      const existing = phoneCheck.rows[0];
      if (existing.email && existing.email.toLowerCase() !== email) {
        return res.status(400).json({ error: 'This phone number is already registered to another account. Please log in with your phone.' });
      }
    }

    // 4. Check if user already exists by email
    const userCheck = await query('SELECT id, name, phone, email, created_at FROM users WHERE email = $1', [email]);
    let user;
    const finalName = (name && name.trim()) ? name.trim() : (decodedGoogle.name || email.split('@')[0]);

    if (userCheck.rows.length > 0) {
      user = userCheck.rows[0];
      await query('UPDATE users SET name = $1, phone = $2 WHERE id = $3', [finalName, cleanPhone, user.id]);
      user.name = finalName;
      user.phone = cleanPhone;
    } else {
      const userId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await query(
        'INSERT INTO users (id, name, phone, email, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        [userId, finalName, cleanPhone, email, null, createdAt]
      );
      user = { id: userId, name: finalName, phone: cleanPhone, email, created_at: createdAt };
    }

    // 5. Issue application JWT token
    const token = jwt.sign(
      { id: user.id, name: user.name, phone: user.phone, email: user.email },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        picture,
        created_at: user.created_at
      },
      token
    });
  } catch (err) {
    console.error('Failed to complete Google registration with phone OTP:', err);
    res.status(401).json({ error: 'Failed to complete registration: ' + err.message });
  }
});


// POST /api/auth/forgot-password/verify-user (Check if phone number exists before sending Firebase OTP)
app.post('/api/auth/forgot-password/verify-user', async (req, res) => {
  const { phone } = req.body;
  if (!phone || !phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');

  try {
    const userCheck = await query('SELECT id, name FROM users WHERE phone = $1', [cleanPhone]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: 'No account found with this phone number. Please check the number or Sign Up.' });
    }
    res.json({ success: true, exists: true });
  } catch (err) {
    console.error('Failed to verify user phone:', err);
    res.status(500).json({ error: 'Failed to verify account' });
  }
});

// POST /api/auth/reset-password (Update password after Firebase OTP phone verification)
app.post('/api/auth/reset-password', async (req, res) => {
  const { phone, firebaseToken, newPassword } = req.body;
  if (!phone || !firebaseToken || !newPassword) {
    return res.status(400).json({ error: 'Phone number, verification token, and new password are required' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long' });
  }

  const cleanPhone = phone.replace(/^\+91/, '').replace(/\D/g, '');

  try {
    const decodedToken = await getAuth().verifyIdToken(firebaseToken);
    const phoneWithCode = decodedToken.phone_number;
    if (!phoneWithCode) {
      return res.status(400).json({ error: 'Firebase phone verification invalid' });
    }
    const firebaseCleanPhone = phoneWithCode.replace(/^\+91/, '').replace(/\D/g, '');
    if (firebaseCleanPhone !== cleanPhone) {
      return res.status(400).json({ error: 'Verified phone number does not match request phone number' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password_hash = $1 WHERE phone = $2', [passwordHash, cleanPhone]);

    const userCheck = await query('SELECT id, name, phone, created_at FROM users WHERE phone = $1', [cleanPhone]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    const user = userCheck.rows[0];
    const token = jwt.sign({ id: user.id, name: user.name, phone: user.phone }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      success: true,
      message: 'Password reset successfully',
      user,
      token
    });
  } catch (err) {
    console.error('Password reset failed:', err);
    res.status(401).json({ error: 'Failed to verify phone ownership or update password: ' + err.message });
  }
});

// Revert slots that have been held longer than 10 minutes or orphaned back to available
let lastHoldRevertAt = 0;
const HOLD_REVERT_COOLDOWN_MS = 30 * 1000;

async function revertExpiredHolds(force = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastHoldRevertAt < HOLD_REVERT_COOLDOWN_MS) {
    return;
  }
  lastHoldRevertAt = nowMs;

  try {
    const now = new Date().toISOString();
    await query(
      "UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE status = 'held' AND held_until < $1",
      [now]
    );
    // Clean up orphaned unpaid/pending booking holds older than 15 minutes (allowing players full checkout window)
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    await query(
      "DELETE FROM bookings WHERE (booking_status = 'pending' OR advance_paid_amount = 0 OR advance_paid_amount IS NULL) AND booking_status NOT IN ('confirmed', 'completed', 'cancelled') AND created_at < $1",
      [fifteenMinutesAgo]
    );
  } catch (err) {
    console.error('[HOLD EXPIRE ERROR] Failed to automatically revert expired slot holds:', err);
  }
}

// Self-healing orphan slot reconciler
async function reconcileOrphanedBookedSlots() {
  try {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const orphanedSlotsRes = await query(
      `SELECT s.id, s.date, s.start_time FROM slots s
       WHERE s.status = 'booked'
         AND s.date >= $1
         AND NOT EXISTS (
           SELECT 1 FROM bookings b
           WHERE b.slot_id = s.id
             AND (
               (b.booking_status IN ('confirmed', 'completed', 'no_show') AND b.advance_paid_amount > 0)
               OR (b.booking_status = 'pending' AND b.created_at >= $2)
             )
         )`,
      [todayStr, fifteenMinutesAgo]
    );

    if (orphanedSlotsRes.rows && orphanedSlotsRes.rows.length > 0) {
      for (const orphan of orphanedSlotsRes.rows) {
        await query(
          "UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1",
          [orphan.id]
        );
        console.log(`[SELF-HEAL] Reconciled orphaned booked slot ${orphan.id} (${orphan.date} ${orphan.start_time}) back to available.`);
      }
    }
  } catch (err) {
    console.error('[SELF-HEAL ERROR] Failed to reconcile orphaned booked slots:', err);
  }
}

// Clean up expired holds every minute and reconcile orphaned slots every 30 minutes
setInterval(() => revertExpiredHolds(false), 60000);
setInterval(reconcileOrphanedBookedSlots, 30 * 60 * 1000);

// GET /api/slots?date=YYYY-MM-DD
app.get('/api/slots', async (req, res) => {
  const { date } = req.query;
  if (!date) {
    return res.status(400).json({ error: 'Date query parameter is required (YYYY-MM-DD)' });
  }

  try {
    // Check and revert any expired holds before showing slots to user
    await revertExpiredHolds();
    await ensureSlotsForDate(date);

    const slotsRes = await query(
      'SELECT id, date, start_time, end_time, status, price, held_until, held_by_user_id FROM slots WHERE date = $1 ORDER BY start_time',
      [date]
    );
    res.json(slotsRes.rows);
  } catch (err) {
    console.error('Error fetching slots:', err);
    res.status(500).json({ error: 'Database error fetching slots' });
  }
});

// GET /api/config/cashfree (and fallback /api/config/payment-key, /api/config/razorpay-key)
app.get(['/api/config/cashfree', '/api/config/payment-key', '/api/config/razorpay-key'], (req, res) => {
  res.json({
    appId: CASHFREE_APP_ID,
    keyId: CASHFREE_APP_ID,
    environment: isCashfreeTest ? 'sandbox' : 'production'
  });
});

// GET /api/bookings
app.get('/api/bookings', authenticateUser, async (req, res) => {
  const user_id = req.user.id;
  try {
    const bookingsRes = await query(
      `SELECT b.id, b.slot_id, b.created_at, b.user_id,
              COALESCE(u.name, 'Player') as customer_name, COALESCE(u.phone, '') as customer_phone,
              b.total_amount, b.advance_amount, b.advance_paid_amount, b.balance_amount, b.booking_status,
              b.cancellation_deadline, b.cancelled_at, b.refund_amount, b.refund_status,
              s.date, s.start_time, s.end_time, s.price
       FROM bookings b
       JOIN slots s ON b.slot_id = s.id
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.user_id = $1 
         AND b.advance_paid_amount > 0 
         AND b.booking_status IN ('confirmed', 'completed', 'no_show', 'cancelled')
       ORDER BY s.date DESC, s.start_time DESC
       LIMIT 50`,
      [user_id]
    );

    const bookings = bookingsRes.rows
      .filter(row => Number(row.advance_paid_amount || 0) > 0 && row.booking_status !== 'pending')
      .map(row => ({
        id: row.id,
        slot_id: row.slot_id,
        customer_name: row.customer_name,
        customer_phone: row.customer_phone,
        created_at: row.created_at,
        user_id: row.user_id,
        total_amount: row.total_amount,
        advance_amount: row.advance_amount,
        advance_paid_amount: row.advance_paid_amount,
        balance_amount: row.balance_amount,
        booking_status: row.booking_status,
        cancellation_deadline: row.cancellation_deadline,
        cancelled_at: row.cancelled_at,
        refund_amount: row.refund_amount,
        refund_status: row.refund_status,
        slot: {
          date: row.date,
          start_time: row.start_time,
          end_time: row.end_time,
          price: row.price
        }
      }));

    res.json(bookings);
  } catch (err) {
    console.error('Error fetching user bookings:', err);
    res.status(500).json({ error: 'Database error fetching bookings' });
  }
});

// GET /api/reviews (Fetch Google Place Details reviews or use mock testimonials)
app.get('/api/reviews', async (req, res) => {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  const placeId = process.env.GOOGLE_PLACE_ID;
  
  if (apiKey && placeId) {
    try {
      const response = await fetch(`https://maps.googleapis.com/maps/api/place/details/json?place_id=${placeId}&fields=reviews,rating,user_ratings_total&key=${apiKey}`);
      const data = await response.json();
      if (data.status === 'OK' && data.result) {
        return res.json({
          rating: data.result.rating || 5,
          total_ratings: data.result.user_ratings_total || 1,
          reviews: (data.result.reviews || []).map(r => ({
            author_name: r.author_name,
            profile_photo_url: r.profile_photo_url,
            rating: r.rating,
            relative_time_description: r.relative_time_description,
            text: r.text
          }))
        });
      }
    } catch (err) {
      console.error('Error fetching Google Places reviews:', err.message);
    }
  }

  // Fallback / default reviews for Golden Arm Turf Alakode
  return res.json({
    rating: 4.9,
    total_ratings: 84,
    reviews: [
      {
        author_name: "Abhinav Ramesh",
        profile_photo_url: null,
        rating: 5,
        relative_time_description: "2 days ago",
        text: "The best football turf in the Alakode/Karuvanchal region! Premium artificial grass, perfect cushioning, and high-mast lights make night matches amazing. Very easy to book slots."
      },
      {
        author_name: "Saurav K.",
        profile_photo_url: null,
        rating: 5,
        relative_time_description: "1 week ago",
        text: "Outstanding facilities and clean changing rooms. Played cricket here last weekend, the bounce is very consistent. Highly recommended!"
      },
      {
        author_name: "Jithin Mathew",
        profile_photo_url: null,
        rating: 5,
        relative_time_description: "2 weeks ago",
        text: "Great turf court with excellent stadium lights. Easy location to find near Karuvanchal, plenty of parking space. Online advance payment system works flawlessly."
      },
      {
        author_name: "Rahul Nambiar",
        profile_photo_url: null,
        rating: 4,
        relative_time_description: "3 weeks ago",
        text: "FIFA-quality grass that is soft on the knees. Playing 5-a-side matches under the floodlights here is pure bliss. Will definitely book again!"
      },
      {
        author_name: "Midhun Lal",
        profile_photo_url: null,
        rating: 5,
        relative_time_description: "1 month ago",
        text: "Very well maintained turf and reasonable rates. Friendly management and smooth booking system. Free drinking water and clean amenities are a huge plus."
      }
    ]
  });
});

// POST /api/bookings/hold (Atomically hold a slot and create a Cashfree order)
app.post('/api/bookings/hold', authenticateUser, async (req, res) => {
  const { slot_id } = req.body;
  const user_id = req.user.id;

  if (!slot_id) {
    return res.status(400).json({ error: 'slot_id is required' });
  }

  try {
    // 1. Revert any expired holds before trying to acquire ours
    await revertExpiredHolds(true);

    const heldUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes hold
    const now = new Date().toISOString();

    // 2. Try to hold the slot atomically (allows fresh available slots, expired holds, or re-holding by the same user)
    const holdResult = await query(
      "UPDATE slots SET status = 'held', held_until = $1, held_by_user_id = $2 WHERE id = $3 AND (status = 'available' OR (status = 'held' AND (held_until < $4 OR held_by_user_id = $2)))",
      [heldUntil, user_id, slot_id, now]
    );

    if (holdResult.rowCount === 0) {
      return res.status(400).json({ error: 'This slot is already booked or held by another player.' });
    }

    // 3. Fetch slot price to calculate advance payment details
    const slotRes = await query('SELECT price, date, start_time FROM slots WHERE id = $1', [slot_id]);
    if (slotRes.rows.length === 0) {
      // Revert hold if slot was not found
      await query("UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [slot_id]);
      return res.status(404).json({ error: 'Slot not found' });
    }

    const slot = slotRes.rows[0];

    // Validate that slot has not elapsed in IST
    const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const currentTimeIST = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);
    if (slot.date < todayIST || (slot.date === todayIST && slot.start_time <= currentTimeIST)) {
      await query("UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [slot_id]);
      return res.status(400).json({ error: 'This time slot has already passed and cannot be booked.' });
    }

    const totalPrice = slot.price;
    const settings = await getAdminSettings();
    const advPct = settings.advance_payment_percentage || 40;
    const advanceAmount = Math.round((totalPrice * advPct) / 100);
    const balanceAmount = totalPrice - advanceAmount;

    const userPhone = req.user?.phone?.replace(/[^0-9]/g, '').slice(-10);
    if (!userPhone || userPhone.length !== 10) {
      await query("UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [slot_id]);
      return res.status(400).json({ error: 'A valid 10-digit registered phone number is required to book a slot.' });
    }

    // 4. Create Cashfree order session
    const cfOrderId = `cf_${slot_id.replace(/[^a-zA-Z0-9]/g, '').substring(0, 8)}_${Date.now().toString().slice(-8)}`;
    const clientOrigin = req.body.origin || req.headers.origin;
    let cfOrder;
    try {
      cfOrder = await createCashfreeOrder({
        orderId: cfOrderId,
        orderAmount: advanceAmount,
        customerId: user_id,
        customerName: req.user?.name || 'Player',
        customerPhone: userPhone,
        orderNote: `Slot booking ${slot.date} ${slot.start_time} (Golden Arm Turf)`,
        slotId: slot_id,
        origin: clientOrigin
      });
    } catch (cfErr) {
      console.error('[CASHFREE ERROR] Failed to create order session:', cfErr);
      // Revert hold
      await query("UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [slot_id]);
      return res.status(500).json({ error: cfErr.message || 'Failed to initialize Cashfree payment gateway' });
    }

    // 5. Clean up any previous pending booking for this user & slot, then insert new pending booking
    await query("DELETE FROM bookings WHERE slot_id = $1 AND user_id = $2 AND booking_status = 'pending'", [slot_id, user_id]);

    const bookingId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const deviceType = req.body.device_type === 'desktop' ? 'desktop' : 'mobile';

    await query(
      `INSERT INTO bookings (
        id, slot_id, user_id, created_at, 
        total_amount, advance_amount, advance_paid_amount, balance_amount, 
        razorpay_order_id, payment_verified, booking_status, device_type
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        bookingId,
        slot_id,
        user_id,
        createdAt,
        totalPrice,
        advanceAmount,
        0, // Not paid yet
        totalPrice, // Remaining balance starts as total_amount
        cfOrder.order_id,
        false, // payment_verified
        'pending', // booking_status
        deviceType
      ]
    );

    // Persist customer metadata with pending booking immediately
    await query(
      'UPDATE bookings SET customer_name = $1, customer_phone = $2 WHERE id = $3',
      [req.user?.name || 'Player', userPhone, bookingId]
    ).catch(() => {});

    res.status(200).json({
      success: true,
      order_id: cfOrder.order_id,
      payment_session_id: cfOrder.payment_session_id,
      cf_environment: isCashfreeTest ? 'sandbox' : 'production',
      booking_id: bookingId,
      total_amount: totalPrice,
      advance_amount: advanceAmount,
      balance_amount: balanceAmount,
      advance_pct: advPct,
      held_until: heldUntil
    });

  } catch (err) {
    console.error('Error holding slot:', err);
    res.status(500).json({ error: err.message || 'Failed to initiate hold and payment flow' });
  }
});

// POST /api/bookings/verify (Verify Cashfree order status and confirm the booking)
app.post('/api/bookings/verify', authenticateUserOptional, async (req, res) => {
  const order_id = req.body.order_id || req.body.razorpay_order_id || req.body.cf_order_id;
  const user_id = req.user?.id;

  if (!order_id) {
    return res.status(400).json({ error: 'order_id is required for payment verification' });
  }

  try {
    // 1. Verify with Cashfree PG API directly
    const cfVerification = await verifyCashfreeOrder(order_id);
    if (cfVerification.orderStatus !== 'PAID') {
      return res.status(400).json({ 
        error: `Payment is not completed. Current order status: ${cfVerification.orderStatus}` 
      });
    }

    // 2. Fetch the corresponding pending booking
    const bookingCheck = await query(
      `SELECT b.id, b.slot_id, b.user_id, b.total_amount, b.advance_amount,
              s.date, s.start_time
       FROM bookings b 
       JOIN slots s ON b.slot_id = s.id
       WHERE b.razorpay_order_id = $1`,
      [order_id]
    );

    let booking;
    let slotId;

    if (bookingCheck.rows.length === 0) {
      // Self-healing recovery: Retrieve slot_id and user_id from Cashfree order tags
      slotId = cfVerification.orderTags?.slot_id;
      const targetUserId = user_id || cfVerification.orderTags?.user_id || cfVerification.customerId;
      const customerName = cfVerification.orderTags?.customer_name || cfVerification.customerName || req.user?.name || 'Player';
      const customerPhone = cfVerification.orderTags?.customer_phone || cfVerification.customerPhone || req.user?.phone || '';

      if (!slotId || !targetUserId) {
        return res.status(404).json({ error: 'Associated booking or slot details could not be found.' });
      }

      const slotRes = await query('SELECT id, date, start_time, end_time, price FROM slots WHERE id = $1', [slotId]);
      if (slotRes.rows.length === 0) {
        return res.status(404).json({ error: 'Slot not found for this order.' });
      }

      const slot = slotRes.rows[0];
      const totalPrice = slot.price;
      const advancePaid = Number(cfVerification.orderAmount);
      const balance = totalPrice - advancePaid;
      const bookingId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const paymentId = cfVerification.paymentId || req.body.payment_id || `cf_${order_id}`;

      // Check if slot was already taken by another player
      const slotOwnerCheck = await query(
        "SELECT id, booking_status FROM bookings WHERE slot_id = $1 AND booking_status IN ('confirmed', 'completed', 'no_show')",
        [slotId]
      );
      if (slotOwnerCheck.rows.length > 0) {
        console.warn(`[LATE PAYMENT CONFLICT] Slot ${slotId} is already confirmed for booking ${slotOwnerCheck.rows[0].id}. Initiating refund.`);
        await query(
          `INSERT INTO bookings (
            id, slot_id, user_id, created_at, 
            total_amount, advance_amount, advance_paid_amount, balance_amount, 
            razorpay_order_id, payment_verified, booking_status, razorpay_payment_id, refund_status, refund_amount
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          ON CONFLICT DO NOTHING`,
          [bookingId, slotId, targetUserId, createdAt, totalPrice, advancePaid, advancePaid, balance, order_id, true, 'slot_conflict', paymentId, 'pending_refund', advancePaid]
        );
        return res.status(409).json({
          error: 'Your payment was successful, but the slot hold expired and the slot was reserved by another player. A full refund has been initiated.',
          slot_conflict: true,
          refund_status: 'pending_refund',
          refund_amount: advancePaid
        });
      }

      await withTransaction(async (txQuery) => {
        await txQuery(
          `INSERT INTO bookings (
            id, slot_id, user_id, created_at, 
            total_amount, advance_amount, advance_paid_amount, balance_amount, 
            razorpay_order_id, payment_verified, booking_status, razorpay_payment_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT DO NOTHING`,
          [bookingId, slotId, targetUserId, createdAt, totalPrice, advancePaid, advancePaid, balance, order_id, true, 'confirmed', paymentId]
        );
        await txQuery(
          "UPDATE bookings SET customer_name = $1, customer_phone = $2 WHERE id = $3",
          [customerName, customerPhone, bookingId]
        ).catch(() => {});
        await txQuery(
          "UPDATE slots SET status = 'booked', held_until = NULL, held_by_user_id = NULL WHERE id = $1",
          [slotId]
        );
      });

      booking = { id: bookingId, slot_id: slotId, user_id: targetUserId, customer_name: customerName, customer_phone: customerPhone };
    } else {
      booking = bookingCheck.rows[0];
      slotId = booking.slot_id;

      // If user is authenticated, ensure matching ownership
      if (user_id && booking.user_id !== user_id) {
        return res.status(403).json({ error: 'Forbidden: You cannot confirm a booking for another user.' });
      }

      const advancePaid = booking.advance_amount;
      const balance = booking.total_amount - advancePaid;
      const paymentId = cfVerification.paymentId || req.body.payment_id || req.body.cf_payment_id || `cf_${order_id}`;
      const customerName = cfVerification.customerName || cfVerification.orderTags?.customer_name || booking.customer_name || req.user?.name || 'Player';
      const customerPhone = cfVerification.customerPhone || cfVerification.orderTags?.customer_phone || booking.customer_phone || req.user?.phone || '';

      // Check if slot was booked by another customer while hold was expired
      const slotOwnerCheck = await query(
        "SELECT id, booking_status FROM bookings WHERE slot_id = $1 AND booking_status IN ('confirmed', 'completed', 'no_show') AND razorpay_order_id != $2",
        [slotId, order_id]
      );
      if (slotOwnerCheck.rows.length > 0) {
        console.warn(`[LATE PAYMENT CONFLICT] Order ${order_id} was paid, but slot ${slotId} is already booked by booking ${slotOwnerCheck.rows[0].id}.`);
        await query(
          "UPDATE bookings SET payment_verified = $1, advance_paid_amount = $2, booking_status = 'slot_conflict', refund_status = 'pending_refund', refund_amount = $3, razorpay_payment_id = $4 WHERE razorpay_order_id = $5",
          [true, advancePaid, advancePaid, paymentId, order_id]
        );
        return res.status(409).json({
          error: 'Your payment was received, but the slot hold expired and the slot was booked by another player. A full refund has been initiated.',
          slot_conflict: true,
          refund_status: 'pending_refund',
          refund_amount: advancePaid
        });
      }

      // 3. Update database status with dedicated client transaction
      await withTransaction(async (txQuery) => {
        // Confirm booking idempotently
        await txQuery(
          `UPDATE bookings 
           SET payment_verified = $1, advance_paid_amount = $2, balance_amount = $3, booking_status = $4, razorpay_payment_id = $5, customer_name = $6, customer_phone = $7 
           WHERE razorpay_order_id = $8`,
          [true, advancePaid, balance, 'confirmed', paymentId, customerName, customerPhone, order_id]
        );

        // Confirm slot status is permanently booked
        await txQuery(
          "UPDATE slots SET status = 'booked', held_until = NULL, held_by_user_id = NULL WHERE id = $1",
          [booking.slot_id]
        );
      });
    }

    // 4. Fetch fully detailed confirmed booking record
    const updatedBookingRes = await query(
      `SELECT b.id, b.slot_id, b.created_at, b.user_id,
              COALESCE(b.customer_name, u.name, 'Player') as customer_name, 
              COALESCE(b.customer_phone, u.phone, '') as customer_phone,
              b.total_amount, b.advance_amount, b.advance_paid_amount, b.balance_amount, b.booking_status,
              b.cancellation_deadline, b.cancelled_at, b.refund_amount, b.refund_status,
              s.date, s.start_time, s.end_time, s.price
       FROM bookings b
       JOIN slots s ON b.slot_id = s.id
       LEFT JOIN users u ON b.user_id = u.id
       WHERE b.id = $1`,
      [booking.id]
    );

    const updatedBooking = updatedBookingRes.rows[0] || {};
    const formattedBooking = {
      id: updatedBooking.id || booking.id,
      slot_id: updatedBooking.slot_id || slotId,
      customer_name: updatedBooking.customer_name || booking.customer_name || 'Player',
      customer_phone: updatedBooking.customer_phone || booking.customer_phone || cfVerification.customerPhone || '',
      created_at: updatedBooking.created_at || new Date().toISOString(),
      user_id: updatedBooking.user_id || booking.user_id,
      total_amount: updatedBooking.total_amount,
      advance_amount: updatedBooking.advance_amount,
      advance_paid_amount: updatedBooking.advance_paid_amount,
      balance_amount: updatedBooking.balance_amount,
      booking_status: updatedBooking.booking_status || 'confirmed',
      cancellation_deadline: updatedBooking.cancellation_deadline,
      date: updatedBooking.date,
      start_time: updatedBooking.start_time,
      end_time: updatedBooking.end_time,
      slot_price: updatedBooking.price,
      slot: {
        date: updatedBooking.date,
        start_time: updatedBooking.start_time,
        end_time: updatedBooking.end_time,
        price: updatedBooking.price
      }
    };

    res.status(200).json({
      success: true,
      message: 'Cashfree payment verified successfully! Your booking is confirmed.',
      booking: formattedBooking
    });
  } catch (err) {
    try { await query('ROLLBACK'); } catch (rb) {}
    console.error('Error verifying Cashfree booking:', err);
    res.status(500).json({ error: err.message || 'Payment verification failed' });
  }
});

// Webhook HMAC signature verification helper
function verifyCashfreeSignature(req) {
  const signature = req.headers['x-webhook-signature'];
  const timestamp = req.headers['x-webhook-timestamp'];
  if (!signature) return false;
  const secret = process.env.CASHFREE_SECRET_KEY || CASHFREE_SECRET_KEY;
  if (!secret) return false;

  const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
  try {
    if (timestamp) {
      const expected = crypto.createHmac('sha256', secret).update(timestamp + raw).digest('base64');
      if (expected === signature) return true;
    }
    const fallbackExpected = crypto.createHmac('sha256', secret).update(raw).digest('base64');
    return fallbackExpected === signature;
  } catch (err) {
    console.error('[WEBHOOK SIGNATURE VERIFY ERROR]:', err);
    return false;
  }
}

// POST /api/webhooks/cashfree (Cashfree Webhook listener for asynchronous events)
app.post('/api/webhooks/cashfree', async (req, res) => {
  try {
    // 1. Verify webhook signature in production or when secret key is set
    const hasSignature = !!req.headers['x-webhook-signature'];
    if (CASHFREE_SECRET_KEY && hasSignature) {
      const isValid = verifyCashfreeSignature(req);
      if (!isValid) {
        console.warn('[CASHFREE WEBHOOK] Unauthorized webhook call: Invalid HMAC signature');
        return res.status(401).json({ error: 'Invalid webhook signature' });
      }
    }

    const payload = req.body;
    const orderData = payload?.data?.order || payload?.order;
    const paymentData = payload?.data?.payment || payload?.payment;
    const orderId = orderData?.order_id || payload?.order_id || payload?.data?.order_id;
    const isSuccess = paymentData?.payment_status === 'SUCCESS' || payload?.type === 'PAYMENT_SUCCESS_WEBHOOK' || payload?.event === 'ORDER_PAID';

    if (orderId && isSuccess) {
      const paymentId = String(paymentData?.cf_payment_id || paymentData?.payment_id || `cf_${orderId}`);

      const bookingRes = await query(
        'SELECT b.id, b.slot_id, b.user_id, b.total_amount, b.advance_amount, b.booking_status, b.customer_name, b.customer_phone FROM bookings b WHERE b.razorpay_order_id = $1',
        [orderId]
      );
      if (bookingRes.rows.length > 0) {
        const booking = bookingRes.rows[0];
        if (booking.booking_status !== 'confirmed') {
          const advancePaid = booking.advance_amount;
          const balance = booking.total_amount - advancePaid;
          const custName = orderData?.customer_details?.customer_name || payload?.customer_details?.customer_name || booking.customer_name || 'Player';
          const custPhone = orderData?.customer_details?.customer_phone || payload?.customer_details?.customer_phone || booking.customer_phone || '';

          // Check if slot was booked by someone else while hold was expired
          const conflictCheck = await query(
            "SELECT id FROM bookings WHERE slot_id = $1 AND booking_status IN ('confirmed', 'completed', 'no_show') AND razorpay_order_id != $2",
            [booking.slot_id, orderId]
          );
          if (conflictCheck.rows.length > 0) {
            console.warn(`[WEBHOOK CONFLICT] Order ${orderId} paid, but slot ${booking.slot_id} already confirmed for ${conflictCheck.rows[0].id}.`);
            await query(
              "UPDATE bookings SET payment_verified = $1, advance_paid_amount = $2, booking_status = 'slot_conflict', refund_status = 'pending_refund', refund_amount = $3, razorpay_payment_id = $4 WHERE razorpay_order_id = $5",
              [true, advancePaid, advancePaid, paymentId, orderId]
            );
            return res.status(200).json({ status: 'OK', conflict: true });
          }

          await withTransaction(async (txQuery) => {
            await txQuery(
              `UPDATE bookings 
               SET payment_verified = $1, advance_paid_amount = $2, balance_amount = $3, booking_status = $4, razorpay_payment_id = $5, customer_name = $6, customer_phone = $7 
               WHERE razorpay_order_id = $8 AND booking_status = 'pending'`,
              [true, advancePaid, balance, 'confirmed', paymentId, custName, custPhone, orderId]
            );
            await txQuery("UPDATE slots SET status = 'booked', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [booking.slot_id]);
          });
          console.log(`[CASHFREE WEBHOOK SUCCESS] Confirmed booking ${booking.id} for order ${orderId}`);
        }
      } else {
        // Self-heal: Fetch order from Cashfree to recover slot_id & user_id
        try {
          const cfVerification = await verifyCashfreeOrder(orderId);
          if (cfVerification.orderStatus === 'PAID') {
            const slotId = cfVerification.orderTags?.slot_id;
            const userId = cfVerification.orderTags?.user_id || cfVerification.customerId;
            const custName = cfVerification.orderTags?.customer_name || cfVerification.customerName || 'Player';
            const custPhone = cfVerification.orderTags?.customer_phone || cfVerification.customerPhone || '';
            if (slotId && userId) {
              const slotRes = await query('SELECT price, date, start_time, end_time FROM slots WHERE id = $1', [slotId]);
              const totalPrice = slotRes.rows[0]?.price || (cfVerification.orderAmount * 2.5);
              const advancePaid = Number(cfVerification.orderAmount);
              const balance = totalPrice - advancePaid;
              const bookingId = crypto.randomUUID();

              // Check if slot was booked by someone else while hold was expired
              const conflictCheck = await query(
                "SELECT id FROM bookings WHERE slot_id = $1 AND booking_status IN ('confirmed', 'completed', 'no_show')",
                [slotId]
              );
              if (conflictCheck.rows.length > 0) {
                console.warn(`[WEBHOOK RECOVERY CONFLICT] Slot ${slotId} already confirmed for ${conflictCheck.rows[0].id}.`);
                await query(
                  `INSERT INTO bookings (
                    id, slot_id, user_id, created_at,
                    total_amount, advance_amount, advance_paid_amount, balance_amount,
                    razorpay_order_id, payment_verified, booking_status, razorpay_payment_id, refund_status, refund_amount
                  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                  ON CONFLICT DO NOTHING`,
                  [bookingId, slotId, userId, new Date().toISOString(), totalPrice, advancePaid, advancePaid, balance, orderId, true, 'slot_conflict', paymentId, 'pending_refund', advancePaid]
                );
                return res.status(200).json({ status: 'OK', conflict: true });
              }

              await withTransaction(async (txQuery) => {
                await txQuery(
                  `INSERT INTO bookings (
                    id, slot_id, user_id, created_at,
                    total_amount, advance_amount, advance_paid_amount, balance_amount,
                    razorpay_order_id, payment_verified, booking_status, razorpay_payment_id
                  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                  ON CONFLICT DO NOTHING`,
                  [bookingId, slotId, userId, new Date().toISOString(), totalPrice, advancePaid, advancePaid, balance, orderId, true, 'confirmed', paymentId]
                );
                await txQuery(
                  'UPDATE bookings SET customer_name = $1, customer_phone = $2 WHERE id = $3',
                  [custName, custPhone, bookingId]
                ).catch(() => {});
                await txQuery("UPDATE slots SET status = 'booked', held_until = NULL, held_by_user_id = NULL WHERE id = $1", [slotId]);
              });
              console.log(`[CASHFREE WEBHOOK RECOVERED] Created and confirmed booking ${bookingId} for order ${orderId}`);
            }
          }
        } catch (recoverErr) {
          console.error('[CASHFREE WEBHOOK RECOVERY ERROR]:', recoverErr);
        }
      }
    }
    res.status(200).json({ status: 'OK' });
  } catch (err) {
    console.error('Error processing Cashfree webhook:', err);
    res.status(200).json({ status: 'ERROR', message: err.message });
  }
});



// JWT Admin Authentication Middleware
const authenticateAdmin = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing admin token' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Admin access required' });
    }
    req.admin = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized: Invalid admin token' });
  }
};

// POST /api/admin/login
app.post('/api/admin/login', (req, res) => {
  const { email, password } = req.body;
  const adminEmail = process.env.ADMIN_EMAIL || 'ratheeshpacheni@gmail.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'sportscity123';

  const isEmailMatch = email && (email.toLowerCase().trim() === adminEmail.toLowerCase().trim());
  const isPasswordMatch = password === adminPassword;

  if (isEmailMatch && isPasswordMatch) {
    const token = jwt.sign({ email: adminEmail, role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token });
  } else {
    return res.status(401).json({ error: 'Invalid admin credentials' });
  }
});

// GET /api/admin/settings
app.get('/api/admin/settings', authenticateAdmin, async (req, res) => {
  try {
    const settings = await getAdminSettings();
    res.json(settings);
  } catch (err) {
    console.error('Failed to get settings:', err);
    res.status(500).json({ error: 'Failed to retrieve admin settings' });
  }
});

// PUT /api/admin/settings
app.put('/api/admin/settings', authenticateAdmin, async (req, res) => {
  const {
    turf_name,
    operating_hours_start,
    operating_hours_end,
    slot_duration_minutes,
    price_per_slot_day,
    price_per_slot_night,
    advance_payment_percentage,
    cancellation_window_hours,
    sport_types_offered
  } = req.body;

  const priceDayNum = parseFloat(price_per_slot_day);
  const priceNightNum = parseFloat(price_per_slot_night);

  let normalizedEnd = operating_hours_end;
  if (operating_hours_start === '00:00' && (operating_hours_end === '00:00' || operating_hours_end === '23:59')) {
    normalizedEnd = '24:00';
  }

  try {
    await query(
      `UPDATE admin_settings 
       SET turf_name = $1, operating_hours_start = $2, operating_hours_end = $3, 
           slot_duration_minutes = $4, price_per_slot_day = $5, price_per_slot_night = $6, 
           advance_payment_percentage = $7, cancellation_window_hours = $8, sport_types_offered = $9,
           price_per_slot = $5 
       WHERE id = 1`,
      [
        turf_name,
        operating_hours_start,
        normalizedEnd,
        parseInt(slot_duration_minutes, 10),
        priceDayNum,
        priceNightNum,
        parseInt(advance_payment_percentage, 10),
        parseInt(cancellation_window_hours || 4, 10),
        sport_types_offered
      ]
    );

    // Update prices for existing available slots
    await query("UPDATE slots SET price = $1 WHERE status = 'available' AND start_time >= '06:00' AND start_time < '18:00'", [priceDayNum]);
    await query("UPDATE slots SET price = $1 WHERE status = 'available' AND (start_time >= '18:00' OR start_time < '06:00')", [priceNightNum]);

    // Delete unbooked available slots for today and future dates to apply new settings & hours
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    await query("DELETE FROM slots WHERE status = 'available' AND date >= $1", [todayStr]);
    await seedSlots();

    res.json({ success: true, message: 'Admin settings updated successfully' });
  } catch (err) {
    console.error('Failed to update settings:', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// GET /api/admin/bookings
app.get('/api/admin/bookings', authenticateAdmin, async (req, res) => {
  const { date, balance_payment_status, booking_status } = req.query;

  try {
    let sql = '';
    let params = [];

    if (date) {
      await ensureSlotsForDate(date);
      // Today's Bookings - ONLY passes where advance has actually been paid
      sql = `
        SELECT b.id, b.slot_id, b.created_at, b.user_id,
               COALESCE(u.name, 'Player') as customer_name, COALESCE(u.phone, '') as customer_phone,
               b.total_amount, b.advance_amount, b.advance_paid_amount, b.balance_amount, b.booking_status,
               b.cancellation_deadline, b.balance_payment_status,
               s.date, s.start_time, s.end_time, s.price
        FROM bookings b
        JOIN slots s ON b.slot_id = s.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE s.date = $1 
          AND b.advance_paid_amount > 0 
          AND b.booking_status IN ('confirmed', 'completed', 'no_show')
        ORDER BY s.start_time ASC
      `;
      params = [date];
    } else if (balance_payment_status && booking_status) {
      // Pending Balances
      sql = `
        SELECT b.id, b.slot_id, b.created_at, b.user_id,
               COALESCE(u.name, 'Player') as customer_name, COALESCE(u.phone, '') as customer_phone,
               b.total_amount, b.advance_amount, b.advance_paid_amount, b.balance_amount, b.booking_status,
               b.cancellation_deadline, b.balance_payment_status,
               s.date, s.start_time, s.end_time, s.price
        FROM bookings b
        JOIN slots s ON b.slot_id = s.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE b.balance_payment_status = $1 
          AND b.booking_status = $2 
          AND b.advance_paid_amount > 0
        ORDER BY s.date ASC, s.start_time ASC
      `;
      params = [balance_payment_status, booking_status];
    } else if (booking_status === 'cancelled') {
      // Cancellations Log
      sql = `
        SELECT b.id, b.slot_id, b.created_at, b.user_id,
               COALESCE(u.name, 'Player') as customer_name, COALESCE(u.phone, '') as customer_phone,
               b.total_amount, b.advance_amount, b.advance_paid_amount, b.balance_amount, b.booking_status,
               b.cancellation_deadline, b.cancelled_at, b.refund_amount, b.refund_status,
               s.date, s.start_time, s.end_time, s.price
        FROM bookings b
        JOIN slots s ON b.slot_id = s.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE b.booking_status = $1 AND b.advance_paid_amount > 0
        ORDER BY b.cancelled_at DESC
      `;
      params = [booking_status];
    } else {
      return res.status(400).json({ error: 'Missing filter parameters' });
    }

    const bookingsRes = await query(sql, params);
    const validRows = (bookingsRes.rows || []).filter(
      b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
    );
    res.json(validRows);
  } catch (err) {
    console.error('Failed to get admin bookings:', err);
    res.status(500).json({ error: 'Failed to retrieve bookings list' });
  }
});

// POST /api/admin/bookings/:id/pay-balance
app.post('/api/admin/bookings/:id/pay-balance', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await query(
      "UPDATE bookings SET balance_payment_status = $1 WHERE id = $2",
      ['paid_at_venue', id]
    );
    res.json({ success: true, message: 'Balance marked as paid at venue' });
  } catch (err) {
    console.error('Failed to update balance payment:', err);
    res.status(500).json({ error: 'Failed to update balance payment' });
  }
});

// POST /api/admin/bookings/:id/complete
app.post('/api/admin/bookings/:id/complete', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await query(
      "UPDATE bookings SET booking_status = $1 WHERE id = $2",
      ['completed', id]
    );
    res.json({ success: true, message: 'Booking marked as completed' });
  } catch (err) {
    console.error('Failed to update booking status:', err);
    res.status(500).json({ error: 'Failed to update booking status' });
  }
});

// POST /api/admin/bookings/:id/no-show
app.post('/api/admin/bookings/:id/no-show', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await query(
      "UPDATE bookings SET booking_status = $1 WHERE id = $2",
      ['no_show', id]
    );
    res.json({ success: true, message: 'Booking marked as no-show' });
  } catch (err) {
    console.error('Failed to update booking status:', err);
    res.status(500).json({ error: 'Failed to update booking status' });
  }
});

// POST /api/admin/bookings/:id/cancel-release
app.post('/api/admin/bookings/:id/cancel-release', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const bookingRes = await query('SELECT id, slot_id, booking_status FROM bookings WHERE id = $1', [id]);
    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }
    const booking = bookingRes.rows[0];
    await withTransaction(async (txQuery) => {
      await txQuery("UPDATE bookings SET booking_status = $1 WHERE id = $2", ['cancelled', id]);
      if (booking.slot_id) {
        await txQuery(
          "UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1",
          [booking.slot_id]
        );
      }
    });
    res.json({ success: true, message: 'Booking cancelled and slot made available' });
  } catch (err) {
    console.error('Failed to cancel booking and release slot:', err);
    res.status(500).json({ error: 'Failed to cancel booking and release slot' });
  }
});

// POST /api/admin/slots/block
app.post('/api/admin/slots/block', authenticateAdmin, async (req, res) => {
  const { slot_ids } = req.body;
  if (!slot_ids || !Array.isArray(slot_ids)) {
    return res.status(400).json({ error: 'Invalid slot_ids' });
  }

  try {
    await revertExpiredHolds(true);
    let blockedCount = 0;
    await withTransaction(async (txQuery) => {
      for (const slotId of slot_ids) {
        // Precondition: Only block if slot is currently available (never block booked slots)
        const r = await txQuery("UPDATE slots SET status = 'blocked' WHERE id = $1 AND status = 'available'", [slotId]);
        if (r && r.rowCount > 0) blockedCount++;
      }
    });
    res.json({ success: true, message: `${blockedCount} slots blocked successfully` });
  } catch (err) {
    console.error('Failed to block slots:', err);
    res.status(500).json({ error: 'Failed to block slots' });
  }
});

// POST /api/admin/slots/unblock
app.post('/api/admin/slots/unblock', authenticateAdmin, async (req, res) => {
  const { slot_ids } = req.body;
  if (!slot_ids || !Array.isArray(slot_ids)) {
    return res.status(400).json({ error: 'Invalid slot_ids' });
  }

  try {
    await revertExpiredHolds(true);
    let unblockedCount = 0;
    await withTransaction(async (txQuery) => {
      for (const slotId of slot_ids) {
        // Precondition: Only unblock if slot is currently blocked (never unblock booked slots)
        const r = await txQuery("UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1 AND status = 'blocked'", [slotId]);
        if (r && r.rowCount > 0) unblockedCount++;
      }
    });
    res.json({ success: true, message: `${unblockedCount} slots unblocked successfully` });
  } catch (err) {
    console.error('Failed to unblock slots:', err);
    res.status(500).json({ error: 'Failed to unblock slots' });
  }
});

// PUT /api/admin/slots/:id/price (Set custom offer price for a specific slot)
app.put('/api/admin/slots/:id/price', authenticateAdmin, async (req, res) => {
  const { id } = req.params;
  const { price } = req.body;
  const numericPrice = Number(price);

  if (!id || !Number.isFinite(numericPrice) || numericPrice <= 0) {
    return res.status(400).json({ error: 'Please provide a valid positive price' });
  }

  try {
    const slotRes = await query('SELECT id, status FROM slots WHERE id = $1', [id]);
    if (slotRes.rows.length === 0) {
      return res.status(404).json({ error: 'Slot not found' });
    }
    if (slotRes.rows[0].status === 'booked') {
      return res.status(400).json({ error: 'Cannot change price of an already booked slot' });
    }

    await query('UPDATE slots SET price = $1 WHERE id = $2', [Math.round(numericPrice), id]);
    res.json({ success: true, id, price: Math.round(numericPrice) });
  } catch (err) {
    console.error('Failed to update slot price:', err);
    res.status(500).json({ error: 'Failed to update slot price' });
  }
});

// GET /api/admin/stats
app.get('/api/admin/stats', authenticateAdmin, async (req, res) => {
  try {
    // Calculate 90 days ago to bound the query
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    const ninetyDaysAgoStr = ninetyDaysAgo.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    // Fetch all bookings that are confirmed or completed (non-pending)
    const bookingsRes = await query(`
      SELECT b.total_amount, b.advance_paid_amount, b.balance_amount, b.booking_status, b.balance_payment_status, b.device_type, s.date
      FROM bookings b
      JOIN slots s ON b.slot_id = s.id
      WHERE b.booking_status != 'pending'
        AND s.date >= $1
    `, [ninetyDaysAgoStr]);
    const bookings = bookingsRes.rows;

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const [ty, tm, td] = todayStr.split('-').map(Number);
    const today = new Date(ty, tm - 1, td, 12, 0, 0, 0);
    
    // Calculate week start (Monday) and end (Sunday) in local time
    const currentDay = today.getDay();
    const distanceToMonday = currentDay === 0 ? -6 : 1 - currentDay;
    const monday = new Date(today);
    monday.setDate(today.getDate() + distanceToMonday);
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    // Calculate month boundaries for current and previous month
    const startOfCurrentMonth = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0, 0);
    const endOfCurrentMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);

    const startOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1, 0, 0, 0, 0);
    const endOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0, 23, 59, 59, 999);

    let bookingsThisWeek = 0;
    let revenueThisWeek = 0;
    let bookingsThisMonth = 0;
    let revenueThisMonth = 0;
    let revenueLastMonth = 0;

    // Daily breakdown for the last 90 days
    const dailyEarningsMap = {};
    for (let i = 89; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayStr = String(d.getDate()).padStart(2, '0');
      const dateKey = `${y}-${m}-${dayStr}`;
      dailyEarningsMap[dateKey] = 0;
    }

    bookings.forEach(b => {
      if (!b.date) return;
      const [year, month, day] = b.date.split('-').map(Number);
      const slotDate = new Date(year, month - 1, day, 12, 0, 0, 0); // midday comparison

      const isConfirmedOrCompleted = b.booking_status === 'confirmed' || b.booking_status === 'completed';
      if (!isConfirmedOrCompleted) return;

      const balancePaid = b.balance_payment_status === 'paid_at_venue' ? (b.balance_amount || 0) : 0;
      const totalSlotRevenue = (b.advance_paid_amount || 0) + balancePaid;

      if (slotDate >= monday && slotDate <= sunday) {
        bookingsThisWeek++;
        revenueThisWeek += totalSlotRevenue;
      }

      if (slotDate >= startOfCurrentMonth && slotDate <= endOfCurrentMonth) {
        bookingsThisMonth++;
        revenueThisMonth += totalSlotRevenue;
      }

      if (slotDate >= startOfLastMonth && slotDate <= endOfLastMonth) {
        revenueLastMonth += totalSlotRevenue;
      }

      if (dailyEarningsMap[b.date] !== undefined) {
        dailyEarningsMap[b.date] += totalSlotRevenue;
      }
    });

    const chartData = Object.keys(dailyEarningsMap).map(dateStr => {
      return {
        date: dateStr,
        revenue: dailyEarningsMap[dateStr]
      };
    });

    // Month over month percentage growth comparison
    let monthOverMonthChangePct = 0;
    if (revenueLastMonth > 0) {
      monthOverMonthChangePct = Math.round(((revenueThisMonth - revenueLastMonth) / revenueLastMonth) * 100);
    } else if (revenueThisMonth > 0) {
      monthOverMonthChangePct = 100;
    }

    res.json({
      bookingsThisWeek,
      revenueThisWeek,
      bookingsThisMonth,
      revenueThisMonth,
      revenueLastMonth,
      monthOverMonthChangePct,
      chartData
    });
  } catch (err) {
    console.error('Failed to get stats:', err);
    res.status(500).json({ error: 'Failed to retrieve stats' });
  }
});

// GET /api/settings/public
app.get('/api/settings/public', async (req, res) => {
  try {
    const settings = await getAdminSettings();
    res.json({
      turf_name: settings.turf_name,
      operating_hours_start: settings.operating_hours_start || '00:00',
      operating_hours_end: settings.operating_hours_end || '24:00',
      slot_duration_minutes: settings.slot_duration_minutes || 60,
      price_per_slot_day: settings.price_per_slot_day ?? settings.price_per_slot ?? 1200,
      price_per_slot_night: settings.price_per_slot_night ?? settings.price_per_slot ?? 1500,
      sport_types_offered: settings.sport_types_offered ? settings.sport_types_offered.split(',').map(s => s.trim()) : []
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve public settings' });
  }
});

// POST /api/seed
app.post('/api/seed', async (req, res) => {
  try {
    const seededCount = await seedSlots();
    res.json({ success: true, message: `Seeded ${seededCount} slots.` });
  } catch (err) {
    console.error('Error seeding slots:', err);
    res.status(500).json({ error: 'Seeding failed' });
  }
});

// Root check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', db: getDbEngine(), diagnostics: getDbDiagnostics() });
});

app.listen(PORT, async () => {
  console.log(`Backend server running on port ${PORT}`);
  try {
    await revertExpiredHolds();
    // One-time startup purge for past unverified pending booking drafts
    await query(
      "DELETE FROM bookings WHERE (booking_status = 'pending' OR advance_paid_amount = 0 OR advance_paid_amount IS NULL) AND booking_status NOT IN ('confirmed', 'completed', 'cancelled')"
    );
    await seedSlots();
  } catch (err) {
    console.error('Error during initial startup slot seeding:', err);
  }
});

export default app;
