import { Router } from 'express';
import { z } from 'zod';
import { setAuditContext } from '../db/audit-context.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination, positiveId } from '../http/pagination.js';
import { currentRequestId } from '../http/request-context.js';
import { hashPassword } from '../security/password.js';
import {
  BUSINESS_ROLES,
  canManageUser,
  canReadUser,
  isAdmin,
  isPrivileged,
  requireRoles,
  type BusinessRole,
} from '../security/rbac.js';
import type { Actor } from '../security/types.js';
import {
  actor,
  assertProduct,
  assertUser,
  idParam,
  integer,
  money,
  optionalText,
  parseBody,
  requiredText,
  sendAsync,
} from './common.js';

const emailSchema = z.string().trim().toLowerCase().email().max(100);
const roleSchema = z.enum(BUSINESS_ROLES);

const createUserSchema = z
  .object({
    email: emailSchema,
    nick: z.string().trim().min(3).max(50),
    password: z.string().min(12).max(72),
    role: roleSchema.default('common'),
  })
  .strict();

const patchUserSchema = z
  .object({
    email: emailSchema.optional(),
    nick: z.string().trim().min(3).max(50).optional(),
    status: z.boolean().optional(),
  })
  .strict();

const personSchema = z
  .object({
    courtesy_title: z.string().trim().max(20).nullable().optional(),
    given_names: z.string().trim().min(1).max(150),
    family_names: z.string().trim().max(150).nullable().optional(),
    birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    gender: z.enum(['Hombre', 'Mujer', 'Prefiero no decirlo']).default('Prefiero no decirlo'),
    country_code: z.string().trim().length(2).nullable().optional(),
    phone: z.string().trim().max(25).nullable().optional(),
    status: z.boolean().optional(),
  })
  .strict();

const personPatchSchema = z
  .object({
    courtesy_title: z.string().trim().max(20).nullable().optional(),
    given_names: z.string().trim().min(1).max(150).optional(),
    family_names: z.string().trim().max(150).nullable().optional(),
    birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    gender: z.enum(['Hombre', 'Mujer', 'Prefiero no decirlo']).optional(),
    country_code: z.string().trim().length(2).nullable().optional(),
    phone: z.string().trim().max(25).nullable().optional(),
    status: z.boolean().optional(),
  })
  .strict();

const addressSchema = z
  .object({
    address_label: z.string().trim().min(1).max(100),
    recipient_name: z.string().trim().max(150).nullable().optional(),
    recipient_phone: z.string().trim().max(25).nullable().optional(),
    delivery_instructions: z.string().trim().max(500).nullable().optional(),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    is_default: z.boolean().default(false),
  })
  .strict();

const addressPatchSchema = z
  .object({
    address_label: z.string().trim().min(1).max(100).optional(),
    recipient_name: z.string().trim().max(150).nullable().optional(),
    recipient_phone: z.string().trim().max(25).nullable().optional(),
    delivery_instructions: z.string().trim().max(500).nullable().optional(),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    is_default: z.boolean().optional(),
  })
  .strict();

const componentSchema = z
  .object({
    value: z.string().trim().min(1).max(255),
    component_type: z.string().trim().min(1).max(50),
    address_sup_id: z.number().int().positive().nullable().optional(),
  })
  .strict();

const paymentMethodSchema = z
  .object({
    payment_method_type_id: z.number().int().positive(),
    payment_method_id: z.number().int().positive(),
    provider: z.string().trim().min(1).max(60),
    provider_method_ref: z.string().trim().min(1).max(255),
    label: z.string().trim().max(100).nullable().optional(),
    last_four: z.string().regex(/^\d{4}$/).nullable().optional(),
    coupon_balance: z.coerce.number().min(0).nullable().optional(),
    is_default: z.boolean().default(false),
  })
  .strict();

const cartItemSchema = z
  .object({
    product_id: z.number().int().positive(),
    provider_id: z.number().int().positive(),
    quantity: z.number().int().min(1).max(10000),
  })
  .strict();

const paymentMethodPatchSchema = paymentMethodSchema.partial().extend({
  is_default: z.boolean().optional(),
});

function ensureSelfOrAdmin(current: Actor, userId: number): void {
  if (!canManageUser(current, userId)) throw new AppError(403, 'FORBIDDEN', 'No puedes administrar este recurso');
}

