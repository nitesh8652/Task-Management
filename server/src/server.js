import { createApp } from './app.js';
import { loadConfig } from './config.js';

const CALENDAR_RETRY_MS = 15_000;
const CALENDAR_PULL_MS = 60_000;

const DB_HELP = {
  ER_ACCESS_DENIED_ERROR: 'MySQL rejected DB_USER / DB_PASSWORD. Run server/src/database/setup.sql as root (see SETUP.md).',
  ER_DBACCESS_DENIED_ERROR: 'This MySQL user may not use DB_NAME. Run server/src/database/setup.sql as root (see SETUP.md).',
  ER_BAD_DB_ERROR: 'The database in DB_NAME does not exist. Run server/src/database/setup.sql as root (see SETUP.md).',
  HANDSHAKE_SSL_ERROR: 'The MySQL server certificate could not be verified. Copy its ca.pem here and set DB_SSL_CA (see SETUP.md).',
  ECONNREFUSED: 'MySQL is not running at DB_HOST:DB_PORT.',
};

const config = loadConfig({ dev: process.argv.includes('--dev') });
const { app, db, calendarService } = createApp(config);

try {
  await db.migrate();
} catch (err) {
  console.error(`Could not start: ${DB_HELP[err.code] ?? err.message}`);
  process.exit(1);
}

app.listen(config.port, config.host, (err) => {
  if (err) {
    console.error(`Could not start: ${err.message}`);
    process.exit(1);
  }
  console.log(`API ready on http://localhost:${config.port}, open the app at ${config.appUrl}`);
});
calendarService.kick();
setInterval(calendarService.kick, CALENDAR_RETRY_MS);
setInterval(calendarService.pullAll, CALENDAR_PULL_MS);
