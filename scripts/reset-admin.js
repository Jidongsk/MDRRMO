const path = require('path');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { db } = require('../src/db');

const accounts = [
  { username: config.adminUsername, password: config.adminPassword, role: 'admin' },
  { username: config.staffUsername, password: config.staffPassword, role: 'staff' },
  {
    username: config.departmentHeadUsername,
    password: config.departmentHeadPassword,
    role: 'department_head',
  },
];

for (const account of accounts) {
  const hash = bcrypt.hashSync(account.password, 12);
  const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(account.username);

  if (existing) {
    db.prepare('UPDATE admins SET password_hash = ?, role = ? WHERE id = ?')
      .run(hash, account.role, existing.id);
    console.log(`Password reset for ${account.role} "${account.username}".`);
  } else {
    db.prepare(
      'INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)'
    ).run(account.username, hash, account.role, new Date().toISOString());
    console.log(`Created ${account.role} "${account.username}".`);
  }
}

console.log('');
console.log(`Admin username: ${config.adminUsername}`);
console.log(`Admin password: ${config.adminPassword}`);
console.log(`Staff username: ${config.staffUsername}`);
console.log(`Staff password: ${config.staffPassword}`);
console.log(`Department head username: ${config.departmentHeadUsername}`);
console.log(`Department head password: ${config.departmentHeadPassword}`);
console.log(`Database: ${path.relative(config.root, config.databasePath)}`);
db.close();
