import { SignJWT, jwtVerify } from 'jose';
import type { Env } from './env';

export function now(): number {
  return Math.floor(Date.now() / 1000);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Six digits with no bias. 250 is the largest multiple of 10 that fits in a
// byte, so bytes above it are thrown away.
export function randomOtp(): string {
  let out = '';
  while (out.length < 6) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b >= 250) continue;
    out += String(b % 10);
  }
  return out;
}

// The token signing key. In production a missing or short key stops the API
// instead of signing tokens that anyone could forge.
function secret(env: Env): Uint8Array {
  const key = env.JWT_SECRET;
  const isProd = env.ENVIRONMENT === 'production';
  if (!key || key.length < 32) {
    if (isProd) throw new Error('JWT_SECRET must be set and at least 32 characters long');
    return new TextEncoder().encode('dev-only-secret-not-for-production-use');
  }
  return new TextEncoder().encode(key);
}

// tokenVersion is copied from the user row. "Sign out everywhere" bumps the row,
// so every older token stops working.
export async function signToken(env: Env, userId: string, tokenVersion = 0): Promise<string> {
  return await new SignJWT({ tv: tokenVersion })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(secret(env));
}

export type TokenPayload = { userId: string; tokenVersion: number };

export async function verifyToken(env: Env, token: string): Promise<TokenPayload | null> {
  try {
    // Only HS256 is accepted. This blocks the "alg: none" attack.
    const { payload } = await jwtVerify(token, secret(env), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string') return null;
    return {
      userId: payload.sub,
      tokenVersion: typeof payload.tv === 'number' ? payload.tv : 0,
    };
  } catch {
    return null;
  }
}
