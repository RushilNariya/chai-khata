const env = require('./config/env');
const db = require('./db');
const { initSchema } = require('./db/schema');
const { seedMembers } = require('./db/seed');
const { createApp } = require('./app');

async function startServer() {
  await db.init();
  await initSchema();
  await seedMembers();

  const app = createApp();
  app.listen(env.port, () => {
    console.log(
      `Chai Khata backend running on http://localhost:${env.port} (DB: ${db.type})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chai Khata backend:', err);
  process.exit(1);
});
