// Usage: node scripts/hash-password.mjs "the password"
// Prints a hash in the format the Worker checks (pbkdf2$iterations$salt$hash, base64).
// Use it to reset a login directly in D1 if every admin is locked out:
//   npx wrangler d1 execute DB --remote --command "UPDATE users SET password_hash='<hash>' WHERE email='you@example.com'"
import { webcrypto as crypto } from 'node:crypto';

export async function hashPassword(password, iterations = 100000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  const b64 = (u8) => Buffer.from(u8).toString('base64');
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('hash-password.mjs')) {
  const pw = process.argv[2];
  if (!pw) {
    console.error('Usage: node scripts/hash-password.mjs "password"');
    process.exit(1);
  }
  console.log(await hashPassword(pw));
}
