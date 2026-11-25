const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { db, initDb, pool } = require('../src/db');

const accounts = [
  { username: config.adminUsername, password: config.adminPassword, role: 'admin' },
  { username: config.staffUsername, password: config.staffPassword, role: 'staff' },
  {
    username: config.departmentHeadUsername,
    password: config.departmentHeadPassword,
    role: 'department_head',
  },
  { username: config.bfpUsername, password: config.bfpPassword, role: 'responder', agency: 'bfp' },
  { username: config.pnpUsername, password: config.pnpPassword, role: 'responder', agency: 'pnp' },
  {
    username: config.marineUsername,
    password: config.marinePassword,
    role: 'responder',
    agency: 'marine',
  },
];

// Optional: pass a username to reset only that account, e.g. `npm run reset-admin -- head`.
const only = process.argv[2];

async function main() {
  await initDb();

  for (const account of accounts) {
    if (only && account.username !== only) continue;
    const hash = bcrypt.hashSync(account.password, 12);
    const existing = await db.prepare('SELECT id FROM admins WHERE username = ?').get(account.username);
    const now = new Date().toISOString();

    if (existing) {
      await db.prepare('UPDATE admins SET password_hash = ?, role = ?, agency = ? WHERE id = ?')
        .run(hash, account.role, account.agency || null, existing.id);
      console.log(`Password reset for ${account.role} "${account.username}".`);
    } else {
      await db.prepare(`
        INSERT INTO admins (
          username, password_hash, role, agency, responder_seen_at, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        account.username,
        hash,
        account.role,
        account.agency || null,
        account.role === 'responder' ? now : null,
        now
      );
      console.log(`Created ${account.role} "${account.username}".`);
    }
  }

  console.log('');
  console.log(`Super admin username: ${config.adminUsername}`);
  console.log(`Super admin password: ${config.adminPassword}`);
  console.log(`MDRRMO personnel username: ${config.staffUsername}`);
  console.log(`MDRRMO personnel password: ${config.staffPassword}`);
  console.log(`Department head username: ${config.departmentHeadUsername}`);
  console.log(`Department head password: ${config.departmentHeadPassword}`);
  console.log(`BFP username: ${config.bfpUsername}`);
  console.log(`BFP password: ${config.bfpPassword}`);
  console.log(`PNP username: ${config.pnpUsername}`);
  console.log(`PNP password: ${config.pnpPassword}`);
  console.log(`MARINE username: ${config.marineUsername}`);
  console.log(`MARINE password: ${config.marinePassword}`);
  console.log('Database: Supabase Postgres');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
