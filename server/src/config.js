import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = fileURLToPath(new URL('../../', import.meta.url));
const envFile = resolve(projectDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile); // real environment variables win

const { env } = process;

/** Development (npm run dev) reads NAME_DEV, production (npm start) NAME_PROD; plain NAME is the fallback for both. */
export function loadConfig({ dev = false } = {}) {
  const forMode = (name) => env[`${name}_${dev ? 'DEV' : 'PROD'}`] || env[name];
  if (!env.APP_SECRET || env.APP_SECRET.length < 32) {
    throw new Error('APP_SECRET must be set in .env and be at least 32 characters long.');
  }
  const appUrl = forMode('APP_URL') || 'http://localhost:5173';
  return {
    host: env.HOST || '127.0.0.1',
    port: Number(env.PORT || 4000),
    appUrl,
    secureCookies: appUrl.startsWith('https:'),
    secret: env.APP_SECRET,
    db: {
      host: env.DB_HOST || '127.0.0.1',
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      ca: env.DB_SSL_CA ? readFileSync(resolve(projectDir, env.DB_SSL_CA), 'utf8') : undefined,
    },
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: forMode('GOOGLE_REDIRECT_URI'),
    },
    crm: { url: env.CRM_MCP_URL, database: env.CRM_DB_NAME ?? 'erdatabase' }, // empty: no login with CRM passwords
    whatsapp: { url: env.WHATSAPP_MCP_URL },
    ai: {
      defaultModel: env.AI_DEFAULT || 'openai',
      key: env.AI_KEY,
      model: env.AI_MODEL || 'gpt-6.2-sol',
      local: {
        url: env.AI_LOCAL_URL,
        key: env.AI_LOCAL_KEY || 'ollama',
        model: env.AI_LOCAL_MODEL,
        contextTokens: Number(env.AI_LOCAL_CONTEXT || 4096),
      },
    },
  };
}
