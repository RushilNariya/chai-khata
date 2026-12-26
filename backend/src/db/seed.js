const bcrypt = require('bcryptjs');
const db = require('./index');

const DEFAULT_MEMBERS = [
  { legacyUsername: 'member1', username: 'prince', name: 'Prince', role: 'admin', pin: '1234' },
  { legacyUsername: 'member2', username: 'aryan', name: 'Aryan', role: 'member', pin: '1234' },
  { legacyUsername: 'member3', username: 'darshil', name: 'Darshil', role: 'member', pin: '1234' },
  { legacyUsername: 'member4', username: 'jainik', name: 'Jainik', role: 'member', pin: '1234' },
  { legacyUsername: 'member5', username: 'rushil', name: 'Rushil', role: 'member', pin: '1234' },
  { legacyUsername: 'member6', username: 'shubham', name: 'Shubham', role: 'member', pin: '1234' },
];

/**
 * Idempotently seed the 6 member accounts (and migrate legacy member1..6 usernames if present).
 * Preserves existing user-updated PINs.
 */
async function seedMembers() {
  for (const m of DEFAULT_MEMBERS) {
    const existing = await db.get(
      'SELECT id FROM members WHERE username = ?',
      [m.username]
    );
    if (existing) continue;

    const legacy = await db.get(
      'SELECT id FROM members WHERE username = ?',
      [m.legacyUsername]
    );
    if (legacy) {
      await db.run(
        'UPDATE members SET username = ?, name = ?, role = ? WHERE id = ?',
        [m.username, m.name, m.role, legacy.id]
      );
      continue;
    }

    const pinHash = await bcrypt.hash(m.pin, 10);
    await db.run(
      'INSERT INTO members (username, name, role, pin_hash) VALUES (?, ?, ?, ?)',
      [m.username, m.name, m.role, pinHash]
    );
  }
}

module.exports = { seedMembers, DEFAULT_MEMBERS };
