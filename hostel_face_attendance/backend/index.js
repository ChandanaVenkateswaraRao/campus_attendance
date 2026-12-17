require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key-for-wardens';

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token == null) return res.sendStatus(401);

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

if (!process.env.DATABASE_URL) {
  console.warn('Warning: DATABASE_URL is not set. PostgreSQL queries will fail until DATABASE_URL is configured.');
}

const pool =
  globalThis.__neonPgPool ||
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl:
      process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost')
        ? false
        : { rejectUnauthorized: false },
    max: 10,
  });

if (!globalThis.__neonPgPool) {
  globalThis.__neonPgPool = pool;
}

let schemaInitPromise = null;

/**
 * Ensures all required tables exist in PostgreSQL (idempotent, runs once per process).
 */
function ensureSchema() {
  if (!schemaInitPromise) {
    schemaInitPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS wardens (
          email TEXT PRIMARY KEY,
          password TEXT,
          name TEXT,
          hostel_name TEXT,
          block_name TEXT,
          floor_number TEXT
        );
        CREATE TABLE IF NOT EXISTS cloud_rooms (
          id SERIAL PRIMARY KEY,
          warden_email TEXT,
          local_id INTEGER,
          name TEXT
        );
        CREATE TABLE IF NOT EXISTS cloud_students (
          id SERIAL PRIMARY KEY,
          warden_email TEXT,
          local_id INTEGER,
          name TEXT,
          "studentId" TEXT,
          room_local_id INTEGER,
          phone_number TEXT,
          father_phone_number TEXT,
          mother_phone_number TEXT,
          email TEXT
        );
        CREATE TABLE IF NOT EXISTS cloud_face_embeddings (
          id SERIAL PRIMARY KEY,
          warden_email TEXT,
          local_id INTEGER,
          vector_json TEXT,
          student_local_id INTEGER
        );
        CREATE TABLE IF NOT EXISTS attendance_records (
          id SERIAL PRIMARY KEY,
          local_record_id INTEGER,
          room_name TEXT,
          timestamp TEXT,
          present_students_json TEXT
        );
        CREATE TABLE IF NOT EXISTS hostel_admins (
          email TEXT PRIMARY KEY,
          password TEXT,
          hostel_name TEXT
        );
        CREATE TABLE IF NOT EXISTS leaves (
          id SERIAL PRIMARY KEY,
          student_email TEXT,
          from_date TEXT,
          to_date TEXT,
          status TEXT DEFAULT 'PENDING',
          reason TEXT
        );
        CREATE TABLE IF NOT EXISTS outings (
          id SERIAL PRIMARY KEY,
          student_email TEXT,
          date TEXT,
          start_time TEXT,
          end_time TEXT,
          status TEXT DEFAULT 'PENDING',
          reason TEXT
        );
      `)
      .catch((err) => {
        schemaInitPromise = null;
        throw err;
      });
  }
  return schemaInitPromise;
}

app.use(async (req, res, next) => {
  try {
    await ensureSchema();
    next();
  } catch (err) {
    console.error('Database initialization error:', err.message);
    res.status(500).json({ error: 'Database connection failed' });
  }
});

/**
 * Runs a callback inside a PostgreSQL transaction with automatic commit/rollback.
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes chunked multi-row INSERT statements inside an existing transaction client.
 */
async function batchInsert(client, table, columns, rows, chunkSize = 250) {
  if (!rows || rows.length === 0) return;
  const colList = columns.join(', ');
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const values = [];
    const placeholders = chunk.map((row, rowIdx) => {
      const base = rowIdx * columns.length;
      row.forEach((val) => values.push(val));
      const rowPlaceholders = columns.map((_, colIdx) => `$${base + colIdx + 1}`).join(', ');
      return `(${rowPlaceholders})`;
    });
    await client.query(`INSERT INTO ${table} (${colList}) VALUES ${placeholders.join(', ')}`, values);
  }
}

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'hostel-face-attendance-backend' });
});

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'neon-postgresql' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Student Portal Routes ---
app.post('/api/student/login', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email required' });

  try {
    const { rows } = await pool.query('SELECT * FROM cloud_students WHERE email = $1 LIMIT 1', [email]);
    const row = rows[0];

    if (!row) {
      const mockName = email.split('@')[0];
      const mockId = Math.floor(Math.random() * 100000).toString();

      await pool.query(
        'INSERT INTO cloud_students (name, "studentId", email, warden_email) VALUES ($1, $2, $3, $4)',
        [mockName, mockId, email, 'warden@example.com']
      );

      const newStudent = { email, name: mockName, studentId: mockId };
      const token = jwt.sign({ email, role: 'student', studentId: mockId, name: mockName }, JWT_SECRET);
      return res.json({ token, student: newStudent });
    }

    const token = jwt.sign({ email, role: 'student', studentId: row.studentId, name: row.name }, JWT_SECRET);
    res.json({ token, student: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/student/leave', authenticateToken, async (req, res) => {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Forbidden' });
  const { from_date, to_date, reason } = req.body;
  try {
    await pool.query(
      'INSERT INTO leaves (student_email, from_date, to_date, reason) VALUES ($1, $2, $3, $4)',
      [req.user.email, from_date, to_date, reason || '']
    );
    res.json({ success: true, message: 'Leave applied successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/student/leaves', authenticateToken, async (req, res) => {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Forbidden' });
  try {
    const { rows } = await pool.query('SELECT * FROM leaves WHERE student_email = $1 ORDER BY id DESC', [req.user.email]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/student/outing', authenticateToken, async (req, res) => {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Forbidden' });
  const { date, start_time, end_time, reason } = req.body;
  try {
    await pool.query(
      'INSERT INTO outings (student_email, date, start_time, end_time, reason) VALUES ($1, $2, $3, $4, $5)',
      [req.user.email, date, start_time, end_time, reason || '']
    );
    res.json({ success: true, message: 'Outing applied successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/student/outings', authenticateToken, async (req, res) => {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Forbidden' });
  try {
    const { rows } = await pool.query('SELECT * FROM outings WHERE student_email = $1 ORDER BY id DESC', [req.user.email]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/student/attendance', authenticateToken, async (req, res) => {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Forbidden' });

  try {
    const { rows } = await pool.query('SELECT * FROM attendance_records ORDER BY timestamp DESC');
    const dateMap = {};

    rows.forEach((row) => {
      const dateStr = row.timestamp.split('T')[0];
      const present = JSON.parse(row.present_students_json || '[]');
      const isPresent = present.some((p) => p.studentId === req.user.studentId || p.name === req.user.name);

      if (!dateMap[dateStr]) {
        dateMap[dateStr] = { date: row.timestamp, status: isPresent ? 'Present' : 'Absent' };
      } else if (isPresent) {
        dateMap[dateStr].status = 'Present';
      }
    });

    const attendanceList = Object.values(dateMap).sort((a, b) => b.date.localeCompare(a.date));
    res.json({ attendanceList });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Auth Routes ---
app.post('/api/register', async (req, res) => {
  const { email, password, name, hostel_name, block_name, floor_number } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  try {
    await pool.query(
      'INSERT INTO wardens (email, password, name, hostel_name, block_name, floor_number) VALUES ($1, $2, $3, $4, $5, $6)',
      [email, password, name, hostel_name, block_name, floor_number]
    );
    const token = jwt.sign({ email }, JWT_SECRET);
    res.json({ token, email, name, hostel_name, block_name, floor_number });
  } catch (err) {
    res.status(400).json({ error: 'User already exists or error occurred' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const { rows } = await pool.query('SELECT * FROM wardens WHERE email = $1 AND password = $2', [email, password]);
    const row = rows[0];
    if (!row) return res.status(401).json({ error: 'Invalid credentials' });

    const token = jwt.sign({ email }, JWT_SECRET);
    res.json({
      token,
      email: row.email,
      name: row.name,
      hostel_name: row.hostel_name,
      block_name: row.block_name,
      floor_number: row.floor_number,
    });
  } catch (err) {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

// --- Backup & Restore Routes ---
app.post('/api/backup', authenticateToken, async (req, res) => {
  const email = req.user.email;
  const { rooms, students, faceEmbeddings } = req.body;

  try {
    await withTransaction(async (client) => {
      await client.query('DELETE FROM cloud_rooms WHERE warden_email = $1', [email]);
      await client.query('DELETE FROM cloud_students WHERE warden_email = $1', [email]);
      await client.query('DELETE FROM cloud_face_embeddings WHERE warden_email = $1', [email]);

      const roomRows = (rooms || []).map((r) => [email, r.id, r.name]);
      await batchInsert(client, 'cloud_rooms', ['warden_email', 'local_id', 'name'], roomRows);

      const studentRows = (students || []).map((s) => [
        email,
        s.id,
        s.name,
        s.studentId,
        s.room_local_id || s.room?.value?.id || null,
        s.phoneNumber || null,
        s.fatherPhoneNumber || null,
        s.motherPhoneNumber || null,
        s.email || null,
      ]);
      await batchInsert(
        client,
        'cloud_students',
        [
          'warden_email',
          'local_id',
          'name',
          '"studentId"',
          'room_local_id',
          'phone_number',
          'father_phone_number',
          'mother_phone_number',
          'email',
        ],
        studentRows
      );

      const embeddingRows = (faceEmbeddings || []).map((f) => [
        email,
        f.id,
        JSON.stringify(f.vector),
        f.student_local_id || f.student?.value?.id || null,
      ]);
      await batchInsert(
        client,
        'cloud_face_embeddings',
        ['warden_email', 'local_id', 'vector_json', 'student_local_id'],
        embeddingRows
      );
    });

    res.json({ message: 'Backup successful' });
  } catch (err) {
    console.error('Backup error:', err);
    res.status(500).json({ error: 'Backup failed' });
  }
});

app.get('/api/restore', authenticateToken, async (req, res) => {
  const email = req.user.email;

  try {
    const [roomsRes, studentsRes, embRes] = await Promise.all([
      pool.query('SELECT * FROM cloud_rooms WHERE warden_email = $1', [email]),
      pool.query('SELECT * FROM cloud_students WHERE warden_email = $1', [email]),
      pool.query('SELECT * FROM cloud_face_embeddings WHERE warden_email = $1', [email]),
    ]);

    res.json({
      rooms: roomsRes.rows,
      students: studentsRes.rows.map((r) => ({
        ...r,
        phoneNumber: r.phone_number,
        fatherPhoneNumber: r.father_phone_number,
        motherPhoneNumber: r.mother_phone_number,
        email: r.email,
      })),
      faceEmbeddings: embRes.rows.map((r) => ({
        ...r,
        vector: JSON.parse(r.vector_json),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sync Endpoint
app.post('/api/sync', async (req, res) => {
  const records = req.body.records;

  if (!records || !Array.isArray(records)) {
    return res.status(400).json({ error: 'Invalid payload format. Expected an array of records.' });
  }

  console.log(`Received ${records.length} records for syncing.`);

  try {
    await withTransaction(async (client) => {
      const localIds = records.map((r) => r.id).filter((id) => id !== undefined && id !== null);
      if (localIds.length > 0) {
        await client.query('DELETE FROM attendance_records WHERE local_record_id = ANY($1::int[])', [localIds]);
      }

      const recordRows = records.map((record) => [
        record.id,
        record.roomName,
        record.timestamp,
        JSON.stringify(record.presentStudents || []),
      ]);
      await batchInsert(
        client,
        'attendance_records',
        ['local_record_id', 'room_name', 'timestamp', 'present_students_json'],
        recordRows
      );
    });

    res.json({ success: true, count: records.length });
  } catch (err) {
    console.error('Commit error', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// Admin Endpoints
app.get('/api/admin/wardens', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT email, name, hostel_name, block_name, floor_number FROM wardens');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/wardens/:email', async (req, res) => {
  const email = req.params.email;
  const { name, password, hostel_name, block_name, floor_number } = req.body;

  try {
    if (password && password.trim() !== '') {
      await pool.query(
        'UPDATE wardens SET name = $1, password = $2, hostel_name = $3, block_name = $4, floor_number = $5 WHERE email = $6',
        [name, password, hostel_name, block_name, floor_number, email]
      );
      res.json({ success: true, message: 'Warden updated successfully with new password.' });
    } else {
      await pool.query(
        'UPDATE wardens SET name = $1, hostel_name = $2, block_name = $3, floor_number = $4 WHERE email = $5',
        [name, hostel_name, block_name, floor_number, email]
      );
      res.json({ success: true, message: 'Warden updated successfully.' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/students/:db_id', async (req, res) => {
  const db_id = req.params.db_id;
  const { name, studentId, phone_number, email, father_phone_number, mother_phone_number } = req.body;

  try {
    await pool.query(
      'UPDATE cloud_students SET name=$1, "studentId"=$2, phone_number=$3, email=$4, father_phone_number=$5, mother_phone_number=$6 WHERE id=$7',
      [name, studentId, phone_number, email, father_phone_number, mother_phone_number, db_id]
    );
    res.json({ success: true, message: 'Student updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/students/:db_id', async (req, res) => {
  const db_id = req.params.db_id;
  try {
    await withTransaction(async (client) => {
      const sRes = await client.query('SELECT local_id, warden_email FROM cloud_students WHERE id = $1', [db_id]);
      if (sRes.rows.length > 0) {
        const { local_id, warden_email } = sRes.rows[0];
        if (local_id && warden_email) {
          await client.query(
            'DELETE FROM cloud_face_embeddings WHERE warden_email = $1 AND student_local_id = $2',
            [warden_email, local_id]
          );
        }
      }
      await client.query('DELETE FROM cloud_students WHERE id=$1', [db_id]);
    });
    res.json({ success: true, message: 'Student deleted successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/attendance/toggle', async (req, res) => {
  const { date, room_name, student } = req.body;
  const targetId = student.local_id || student.db_id;

  try {
    const { rows } = await pool.query(
      'SELECT * FROM attendance_records WHERE timestamp LIKE $1 AND room_name = $2',
      [`${date}%`, room_name]
    );

    if (rows && rows.length > 0) {
      let isCurrentlyPresent = false;
      rows.forEach((row) => {
        const present = JSON.parse(row.present_students_json || '[]');
        if (
          present.some(
            (p) =>
              p.id === targetId ||
              p.id === student.db_id ||
              p.id === student.local_id ||
              p.studentId === student.studentId ||
              p.name === student.name
          )
        ) {
          isCurrentlyPresent = true;
        }
      });

      await Promise.all(
        rows.map((row) => {
          let present = JSON.parse(row.present_students_json || '[]');
          if (isCurrentlyPresent) {
            present = present.filter(
              (p) =>
                p.id !== targetId &&
                p.id !== student.db_id &&
                p.id !== student.local_id &&
                p.studentId !== student.studentId &&
                p.name !== student.name
            );
          } else {
            present.push({ id: targetId, name: student.name, studentId: student.studentId });
          }

          return pool.query('UPDATE attendance_records SET present_students_json = $1 WHERE id = $2', [
            JSON.stringify(present),
            row.id,
          ]);
        })
      );

      res.json({ success: true, present: !isCurrentlyPresent });
    } else {
      const newTimestamp = `${date}T00:00:00.000Z`;
      const present = [{ id: targetId, name: student.name, studentId: student.studentId }];
      await pool.query(
        'INSERT INTO attendance_records (room_name, timestamp, present_students_json) VALUES ($1, $2, $3)',
        [room_name, newTimestamp, JSON.stringify(present)]
      );
      res.json({ success: true, present: true });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/wardens/:email', async (req, res) => {
  const email = req.params.email;
  try {
    await withTransaction(async (client) => {
      await client.query('DELETE FROM wardens WHERE email = $1', [email]);
      await client.query('DELETE FROM cloud_students WHERE warden_email = $1', [email]);
      await client.query('DELETE FROM cloud_rooms WHERE warden_email = $1', [email]);
      await client.query('DELETE FROM cloud_face_embeddings WHERE warden_email = $1', [email]);
    });
    res.json({ success: true, message: 'Warden and associated data deleted.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/detailed_students', async (req, res) => {
  const query = `
    SELECT 
      s.id as db_id, s.local_id, s.name, s."studentId", s.room_local_id, s.warden_email,
      s.phone_number, s.father_phone_number, s.mother_phone_number, s.email,
      w.hostel_name, w.block_name, w.floor_number,
      r.name as room_name
    FROM cloud_students s
    LEFT JOIN wardens w ON s.warden_email = w.email
    LEFT JOIN cloud_rooms r ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
  `;

  try {
    const [studentsRes, recordsRes] = await Promise.all([
      pool.query(query),
      pool.query('SELECT * FROM attendance_records ORDER BY timestamp DESC'),
    ]);

    const formattedRecords = recordsRes.rows.map((row) => ({
      ...row,
      present_students: JSON.parse(row.present_students_json || '[]'),
    }));

    res.json({ students: studentsRes.rows, records: formattedRecords });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/stats', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM wardens) AS wardens,
        (SELECT COUNT(*)::int FROM attendance_records) AS records,
        (SELECT COUNT(*)::int FROM cloud_students) AS students
    `);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// View Endpoint for testing
app.get('/api/records', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM attendance_records ORDER BY id DESC');
    const formattedRows = rows.map((row) => ({
      ...row,
      present_students: JSON.parse(row.present_students_json || '[]'),
    }));
    res.json(formattedRows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fetch Attendance History Endpoint
app.get('/api/attendance', authenticateToken, async (req, res) => {
  const { date } = req.query;
  let query = 'SELECT * FROM attendance_records';
  const params = [];

  if (date) {
    query += ' WHERE timestamp LIKE $1';
    params.push(`${date}%`);
  }

  query += ' ORDER BY timestamp DESC';

  try {
    const { rows } = await pool.query(query, params);
    const formattedRows = rows.map((row) => ({
      ...row,
      present_students: JSON.parse(row.present_students_json || '[]'),
    }));
    res.json(formattedRows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Endpoint for online editing
app.put('/api/attendance/:id', authenticateToken, async (req, res) => {
  const recordId = req.params.id;
  const { present_students } = req.body;

  if (!present_students || !Array.isArray(present_students)) {
    return res.status(400).json({ error: 'present_students must be an array' });
  }

  const studentsJson = JSON.stringify(present_students);

  try {
    const result = await pool.query('UPDATE attendance_records SET present_students_json = $1 WHERE id = $2', [
      studentsJson,
      recordId,
    ]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Record not found' });
    }
    res.json({ message: 'Record updated successfully' });
  } catch (err) {
    console.error('Error updating record', err);
    res.status(500).json({ error: 'Failed to update record' });
  }
});

// --- Leaves & Outings Management (Admin/Warden) ---
app.get('/api/admin/leaves', async (req, res) => {
  const query = `
    SELECT 
      l.id, l.from_date, l.to_date, l.status, l.reason, l.student_email,
      s.name as student_name, s."studentId" as register_number, 
      r.name as room_number,
      w.email as warden_email, w.hostel_name, w.block_name, w.floor_number
    FROM leaves l
    JOIN cloud_students s ON l.student_email = s.email
    LEFT JOIN wardens w ON s.warden_email = w.email
    LEFT JOIN cloud_rooms r ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
    ORDER BY l.id DESC
  `;
  try {
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/leaves/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE leaves SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/outings', async (req, res) => {
  const query = `
    SELECT 
      o.id, o.date, o.start_time, o.end_time, o.status, o.reason, o.student_email,
      s.name as student_name, s."studentId" as register_number, 
      r.name as room_number,
      w.email as warden_email, w.hostel_name, w.block_name, w.floor_number
    FROM outings o
    JOIN cloud_students s ON o.student_email = s.email
    LEFT JOIN wardens w ON s.warden_email = w.email
    LEFT JOIN cloud_rooms r ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
    ORDER BY o.id DESC
  `;
  try {
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/outings/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE outings SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Warden Specific Endpoints (for Mobile App) ---
app.get('/api/warden/leaves', authenticateToken, async (req, res) => {
  const query = `
    SELECT 
      l.id, l.from_date, l.to_date, l.status, l.reason, l.student_email,
      s.name as student_name, s."studentId" as register_number, 
      r.name as room_number
    FROM leaves l
    JOIN cloud_students s ON l.student_email = s.email
    LEFT JOIN cloud_rooms r ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
    WHERE s.warden_email = $1
    ORDER BY l.id DESC
  `;
  try {
    const { rows } = await pool.query(query, [req.user.email]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/warden/leaves/:id/status', authenticateToken, async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE leaves SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/warden/outings', authenticateToken, async (req, res) => {
  const query = `
    SELECT 
      o.id, o.date, o.start_time, o.end_time, o.status, o.reason, o.student_email,
      s.name as student_name, s."studentId" as register_number, 
      r.name as room_number
    FROM outings o
    JOIN cloud_students s ON o.student_email = s.email
    LEFT JOIN cloud_rooms r ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
    WHERE s.warden_email = $1
    ORDER BY o.id DESC
  `;
  try {
    const { rows } = await pool.query(query, [req.user.email]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/warden/outings/:id/status', authenticateToken, async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE outings SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Admin Rooms & Student Onboarding ---
async function resolveWardenEmail(client, { warden_email, hostel_name, floor_number, block_name }) {
  if (warden_email) return warden_email;
  if (!hostel_name || !floor_number) {
    throw Object.assign(new Error('Hostel name and floor number are required'), { statusCode: 400 });
  }

  let query = 'SELECT email FROM wardens WHERE hostel_name = $1 AND floor_number = $2';
  const params = [hostel_name, floor_number];
  if (block_name) {
    query += ' AND block_name = $3';
    params.push(block_name);
  }
  query += ' LIMIT 1';

  const { rows } = await client.query(query, params);
  if (rows.length === 0) {
    throw Object.assign(
      new Error('No warden assigned to the selected hostel and floor. Please create a warden first.'),
      { statusCode: 404 }
    );
  }
  return rows[0].email;
}

async function ensureRoomForWarden(client, wardenEmail, roomName) {
  const existing = await client.query(
    'SELECT id, local_id, name FROM cloud_rooms WHERE warden_email = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
    [wardenEmail, roomName.trim()]
  );
  if (existing.rows.length > 0) {
    return { room: existing.rows[0], created: false };
  }

  const maxRes = await client.query(
    'SELECT COALESCE(MAX(local_id), 0) AS max_id FROM cloud_rooms WHERE warden_email = $1',
    [wardenEmail]
  );
  const nextLocalId = Number(maxRes.rows[0].max_id) + 1;

  const insertRes = await client.query(
    'INSERT INTO cloud_rooms (warden_email, local_id, name) VALUES ($1, $2, $3) RETURNING id, local_id, name',
    [wardenEmail, nextLocalId, roomName.trim()]
  );
  return { room: insertRes.rows[0], created: true };
}

app.get('/api/admin/rooms', async (req, res) => {
  const query = `
    SELECT
      r.id, r.local_id, r.name, r.warden_email,
      w.name AS warden_name, w.hostel_name, w.block_name, w.floor_number,
      COUNT(s.id)::int AS student_count
    FROM cloud_rooms r
    LEFT JOIN wardens w ON r.warden_email = w.email
    LEFT JOIN cloud_students s ON s.room_local_id = r.local_id AND s.warden_email = r.warden_email
    GROUP BY r.id, r.local_id, r.name, r.warden_email, w.name, w.hostel_name, w.block_name, w.floor_number
    ORDER BY w.hostel_name NULLS LAST, w.floor_number NULLS LAST, r.name
  `;
  try {
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/rooms', async (req, res) => {
  const { hostel_name, floor_number, block_name, warden_email, room_name } = req.body;
  if (!room_name || !room_name.trim()) {
    return res.status(400).json({ error: 'Room name is required' });
  }

  try {
    const result = await withTransaction(async (client) => {
      const targetEmail = await resolveWardenEmail(client, {
        warden_email,
        hostel_name,
        floor_number,
        block_name,
      });
      const { room, created } = await ensureRoomForWarden(client, targetEmail, room_name);
      if (!created) {
        throw Object.assign(new Error(`Room ${room_name.trim()} already exists for this floor`), { statusCode: 409 });
      }
      return { ...room, warden_email: targetEmail };
    });
    res.json({ success: true, room: result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.delete('/api/admin/rooms/:id', async (req, res) => {
  try {
    await withTransaction(async (client) => {
      const roomRes = await client.query('SELECT local_id, warden_email FROM cloud_rooms WHERE id = $1', [req.params.id]);
      if (roomRes.rows.length === 0) {
        throw Object.assign(new Error('Room not found'), { statusCode: 404 });
      }
      const { local_id, warden_email } = roomRes.rows[0];
      await client.query(
        'DELETE FROM cloud_face_embeddings WHERE warden_email = $1 AND student_local_id IN (SELECT local_id FROM cloud_students WHERE warden_email = $1 AND room_local_id = $2)',
        [warden_email, local_id]
      );
      await client.query('DELETE FROM cloud_students WHERE warden_email = $1 AND room_local_id = $2', [
        warden_email,
        local_id,
      ]);
      await client.query('DELETE FROM cloud_rooms WHERE id = $1', [req.params.id]);
    });
    res.json({ success: true });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/students', async (req, res) => {
  const {
    hostel_name,
    floor_number,
    block_name,
    warden_email,
    room_name,
    name,
    studentId,
    phone_number,
    email,
    father_phone_number,
    mother_phone_number,
  } = req.body;

  if (!room_name || !name || !studentId) {
    return res.status(400).json({ error: 'Room name, student name, and register number are required' });
  }

  try {
    const createdStudent = await withTransaction(async (client) => {
      const targetEmail = await resolveWardenEmail(client, {
        warden_email,
        hostel_name,
        floor_number,
        block_name,
      });
      const { room } = await ensureRoomForWarden(client, targetEmail, room_name);

      const maxRes = await client.query(
        'SELECT COALESCE(MAX(local_id), 0) AS max_id FROM cloud_students WHERE warden_email = $1',
        [targetEmail]
      );
      const nextLocalId = Number(maxRes.rows[0].max_id) + 1;

      const insertRes = await client.query(
        `INSERT INTO cloud_students
          (warden_email, local_id, name, "studentId", room_local_id, phone_number, father_phone_number, mother_phone_number, email)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, local_id, name, "studentId", room_local_id, warden_email`,
        [
          targetEmail,
          nextLocalId,
          name.trim(),
          studentId.trim(),
          room.local_id,
          phone_number?.trim() || null,
          father_phone_number?.trim() || null,
          mother_phone_number?.trim() || null,
          email?.trim() || null,
        ]
      );
      return insertRes.rows[0];
    });
    res.json({ success: true, student: createdStudent });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/students/bulk', async (req, res) => {
  const { hostel_name, floor_number, block_name, warden_email, students } = req.body;
  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ error: 'Students array is required' });
  }

  try {
    const summary = await withTransaction(async (client) => {
      const targetEmail = await resolveWardenEmail(client, {
        warden_email,
        hostel_name,
        floor_number,
        block_name,
      });

      const maxRes = await client.query(
        'SELECT COALESCE(MAX(local_id), 0) AS max_id FROM cloud_students WHERE warden_email = $1',
        [targetEmail]
      );
      let nextLocalId = Number(maxRes.rows[0].max_id) + 1;

      const existingRes = await client.query(
        'SELECT "studentId" FROM cloud_students WHERE warden_email = $1',
        [targetEmail]
      );
      const existingIds = new Set(existingRes.rows.map((r) => (r.studentId || '').trim().toLowerCase()));

      const roomCache = {};
      const rowsToInsert = [];
      let roomsCreated = 0;
      let skipped = 0;

      for (const item of students) {
        const roomName = (item.room_name || '').toString().trim();
        const name = (item.name || '').toString().trim();
        const regNo = (item.studentId || '').toString().trim();

        if (!roomName || !name || !regNo) {
          skipped++;
          continue;
        }
        if (existingIds.has(regNo.toLowerCase())) {
          skipped++;
          continue;
        }
        existingIds.add(regNo.toLowerCase());

        const roomKey = roomName.toLowerCase();
        if (!roomCache[roomKey]) {
          const { room, created } = await ensureRoomForWarden(client, targetEmail, roomName);
          roomCache[roomKey] = room;
          if (created) roomsCreated++;
        }

        rowsToInsert.push([
          targetEmail,
          nextLocalId++,
          name,
          regNo,
          roomCache[roomKey].local_id,
          item.phone_number?.toString().trim() || null,
          item.father_phone_number?.toString().trim() || null,
          item.mother_phone_number?.toString().trim() || null,
          item.email?.toString().trim() || null,
        ]);
      }

      await batchInsert(
        client,
        'cloud_students',
        [
          'warden_email',
          'local_id',
          'name',
          '"studentId"',
          'room_local_id',
          'phone_number',
          'father_phone_number',
          'mother_phone_number',
          'email',
        ],
        rowsToInsert
      );

      return {
        imported: rowsToInsert.length,
        roomsCreated,
        skipped,
      };
    });

    res.json({ success: true, ...summary });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.get('/api/admin/rooms/:id/students', async (req, res) => {
  try {
    const roomRes = await pool.query(
      `SELECT r.id, r.local_id, r.name, r.warden_email, w.hostel_name, w.block_name, w.floor_number
       FROM cloud_rooms r
       LEFT JOIN wardens w ON r.warden_email = w.email
       WHERE r.id = $1`,
      [req.params.id]
    );
    if (roomRes.rows.length === 0) {
      return res.status(404).json({ error: 'Room not found' });
    }
    const room = roomRes.rows[0];
    const studentsRes = await pool.query(
      `SELECT id AS db_id, local_id, name, "studentId", room_local_id, warden_email,
              phone_number, father_phone_number, mother_phone_number, email
       FROM cloud_students
       WHERE warden_email = $1 AND room_local_id = $2
       ORDER BY name`,
      [room.warden_email, room.local_id]
    );
    res.json({ room, students: studentsRes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/students/:db_id/migrate', async (req, res) => {
  const db_id = req.params.db_id;
  const { target_room_id, hostel_name, floor_number, block_name, warden_email, room_name } = req.body;

  try {
    const result = await withTransaction(async (client) => {
      const studentRes = await client.query('SELECT * FROM cloud_students WHERE id = $1', [db_id]);
      if (studentRes.rows.length === 0) {
        throw Object.assign(new Error('Student not found'), { statusCode: 404 });
      }
      const student = studentRes.rows[0];

      let targetRoom;
      let targetWardenEmail;

      if (target_room_id) {
        const roomRes = await client.query('SELECT * FROM cloud_rooms WHERE id = $1', [target_room_id]);
        if (roomRes.rows.length === 0) {
          throw Object.assign(new Error('Target room not found'), { statusCode: 404 });
        }
        targetRoom = roomRes.rows[0];
        targetWardenEmail = targetRoom.warden_email;
      } else if (room_name && room_name.trim()) {
        targetWardenEmail = await resolveWardenEmail(client, {
          warden_email,
          hostel_name,
          floor_number,
          block_name,
        });
        const ensured = await ensureRoomForWarden(client, targetWardenEmail, room_name);
        targetRoom = ensured.room;
      } else {
        throw Object.assign(new Error('Target room is required'), { statusCode: 400 });
      }

      if (targetWardenEmail === student.warden_email) {
        await client.query(
          'UPDATE cloud_students SET room_local_id = $1 WHERE id = $2',
          [targetRoom.local_id, db_id]
        );
        return {
          db_id: Number(db_id),
          warden_email: targetWardenEmail,
          room_local_id: targetRoom.local_id,
          room_name: targetRoom.name,
        };
      }

      // Cross-floor / cross-hostel migration: allocate new local_id under target warden and move face embeddings
      const maxStuRes = await client.query(
        'SELECT COALESCE(MAX(local_id), 0) AS max_id FROM cloud_students WHERE warden_email = $1',
        [targetWardenEmail]
      );
      const newLocalId = Number(maxStuRes.rows[0].max_id) + 1;

      await client.query(
        'UPDATE cloud_students SET warden_email = $1, local_id = $2, room_local_id = $3 WHERE id = $4',
        [targetWardenEmail, newLocalId, targetRoom.local_id, db_id]
      );

      if (student.local_id && student.warden_email) {
        await client.query(
          'UPDATE cloud_face_embeddings SET warden_email = $1, student_local_id = $2 WHERE warden_email = $3 AND student_local_id = $4',
          [targetWardenEmail, newLocalId, student.warden_email, student.local_id]
        );
      }

      return {
        db_id: Number(db_id),
        warden_email: targetWardenEmail,
        local_id: newLocalId,
        room_local_id: targetRoom.local_id,
        room_name: targetRoom.name,
      };
    });

    res.json({ success: true, migrated: result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// --- Hostel Admins CRUD ---
app.get('/api/admin/hostel_admins', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT email, hostel_name FROM hostel_admins');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/hostel_admins', async (req, res) => {
  const { email, password, hostel_name } = req.body;
  try {
    await pool.query('INSERT INTO hostel_admins (email, password, hostel_name) VALUES ($1, $2, $3)', [
      email,
      password,
      hostel_name,
    ]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/hostel_admins/:email', async (req, res) => {
  const { password, hostel_name } = req.body;
  const email = req.params.email;
  try {
    if (password) {
      await pool.query('UPDATE hostel_admins SET password=$1, hostel_name=$2 WHERE email=$3', [
        password,
        hostel_name,
        email,
      ]);
    } else {
      await pool.query('UPDATE hostel_admins SET hostel_name=$1 WHERE email=$2', [hostel_name, email]);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/hostel_admins/:email', async (req, res) => {
  const email = req.params.email;
  try {
    await pool.query('DELETE FROM hostel_admins WHERE email=$1', [email]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Login Route ---
app.post('/api/admin/login', async (req, res) => {
  const { email, password } = req.body;
  if (email === 'admin@klu.ac.in' && password === 'admin@klu.ac.in') {
    return res.json({ success: true, role: 'super_admin', hostel_name: null });
  }

  try {
    const { rows } = await pool.query('SELECT * FROM hostel_admins WHERE email = $1 AND password = $2', [
      email,
      password,
    ]);
    const row = rows[0];
    if (row) {
      return res.json({ success: true, role: 'hostel_admin', hostel_name: row.hostel_name, email: row.email });
    }
    return res.status(401).json({ error: 'Invalid email or password' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}

module.exports = app;
