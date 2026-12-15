import { Router } from 'express';
import { Int32, ObjectId, type Filter, type Document } from 'mongodb';
import { z } from 'zod';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { one } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination } from '../http/pagination.js';
import { isPrivileged, requireRoles } from '../security/rbac.js';
import {
  actor,
  assertProduct,
  assertUser,
  canReadOrder,
  getOrder,
  idParam,
  parseBody,
  sendAsync,
} from './common.js';

const CARRIERS = ['DHL', 'FedEx', 'Estafeta', 'UPS'] as const;
const TRACKING_STATES = ['Preparando', 'En tránsito', 'En reparto', 'Entregado', 'Incidencia'] as const;

const addressSchema = z
  .object({
    street: z.string().trim().min(3).max(255),
    city: z.string().trim().min(2).max(120),
    state: z.string().trim().min(2).max(120),
    postal_code: z.string().regex(/^\d{5}$/),
    is_default: z.boolean().default(false),
  })
  .strict();

const addressPatchSchema = addressSchema.partial().extend({
  is_default: z.boolean().optional(),
});

const reviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5).max(4000),
  })
  .strict();

const reviewPatchSchema = reviewSchema.partial().strict();

const trackingSchema = z
  .object({
    tracking_number: z.string().trim().min(5).max(100),
    carrier: z.enum(CARRIERS),
    status: z.enum(TRACKING_STATES).default('Preparando'),
    location: z.string().trim().min(3).max(255),
    event_date: z
      .string()
      .trim()
      .refine((value) => !Number.isNaN(new Date(value).getTime()), 'Fecha no válida')
      .optional(),
  })
  .strict();

function canAccessUser(current: { id: number; role: string }, userId: number): boolean {
  return current.id === userId || current.role === 'admin' || current.role === 'superadmin' || current.role === 'support';
}

function parseDocumentId(value: unknown, label = 'documento'): ObjectId {
  if (typeof value !== 'string' || !ObjectId.isValid(value)) throw new AppError(400, 'INVALID_DOCUMENT_ID', `Id de ${label} no válido`);
  return new ObjectId(value);
}

/**
 * CRUD de las tres colecciones funcionales. Los validadores JSON Schema del
 * respaldo exigen enteros BSON de 32 bits en los identificadores relacionales,
 * por eso se envuelven con Int32.
 */
