import { createHmac, timingSafeEqual } from 'node:crypto';

export const JWT_ISSUER = 'api-hibrida-ecommerce-utxj';

export interface JwtClaims {
  sub: string;
  email: string;
  role: string;
  iat: number;
  exp: number;
  iss: string;
}

function encode(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(input: string, secret: string): string {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

export function signJwt(
  input: Omit<JwtClaims, 'iat' | 'exp' | 'iss'>,
  secret: string,
  ttlSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    ...input,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    iss: JWT_ISSUER,
  });
  const unsigned = `${header}.${payload}`;
  return `${unsigned}.${signature(unsigned, secret)}`;
}

export function verifyJwt(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): JwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, receivedSignature] = parts;
  if (!headerPart || !payloadPart || !receivedSignature) return null;

  try {
    const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

    const expected = Buffer.from(signature(`${headerPart}.${payloadPart}`, secret));
    const received = Buffer.from(receivedSignature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

    const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as JwtClaims;
    if (!claims.sub || !claims.email || !claims.role || claims.iss !== JWT_ISSUER) return null;
    if (!Number.isInteger(claims.exp) || claims.exp <= nowSeconds) return null;
    if (!Number.isInteger(claims.iat) || claims.iat > nowSeconds + 60) return null;
    return claims;
  } catch {
    return null;
  }
}
