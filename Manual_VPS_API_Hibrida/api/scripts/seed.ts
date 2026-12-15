/**
 * Siembra idempotente de identidades y catálogo mínimos para operar la API.
 * No elimina filas. Se ejecuta con: npm run seed
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pino } from 'pino';
import { QueryTypes } from 'sequelize';
import { loadEnv } from '../src/config/env.js';
import { createPostgres } from '../src/db/postgres.js';
import { hashPassword } from '../src/security/password.js';

if (!process.env.PG_HOST) {
  const candidates = [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../.env')];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (file) process.loadEnvFile(file);
}

const env = loadEnv();
const logger = pino({ level: 'info' });
const pg = createPostgres(env);

const ADMIN_EMAIL = (process.env.SEED_ADMIN_EMAIL ?? 'superadmin@utxj.test').toLowerCase();
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD;
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12 || ADMIN_PASSWORD.startsWith('CAMBIAR') || !DEMO_PASSWORD || DEMO_PASSWORD.length < 12 || DEMO_PASSWORD.startsWith('CAMBIAR')) {
  throw new Error('Configura SEED_ADMIN_PASSWORD y SEED_DEMO_PASSWORD (mínimo 12 caracteres) en .env antes de ejecutar la siembra');
}

interface SeedIdentity {
  email: string;
  nick: string;
  role: 'superadmin' | 'admin' | 'seller' | 'buyer' | 'support' | 'common';
  password: string;
}

const identities: SeedIdentity[] = [
  { email: ADMIN_EMAIL, nick: 'superadmin', role: 'superadmin', password: ADMIN_PASSWORD },
  { email: 'admin@utxj.test', nick: 'admin', role: 'admin', password: DEMO_PASSWORD },
  { email: 'seller@utxj.test', nick: 'vendedor', role: 'seller', password: DEMO_PASSWORD },
  { email: 'buyer@utxj.test', nick: 'comprador', role: 'buyer', password: DEMO_PASSWORD },
  { email: 'buyer2@utxj.test', nick: 'comprador2', role: 'buyer', password: DEMO_PASSWORD },
  { email: 'support@utxj.test', nick: 'soporte', role: 'support', password: DEMO_PASSWORD },
  { email: 'common@utxj.test', nick: 'comun', role: 'common', password: DEMO_PASSWORD },
];

async function query<T extends object>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  return pg.sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
}

async function main(): Promise<void> {
  logger.info('sembrando identidades');
  const passwordHashes = new Map<string, string>();
  const createdIds = new Map<string, number>();
  for (const identity of identities) {
    let hash = passwordHashes.get(identity.password);
    if (!hash) {
      hash = await hashPassword(identity.password);
      passwordHashes.set(identity.password, hash);
    }
    const existing = await query<{ id: string }>(
      'SELECT id FROM public.tb_users WHERE lower(email) = :email LIMIT 1',
      { email: identity.email },
    );
    let userId = Number(existing[0]?.id ?? 0);
    if (!userId) {
      const created = await query<{ id: string }>(
        `INSERT INTO public.tb_users(email, nick, password, status)
         VALUES (:email, :nick, :password, TRUE) RETURNING id`,
        { email: identity.email, nick: identity.nick, password: hash },
      );
      userId = Number(created[0]?.id ?? 0);
      logger.info({ email: identity.email, role: identity.role }, 'identidad creada');
    }
    createdIds.set(identity.role, userId);
    const assigned = await query<{ role: string; active: boolean }>(
      'SELECT role, active FROM public.api_user_roles WHERE user_id = :userId',
      { userId },
    );
    if (assigned[0] && assigned[0].role !== identity.role) {
      throw new Error(`La identidad de demostración ${identity.email} ya tiene el rol ${assigned[0].role}; no se cambiará automáticamente`);
    }
    if (assigned[0]) {
      await pg.sequelize.query(
        'UPDATE public.api_user_roles SET active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE user_id = :userId AND role = :role',
        { replacements: { userId, role: identity.role } },
      );
    } else {
      await pg.sequelize.query(
        'INSERT INTO public.api_user_roles(user_id, role, active) VALUES (:userId, :role, TRUE)',
        { replacements: { userId, role: identity.role } },
      );
    }
    if (identity.role === 'buyer') {
      await pg.sequelize.query(
        `INSERT INTO public.tb_people(user_id, given_names, family_names, gender, status)
         VALUES (:userId, 'Comprador', 'Demo', 'Prefiero no decirlo', TRUE)
         ON CONFLICT (user_id) DO NOTHING`,
        { replacements: { userId } },
      );
    }
  }

  logger.info('sembrando catálogo');
  const categories = ['Tecnología', 'Hogar', 'Libros'];
  const categoryIds: number[] = [];
  for (const name of categories) {
    const existing = await query<{ id: string }>(
      'SELECT id FROM public.tbc_categories WHERE lower(name) = lower(:name) LIMIT 1',
      { name },
    );
    if (existing[0]?.id) {
      categoryIds.push(Number(existing[0].id));
      continue;
    }
    const created = await query<{ id: string }>(
      `INSERT INTO public.tbc_categories(name, description, status)
       VALUES (:name, :description, TRUE) RETURNING id`,
      { name, description: `Categoría ${name}` },
    );
    if (created[0]?.id) categoryIds.push(Number(created[0].id));
  }

  const sellerId = createdIds.get('seller') ?? 0;
  const products = [
    { sku: 'UTXJ-001', name: 'Laptop de práctica', price: 15999.0, stock: 10, category: categoryIds[0] },
    { sku: 'UTXJ-002', name: 'Silla ergonómica', price: 3499.0, stock: 25, category: categoryIds[1] },
    { sku: 'UTXJ-003', name: 'Libro de bases de datos', price: 799.0, stock: 40, category: categoryIds[2] },
  ];
  for (const product of products) {
    const existing = await query<{ id: string }>(
      'SELECT id FROM public.tb_products WHERE sku = :sku LIMIT 1',
      { sku: product.sku },
    );
    let productId = Number(existing[0]?.id ?? 0);
    if (!productId) {
      const created = await query<{ id: string }>(
        `INSERT INTO public.tb_products(sku, name, description, current_price, current_stock, status)
         VALUES (:sku, :name, :description, :price, :stock, TRUE) RETURNING id`,
        {
          sku: product.sku,
          name: product.name,
          description: `Producto de demostración ${product.name}`,
          price: product.price,
          stock: product.stock,
        },
      );
      productId = Number(created[0]?.id ?? 0);
      logger.info({ sku: product.sku }, 'producto creado');
    }
    if (sellerId && productId) {
      await pg.sequelize.query(
        `INSERT INTO public.tbd_products_users_providers
           (user_id, product_id, type_ownership, status, avalaible_date)
         VALUES (:sellerId, :productId, 'Owner', TRUE, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id, product_id) DO NOTHING`,
        { replacements: { sellerId, productId } },
      );
      if (product.category) {
        await pg.sequelize.query(
          `INSERT INTO public.tbd_products_categories(product_id, category_id, status)
           VALUES (:productId, :categoryId, TRUE)
           ON CONFLICT (product_id, category_id) DO NOTHING`,
          { replacements: { productId, categoryId: product.category } },
        );
      }
    }
  }

  const users = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public.tb_users');
  const productsCount = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public.tb_products');
  logger.info(
    { users: Number(users[0]?.count ?? 0), products: Number(productsCount[0]?.count ?? 0) },
    'siembra terminada',
  );
}

main()
  .catch((error: unknown) => {
    logger.error({ error: error instanceof Error ? error.message : 'seed' }, 'falló la siembra');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pg.close();
  });
