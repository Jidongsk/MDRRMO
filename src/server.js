// Local development / long-running host entry point.
// Vercel uses api/index.js instead, which exports the same app.
const config = require('./config');
const { pool, initDb } = require('./db');
const app = require('./app');

async function start() {
  const seeds = await initDb();

  const server = app.listen(config.port, () => {
    console.log('');
    console.log('  MDRRMO Assistance is running');
    console.log(`  Local: http://localhost:${config.port}`);
    console.log(`  Database: Supabase Postgres`);
    if (seeds.adminSeeded) {
      console.log('');
      console.log('  First run: a super admin account was created.');
      console.log(`  Username: ${config.adminUsername}`);
      console.log(`  Password: ${config.adminPassword}`);
      console.log('  Change this password in Super Admin > Settings after logging in.');
    }
    if (seeds.staffSeeded) {
      console.log('');
      console.log('  First run: an MDRRMO personnel account was created.');
      console.log(`  Username: ${config.staffUsername}`);
      console.log(`  Password: ${config.staffPassword}`);
      console.log('  MDRRMO personnel sign in at /admin/login and land on the personnel board.');
    }
    if (seeds.departmentHeadSeeded) {
      console.log('');
      console.log('  First run: a department-head account was created.');
      console.log(`  Username: ${config.departmentHeadUsername}`);
      console.log(`  Password: ${config.departmentHeadPassword}`);
      console.log('  Department heads sign in at /admin/login and land on read-only analytics.');
    }
    if (seeds.respondersSeeded.length > 0) {
      console.log('');
      console.log('  First run: agency responder accounts were created.');
      for (const account of seeds.respondersSeeded) {
        console.log(`  ${account.agency.toUpperCase()} username: ${account.username}`);
        console.log(`  ${account.agency.toUpperCase()} password: ${account.password}`);
      }
      console.log('  Agency responders sign in at /admin/login and land on their incident inbox.');
    }
    if (!config.isProduction && config.sessionSecret === 'dev-only-insecure-secret-change-me') {
      console.log('');
      console.log('  Note: using the development session secret. Set SESSION_SECRET in .env.');
    }
    console.log('');
  });

  function shutdown() {
    server.close(async () => {
      try {
        await pool.end();
      } catch (error) {
        console.error('Failed to close the database cleanly:', error.message);
      }
      process.exit(0);
    });
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Failed to start:', error);
  process.exit(1);
});
