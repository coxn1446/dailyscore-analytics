import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const schemaPath = fileURLToPath(new URL('../schema.sql', import.meta.url));

export const databaseConfig = (env = process.env) => {
  const user = env.DB_USER;
  const password = env.DB_PASSWORD;
  const database = env.DB_DATABASE;
  if (!user || !password || !database) return null;
  const raw = env.DB_INSTANCE_UNIX_SOCKET || env.INSTANCE_CONNECTION_NAME || '';
  const socket = raw ? (raw.startsWith('/cloudsql/') ? raw : `/cloudsql/${raw}`) : '';
  const cloud = env.NODE_ENV === 'production' && socket;
  return {
    user,
    password,
    database,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: cloud ? 10000 : 5000,
    ...(cloud
      ? { host: socket }
      : { host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 5432) }),
  };
};

const SCHEMA_LOCK = 824017;

const applySchema = async (pool) => {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_LOCK]);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await client.query(readFileSync(schemaPath, 'utf8'));
        return;
      } catch (err) {
        if (err.code !== '40P01' || attempt === 3) throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [SCHEMA_LOCK]).catch(() => {});
    client.release();
  }
};

export const openDatabase = async (env = process.env) => {
  const config = databaseConfig(env);
  if (!config) return null;
  const pool = new Pool(config);
  await applySchema(pool);
  return pool;
};
