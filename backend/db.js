import pg from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let isFirestore = false;
let isPostgres = false;
let pgPool = null;
let sqliteDb = null;
let firestoreDb = null;
let dbInitError = null;
const isSaJsonDefined = !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

// Determine if we should use Firestore (Service Account JSON)
const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (serviceAccountJson) {
  try {
    const serviceAccount = JSON.parse(serviceAccountJson);
    if (getApps().length === 0) {
      initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.project_id
      });
    }
    firestoreDb = getFirestore();
    isFirestore = true;
    console.log('Database client: Configured for Firebase Cloud Firestore.');
    await initializeFirestoreSettings();
  } catch (err) {
    dbInitError = err.message;
    console.error('Failed to initialize Firebase Admin SDK for Firestore:', err.message);
  }
}

// Helper to seed default settings in Firestore
async function initializeFirestoreSettings() {
  try {
    const docRef = firestoreDb.collection('admin_settings').doc('settings');
    const doc = await docRef.get();
    if (!doc.exists) {
      console.log('Initializing default admin settings in Firestore...');
      await docRef.set({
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
      });
    } else {
      const data = doc.data();
      if (data && data.operating_hours_start === '06:00' && data.operating_hours_end === '23:00') {
        console.log('Migrating Firestore settings to 24 hours (00:00 - 24:00)...');
        await docRef.update({
          operating_hours_start: '00:00',
          operating_hours_end: '24:00'
        });
      }
    }
  } catch (err) {
    console.error('Failed to initialize Firestore admin settings:', err.message);
  }
}

// Determine if we should use PostgreSQL (check common Vercel/environment keys) if not using Firestore
const databaseUrl = !isFirestore && (process.env.DATABASE_URL || 
                    process.env.POSTGRES_URL || 
                    process.env.STORAGE_URL || 
                    process.env.POSTGRES_PRISMA_URL);

if (databaseUrl) {
  try {
    pgPool = new pg.Pool({
      connectionString: databaseUrl,
      // Add SSL config if required (common on neon/render/heroku)
      ssl: databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false }
    });
    isPostgres = true;
    console.log('Database client: Configured for PostgreSQL.');
    await checkAndMigratePostgres();
  } catch (err) {
    console.error('Failed to initialize PostgreSQL pool, falling back to SQLite:', err.message);
  }
} else if (!isFirestore) {
  console.log('DATABASE_URL not set. Database client: Configured for SQLite fallback.');
}

// Initialise SQLite if not using PostgreSQL or Firestore
if (!isPostgres && !isFirestore) {
  try {
    const sqlite3Module = await import('sqlite3');
    const sqlite3 = sqlite3Module.default;
    
    // Use /tmp directory on Vercel since the project directory is read-only
    const dbPath = process.env.VERCEL 
      ? '/tmp/turf.db' 
      : path.join(__dirname, 'turf.db');
      
    sqliteDb = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        console.error('Could not open SQLite database:', err.message);
      } else {
        console.log(`SQLite database opened at: ${dbPath}`);
        // Perform database migration check first
        sqliteDb.all("PRAGMA table_info(bookings)", [], (err, columns) => {
          if (!err && columns && columns.length > 0) {
            const hasBalancePaymentStatus = columns.some(col => col.name === 'balance_payment_status');
            if (!hasBalancePaymentStatus) {
              console.log("Old bookings table schema detected (missing balance_payment_status). Dropping tables for schema migration...");
              sqliteDb.serialize(() => {
                sqliteDb.run("DROP TABLE IF EXISTS bookings", (dropErr) => {
                  if (dropErr) console.error("Failed to drop bookings table:", dropErr.message);
                  sqliteDb.run("DROP TABLE IF EXISTS slots", (dropErr2) => {
                    if (dropErr2) console.error("Failed to drop slots table:", dropErr2.message);
                    sqliteDb.run("DROP TABLE IF EXISTS admin_settings", (dropErr3) => {
                      initializeSqliteTables();
                    });
                  });
                });
              });
              return;
            }
          }
          initializeSqliteTables();
        });
      }
    });
  } catch (err) {
    console.error("Failed to load SQLite module. SQLite fallback is disabled:", err.message);
    console.error("Please ensure the DATABASE_URL environment variable is set to connect to PostgreSQL.");
  }
}

