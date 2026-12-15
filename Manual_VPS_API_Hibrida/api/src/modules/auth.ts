import { createHash } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { setAuditContext } from '../db/audit-context.js';
import type { PostgresStore } from '../db/postgres.js';
import { one, execute } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { currentRequestId } from '../http/request-context.js';
import { signJwt, verifyJwt } from '../security/jwt.js';
import { hashPassword, isLegacyMd5, verifyPassword } from '../security/password.js';
import { BUSINESS_ROLES, type BusinessRole } from '../security/rbac.js';
import type { Actor } from '../security/types.js';

interface IdentityRow {
  id: string | number;
  email: string;
  nick: string;
  status: boolean;
  password: string;
  role: string | null;
}

const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(1024),
  })
  .strict();

const registerSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(100),
    nick: z.string().trim().min(3).max(50),
    password: z.string().min(12).max(72),
  })
  .strict();

async function loadIdentity(pg: PostgresStore, by: { id?: number; email?: string }): Promise<IdentityRow | null> {
  const condition = by.id !== undefined ? 'u.id = :id' : 'lower(u.email) = lower(:email)';
  return one<IdentityRow>(
    pg,
    `SELECT u.id, u.email, u.nick, u.status, u.password, r.role
       FROM public.tb_users u
       LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
      WHERE ${condition}
      LIMIT 1`,
    by.id !== undefined ? { id: by.id } : { email: by.email },
  );
}

function toActor(identity: IdentityRow): Actor {
  if (!identity.role || !BUSINESS_ROLES.includes(identity.role as BusinessRole)) {
    throw new AppError(403, 'ROLE_NOT_ASSIGNED', 'La identidad no tiene un rol de negocio habilitado');
  }
  return {
    id: Number(identity.id),
    email: identity.email,
    nick: identity.nick,
    role: identity.role as BusinessRole,
  };
}

function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

/** Verifica el JWT si viene; un token presente pero inválido siempre produce 401. */
export function optionalAuth(pg: PostgresStore, env: Env): RequestHandler {
  return async (req, res, next) => {
    try {
      const token = bearerToken(req.header('authorization'));
      if (!token) return next();
      const claims = verifyJwt(token, env.JWT_SECRET);
      if (!claims) throw new AppError(401, 'INVALID_TOKEN', 'Token expirado o no válido');
      const identity = await loadIdentity(pg, { id: Number(claims.sub) });
      if (!identity || !identity.status) throw new AppError(401, 'SESSION_REVOKED', 'La sesión ya no está vigente');
      const actor = toActor(identity);
      if (actor.email !== claims.email || actor.role !== claims.role) {
        throw new AppError(401, 'SESSION_REVOKED', 'La sesión ya no está vigente');
      }
      res.locals.actor = actor;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Exige una identidad ya resuelta por `optionalAuth`. Se monta una sola vez y
 * todos los routers privados quedan detrás; las rutas públicas viven antes.
 */
export function requireAuth(_pg: PostgresStore, _env: Env): RequestHandler {
  return (_req, res, next) => {
    if (!res.locals.actor) return next(new AppError(401, 'AUTH_REQUIRED', 'Se requiere autenticación'));
    next();
  };
}

export function authenticationRouter(pg: PostgresStore, env: Env): Router {
  const router = Router();

  router.post('/auth/login', async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body ?? {});
      const identity = await loadIdentity(pg, { email: body.email });
      const now = new Date();
      let valid = false;
      let legacy = false;

      if (identity && identity.status) {
        if (isLegacyMd5(identity.password)) {
          legacy = true;
          if (env.AUTH_ALLOW_LEGACY_MD5) {
            valid = createHash('md5').update(body.password).digest('hex') === identity.password.toLowerCase();
          }
        } else {
          valid = await verifyPassword(body.password, identity.password);
        }
      }

      if (!identity || !identity.status || !valid) {
        throw new AppError(401, 'INVALID_LOGIN', 'Credenciales no válidas');
      }
      const actor = toActor(identity);

      if (legacy) {
        // Migración individual y perezosa: solo la identidad que acaba de
        // autenticarse; nunca se reescriben hashes de terceros.
        await execute(
          pg,
          `UPDATE public.tb_users
              SET password = :hash, last_update = CURRENT_TIMESTAMP
            WHERE id = :id AND password = :legacy`,
          { hash: await hashPassword(body.password), id: actor.id, legacy: identity.password },
        );
      }
      await execute(
        pg,
        'UPDATE public.tb_users SET last_login = :now WHERE id = :id',
        { now, id: actor.id },
      );

      res.locals.actor = actor;
      res.locals.auditActor = actor;
      const token = signJwt(
        { sub: String(actor.id), email: actor.email, role: actor.role },
        env.JWT_SECRET,
        env.JWT_TTL_SECONDS,
      );
      res.status(200).json({
        access_token: token,
        token_type: 'Bearer',
        expires_in: env.JWT_TTL_SECONDS,
        user: actor,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/register', async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body ?? {});
      const password = await hashPassword(body.password);
      const requestId = currentRequestId(res);
      const created = await pg.withTransaction(async (transaction) => {
        await setAuditContext(pg, transaction, null, requestId);
        const user = await one<{ id: number; email: string; nick: string }>(
          pg,
          `INSERT INTO public.tb_users(email, nick, password, status)
           VALUES (:email, :nick, :password, TRUE)
           RETURNING id, email, nick`,
          { email: body.email, nick: body.nick, password },
          transaction,
        );
        if (!user) throw new AppError(500, 'REGISTER_FAILED', 'No fue posible crear la cuenta');
        await execute(
          pg,
          `INSERT INTO public.api_user_roles(user_id, role, active)
           VALUES (:userId, 'common', TRUE)`,
          { userId: user.id },
          transaction,
        );
        return user;
      });
      res.locals.actor = {
        id: Number(created.id),
        email: created.email,
        nick: created.nick,
        role: 'common',
      } satisfies Actor;
      res.status(201).json({
        user: res.locals.actor,
        message: 'Cuenta creada con el rol common. Inicia sesión para obtener el JWT.',
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/auth/me', requireAuth(pg, env), (_req, res) => {
    res.json({ user: res.locals.actor });
  });

  return router;
}
