import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const geoip = require('geoip-lite');

const stripMapped = (value) => {
  const text = String(value || '').trim();
  if (text.startsWith('::ffff:')) return text.slice(7);
  return text;
};

export const clientIp = (req) => {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return stripMapped(forwarded.split(',')[0]);
  }
  return stripMapped(req?.socket?.remoteAddress || '');
};

export const placeFromIp = (ip) => {
  const address = stripMapped(ip);
  if (!address) return { country: null, city: null };
  const found = geoip.lookup(address);
  if (!found) return { country: null, city: null };
  return {
    country: found.country || null,
    city: found.city || null,
  };
};

export const placeFromRequest = (req) => placeFromIp(clientIp(req));