export function mongoRouter(mongo: MongoStore, pg: PostgresStore): Router {
  const router = Router();
  const addresses = mongo.db.collection('col_users_adress');
  const reviews = mongo.db.collection('col_products_reviews');
  const tracking = mongo.db.collection('col_shipment_tracking');

  // --------------------------- Domicilios --------------------------------
  router.get('/users/:id/addresses', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (!canAccessUser(current, userId)) throw new AppError(404, 'NOT_FOUND', 'Domicilios no encontrados');
    const { page, limit, offset } = pageParams(req);
    const filter: Filter<Document> = { user_id: new Int32(userId), status: 'active' };
    const [data, total] = await Promise.all([
      addresses.find(filter).sort({ is_default: -1, _id: 1 }).skip(offset).limit(limit).toArray(),
      addresses.countDocuments(filter),
    ]);
    res.json({ data, pagination: pagination(page, limit, total) });
  }));

  router.get('/users/:id/addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (!canAccessUser(current, userId)) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    const address = await addresses.findOne({
      _id: parseDocumentId(req.params.addressId, 'domicilio'),
      user_id: new Int32(userId),
      status: 'active',
    });
    if (!address) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.json({ address });
  }));

  router.post('/users/:id/addresses', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (!canAccessUser(current, userId)) throw new AppError(403, 'FORBIDDEN', 'No puedes administrar este domicilio');
    await assertUser(pg, userId);
    const body = parseBody(addressSchema, req.body);
    const document = {
      user_id: new Int32(userId),
      street: body.street,
      city: body.city,
      state: body.state,
      postal_code: body.postal_code,
      is_default: body.is_default,
      status: 'active' as const,
    };
    if (body.is_default) {
      await addresses.updateMany({ user_id: new Int32(userId) }, { $set: { is_default: false } });
    }
    const result = await addresses.insertOne(document);
    res.status(201).json({ address: { ...document, _id: result.insertedId } });
  }));

  router.patch('/users/:id/addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (!canAccessUser(current, userId)) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    const body = parseBody(addressPatchSchema, req.body);
    const set: Record<string, unknown> = {};
    for (const key of ['street', 'city', 'state', 'postal_code', 'is_default'] as const) {
      if (body[key] !== undefined) set[key] = body[key];
    }
    if (!Object.keys(set).length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    if (body.is_default === true) {
      await addresses.updateMany(
        { user_id: new Int32(userId), _id: { $ne: parseDocumentId(req.params.addressId) } },
        { $set: { is_default: false } },
      );
    }
    const result = await addresses.updateOne(
      {
        _id: parseDocumentId(req.params.addressId, 'domicilio'),
        user_id: new Int32(userId),
        status: 'active',
      },
      { $set: set },
    );
    if (!result.matchedCount) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.json({ address: await addresses.findOne({ _id: parseDocumentId(req.params.addressId) }) });
  }));

  router.delete('/users/:id/addresses/:addressId', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (!canAccessUser(current, userId)) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    const result = await addresses.updateOne(
      {
        _id: parseDocumentId(req.params.addressId, 'domicilio'),
        user_id: new Int32(userId),
        status: 'active',
      },
      { $set: { status: 'inactive', is_default: false } },
    );
    if (!result.matchedCount) throw new AppError(404, 'NOT_FOUND', 'Domicilio no encontrado');
    res.status(204).end();
  }));

  // ----------------------------- Reseñas ---------------------------------
  router.post('/products/:id/reviews', requireRoles('buyer', 'common', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    await assertProduct(pg, productId);
    const body = parseBody(reviewSchema, req.body);
    const existing = await reviews.findOne({ product_id: new Int32(productId), user_id: new Int32(current.id) });
    if (existing) throw new AppError(409, 'REVIEW_EXISTS', 'Ya publicaste una reseña para este producto');
    const purchase = await one<{ verified: boolean }>(
      pg,
      `SELECT EXISTS(
         SELECT 1 FROM public.tb_orders o
         JOIN public.tbd_order_items i ON i.seller_order_id = o.id
        WHERE o.buyer_id = :userId AND i.product_id = :productId
          AND o.fulfillment_status IN ('Delivered', 'Returned')
       ) AS verified`,
      { userId: current.id, productId },
    );
    const document = {
      product_id: new Int32(productId),
      user_id: new Int32(current.id),
      rating: new Int32(body.rating),
      comment: body.comment,
      verified_purchase: purchase?.verified === true,
      created_at: new Date(),
    };
    const result = await reviews.insertOne(document);
    res.status(201).json({ review: { ...document, _id: result.insertedId } });
  }));

  router.patch('/products/:id/reviews/:reviewId', sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const reviewId = parseDocumentId(req.params.reviewId, 'reseña');
    const existing = await reviews.findOne({ _id: reviewId, product_id: new Int32(productId) });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Reseña no encontrada');
    if (existing.user_id !== current.id && !isPrivileged(current) && current.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Reseña no encontrada');
    }
    const body = parseBody(reviewPatchSchema, req.body);
    const set: Record<string, unknown> = {};
    if (body.rating !== undefined) set.rating = new Int32(body.rating);
    if (body.comment !== undefined) set.comment = body.comment;
    if (!Object.keys(set).length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    await reviews.updateOne({ _id: reviewId }, { $set: set });
    res.json({ review: await reviews.findOne({ _id: reviewId }) });
  }));

  router.delete('/products/:id/reviews/:reviewId', sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const reviewId = parseDocumentId(req.params.reviewId, 'reseña');
    const review = await reviews.findOne({ _id: reviewId, product_id: new Int32(productId) });
    if (!review) throw new AppError(404, 'NOT_FOUND', 'Reseña no encontrada');
    if (review.user_id !== current.id && !isPrivileged(current) && current.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Reseña no encontrada');
    }
    await reviews.deleteOne({ _id: reviewId });
    res.status(204).end();
  }));

  // --------------------------- Seguimiento -------------------------------
  router.post('/orders/:id/tracking', requireRoles('seller', 'admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (current.role === 'seller' && order.seller_id !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    }
    const body = parseBody(trackingSchema, req.body);
    const eventDate = body.event_date ? new Date(body.event_date) : new Date();
    const document = {
      order_id: new Int32(orderId),
      tracking_number: body.tracking_number,
      carrier: body.carrier,
      status: body.status,
      location: body.location,
      event_date: eventDate,
    };
    // El índice único es sobre tracking_number; el historial vive como eventos
    // dentro del mismo documento de seguimiento.
    const result = await tracking.updateOne(
      { tracking_number: body.tracking_number },
      {
        $setOnInsert: {
          order_id: new Int32(orderId),
          tracking_number: body.tracking_number,
        },
        $set: { carrier: body.carrier, status: body.status, location: body.location, event_date: eventDate },
        $push: {
          events: {
            status: body.status,
            location: body.location,
            event_date: eventDate,
            actor_id: new Int32(current.id),
          },
        },
      } as Document,
      { upsert: true },
    );
    if (!result.upsertedCount && result.matchedCount) {
      // actualización de un seguimiento existente
    }
    const stored = await tracking.findOne({ tracking_number: body.tracking_number });
    res.status(result.upsertedCount ? 201 : 200).json({ tracking: stored });
  }));

  router.get('/orders/:id/tracking', sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Seguimiento no encontrado');
    const { page, limit, offset } = pageParams(req);
    const filter: Filter<Document> = { order_id: new Int32(orderId) };
    const [data, total] = await Promise.all([
      tracking.find(filter).sort({ event_date: 1, _id: 1 }).skip(offset).limit(limit).toArray(),
      tracking.countDocuments(filter),
    ]);
    res.json({ data, pagination: pagination(page, limit, total) });
  }));

  router.get('/orders/:id/tracking/:trackingId', sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Seguimiento no encontrado');
    const document = await tracking.findOne({
      _id: parseDocumentId(req.params.trackingId, 'seguimiento'),
      order_id: new Int32(orderId),
    });
    if (!document) throw new AppError(404, 'NOT_FOUND', 'Seguimiento no encontrado');
    res.json({ tracking: document });
  }));

  router.patch('/orders/:id/tracking/:trackingId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const orderId = idParam(req.params.id);
    const trackingId = parseDocumentId(req.params.trackingId, 'seguimiento');
    const body = parseBody(
      z
        .object({
          status: z.enum(TRACKING_STATES).optional(),
          location: z.string().trim().min(3).max(255).optional(),
        })
        .strict(),
      req.body,
    );
    const set: Record<string, unknown> = {};
    if (body.status !== undefined) set.status = body.status;
    if (body.location !== undefined) set.location = body.location;
    if (!Object.keys(set).length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para corregir');
    const result = await tracking.updateOne(
      { _id: trackingId, order_id: new Int32(orderId) },
      { $set: { ...set, last_update: new Date() } },
    );
    if (!result.matchedCount) throw new AppError(404, 'NOT_FOUND', 'Seguimiento no encontrado');
    res.json({ tracking: await tracking.findOne({ _id: trackingId }) });
  }));

  router.delete('/orders/:id/tracking/:trackingId', (_req, _res, next) => {
    next(new AppError(403, 'TRACKING_IMMUTABLE', 'El historial de seguimiento no se elimina; usa una corrección autorizada'));
  });

  return router;
}
