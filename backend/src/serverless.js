const serverless = require('serverless-http');
const db = require('./db');
const { initSchema } = require('./db/schema');
const { seedMembers } = require('./db/seed');
const { createApp } = require('./app');

let cachedHandler = null;
let initPromise = null;

async function getHandler() {
  if (!initPromise) {
    initPromise = (async () => {
      await db.init();
      await initSchema();
      await seedMembers();
      const app = createApp();
      cachedHandler = serverless(app);
    })();
  }
  await initPromise;
  return cachedHandler;
}

module.exports = async (event, context) => {
  const handler = await getHandler();
  return handler(event, context);
};
