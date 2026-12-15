import type { RequestHandler } from 'express';
import { AppError } from '../http/errors.js';
import type { Actor } from './types.js';

export const BUSINESS_ROLES = [
  'superadmin',
  'admin',
  'seller',
  'buyer',
  'support',
  'common',
] as const;

export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export function currentActor(res: import('express').Response): Actor {
  const actor = res.locals.actor as Actor | undefined;
  if (!actor) throw new AppError(401, 'AUTH_REQUIRED', 'Se requiere autenticación');
  return actor;
}

export function optionalActor(res: import('express').Response): Actor | null {
  return (res.locals.actor as Actor | undefined) ?? null;
}

export function requireRoles(...roles: BusinessRole[]): RequestHandler {
  return (_req, res, next) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!actor) return next(new AppError(401, 'AUTH_REQUIRED', 'Se requiere autenticación'));
    if (!roles.includes(actor.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'El rol no permite esta operación'));
    }
    next();
  };
}

export function isPrivileged(actor: Actor): boolean {
  return actor.role === 'superadmin' || actor.role === 'admin';
}

export function isAdmin(actor: Actor): boolean {
  return actor.role === 'admin' || actor.role === 'superadmin';
}

export function canReadUser(actor: Actor, userId: number): boolean {
  return actor.id === userId || isAdmin(actor) || actor.role === 'support';
}

export function canManageUser(actor: Actor, userId: number): boolean {
  return actor.id === userId || isAdmin(actor);
}

export function ownsOrAdmin(actor: Actor, ownerId: number | null | undefined): boolean {
  return isAdmin(actor) || (ownerId !== null && ownerId !== undefined && actor.id === ownerId);
}