// Check and migrate Postgres tables if columns are missing
async function checkAndMigratePostgres() {
  try {
    const tableCheck = await pgPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'bookings' AND column_name = 'balance_payment_status'
    `);
    if (tableCheck.rows.length === 0) {
      console.log("Migration: Dropping old tables to recreate with new cancellation & admin settings schema in Postgres...");
      await pgPool.query("DROP TABLE IF EXISTS bookings CASCADE");
      await pgPool.query("DROP TABLE IF EXISTS slots CASCADE");
      await pgPool.query("DROP TABLE IF EXISTS admin_settings CASCADE");
    }

    // Migration check for device_type column in Postgres
    const deviceTypeCheck = await pgPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'bookings' AND column_name = 'device_type'
    `);
    if (deviceTypeCheck.rows.length === 0) {
      console.log("Migration: Adding device_type column to bookings table in Postgres...");
      await pgPool.query("ALTER TABLE bookings ADD COLUMN device_type TEXT DEFAULT 'mobile'");
    }

    // Migration check for price_per_slot_day / night in Postgres admin_settings
    const dayPriceCheck = await pgPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'admin_settings' AND column_name = 'price_per_slot_day'
    `);
    if (dayPriceCheck.rows.length === 0) {
      console.log("Migration: Adding price_per_slot_day and price_per_slot_night to admin_settings in Postgres...");
      await pgPool.query("ALTER TABLE admin_settings ADD COLUMN price_per_slot_day REAL DEFAULT 1200");
      await pgPool.query("ALTER TABLE admin_settings ADD COLUMN price_per_slot_night REAL DEFAULT 1500");
    }

    // Migration check for password_hash column in Postgres users table
    const passHashCheck = await pgPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'users' AND column_name = 'password_hash'
    `);
    if (passHashCheck.rows.length === 0) {
      console.log("Migration: Adding password_hash column to users table in Postgres...");
      await pgPool.query("ALTER TABLE users ADD COLUMN password_hash TEXT");
    }

    // Migration check for customer_name and customer_phone columns in Postgres bookings table
    const custCheck = await pgPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'bookings' AND column_name = 'customer_name'
    `);
    if (custCheck.rows.length === 0) {
      console.log("Migration: Adding customer_name and customer_phone columns to bookings table in Postgres...");
      await pgPool.query("ALTER TABLE bookings ADD COLUMN customer_name TEXT");
      await pgPool.query("ALTER TABLE bookings ADD COLUMN customer_phone TEXT");
    }

    // Migration to 24-hour operation in Postgres
    await pgPool.query(`
      UPDATE admin_settings 
      SET operating_hours_start = '00:00', operating_hours_end = '24:00' 
      WHERE operating_hours_start = '06:00' AND operating_hours_end = '23:00'
    `);
  } catch (err) {
    console.warn("Postgres migration check failed, skipping drops:", err.message);
  }
  await initializePostgresTables();
}

// Initialize SQLite tables if they do not exist
function initializeSqliteTables() {
  const ddl = `
    CREATE TABLE IF NOT EXISTS slots (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT CHECK(status IN ('available', 'held', 'booked', 'blocked')) NOT NULL DEFAULT 'available',
      price REAL NOT NULL,
      held_until TEXT,
      held_by_user_id TEXT,
      FOREIGN KEY (held_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT UNIQUE,
      email TEXT UNIQUE,
      password_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      slot_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      customer_name TEXT,
      customer_phone TEXT,
      created_at TEXT NOT NULL,
      total_amount REAL,
      advance_amount REAL,
      advance_paid_amount REAL DEFAULT 0,
      balance_amount REAL,
      razorpay_order_id TEXT,
      razorpay_payment_id TEXT,
      payment_verified BOOLEAN DEFAULT FALSE,
      booking_status TEXT DEFAULT 'pending',
      cancellation_deadline TEXT,
      cancelled_at TEXT,
      refund_amount REAL,
      refund_status TEXT,
      balance_payment_status TEXT DEFAULT 'pending',
      device_type TEXT DEFAULT 'mobile',
      FOREIGN KEY (slot_id) REFERENCES slots(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS admin_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      turf_name TEXT NOT NULL,
      operating_hours_start TEXT NOT NULL,
      operating_hours_end TEXT NOT NULL,
      slot_duration_minutes INTEGER NOT NULL,
      price_per_slot REAL NOT NULL DEFAULT 1200,
      price_per_slot_day REAL NOT NULL DEFAULT 1200,
      price_per_slot_night REAL NOT NULL DEFAULT 1500,
      advance_payment_percentage INTEGER NOT NULL,
      cancellation_window_hours INTEGER NOT NULL,
      sport_types_offered TEXT NOT NULL
    );
  `;

  sqliteDb.exec(ddl, (err) => {
    if (err) {
      console.error('Error initializing SQLite tables:', err.message);
    } else {
      console.log('SQLite tables initialized successfully.');
      sqliteDb.run("ALTER TABLE bookings ADD COLUMN device_type TEXT DEFAULT 'mobile'", () => {});
      sqliteDb.run("ALTER TABLE bookings ADD COLUMN customer_name TEXT", () => {});
      sqliteDb.run("ALTER TABLE bookings ADD COLUMN customer_phone TEXT", () => {});
      sqliteDb.run("ALTER TABLE admin_settings ADD COLUMN price_per_slot_day REAL DEFAULT 1200", () => {});
      sqliteDb.run("ALTER TABLE admin_settings ADD COLUMN price_per_slot_night REAL DEFAULT 1500", () => {});
      sqliteDb.run("ALTER TABLE users ADD COLUMN password_hash TEXT", () => {});
      sqliteDb.run("ALTER TABLE users ADD COLUMN email TEXT", () => {});
      sqliteDb.run(`
        INSERT OR IGNORE INTO admin_settings (
          id, turf_name, operating_hours_start, operating_hours_end, 
          slot_duration_minutes, price_per_slot, price_per_slot_day, price_per_slot_night,
          advance_payment_percentage, cancellation_window_hours, sport_types_offered
        ) VALUES (1, 'GOLDEN ARM', '00:00', '24:00', 60, 1200, 1200, 1500, 40, 4, 'Football, Cricket')
      `, (seedErr) => {
        if (seedErr) console.error('Failed to seed SQLite default settings:', seedErr.message);
      });
      sqliteDb.run(`
        UPDATE admin_settings 
        SET operating_hours_start = '00:00', operating_hours_end = '24:00' 
        WHERE operating_hours_start = '06:00' AND operating_hours_end = '23:00'
      `);
      sqliteDb.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_slot_date_start ON slots(date, start_time)", () => {});
      sqliteDb.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_single_confirmed_booking_per_slot ON bookings (slot_id) WHERE booking_status IN ('confirmed', 'completed', 'no_show')", () => {});
      sqliteDb.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_gateway_order_id ON bookings (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL", () => {});
    }
  });
}

// Initialize PostgreSQL tables if they do not exist
async function initializePostgresTables() {
  const ddl = `
    CREATE TABLE IF NOT EXISTS slots (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT CHECK(status IN ('available', 'held', 'booked', 'blocked')) NOT NULL DEFAULT 'available',
      price REAL NOT NULL,
      held_until TEXT,
      held_by_user_id TEXT,
      FOREIGN KEY (held_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT UNIQUE,
      email TEXT UNIQUE,
      password_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      slot_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      customer_name TEXT,
      customer_phone TEXT,
      created_at TEXT NOT NULL,
      total_amount REAL,
      advance_amount REAL,
      advance_paid_amount REAL DEFAULT 0,
      balance_amount REAL,
      razorpay_order_id TEXT,
      razorpay_payment_id TEXT,
      payment_verified BOOLEAN DEFAULT FALSE,
      booking_status TEXT DEFAULT 'pending',
      cancellation_deadline TEXT,
      cancelled_at TEXT,
      refund_amount REAL,
      refund_status TEXT,
      balance_payment_status TEXT DEFAULT 'pending',
      device_type TEXT DEFAULT 'mobile',
      FOREIGN KEY (slot_id) REFERENCES slots(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS admin_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      turf_name TEXT NOT NULL,
      operating_hours_start TEXT NOT NULL,
      operating_hours_end TEXT NOT NULL,
      slot_duration_minutes INTEGER NOT NULL,
      price_per_slot REAL NOT NULL DEFAULT 1200,
      price_per_slot_day REAL NOT NULL DEFAULT 1200,
      price_per_slot_night REAL NOT NULL DEFAULT 1500,
      advance_payment_percentage INTEGER NOT NULL,
      cancellation_window_hours INTEGER NOT NULL,
      sport_types_offered TEXT NOT NULL
    );
  `;

  try {
    await pgPool.query(ddl);
    console.log('PostgreSQL tables initialized successfully.');
    await pgPool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT");
    await pgPool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_name TEXT");
    await pgPool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_phone TEXT");
    await pgPool.query(`
      INSERT INTO admin_settings (
        id, turf_name, operating_hours_start, operating_hours_end, 
        slot_duration_minutes, price_per_slot, price_per_slot_day, price_per_slot_night,
        advance_payment_percentage, cancellation_window_hours, sport_types_offered
      ) VALUES (1, 'GOLDEN ARM', '00:00', '24:00', 60, 1200, 1200, 1500, 40, 4, 'Football, Cricket')
      ON CONFLICT (id) DO NOTHING
    `);
    await pgPool.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_slot_date_start ON slots(date, start_time)");
    await pgPool.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_single_confirmed_booking_per_slot ON bookings (slot_id) WHERE booking_status IN ('confirmed', 'completed', 'no_show')");
    await pgPool.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_gateway_order_id ON bookings (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL");
  } catch (err) {
    console.error('Error initializing PostgreSQL tables:', err.message);
  }
}

// Unified query function
export const query = async (text, params = []) => {
  if (isFirestore) {
    try {
      const trimmedText = text.replace(/\s+/g, ' ').trim();
      
      // 1. SELECT id, name, phone, created_at FROM users WHERE phone = $1
      // OR SELECT id FROM users WHERE phone = $1
      if (trimmedText.includes('FROM users') && trimmedText.includes('phone = $1')) {
        const snap = await firestoreDb.collection('users').where('phone', '==', params[0]).get();
        const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        return { rows };
      }

      // 1b. SELECT id, name, phone FROM users WHERE id = $1
      if (trimmedText.includes('FROM users') && trimmedText.includes('id = $1')) {
        const doc = await firestoreDb.collection('users').doc(params[0]).get();
        return { rows: doc.exists ? [{ id: doc.id, ...doc.data() }] : [] };
      }

      // 1c. SELECT id, name, phone, email, created_at FROM users WHERE email = $1
      if (trimmedText.includes('FROM users') && trimmedText.includes('email = $1')) {
        const snap = await firestoreDb.collection('users').where('email', '==', params[0]).get();
        const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        return { rows };
      }
      
      // 2. INSERT INTO users (id, name, phone, password_hash, created_at)
      // OR INSERT INTO users (id, name, phone, email, password_hash, created_at)
      if (trimmedText.startsWith('INSERT INTO users')) {
        if (params.length === 6) {
          await firestoreDb.collection('users').doc(params[0]).set({
            name: params[1],
            phone: params[2] || null,
            email: params[3] || null,
            password_hash: params[4] || null,
            created_at: params[5]
          });
        } else {
          await firestoreDb.collection('users').doc(params[0]).set({
            name: params[1],
            phone: params[2],
            password_hash: params[3],
            created_at: params[4] || params[3]
          });
        }
        return { rows: [] };
      }

      // 2b. UPDATE users SET password_hash = $1 WHERE phone = $2
      if (trimmedText.startsWith('UPDATE users SET password_hash')) {
        const snap = await firestoreDb.collection('users').where('phone', '==', params[1]).get();
        const batch = firestoreDb.batch();
        snap.docs.forEach(doc => {
          batch.update(doc.ref, { password_hash: params[0] });
        });
        await batch.commit();
        return { rows: [] };
      }

      // 2c. UPDATE users SET name = $1, phone = $2 WHERE id = $3
      if (trimmedText.startsWith('UPDATE users SET') && trimmedText.includes('WHERE id = $3')) {
        await firestoreDb.collection('users').doc(params[2]).update({
          name: params[0],
          phone: params[1]
        });
        return { rows: [] };
      }
      
      // 3. SELECT COUNT(*) as count FROM slots WHERE date = $1
      if (trimmedText.includes('COUNT(*)') && trimmedText.includes('FROM slots') && trimmedText.includes('date = $1')) {
        const snap = await firestoreDb.collection('slots').where('date', '==', params[0]).get();
        return { rows: [{ count: snap.size }] };
      }
      
      // 4. INSERT INTO slots (id, date, start_time, end_time, status, price)
      if (trimmedText.startsWith('INSERT INTO slots')) {
        await firestoreDb.collection('slots').doc(params[0]).set({
          date: params[1],
          start_time: params[2],
          end_time: params[3],
          status: params[4],
          price: params[5]
        });
        return { rows: [] };
      }
      
      // 5. SELECT id, date, start_time, end_time, status, price FROM slots WHERE date = $1 ORDER BY start_time
      if (trimmedText.includes('FROM slots WHERE date = $1')) {
        const snap = await firestoreDb.collection('slots').where('date', '==', params[0]).get();
        let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        rows.sort((a, b) => a.start_time.localeCompare(b.start_time));
        return { rows };
      }
      
      // 6. SELECT status, date, start_time, end_time, price FROM slots WHERE id = $1
      // OR SELECT date, start_time FROM slots WHERE id = $1
      if (trimmedText.includes('FROM slots WHERE id = $1')) {
        const doc = await firestoreDb.collection('slots').doc(params[0]).get();
        return { rows: doc.exists ? [{ id: doc.id, ...doc.data() }] : [] };
      }

      // 6b. SELECT s.id, s.date, s.start_time FROM slots s WHERE s.status = 'booked' AND s.date >= $1 (Orphaned slots check)
      if (trimmedText.includes('FROM slots s') && trimmedText.includes("s.status = 'booked'") && trimmedText.includes('s.date >=')) {
        const targetDate = params[0];
        const graceTime = params[1] || new Date(Date.now() - 15 * 60 * 1000).toISOString();

        const slotsSnap = await firestoreDb.collection('slots')
          .where('date', '>=', targetDate)
          .get();

        const bookedSlots = slotsSnap.docs.filter(doc => doc.data().status === 'booked');
        if (bookedSlots.length === 0) {
          return { rows: [] };
        }

        const bookingsSnap = await firestoreDb.collection('bookings')
          .where('slot.date', '>=', targetDate)
          .get();

        const activeSlotIds = new Set();
        bookingsSnap.docs.forEach(doc => {
          const data = doc.data();
          const isConfirmedOrCompleted = ['confirmed', 'completed', 'no_show'].includes(data.booking_status) && Number(data.advance_paid_amount || 0) > 0;
          const isRecentPending = data.booking_status === 'pending' && data.created_at && data.created_at >= graceTime;
          if ((isConfirmedOrCompleted || isRecentPending) && data.slot_id) {
            activeSlotIds.add(data.slot_id);
          }
        });

        const orphanedSlots = [];
        bookedSlots.forEach(doc => {
          const data = doc.data();
          if (!activeSlotIds.has(doc.id)) {
            orphanedSlots.push({ id: doc.id, date: data.date, start_time: data.start_time });
          }
        });
        return { rows: orphanedSlots };
      }
      
      // 7. INSERT INTO bookings (id, slot_id, user_id, created_at, ...)
      if (trimmedText.startsWith('INSERT INTO bookings')) {
        const slotDoc = await firestoreDb.collection('slots').doc(params[1]).get();
        const userDoc = await firestoreDb.collection('users').doc(params[2]).get();
        
        const bookingData = {
          slot_id: params[1],
          user_id: params[2],
          created_at: params[3],
          total_amount: params[4],
          advance_amount: params[5],
          advance_paid_amount: params[6] || 0,
          balance_amount: params[7],
          razorpay_order_id: params[8],
          payment_verified: params[9] === true || params[9] === 1,
          booking_status: params[10] || 'pending',
          balance_payment_status: 'pending',
          customer_name: userDoc.exists ? userDoc.data().name : '',
          customer_phone: userDoc.exists ? userDoc.data().phone : '',
          slot: slotDoc.exists ? slotDoc.data() : null
        };

        if (params.length >= 12 && params[11]) {
          bookingData.razorpay_payment_id = params[11];
        }
        if (params.length >= 14) {
          bookingData.refund_status = params[12];
          bookingData.refund_amount = params[13];
        }

        await firestoreDb.collection('bookings').doc(params[0]).set(bookingData, { merge: true });
        return { rows: [] };
      }
      
      // 8. UPDATE slots (status / price)
      if (trimmedText.startsWith('UPDATE slots SET') || trimmedText.startsWith('UPDATE slots SET')) {
        if (trimmedText.includes('held_until = NULL') && trimmedText.includes('held_until <')) {
          // Revert expired holds query: UPDATE slots SET status = 'available', ... WHERE held_until < $1
          const snap = await firestoreDb.collection('slots')
            .where('status', '==', 'held')
            .get();
          const batch = firestoreDb.batch();
          let count = 0;
          snap.docs.forEach(doc => {
            const data = doc.data();
            if (data.held_until && data.held_until < params[0]) {
              batch.update(doc.ref, {
                status: 'available',
                held_until: null,
                held_by_user_id: null
              });
              count++;
            }
          });
          if (count > 0) {
            await batch.commit();
          }
          return { rows: [] };
        } else if (trimmedText.includes("SET status = 'blocked'") || trimmedText.includes("SET status='blocked'")) {
          // Admin block slot query: UPDATE slots SET status = 'blocked' WHERE id = $1 AND status = 'available'
          const slotId = params[0];
          let rowCount = 0;
          const slotRef = firestoreDb.collection('slots').doc(slotId);
          const slotDoc = await slotRef.get();
          if (slotDoc.exists && slotDoc.data().status === 'available') {
            await slotRef.update({
              status: 'blocked',
              held_until: null,
              held_by_user_id: null
            });
            rowCount = 1;
          }
          return { rows: [], rowCount };
        } else if (trimmedText.includes("status = 'blocked'") || trimmedText.includes("status='blocked'")) {
          // Admin unblock slot query: UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1 AND status = 'blocked'
          const slotId = params[0];
          let rowCount = 0;
          const slotRef = firestoreDb.collection('slots').doc(slotId);
          const slotDoc = await slotRef.get();
          if (slotDoc.exists && slotDoc.data().status === 'blocked') {
            await slotRef.update({
              status: 'available',
              held_until: null,
              held_by_user_id: null
            });
            rowCount = 1;
          }
          return { rows: [], rowCount };
        } else if (trimmedText.includes("status = 'available'") && trimmedText.includes('held_until = NULL') && trimmedText.includes('WHERE id =')) {
          // Revert hold query: UPDATE slots SET status = 'available', held_until = NULL, held_by_user_id = NULL WHERE id = $1
          const slotId = params[0];
          await firestoreDb.collection('slots').doc(slotId).update({
            status: 'available',
            held_until: null,
            held_by_user_id: null
          });
          return { rows: [] };
        } else if (trimmedText.includes("status = 'booked'") || (trimmedText.includes('held_until = NULL') && trimmedText.includes('held_by_user_id = NULL'))) {
          // Confirm booking query: UPDATE slots SET status = 'booked', held_until = NULL, held_by_user_id = NULL WHERE id = $1
          const slotId = params[0];
          await firestoreDb.collection('slots').doc(slotId).update({
            status: 'booked',
            held_until: null,
            held_by_user_id: null
          });
          return { rows: [] };
        } else if (trimmedText.includes("status = 'held'") || trimmedText.includes("status='held'")) {
          // Place hold query: UPDATE slots SET status = 'held', held_until = $1, held_by_user_id = $2 WHERE id = $3 ...
          let rowCount = 0;
          await firestoreDb.runTransaction(async (transaction) => {
            const docRef = firestoreDb.collection('slots').doc(params[2]);
            const doc = await transaction.get(docRef);
            if (doc.exists) {
              const data = doc.data();
              const isAvailable = data.status === 'available';
              const isHoldExpired = data.status === 'held' && data.held_until && data.held_until < params[3];
              const isHeldBySameUser = data.status === 'held' && data.held_by_user_id === params[1];
              if (isAvailable || isHoldExpired || isHeldBySameUser) {
                transaction.update(docRef, {
                  status: 'held',
                  held_until: params[0],
                  held_by_user_id: params[1]
                });
                rowCount = 1;
              }
            }
          });
          return { rows: [], rowCount };
        } else if ((trimmedText.includes('price =') || trimmedText.includes('price=')) && (trimmedText.includes('WHERE id =') || trimmedText.includes('WHERE id='))) {
          // Direct single slot price update: UPDATE slots SET price = $1 WHERE id = $2
          const slotId = params[1] || params[0];
          const newPrice = Number(typeof params[0] === 'number' ? params[0] : params[1]);
          await firestoreDb.collection('slots').doc(slotId).update({ price: newPrice });
          return { rows: [] };
        } else if (trimmedText.includes('price =') || trimmedText.includes('price=')) {
          const isDayUpdate = trimmedText.includes("start_time >= '06:00'") && (trimmedText.includes("start_time < '18:00'") || trimmedText.includes("start_time < '19:00'"));
          const hasDateFilter = trimmedText.includes('date = $2') || trimmedText.includes('date = $3');
          const targetDate = hasDateFilter ? (params[1] || params[2]) : null;

          let queryRef = firestoreDb.collection('slots').where('status', 'in', ['available', 'held']);
          if (targetDate) {
            queryRef = queryRef.where('date', '==', targetDate);
          }
          const snap = await queryRef.get();
          const batch = firestoreDb.batch();
          let count = 0;
          snap.docs.forEach(doc => {
            const data = doc.data();
            const st = data.start_time;
            if (isDayUpdate) {
              if (st >= '06:00' && st < '18:00') {
                batch.update(doc.ref, { price: params[0] });
                count++;
              }
            } else {
              if (st >= '18:00' || st < '06:00') {
                batch.update(doc.ref, { price: params[0] });
                count++;
              }
            }
          });
          if (count > 0) {
            await batch.commit();
          }
          return { rows: [] };
        } else {
          // Normal status update: UPDATE slots SET status = $1 WHERE id = $2
          await firestoreDb.collection('slots').doc(params[1]).update({ status: params[0] });
          return { rows: [] };
        }
      }
      
      // 9. SELECT slot_id, user_id FROM bookings WHERE id = $1
      if (trimmedText.includes('FROM bookings WHERE id = $1')) {
        const doc = await firestoreDb.collection('bookings').doc(params[0]).get();
        return { rows: doc.exists ? [{ id: doc.id, ...doc.data() }] : [] };
      }
      
      // 10. DELETE FROM bookings
      if (trimmedText.startsWith('DELETE FROM bookings')) {
        if (trimmedText.includes('WHERE id =')) {
          await firestoreDb.collection('bookings').doc(params[0]).delete();
          return { rows: [] };
        } else if (trimmedText.includes('slot_id =')) {
          const snap = await firestoreDb.collection('bookings')
            .where('slot_id', '==', params[0])
            .where('user_id', '==', params[1])
            .where('booking_status', '==', 'pending')
            .get();
          const batch = firestoreDb.batch();
          snap.docs.forEach(d => batch.delete(d.ref));
          if (snap.size > 0) await batch.commit();
          return { rows: [] };
        } else if (trimmedText.includes('booking_status') || trimmedText.includes('advance_paid_amount')) {
          const snap = await firestoreDb.collection('bookings').get();
          const batch = firestoreDb.batch();
          let count = 0;
          const cutoffTime = (params && params.length > 0 && params[0]) ? params[0] : null;
          snap.docs.forEach(d => {
            const data = d.data();
            const isUnpaid = !data.advance_paid_amount || Number(data.advance_paid_amount) <= 0;
            const isPending = data.booking_status === 'pending';
            const notConfirmed = !['confirmed', 'completed', 'cancelled'].includes(data.booking_status);
            const isExpired = cutoffTime ? (data.created_at && data.created_at < cutoffTime) : true;
            if ((isPending || isUnpaid) && notConfirmed && isExpired) {
              batch.delete(d.ref);
              count++;
            }
          });
          if (count > 0) await batch.commit();
          return { rows: [], rowCount: count };
        }
      }

      // 10b. DELETE FROM slots WHERE status = 'available' AND date >= $1
      if (trimmedText.startsWith('DELETE FROM slots')) {
        const snap = await firestoreDb.collection('slots')
          .where('status', '==', 'available')
          .get();
        const batch = firestoreDb.batch();
        let count = 0;
        snap.docs.forEach(doc => {
          const data = doc.data();
          if (data.date >= params[0]) {
            batch.delete(doc.ref);
            count++;
          }
        });
        if (count > 0) {
          await batch.commit();
        }
        return { rows: [] };
      }
      
      // 10c. SELECT id, booking_status FROM bookings WHERE slot_id = $1 AND booking_status IN ('confirmed', 'completed', 'no_show') [AND razorpay_order_id != $2]
      if (trimmedText.includes('FROM bookings') && trimmedText.includes('slot_id = $1') && trimmedText.includes("booking_status IN ('confirmed', 'completed', 'no_show')")) {
        const targetSlotId = params[0];
        const excludeOrderId = params.length > 1 ? params[1] : null;

        const snap = await firestoreDb.collection('bookings')
          .where('slot_id', '==', targetSlotId)
          .get();

        const rows = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(data => {
            const isConfirmedStatus = ['confirmed', 'completed', 'no_show'].includes(data.booking_status);
            const isDifferentOrder = !excludeOrderId || data.razorpay_order_id !== excludeOrderId;
            return isConfirmedStatus && isDifferentOrder;
          })
          .map(data => ({
            id: data.id,
            booking_status: data.booking_status,
            slot_id: data.slot_id
          }));

        return { rows };
      }
      
      // 11. SELECT b.id, b.slot_id, b.created_at, b.user_id, u.name as customer_name, u.phone as customer_phone, ... WHERE b.user_id = $1
      if (trimmedText.includes('FROM bookings') && (trimmedText.includes('b.user_id = $1') || trimmedText.includes('user_id = $1'))) {
        const snap = await firestoreDb.collection('bookings').where('user_id', '==', params[0]).get();
        let rows = [];
        for (const d of snap.docs) {
          const data = d.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;
          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          rows.push({
            id: d.id,
            slot_id: data.slot_id,
            user_id: data.user_id,
            created_at: data.created_at,
            customer_name: data.customer_name,
            customer_phone: data.customer_phone,
            total_amount: data.total_amount,
            advance_amount: data.advance_amount,
            advance_paid_amount: data.advance_paid_amount,
            balance_amount: data.balance_amount,
            booking_status: data.booking_status,
            cancellation_deadline: data.cancellation_deadline || null,
            cancelled_at: data.cancelled_at || null,
            refund_amount: data.refund_amount !== undefined ? data.refund_amount : null,
            refund_status: data.refund_status || null,
            date: slotDate,
            start_time: slotStartTime,
            end_time: slotEndTime,
            price: slotPrice
          });
        }
        // Strictly filter to passes where advance has actually been paid (> 0) and not pending
        rows = rows.filter(b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending' && ['confirmed', 'completed', 'no_show', 'cancelled'].includes(b.booking_status));
        // Sort by date DESC, start_time DESC
        rows.sort((a, b) => {
          const dateComp = (b.date || '').localeCompare(a.date || '');
          if (dateComp !== 0) return dateComp;
          return (b.start_time || '').localeCompare(a.start_time || '');
        });
        return { rows };
      }
      
      // 11b. UPDATE bookings SET payment_verified = ... WHERE razorpay_order_id = ...
      if (trimmedText.startsWith('UPDATE bookings SET payment_verified =') || trimmedText.startsWith('UPDATE bookings SET payment_verified=')) {
        const orderIdParam = params[params.length - 1];
        if (!orderIdParam) return { rows: [] };
        let snap = await firestoreDb.collection('bookings').where('razorpay_order_id', '==', orderIdParam).get();
        let targetDocs = snap.docs;
        
        // Fallback: If not found by razorpay_order_id, check if orderIdParam matches a booking doc ID directly
        if (targetDocs.length === 0) {
          const directDoc = await firestoreDb.collection('bookings').doc(orderIdParam).get();
          if (directDoc.exists) {
            targetDocs = [directDoc];
          }
        }

        const batch = firestoreDb.batch();
        for (const doc of targetDocs) {
          const docData = doc.data();
          const updateData = {
            payment_verified: true,
            booking_status: 'confirmed'
          };
          
          if (trimmedText.includes("booking_status = 'slot_conflict'")) {
            updateData.payment_verified = true;
            updateData.booking_status = 'slot_conflict';
            updateData.advance_paid_amount = params[1];
            updateData.refund_amount = params[2];
            updateData.refund_status = 'pending_refund';
            updateData.razorpay_payment_id = params[3];
          } else if (params.length === 4) {
            updateData.advance_paid_amount = params[0];
            updateData.balance_amount = params[1];
            updateData.razorpay_payment_id = params[2];
          } else {
            updateData.payment_verified = params[0] === true || params[0] === 1;
            updateData.advance_paid_amount = params[1];
            updateData.balance_amount = params[2];
            updateData.booking_status = params[3] || 'confirmed';
            updateData.razorpay_payment_id = params[4];
          }

          if (params.length === 7) {
            updateData.cancellation_deadline = params[5];
          } else if (params.length >= 8) {
            if (params[5]) updateData.customer_name = params[5];
            if (params[6]) updateData.customer_phone = params[6];
          }

          // Ensure slot data is attached to the booking document if missing
          if (!docData.slot && docData.slot_id) {
            const slotDoc = await firestoreDb.collection('slots').doc(docData.slot_id).get();
            if (slotDoc.exists) {
              updateData.slot = slotDoc.data();
            }
          }

          // Ensure customer details are attached if missing on docData
          if ((!docData.customer_name || docData.customer_name === 'Player') && docData.user_id) {
            const uDoc = await firestoreDb.collection('users').doc(docData.user_id).get();
            if (uDoc.exists && uDoc.data().name) {
              if (!updateData.customer_name) updateData.customer_name = uDoc.data().name;
              if (uDoc.data().phone && !updateData.customer_phone && !docData.customer_phone) {
                updateData.customer_phone = uDoc.data().phone;
              }
            }
          }

          batch.update(doc.ref, updateData);
        }
        await batch.commit();
        return { rows: [] };
      }

      // 11c. SELECT b.id, b.slot_id, b.user_id, b.total_amount, b.advance_amount ... WHERE razorpay_order_id = $1
      if (trimmedText.includes('FROM bookings') && trimmedText.includes('razorpay_order_id = $1')) {
        const snap = await firestoreDb.collection('bookings').where('razorpay_order_id', '==', params[0]).get();
        if (snap.size > 0) {
          const doc = snap.docs[0];
          const data = doc.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;
          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          let custName = data.customer_name;
          let custPhone = data.customer_phone;
          if ((!custName || custName === 'Player') && data.user_id) {
            const uDoc = await firestoreDb.collection('users').doc(data.user_id).get();
            if (uDoc.exists) {
              custName = uDoc.data().name || custName || 'Player';
              custPhone = custPhone || uDoc.data().phone || '';
            }
          }

          return {
            rows: [{
              id: doc.id,
              slot_id: data.slot_id,
              user_id: data.user_id,
              created_at: data.created_at,
              total_amount: data.total_amount,
              advance_amount: data.advance_amount,
              advance_paid_amount: data.advance_paid_amount || 0,
              balance_amount: data.balance_amount,
              booking_status: data.booking_status,
              customer_name: custName || 'Player',
              customer_phone: custPhone || '',
              date: slotDate,
              start_time: slotStartTime,
              end_time: slotEndTime,
              price: slotPrice
            }]
          };
        }
        return { rows: [] };
      }

      // 11d. SELECT b.id, b.slot_id, b.user_id, ... FROM bookings b JOIN slots s ... WHERE b.id = $1
      if (trimmedText.includes('FROM bookings') && (trimmedText.includes('WHERE b.id = $1') || trimmedText.includes('WHERE id = $1'))) {
        let doc = await firestoreDb.collection('bookings').doc(params[0]).get();
        if (!doc.exists) {
          const fallbackSnap = await firestoreDb.collection('bookings').where('razorpay_order_id', '==', params[0]).get();
          if (!fallbackSnap.empty) {
            doc = fallbackSnap.docs[0];
          }
        }
        if (doc && doc.exists) {
          const data = doc.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;
          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          let custName = data.customer_name;
          let custPhone = data.customer_phone;
          if ((!custName || custName === 'Player') && data.user_id) {
            const uDoc = await firestoreDb.collection('users').doc(data.user_id).get();
            if (uDoc.exists) {
              custName = uDoc.data().name || custName || 'Player';
              custPhone = custPhone || uDoc.data().phone || '';
            }
          }

          return {
            rows: [{
              id: doc.id,
              slot_id: data.slot_id,
              user_id: data.user_id,
              created_at: data.created_at,
              customer_name: custName || 'Player',
              customer_phone: custPhone || '',
              total_amount: data.total_amount,
              advance_amount: data.advance_amount,
              advance_paid_amount: data.advance_paid_amount,
              balance_amount: data.balance_amount,
              razorpay_payment_id: data.razorpay_payment_id,
              cancellation_deadline: data.cancellation_deadline,
              cancelled_at: data.cancelled_at,
              refund_amount: data.refund_amount,
              refund_status: data.refund_status,
              booking_status: data.booking_status,
              date: slotDate,
              start_time: slotStartTime,
              end_time: slotEndTime,
              price: slotPrice
            }]
          };
        }
        return { rows: [] };
      }

      // 11e. UPDATE bookings SET booking_status = ... WHERE id = ...
      if (trimmedText.startsWith('UPDATE bookings SET booking_status =') || trimmedText.startsWith('UPDATE bookings SET booking_status=')) {
        await firestoreDb.collection('bookings').doc(params[4]).update({
          booking_status: params[0],
          cancelled_at: params[1],
          refund_amount: params[2],
          refund_status: params[3]
        });
        return { rows: [] };
      }

      // 11ec. UPDATE bookings SET customer_name = $1, customer_phone = $2 WHERE id = $3
      if (trimmedText.startsWith('UPDATE bookings SET customer_name =') || trimmedText.startsWith('UPDATE bookings SET customer_name=')) {
        await firestoreDb.collection('bookings').doc(params[2]).update({
          customer_name: params[0],
          customer_phone: params[1]
        });
        return { rows: [] };
      }

      // 11f. UPDATE bookings SET refund_status = ... WHERE id = ...
      if (trimmedText.startsWith('UPDATE bookings SET refund_status =') || trimmedText.startsWith('UPDATE bookings SET refund_status=')) {
        await firestoreDb.collection('bookings').doc(params[1]).update({
          refund_status: params[0]
        });
        return { rows: [] };
      }

      // 11g. SELECT * FROM admin_settings
      if (trimmedText.includes('FROM admin_settings')) {
        const doc = await firestoreDb.collection('admin_settings').doc('settings').get();
        if (doc.exists) {
          const data = doc.data();
          return {
            rows: [{
              id: 1,
              ...data
            }]
          };
        }
        return { rows: [] };
      }

      // 11h. UPDATE admin_settings
      if (trimmedText.startsWith('UPDATE admin_settings')) {
        await firestoreDb.collection('admin_settings').doc('settings').update({
          turf_name: params[0],
          operating_hours_start: params[1],
          operating_hours_end: params[2],
          slot_duration_minutes: params[3],
          price_per_slot_day: params[4],
          price_per_slot_night: params[5],
          advance_payment_percentage: params[6],
          cancellation_window_hours: params[7],
          sport_types_offered: params[8],
          price_per_slot: params[4]
        });
        return { rows: [] };
      }

      // 11i. SELECT bookings join slots join users WHERE s.date = $1 (Today's Bookings)
      if (trimmedText.includes('FROM bookings') && (trimmedText.includes('s.date = $1') || trimmedText.includes('date = $1'))) {
        const snap = await firestoreDb.collection('bookings')
          .where('slot.date', '==', params[0])
          .get();
        const rows = [];
        for (const doc of snap.docs) {
          const data = doc.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;

          // If slot wasn't embedded or was deleted/updated, fetch from slots collection using slot_id
          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          if (
            slotDate === params[0] &&
            Number(data.advance_paid_amount || 0) > 0 &&
            data.booking_status !== 'pending' &&
            ['confirmed', 'completed', 'no_show'].includes(data.booking_status)
          ) {
            // Self-heal customer details if empty
            let custName = data.customer_name;
            let custPhone = data.customer_phone;
            if ((!custName || custName === 'Player') && data.user_id) {
              const uDoc = await firestoreDb.collection('users').doc(data.user_id).get();
              if (uDoc.exists) {
                custName = uDoc.data().name || custName || 'Player';
                custPhone = custPhone || uDoc.data().phone || '';
              }
            }

            rows.push({
              id: doc.id,
              slot_id: data.slot_id,
              user_id: data.user_id,
              created_at: data.created_at,
              customer_name: custName || 'Player',
              customer_phone: custPhone || '',
              total_amount: data.total_amount,
              advance_amount: data.advance_amount,
              advance_paid_amount: data.advance_paid_amount,
              balance_amount: data.balance_amount,
              booking_status: data.booking_status,
              cancellation_deadline: data.cancellation_deadline,
              balance_payment_status: data.balance_payment_status || 'pending',
              date: slotDate,
              start_time: slotStartTime,
              end_time: slotEndTime,
              price: slotPrice
            });
          }
        }
        rows.sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
        return { rows };
      }

      // 11j. SELECT bookings join slots join users WHERE b.balance_payment_status = $1 (Pending Balances)
      if (trimmedText.includes('FROM bookings') && trimmedText.includes('balance_payment_status = $1')) {
        const snap = await firestoreDb.collection('bookings')
          .where('balance_payment_status', '==', params[0])
          .where('booking_status', '==', params[1])
          .get();
        let rows = [];
        for (const doc of snap.docs) {
          const data = doc.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;

          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          let custName = data.customer_name;
          let custPhone = data.customer_phone;
          if ((!custName || custName === 'Player') && data.user_id) {
            const uDoc = await firestoreDb.collection('users').doc(data.user_id).get();
            if (uDoc.exists) {
              custName = uDoc.data().name || custName || 'Player';
              custPhone = custPhone || uDoc.data().phone || '';
            }
          }

          rows.push({
            id: doc.id,
            slot_id: data.slot_id,
            user_id: data.user_id,
            created_at: data.created_at,
            customer_name: custName || 'Player',
            customer_phone: custPhone || '',
            total_amount: data.total_amount,
            advance_amount: data.advance_amount,
            advance_paid_amount: data.advance_paid_amount,
            balance_amount: data.balance_amount,
            booking_status: data.booking_status,
            cancellation_deadline: data.cancellation_deadline,
            balance_payment_status: data.balance_payment_status || 'pending',
            date: slotDate,
            start_time: slotStartTime,
            end_time: slotEndTime,
            price: slotPrice
          });
        }
        rows = rows.filter(b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending');
        rows.sort((a, b) => {
          const dateComp = (a.date || '').localeCompare(b.date || '');
          if (dateComp !== 0) return dateComp;
          return (a.start_time || '').localeCompare(b.start_time || '');
        });
        return { rows };
      }

      // 11k. SELECT bookings join slots join users WHERE b.booking_status = $1 ORDER BY cancelled_at DESC (Cancellations Log)
      if (trimmedText.includes('FROM bookings') && trimmedText.includes('booking_status = $1') && trimmedText.includes('ORDER BY b.cancelled_at')) {
        const snap = await firestoreDb.collection('bookings')
          .where('booking_status', '==', params[0])
          .get();
        let rows = [];
        for (const doc of snap.docs) {
          const data = doc.data();
          let slotDate = data.slot?.date;
          let slotStartTime = data.slot?.start_time;
          let slotEndTime = data.slot?.end_time;
          let slotPrice = data.slot?.price;

          if (!slotDate && data.slot_id) {
            const sDoc = await firestoreDb.collection('slots').doc(data.slot_id).get();
            if (sDoc.exists) {
              const sData = sDoc.data();
              slotDate = sData.date;
              slotStartTime = sData.start_time;
              slotEndTime = sData.end_time;
              slotPrice = sData.price;
            }
          }

          let custName = data.customer_name;
          let custPhone = data.customer_phone;
          if ((!custName || custName === 'Player') && data.user_id) {
            const uDoc = await firestoreDb.collection('users').doc(data.user_id).get();
            if (uDoc.exists) {
              custName = uDoc.data().name || custName || 'Player';
              custPhone = custPhone || uDoc.data().phone || '';
            }
          }

          rows.push({
            id: doc.id,
            slot_id: data.slot_id,
            user_id: data.user_id,
            created_at: data.created_at,
            customer_name: custName || 'Player',
            customer_phone: custPhone || '',
            total_amount: data.total_amount,
            advance_amount: data.advance_amount,
            advance_paid_amount: data.advance_paid_amount,
            balance_amount: data.balance_amount,
            booking_status: data.booking_status,
            cancellation_deadline: data.cancellation_deadline,
            cancelled_at: data.cancelled_at,
            refund_amount: data.refund_amount,
            refund_status: data.refund_status,
            balance_payment_status: data.balance_payment_status || 'pending',
            date: slotDate,
            start_time: slotStartTime,
            end_time: slotEndTime,
            price: slotPrice
          });
        }
        rows = rows.filter(b => Number(b.advance_paid_amount || 0) > 0);
        rows.sort((a, b) => (b.cancelled_at || '').localeCompare(a.cancelled_at || ''));
        return { rows };
      }

      // 11l. UPDATE bookings SET balance_payment_status = $1 WHERE id = $2
      if (trimmedText.startsWith('UPDATE bookings SET balance_payment_status =') || trimmedText.startsWith('UPDATE bookings SET balance_payment_status=')) {
        await firestoreDb.collection('bookings').doc(params[1]).update({
          balance_payment_status: params[0]
        });
        return { rows: [] };
      }

      // 11m. UPDATE bookings SET booking_status = $1 WHERE id = $2 (For Completion / No-Show)
      if (trimmedText.startsWith('UPDATE bookings SET booking_status = $1 WHERE id = $2') || trimmedText.startsWith('UPDATE bookings SET booking_status=$1 WHERE id=$2')) {
        await firestoreDb.collection('bookings').doc(params[1]).update({
          booking_status: params[0]
        });
        return { rows: [] };
      }

      // 11x. Admin stats query (bounded by s.date >= $1)
      if (trimmedText.includes('FROM bookings b') && trimmedText.includes("WHERE b.booking_status != 'pending'") && trimmedText.includes('AND s.date >=')) {
        const snap = await firestoreDb.collection('bookings')
          .where('slot.date', '>=', params[0])
          .get();
        return {
          rows: snap.docs
            .map(d => d.data())
            .filter(d => ['confirmed', 'completed', 'cancelled'].includes(d.booking_status))
            .map(data => ({
              total_amount: data.total_amount,
              advance_paid_amount: data.advance_paid_amount,
              balance_amount: data.balance_amount,
              booking_status: data.booking_status,
              balance_payment_status: data.balance_payment_status,
              device_type: data.device_type,
              date: data.slot?.date
            }))
        };
      }

      // 11n. SELECT bookings for stats (excluding pending)
      if (trimmedText.includes('FROM bookings b') && (trimmedText.includes("booking_status") || trimmedText.includes("s.date"))) {
        const snap = await firestoreDb.collection('bookings').get();
        const rows = snap.docs
          .map(doc => {
            const data = doc.data();
            return {
              id: doc.id,
              total_amount: data.total_amount,
              advance_paid_amount: data.advance_paid_amount,
              balance_amount: data.balance_amount,
              booking_status: data.booking_status,
              balance_payment_status: data.balance_payment_status || 'pending',
              date: data.slot?.date
            };
          })
          .filter(b => Number(b.advance_paid_amount || 0) > 0 && ['confirmed', 'completed'].includes(b.booking_status));
        return { rows };
      }

      // 12. Transaction markers
      if (trimmedText === 'BEGIN' || trimmedText === 'COMMIT' || trimmedText === 'ROLLBACK') {
        return { rows: [] };
      }

      throw new Error(`Unmapped SQL query for Firestore: ${text}`);
    } catch (err) {
      console.error('Firestore query mapping error:', err.message, 'SQL:', text);
      throw err;
    }
  } else if (isPostgres) {
    return pgPool.query(text, params);
  } else {
    return new Promise((resolve, reject) => {
      // Translate Postgres $1, $2 parameter syntax to SQLite ?1, ?2 syntax
      const sqliteText = text.replace(/\$(\d+)/g, '?$1');
      
      const trimmedText = sqliteText.trim().toUpperCase();
      const isSelect = trimmedText.startsWith('SELECT') || trimmedText.startsWith('WITH');
      
      if (isSelect) {
        sqliteDb.all(sqliteText, params, (err, rows) => {
          if (err) {
            console.error('SQLite query error:', err.message, 'SQL:', sqliteText);
            return reject(err);
          }
          resolve({ rows });
        });
      } else {
        sqliteDb.run(sqliteText, params, function(err) {
          if (err) {
            console.error('SQLite execute error:', err.message, 'SQL:', sqliteText);
            return reject(err);
          }
          resolve({
            rows: [],
            rowCount: this.changes,
            lastID: this.lastID
          });
        });
      }
    });
  }
};

// Database utility helper to check active engine
export const getDbEngine = () => {
  if (isFirestore) return 'Firestore';
  if (isPostgres) return 'PostgreSQL';
  return 'SQLite';
};

// Database utility helper to get diagnostics
export const getDbDiagnostics = () => ({
  isSaJsonDefined,
  dbInitError,
  hasDbUrl: !!databaseUrl
});

// Production transaction wrapper pinning clients in PostgreSQL
export const withTransaction = async (callback) => {
  if (isFirestore) {
    return callback(query);
  } else if (isPostgres) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const txQuery = async (text, params = []) => client.query(text, params);
      const result = await callback(txQuery);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } else {
    // SQLite
    try {
      await query('BEGIN');
      const result = await callback(query);
      await query('COMMIT');
      return result;
    } catch (err) {
      try { await query('ROLLBACK'); } catch (rb) {}
      throw err;
    }
  }
};
