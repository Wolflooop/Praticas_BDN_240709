import bcrypt from 'bcryptjs';

const ROUNDS = 12;

export function validatePassword(password: unknown): string {
  if (typeof password !== 'string') throw new Error('La contraseña es obligatoria');
  // bcrypt solo considera los primeros 72 bytes.
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('La contraseña debe tener entre 12 y 72 bytes');
  }
  return password;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ROUNDS);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (/^\$2[aby]\$/.test(stored)) return bcrypt.compare(password, stored);
  return false;
}

export function isLegacyMd5(stored: string): boolean {
  return /^[0-9a-fA-F]{32}$/.test(stored);
}
