const bcrypt = require('bcryptjs');
const db = require('./index');

const DEFAULT_MEMBERS = [
  { legacyUsername: 'member1', username: 'prince', name: 'Prince', role: 'admin', familyRole: 'owner', pin: '1234' },
  { legacyUsername: 'member2', username: 'aryan', name: 'Aryan', role: 'member', familyRole: 'member', pin: '1234' },
  { legacyUsername: 'member3', username: 'darshil', name: 'Darshil', role: 'member', familyRole: 'member', pin: '1234' },
  { legacyUsername: 'member4', username: 'jainik', name: 'Jainik', role: 'member', familyRole: 'member', pin: '1234' },
  { legacyUsername: 'member5', username: 'rushil', name: 'Rushil', role: 'member', familyRole: 'member', pin: '1234' },
  { legacyUsername: 'member6', username: 'shubham', name: 'Shubham', role: 'member', familyRole: 'member', pin: '1234' },
];

/**
 * Idempotently seed the default family and 6 member accounts.
 * Preserves existing accounts, PIN hashes, and opening balances.
 */
async function seedMembers() {
  let family = await db.get('SELECT id FROM families ORDER BY id ASC LIMIT 1');
  if (!family) {
    const info = await db.run('INSERT INTO families (name) VALUES (?)', [
      'Chai Khata Family',
    ]);
    family = { id: info.lastInsertRowid };
  }

  for (const m of DEFAULT_MEMBERS) {
    let member = await db.get('SELECT id FROM members WHERE username = ?', [
      m.username,
    ]);

    if (!member) {
      const legacy = await db.get('SELECT id FROM members WHERE username = ?', [
        m.legacyUsername,
      ]);
      if (legacy) {
        await db.run(
          'UPDATE members SET username = ?, name = ?, role = ? WHERE id = ?',
          [m.username, m.name, m.role, legacy.id]
        );
        member = { id: legacy.id };
      } else {
        const pinHash = await bcrypt.hash(m.pin, 10);
        const info = await db.run(
          'INSERT INTO members (username, name, role, pin_hash) VALUES (?, ?, ?, ?)',
          [m.username, m.name, m.role, pinHash]
        );
        member = { id: info.lastInsertRowid };
      }
    }

    const link = await db.get(
      'SELECT id FROM family_members WHERE family_id = ? AND member_id = ?',
      [family.id, member.id]
    );
    if (!link) {
      await db.run(
        'INSERT INTO family_members (family_id, member_id, role) VALUES (?, ?, ?)',
        [family.id, member.id, m.familyRole]
      );
    }
  }
}

module.exports = { seedMembers, DEFAULT_MEMBERS };
