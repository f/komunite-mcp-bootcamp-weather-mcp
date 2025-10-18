import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize SQLite database
const db = new Database(path.join(__dirname, 'weather.db'));

// Enable foreign keys
db.pragma('foreign_keys = ON');

// Initialize database schema
function initDatabase() {
  // Create users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      auth_token TEXT UNIQUE NOT NULL,
      name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create locations table
  db.exec(`
    CREATE TABLE IF NOT EXISTS locations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      location_name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, label)
    )
  `);

  console.log('✅ Database initialized');
}

// User management functions
export function createUser(name = 'Default User') {
  const userId = randomUUID();
  const authToken = randomUUID();
  
  const stmt = db.prepare('INSERT INTO users (id, auth_token, name) VALUES (?, ?, ?)');
  stmt.run(userId, authToken, name);
  
  return { userId, authToken };
}

export function getUserByToken(authToken) {
  const stmt = db.prepare('SELECT * FROM users WHERE auth_token = ?');
  return stmt.get(authToken);
}

// Location management functions
export function addLocation(userId, label, locationName) {
  const locationId = randomUUID();
  
  const stmt = db.prepare(
    'INSERT INTO locations (id, user_id, label, location_name) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(user_id, label) DO UPDATE SET location_name = excluded.location_name'
  );
  
  try {
    stmt.run(locationId, userId, label.toLowerCase(), locationName);
    return { success: true, locationId, label: label.toLowerCase(), locationName };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export function getUserLocations(userId) {
  const stmt = db.prepare('SELECT * FROM locations WHERE user_id = ? ORDER BY created_at DESC');
  return stmt.all(userId);
}

export function getLocationByLabel(userId, label) {
  const stmt = db.prepare('SELECT * FROM locations WHERE user_id = ? AND label = ?');
  return stmt.get(userId, label.toLowerCase());
}

export function deleteLocation(userId, label) {
  const stmt = db.prepare('DELETE FROM locations WHERE user_id = ? AND label = ?');
  const result = stmt.run(userId, label.toLowerCase());
  return result.changes > 0;
}

export function deleteAllLocations(userId) {
  const stmt = db.prepare('DELETE FROM locations WHERE user_id = ?');
  const result = stmt.run(userId);
  return result.changes;
}

// Initialize the database on module load
initDatabase();

export default db;
