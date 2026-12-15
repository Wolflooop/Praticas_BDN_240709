import { Router, type Request, type Response, type NextFunction } from 'express';
import { QueryTypes } from 'sequelize';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { AppError } from '../http/errors.js';
import { requireRoles } from '../security/rbac.js';

function sendAsync(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => void handler(req, res, next).catch(next);
}

function filters(req: Request) {
  const from = req.query.from === undefined ? null : new Date(String(req.query.from));
  const to = req.query.to === undefined ? null : new Date(String(req.query.to));
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
    throw new AppError(422, 'INVALID_DATE_RANGE', 'Rango de fechas no válido');
  }
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20));
  return {
    actorId: String(req.query.actor_id ?? '').slice(0, 80),
    role: String(req.query.role ?? '').slice(0, 30),
    from,
    to,
    operation: String(req.query.operation ?? '').slice(0, 20),
    outcome: String(req.query.outcome ?? '').slice(0, 20),
    resource: String(req.query.resource ?? '').slice(0, 100),
    requestId: String(req.query.request_id ?? '').slice(0, 64),
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

export function logsRouter(pg: PostgresStore, mongo: MongoStore): Router {
  const router = Router();
  router.use(requireRoles('admin', 'superadmin'));

  router.get('/logs/sql', sendAsync(async (req, res) => {
    const f = filters(req);
    const where = `WHERE (:actorId = '' OR COALESCE(to_jsonb(l)->>'actor_id', to_jsonb(l)->>'db_user', '') = :actorId)
      AND (:role = '' OR COALESCE(to_jsonb(l)->>'actor_role', to_jsonb(l)->>'db_role', '') = :role)
      AND (:operation = '' OR upper(COALESCE(to_jsonb(l)->>'operation', to_jsonb(l)->>'table_operation', '')) = upper(:operation))
      AND (:resource = '' OR COALESCE(to_jsonb(l)->>'resource', to_jsonb(l)->>'table_name', '') = :resource)
      AND (:requestId = '' OR COALESCE(to_jsonb(l)->>'request_id', '') = :requestId)
      AND (:outcome = '' OR lower(COALESCE(to_jsonb(l)->>'outcome', CASE WHEN l.operation_status THEN 'success' ELSE 'error' END)) = lower(:outcome))
      AND (:fromDate IS NULL OR l.operation_date >= :fromDate)
      AND (:toDate IS NULL OR l.operation_date <= :toDate)`;
    const replacements = {
      actorId: f.actorId, role: f.role, operation: f.operation, resource: f.resource,
      requestId: f.requestId, outcome: f.outcome, fromDate: f.from, toDate: f.to,
    };
    const [data, totalRows] = await Promise.all([
      pg.sequelize.query<{ event: Record<string, unknown> }>(
        `SELECT to_jsonb(l) AS event FROM public.tb_logs l ${where}
          ORDER BY l.operation_date DESC, l.id DESC LIMIT :limit OFFSET :offset`,
        { type: QueryTypes.SELECT, replacements: { ...replacements, limit: f.limit, offset: f.offset } },
      ),
      pg.sequelize.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM public.tb_logs l ${where}`,
        { type: QueryTypes.SELECT, replacements },
      ),
    ]);
    res.json({
      data: data.map((row) => row.event),
      pagination: { page: f.page, limit: f.limit, total: Number(totalRows[0]?.total ?? 0) },
      source: 'postgres.tb_logs',
    });
  }));

  router.get('/logs/nosql', sendAsync(async (req, res) => {
    const f = filters(req);
    const query: Record<string, unknown> = {};
    if (f.actorId) query.$or = [{ actor_id: Number(f.actorId) || -1 }, { user: f.actorId }];
    if (f.role) query.role = f.role;
    if (f.operation) query.operation = f.operation.toUpperCase();
    if (f.outcome) query.status = f.outcome.toLowerCase();
    if (f.resource) query.$and = [...((query.$and as unknown[]) ?? []), { $or: [{ resource: f.resource }, { collection: f.resource }] }];
    if (f.requestId) query.request_id = f.requestId;
    if (f.from || f.to) {
      const timestamp: Record<string, Date> = {};
      if (f.from) timestamp.$gte = f.from;
      if (f.to) timestamp.$lte = f.to;
      query.timestamp = timestamp;
    }
    const collection = mongo.db.collection('col_logs');
    const [data, total] = await Promise.all([
      collection.find(query).sort({ timestamp: -1, _id: -1 }).skip(f.offset).limit(f.limit).toArray(),
      collection.countDocuments(query),
    ]);
    res.json({ data, pagination: { page: f.page, limit: f.limit, total }, source: 'mongodb.col_logs' });
  }));

  router.get('/logs', sendAsync(async (req, res) => {
    const f = filters(req);
    const mongoQuery: Record<string, unknown> = {};
    if (f.actorId) mongoQuery.$or = [{ actor_id: Number(f.actorId) || -1 }, { user: f.actorId }];
    if (f.role) mongoQuery.role = f.role;
    if (f.operation) mongoQuery.operation = f.operation.toUpperCase();
    if (f.outcome) mongoQuery.status = f.outcome.toLowerCase();
    if (f.requestId) mongoQuery.request_id = f.requestId;
    if (f.resource) mongoQuery.$and = [{ $or: [{ resource: f.resource }, { collection: f.resource }] }];
    if (f.from || f.to) {
      const timestamp: Record<string, Date> = {};
      if (f.from) timestamp.$gte = f.from;
      if (f.to) timestamp.$lte = f.to;
      mongoQuery.timestamp = timestamp;
    }
    const sql = pg.sequelize.query<{ event: Record<string, unknown> }>(
      `SELECT to_jsonb(l) AS event FROM public.tb_logs l
        WHERE (:actorId = '' OR COALESCE(to_jsonb(l)->>'actor_id', to_jsonb(l)->>'db_user', '') = :actorId)
          AND (:role = '' OR COALESCE(to_jsonb(l)->>'actor_role', to_jsonb(l)->>'db_role', '') = :role)
          AND (:operation = '' OR upper(COALESCE(to_jsonb(l)->>'operation', to_jsonb(l)->>'table_operation', '')) = upper(:operation))
          AND (:resource = '' OR COALESCE(to_jsonb(l)->>'resource', to_jsonb(l)->>'table_name', '') = :resource)
          AND (:requestId = '' OR COALESCE(to_jsonb(l)->>'request_id', '') = :requestId)
          AND (:fromDate IS NULL OR l.operation_date >= :fromDate)
          AND (:toDate IS NULL OR l.operation_date <= :toDate)
        ORDER BY l.operation_date DESC, l.id DESC LIMIT :limit OFFSET :offset`,
      { type: QueryTypes.SELECT, replacements: {
        actorId: f.actorId, role: f.role, operation: f.operation, resource: f.resource,
        requestId: f.requestId, fromDate: f.from, toDate: f.to, limit: f.limit, offset: f.offset,
      } },
    );
    const mongoQueryPromise = mongo.db.collection('col_logs').find(mongoQuery)
      .sort({ timestamp: -1, _id: -1 }).limit(f.limit).toArray();
    const [sqlResult, mongoResult] = await Promise.allSettled([sql, mongoQueryPromise]);
    const sqlEvents = sqlResult.status === 'fulfilled' ? sqlResult.value.map((row) => row.event) : [];
    const mongoEvents = mongoResult.status === 'fulfilled' ? mongoResult.value : [];
    const merged = [...sqlEvents, ...mongoEvents].sort((a, b) => {
      const aTime = new Date(String(a.timestamp ?? a.operation_date ?? 0)).getTime();
      const bTime = new Date(String(b.timestamp ?? b.operation_date ?? 0)).getTime();
      return bTime - aTime;
    }).slice(0, f.limit);
    const dependencies = {
      postgres: sqlResult.status === 'fulfilled' ? 'up' : 'down',
      mongodb: mongoResult.status === 'fulfilled' ? 'up' : 'down',
    };
    const partial = Object.values(dependencies).includes('down');
    res.status(partial ? 503 : 200).json({
      data: merged,
      pagination: { page: f.page, limit: f.limit },
      dependencies,
      partial_result: partial,
    });
  }));

  router.get('/logs/requests/:requestId', sendAsync(async (req, res) => {
    const requestId = req.params.requestId;
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{6,64}$/.test(requestId)) throw new AppError(400, 'INVALID_REQUEST_ID', 'request_id no válido');
    const [sql, nosql] = await Promise.all([
      pg.sequelize.query<{ event: Record<string, unknown> }>(
        `SELECT to_jsonb(l) AS event FROM public.tb_logs l
          WHERE COALESCE(to_jsonb(l)->>'request_id', '') = :requestId
          ORDER BY l.operation_date, l.id`,
        { type: QueryTypes.SELECT, replacements: { requestId } },
      ),
      mongo.db.collection('col_logs').find({ request_id: requestId }).sort({ timestamp: 1, _id: 1 }).toArray(),
    ]);
    res.json({ request_id: requestId, postgres: sql.map((row) => row.event), mongodb: nosql });
  }));

  router.get('/logs/statistics', sendAsync(async (req, res) => {
    const f = filters(req);
    const mongoPipeline: Record<string, unknown>[] = [];
    if (f.from || f.to || f.role || f.operation || f.outcome) {
      const match: Record<string, unknown> = {};
      if (f.role) match.role = f.role;
      if (f.operation) match.operation = f.operation.toUpperCase();
      if (f.outcome) match.status = f.outcome.toLowerCase();
      if (f.from || f.to) {
        const range: Record<string, Date> = {};
        if (f.from) range.$gte = f.from;
        if (f.to) range.$lte = f.to;
        match.timestamp = range;
      }
      mongoPipeline.push({ $match: match });
    }
    mongoPipeline.push({ $group: { _id: { role: '$role', operation: '$operation', status: '$status' }, total: { $sum: 1 }, latest: { $max: '$timestamp' } } });
    const [nosqlStats, sqlStats] = await Promise.all([
      mongo.db.collection('col_logs').aggregate(mongoPipeline).toArray(),
      pg.sequelize.query(
        `SELECT COALESCE(to_jsonb(l)->>'actor_role', to_jsonb(l)->>'db_role', 'unknown') AS role,
                upper(COALESCE(to_jsonb(l)->>'operation', to_jsonb(l)->>'table_operation', 'unknown')) AS operation,
                CASE lower(COALESCE(to_jsonb(l)->>'outcome',
                    CASE WHEN l.operation_status THEN 'success' ELSE 'error' END))
                    WHEN 'success' THEN 'success' WHEN 'denied' THEN 'denied' ELSE 'error' END AS status,
                COUNT(*)::bigint AS total, MAX(l.operation_date) AS latest
           FROM public.tb_logs l
          WHERE (:fromDate IS NULL OR l.operation_date >= :fromDate)
            AND (:toDate IS NULL OR l.operation_date <= :toDate)
            AND (:role = '' OR COALESCE(to_jsonb(l)->>'actor_role', to_jsonb(l)->>'db_role', '') = :role)
            AND (:operation = '' OR upper(COALESCE(to_jsonb(l)->>'operation', to_jsonb(l)->>'table_operation', '')) = upper(:operation))
            AND (:outcome = '' OR lower(COALESCE(to_jsonb(l)->>'outcome', CASE WHEN l.operation_status THEN 'success' ELSE 'error' END)) = lower(:outcome))
          GROUP BY 1, 2, 3`,
        { type: QueryTypes.SELECT, replacements: { fromDate: f.from, toDate: f.to, role: f.role, operation: f.operation, outcome: f.outcome } },
      ),
    ]);
    res.json({ postgres: sqlStats, mongodb: nosqlStats });
  }));

  return router;
}