function ensureReadable(current: Actor, userId: number): void {
  if (!canReadUser(current, userId)) throw new AppError(404, 'NOT_FOUND', 'Recurso no encontrado');
}

export function usersRouter(pg: PostgresStore): Router {
  const router = Router();

  router.post('/users', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(createUserSchema, req.body);
    if (body.role === 'superadmin' && current.role !== 'superadmin') {
      throw new AppError(403, 'ROLE_ASSIGNMENT_DENIED', 'Solo superadmin puede asignar el rol superadmin');
    }
    if (body.role === 'admin' && current.role !== 'superadmin') {
      throw new AppError(403, 'ROLE_ASSIGNMENT_DENIED', 'Solo superadmin puede asignar el rol admin');
    }
    const password = await hashPassword(body.password);
    const created = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const user = await one<{ id: number; email: string; nick: string; status: boolean }>(
        pg,
        `INSERT INTO public.tb_users(email, nick, password, status)
         VALUES (:email, :nick, :password, TRUE)
         RETURNING id, email, nick, status`,
        { email: body.email, nick: body.nick, password },
        transaction,
      );
      if (!user) throw new AppError(500, 'USER_CREATE_FAILED', 'No fue posible crear el usuario');
      await execute(
        pg,
        `INSERT INTO public.api_user_roles(user_id, role, active, assigned_by)
         VALUES (:userId, :role, TRUE, :assignedBy)`,
        { userId: user.id, role: body.role, assignedBy: current.id },
        transaction,
      );
      return user;
    });
    res.status(201).json({ user: { ...created, role: body.role } });
  }));

  router.get('/users', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const { page, limit, offset } = pageParams(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const role = typeof req.query.role === 'string' && req.query.role ? String(req.query.role) : '';
    const active = req.query.status === undefined ? null : String(req.query.status) === 'true';
    if (role && !BUSINESS_ROLES.includes(role as BusinessRole)) {
      throw new AppError(422, 'INVALID_ROLE', 'Rol no reconocido');
    }
    const data = await rows(
      pg,
      `SELECT u.id, u.email, u.nick, u.status, u.creation_date, u.last_login, r.role
         FROM public.tb_users u
         LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
        WHERE (:search = '' OR u.email ILIKE :pattern OR u.nick ILIKE :pattern)
          AND (:role = '' OR r.role = :role)
          AND (:active IS NULL OR u.status = :active)
        ORDER BY u.id ASC LIMIT :limit OFFSET :offset`,
      { search, pattern: `%${search}%`, role, active, limit, offset },
    );
    const total = await one<{ count: string }>(
      pg,
      `SELECT COUNT(*)::text AS count
         FROM public.tb_users u
         LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
        WHERE (:search = '' OR u.email ILIKE :pattern OR u.nick ILIKE :pattern)
          AND (:role = '' OR r.role = :role)
          AND (:active IS NULL OR u.status = :active)`,
      { search, pattern: `%${search}%`, role, active },
    );
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.get('/users/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const user = await one(
      pg,
      `SELECT u.id, u.email, u.nick, u.status, u.creation_date, u.last_update, u.last_login, r.role
         FROM public.tb_users u
         LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
        WHERE u.id = :id LIMIT 1`,
      { id: userId },
    );
    if (!user) throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado');
    res.json({ user });
  }));

  router.patch('/users/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(patchUserSchema, req.body);
    if ((body.email !== undefined || body.status !== undefined) && !isAdmin(current)) {
      throw new AppError(403, 'FIELD_NOT_ALLOWED', 'Solo administración puede cambiar correo o estado');
    }
    const fields: string[] = [];
    const replacements: Record<string, unknown> = { id: userId };
    if (body.nick !== undefined) {
      fields.push('nick = :nick');
      replacements.nick = body.nick;
    }
    if (body.email !== undefined) {
      fields.push('email = :email');
      replacements.email = body.email;
    }
    if (body.status !== undefined) {
      if (current.id === userId && body.status === false) {
        throw new AppError(409, 'SELF_DEACTIVATION', 'No se permite desactivar la propia identidad');
      }
      fields.push('status = :status');
      replacements.status = body.status;
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_users SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, email, nick, status, last_update`,
        replacements,
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado');
    res.json({ user: updated });
  }));

  router.patch('/users/:id/role', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const body = parseBody(z.object({ role: roleSchema }).strict(), req.body);
    if (body.role === 'superadmin' && current.role !== 'superadmin') {
      throw new AppError(403, 'ROLE_ASSIGNMENT_DENIED', 'Solo superadmin puede asignar superadmin');
    }
    const target = await one<{ role: string }>(
      pg,
      'SELECT role FROM public.api_user_roles WHERE user_id = :userId AND active = TRUE',
      { userId },
    );
    if (target?.role === 'superadmin' && current.role !== 'superadmin') {
      throw new AppError(403, 'ROLE_ASSIGNMENT_DENIED', 'Admin no puede modificar a superadmin');
    }
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.api_user_roles
            SET role = :role, assigned_by = :assignedBy, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = :userId AND active = TRUE
          RETURNING user_id, role, updated_at`,
        { role: body.role, assignedBy: current.id, userId },
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'ROLE_NOT_FOUND', 'No existe asignación de rol para el usuario');
    res.json({ assignment: updated });
  }));

  router.delete('/users/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (current.id === userId) throw new AppError(409, 'SELF_DEACTIVATION', 'No se permite desactivar la propia identidad');
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_users SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: userId },
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado');
    res.status(204).end();
  }));

  // ------------------------------ Persona ----------------------------------
  router.get('/users/:id/person', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const person = await one(
      pg,
      `SELECT person_id, user_id, courtesy_title, given_names, family_names, birth_date,
              gender, country_code, phone, status, creation_date, last_update
         FROM public.tb_people WHERE user_id = :userId LIMIT 1`,
      { userId },
    );
    if (!person) throw new AppError(404, 'NOT_FOUND', 'Datos personales no encontrados');
    res.json({ person });
  }));

  router.put('/users/:id/person', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(personSchema, req.body);
    await assertUser(pg, userId, false);
    const person = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tb_people
           (user_id, courtesy_title, given_names, family_names, birth_date, gender, country_code, phone, status)
         VALUES (:userId, :courtesyTitle, :givenNames, :familyNames, :birthDate, :gender, :countryCode, :phone, TRUE)
         ON CONFLICT (user_id) DO UPDATE SET
           courtesy_title = EXCLUDED.courtesy_title,
           given_names = EXCLUDED.given_names,
           family_names = EXCLUDED.family_names,
           birth_date = EXCLUDED.birth_date,
           gender = EXCLUDED.gender,
           country_code = EXCLUDED.country_code,
           phone = EXCLUDED.phone,
           status = TRUE,
           last_update = CURRENT_TIMESTAMP
         RETURNING person_id, user_id, courtesy_title, given_names, family_names, birth_date,
                   gender, country_code, phone, status`,
        {
          userId,
          courtesyTitle: body.courtesy_title ?? null,
          givenNames: body.given_names,
          familyNames: body.family_names ?? null,
          birthDate: body.birth_date ?? null,
          gender: body.gender,
          countryCode: body.country_code ?? null,
          phone: body.phone ?? null,
        },
        transaction,
      );
    });
    res.json({ person });
  }));

  router.patch('/users/:id/person', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(personPatchSchema, req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { userId };
    const mapping: Record<string, string> = {
      courtesy_title: 'courtesy_title',
      given_names: 'given_names',
      family_names: 'family_names',
      birth_date: 'birth_date',
      gender: 'gender',
      country_code: 'country_code',
      phone: 'phone',
      status: 'status',
    };
    for (const [key, column] of Object.entries(mapping)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const person = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_people SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId RETURNING person_id, user_id, given_names, status`,
        values,
        transaction,
      );
    });
    if (!person) throw new AppError(404, 'NOT_FOUND', 'Datos personales no encontrados');
    res.json({ person });
  }));

  router.delete('/users/:id/person', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_people SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId AND status = TRUE RETURNING person_id`,
        { userId },
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Datos personales no encontrados');
    res.status(204).end();
  }));

  // --------------------------- Domicilios SQL ------------------------------
  router.get('/users/:id/sql-addresses', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const { page, limit, offset } = pageParams(req);
    const data = await rows(
      pg,
      `SELECT id, user_id, address_label, recipient_name, recipient_phone, delivery_instructions,
              latitude, longitude, is_default, status, creation_date, last_update
         FROM public.tb_user_addresses
        WHERE user_id = :userId AND status = TRUE
        ORDER BY is_default DESC, id ASC LIMIT :limit OFFSET :offset`,
      { userId, limit, offset },
    );
    const total = await one<{ count: string }>(
      pg,
      'SELECT COUNT(*)::text AS count FROM public.tb_user_addresses WHERE user_id = :userId AND status = TRUE',
      { userId },
    );
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.post('/users/:id/sql-addresses', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    await assertUser(pg, userId);
    const body = parseBody(addressSchema, req.body);
    const address = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      if (body.is_default) {
        await execute(
          pg,
          'UPDATE public.tb_user_addresses SET is_default = FALSE, last_update = CURRENT_TIMESTAMP WHERE user_id = :userId AND is_default = TRUE',
          { userId },
          transaction,
        );
      }
      return one(
        pg,
        `INSERT INTO public.tb_user_addresses
           (user_id, address_label, recipient_name, recipient_phone, delivery_instructions,
            latitude, longitude, is_default, status)
         VALUES (:userId, :label, :recipientName, :recipientPhone, :instructions,
                 :latitude, :longitude, :isDefault, TRUE)
         RETURNING id, user_id, address_label, recipient_name, recipient_phone,
                   delivery_instructions, latitude, longitude, is_default, status`,
        {
          userId,
          label: body.address_label,
          recipientName: body.recipient_name ?? null,
          recipientPhone: body.recipient_phone ?? null,
          instructions: body.delivery_instructions ?? null,
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          isDefault: body.is_default,
        },
        transaction,
      );
    });
    res.status(201).json({ address });
  }));

  router.get('/users/:id/sql-addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    ensureReadable(current, userId);
    const address = await one(
      pg,
      `SELECT id, user_id, address_label, recipient_name, recipient_phone, delivery_instructions,
              latitude, longitude, is_default, status, creation_date, last_update
         FROM public.tb_user_addresses
        WHERE id = :addressId AND user_id = :userId AND status = TRUE`,
      { addressId, userId },
    );
    if (!address) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.json({ address });
  }));

  router.patch('/users/:id/sql-addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(addressPatchSchema, req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { addressId, userId };
    const mapping: Record<string, string> = {
      address_label: 'address_label',
      recipient_name: 'recipient_name',
      recipient_phone: 'recipient_phone',
      delivery_instructions: 'delivery_instructions',
      latitude: 'latitude',
      longitude: 'longitude',
    };
    for (const [key, column] of Object.entries(mapping)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (body.is_default !== undefined) {
      fields.push('is_default = :isDefault');
      values.isDefault = body.is_default;
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const address = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      if (body.is_default === true) {
        await execute(
          pg,
          'UPDATE public.tb_user_addresses SET is_default = FALSE, last_update = CURRENT_TIMESTAMP WHERE user_id = :userId AND id <> :addressId AND is_default = TRUE',
          { userId, addressId },
          transaction,
        );
      }
      return one(
        pg,
        `UPDATE public.tb_user_addresses SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :addressId AND user_id = :userId AND status = TRUE
          RETURNING id, user_id, address_label, is_default, status`,
        values,
        transaction,
      );
    });
    if (!address) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.json({ address });
  }));

  router.delete('/users/:id/sql-addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_user_addresses
            SET status = FALSE, is_default = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :addressId AND user_id = :userId AND status = TRUE
          RETURNING id`,
        { addressId, userId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.status(204).end();
  }));

  // --------------------- Componentes de domicilio --------------------------
  router.get('/users/:id/sql-addresses/:addressId/components', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    ensureReadable(current, userId);
    const address = await one<{ id: number }>(
      pg,
      'SELECT id FROM public.tb_user_addresses WHERE id = :addressId AND user_id = :userId AND status = TRUE',
      { addressId, userId },
    );
    if (!address) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    const data = await rows(
      pg,
      `SELECT id, address_id, value, component_type, address_sup_id, status, creation_date, last_update
         FROM public.tbd_address_components
        WHERE address_id = :addressId AND status = TRUE
        ORDER BY id ASC`,
      { addressId },
    );
    res.json({ data });
  }));

  router.post('/users/:id/sql-addresses/:addressId/components', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(componentSchema, req.body);
    const component = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const address = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_user_addresses WHERE id = :addressId AND user_id = :userId AND status = TRUE',
        { addressId, userId },
        transaction,
      );
      if (!address) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
      if (body.address_sup_id) {
        const parent = await one<{ id: number }>(
          pg,
          'SELECT id FROM public.tbd_address_components WHERE id = :parentId AND address_id = :addressId AND status = TRUE',
          { parentId: body.address_sup_id, addressId },
          transaction,
        );
        if (!parent) throw new AppError(422, 'PARENT_INVALID', 'El componente superior no pertenece al domicilio');
      }
      return one(
        pg,
        `INSERT INTO public.tbd_address_components(address_id, value, component_type, address_sup_id, status)
         VALUES (:addressId, :value, :componentType, :parentId, TRUE)
         RETURNING id, address_id, value, component_type, address_sup_id, status`,
        {
          addressId,
          value: body.value,
          componentType: body.component_type,
          parentId: body.address_sup_id ?? null,
        },
        transaction,
      );
    });
    res.status(201).json({ component });
  }));

  router.patch('/users/:id/sql-addresses/:addressId/components/:componentId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    const componentId = idParam(req.params.componentId, 'componentId');
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(componentSchema.partial().strict(), req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { componentId, addressId };
    if (body.value !== undefined) {
      fields.push('value = :value');
      values.value = body.value;
    }
    if (body.component_type !== undefined) {
      fields.push('component_type = :componentType');
      values.componentType = body.component_type;
    }
    if (body.address_sup_id !== undefined) {
      fields.push('address_sup_id = :parentId');
      values.parentId = body.address_sup_id;
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const component = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_address_components SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :componentId AND address_id = :addressId AND status = TRUE
          RETURNING id, address_id, value, component_type, address_sup_id, status`,
        values,
        transaction,
      );
    });
    if (!component) throw new AppError(404, 'NOT_FOUND', 'Componente no encontrado');
    res.json({ component });
  }));

  router.delete('/users/:id/sql-addresses/:addressId/components/:componentId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const addressId = idParam(req.params.addressId, 'addressId');
    const componentId = idParam(req.params.componentId, 'componentId');
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_address_components
            SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :componentId AND address_id = :addressId AND status = TRUE
          RETURNING id`,
        { componentId, addressId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Componente no encontrado');
    res.status(204).end();
  }));

  // ------------------------ Métodos de pago del usuario --------------------
  router.get('/users/:id/payment-methods', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const data = await rows(
      pg,
      `SELECT id, user_id, payment_method_type_id, payment_method_id, provider,
              provider_method_ref, label, last_four, coupon_balance, is_default, status
         FROM public.tbd_user_payment_methods
        WHERE user_id = :userId AND status = TRUE
        ORDER BY is_default DESC, id ASC`,
      { userId },
    );
    res.json({ data });
  }));

  router.post('/users/:id/payment-methods', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(paymentMethodSchema, req.body);
    const method = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      await assertUser(pg, userId);
      const catalog = await one<{ id: number }>(
        pg,
        `SELECT id FROM public.tb_payment_methods
          WHERE id = :paymentMethodId AND payment_method_type_id = :typeId AND status = TRUE`,
        { paymentMethodId: body.payment_method_id, typeId: body.payment_method_type_id },
        transaction,
      );
      if (!catalog) throw new AppError(422, 'PAYMENT_METHOD_INVALID', 'El método de pago no coincide con el tipo indicado');
      if (body.is_default) {
        await execute(
          pg,
          'UPDATE public.tbd_user_payment_methods SET is_default = FALSE, last_update = CURRENT_TIMESTAMP WHERE user_id = :userId AND is_default = TRUE',
          { userId },
          transaction,
        );
      }
      return one(
        pg,
        `INSERT INTO public.tbd_user_payment_methods
           (user_id, payment_method_type_id, payment_method_id, provider, provider_method_ref,
            label, last_four, coupon_balance, is_default, status)
         VALUES (:userId, :typeId, :paymentMethodId, :provider, :providerRef,
                 :label, :lastFour, :couponBalance, :isDefault, TRUE)
         RETURNING id, user_id, payment_method_type_id, payment_method_id, provider,
                   label, last_four, coupon_balance, is_default, status`,
        {
          userId,
          typeId: body.payment_method_type_id,
          paymentMethodId: body.payment_method_id,
          provider: body.provider,
          providerRef: body.provider_method_ref,
          label: body.label ?? null,
          lastFour: body.last_four ?? null,
          couponBalance: body.coupon_balance ?? null,
          isDefault: body.is_default,
        },
        transaction,
      );
    });
    res.status(201).json({ payment_method: method });
  }));

  router.patch('/users/:id/payment-methods/:methodId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const methodId = idParam(req.params.methodId, 'methodId');
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(paymentMethodPatchSchema, req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { methodId, userId };
    const mapping: Record<string, string> = {
      provider: 'provider',
      provider_method_ref: 'provider_method_ref',
      label: 'label',
      last_four: 'last_four',
      coupon_balance: 'coupon_balance',
      is_default: 'is_default',
    };
    for (const [key, column] of Object.entries(mapping)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const method = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      if (body.is_default === true) {
        await execute(
          pg,
          'UPDATE public.tbd_user_payment_methods SET is_default = FALSE, last_update = CURRENT_TIMESTAMP WHERE user_id = :userId AND id <> :methodId AND is_default = TRUE',
          { userId, methodId },
          transaction,
        );
      }
      return one(
        pg,
        `UPDATE public.tbd_user_payment_methods SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :methodId AND user_id = :userId AND status = TRUE
          RETURNING id, user_id, label, last_four, is_default, status`,
        values,
        transaction,
      );
    });
    if (!method) throw new AppError(404, 'NOT_FOUND', 'Método de pago no encontrado');
    res.json({ payment_method: method });
  }));

  router.delete('/users/:id/payment-methods/:methodId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const methodId = idParam(req.params.methodId, 'methodId');
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_user_payment_methods
            SET status = FALSE, is_default = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :methodId AND user_id = :userId AND status = TRUE
          RETURNING id`,
        { methodId, userId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Método de pago no encontrado');
    res.status(204).end();
  }));

  // ------------------------------ Wishlist ---------------------------------
  router.get('/users/:id/wishlist', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const data = await rows(
      pg,
      `SELECT w.user_id, w.product_id, w.status, w.creation_date, p.sku, p.name, p.current_price, p.current_stock
         FROM public.tbd_users_wishlist_products w
         JOIN public.tb_products p ON p.id = w.product_id
        WHERE w.user_id = :userId AND w.status = TRUE AND p.status = TRUE
        ORDER BY w.creation_date DESC`,
      { userId },
    );
    res.json({ data });
  }));

  router.post('/users/:id/wishlist', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(z.object({ product_id: z.number().int().positive() }).strict(), req.body);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      await assertUser(pg, userId);
      await assertProduct(pg, body.product_id);
      return one(
        pg,
        `INSERT INTO public.tbd_users_wishlist_products(user_id, product_id, status)
         VALUES (:userId, :productId, TRUE)
         ON CONFLICT (user_id, product_id)
         DO UPDATE SET status = TRUE, last_update = CURRENT_TIMESTAMP
         RETURNING user_id, product_id, status, creation_date`,
        { userId, productId: body.product_id },
        transaction,
      );
    });
    res.status(201).json({ wishlist_item: item });
  }));

  router.delete('/users/:id/wishlist/:productId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const productId = idParam(req.params.productId, 'productId');
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_users_wishlist_products
            SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId AND product_id = :productId AND status = TRUE
          RETURNING user_id, product_id`,
        { userId, productId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado en la lista de deseos');
    res.status(204).end();
  }));

  // -------------------------------- Carrito --------------------------------
  router.get('/users/:id/cart', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const cart = await one(
      pg,
      `SELECT id, user_id, status, creation_date, last_update
         FROM public.tb_carts WHERE user_id = :userId AND status = TRUE LIMIT 1`,
      { userId },
    );
    if (!cart) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
    const items = await rows(
      pg,
      `SELECT i.cart_id, i.provider_id, i.product_id, i.quantity, i.creation_date, i.last_update,
              p.sku, p.name, p.current_price, p.current_stock
         FROM public.tbd_cart_items i
         JOIN public.tb_products p ON p.id = i.product_id
        WHERE i.cart_id = :cartId
        ORDER BY i.creation_date ASC`,
      { cartId: (cart as { id: number }).id },
    );
    res.json({ cart, items });
  }));

  router.post('/users/:id/cart', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const cart = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      await assertUser(pg, userId);
      return one(
        pg,
        `INSERT INTO public.tb_carts(user_id, status) VALUES (:userId, TRUE)
         ON CONFLICT (user_id) DO UPDATE SET status = TRUE, last_update = CURRENT_TIMESTAMP
         RETURNING id, user_id, status, creation_date`,
        { userId },
        transaction,
      );
    });
    res.status(201).json({ cart });
  }));

  router.patch('/users/:id/cart', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(z.object({ status: z.boolean() }).strict(), req.body);
    const cart = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_carts SET status = :status, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId RETURNING id, user_id, status, last_update`,
        { status: body.status, userId },
        transaction,
      );
    });
    if (!cart) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
    res.json({ cart });
  }));

  router.delete('/users/:id/cart', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_carts SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId AND status = TRUE RETURNING id`,
        { userId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
    res.status(204).end();
  }));

  router.get('/users/:id/cart/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureReadable(current, userId);
    const cart = await one<{ id: number }>(
      pg,
      'SELECT id FROM public.tb_carts WHERE user_id = :userId AND status = TRUE',
      { userId },
    );
    if (!cart) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
    const data = await rows(
      pg,
      `SELECT cart_id, provider_id, product_id, quantity, creation_date, last_update
         FROM public.tbd_cart_items WHERE cart_id = :cartId ORDER BY creation_date ASC`,
      { cartId: cart.id },
    );
    res.json({ data });
  }));

  router.post('/users/:id/cart/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(cartItemSchema, req.body);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const cart = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_carts WHERE user_id = :userId AND status = TRUE',
        { userId },
        transaction,
      );
      if (!cart) throw new AppError(409, 'CART_REQUIRED', 'Crea el carrito antes de agregar artículos');
      await assertProduct(pg, body.product_id);
      const provider = await one<{ user_id: number }>(
        pg,
        `SELECT user_id FROM public.tbd_products_users_providers
          WHERE user_id = :providerId AND product_id = :productId AND status = TRUE`,
        { providerId: body.provider_id, productId: body.product_id },
        transaction,
      );
      if (!provider) throw new AppError(422, 'PROVIDER_INVALID', 'El proveedor no ofrece ese producto');
      return one(
        pg,
        `INSERT INTO public.tbd_cart_items(cart_id, provider_id, product_id, quantity)
         VALUES (:cartId, :providerId, :productId, :quantity)
         ON CONFLICT (cart_id, provider_id, product_id)
         DO UPDATE SET quantity = EXCLUDED.quantity, last_update = CURRENT_TIMESTAMP
         RETURNING cart_id, provider_id, product_id, quantity, creation_date`,
        {
          cartId: cart.id,
          providerId: body.provider_id,
          productId: body.product_id,
          quantity: body.quantity,
        },
        transaction,
      );
    });
    res.status(201).json({ cart_item: item });
  }));

  router.patch('/users/:id/cart/items/:productId/:providerId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const productId = idParam(req.params.productId, 'productId');
    const providerId = idParam(req.params.providerId, 'providerId');
    ensureSelfOrAdmin(current, userId);
    const body = parseBody(z.object({ quantity: z.number().int().min(1).max(10000) }).strict(), req.body);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const cart = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_carts WHERE user_id = :userId AND status = TRUE',
        { userId },
        transaction,
      );
      if (!cart) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
      return one(
        pg,
        `UPDATE public.tbd_cart_items SET quantity = :quantity, last_update = CURRENT_TIMESTAMP
          WHERE cart_id = :cartId AND product_id = :productId AND provider_id = :providerId
          RETURNING cart_id, provider_id, product_id, quantity, last_update`,
        { quantity: body.quantity, cartId: cart.id, productId, providerId },
        transaction,
      );
    });
    if (!item) throw new AppError(404, 'NOT_FOUND', 'Artículo de carrito no encontrado');
    res.json({ cart_item: item });
  }));

  router.delete('/users/:id/cart/items/:productId/:providerId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    const productId = idParam(req.params.productId, 'productId');
    const providerId = idParam(req.params.providerId, 'providerId');
    ensureSelfOrAdmin(current, userId);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const cart = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_carts WHERE user_id = :userId AND status = TRUE',
        { userId },
        transaction,
      );
      if (!cart) throw new AppError(404, 'NOT_FOUND', 'Carrito no encontrado');
      return one(
        pg,
        `DELETE FROM public.tbd_cart_items
          WHERE cart_id = :cartId AND product_id = :productId AND provider_id = :providerId
          RETURNING cart_id`,
        { cartId: cart.id, productId, providerId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Artículo de carrito no encontrado');
    res.status(204).end();
  }));

  return router;
}
