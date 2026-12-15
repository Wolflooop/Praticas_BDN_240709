import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const required = z.string().min(1);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: port.default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  /** Proxies inversos de confianza delante de la API (0 = ninguno). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  JWT_SECRET: z.string().min(32),
  JWT_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  AUTH_ALLOW_LEGACY_MD5: z
    .string()
    .toLowerCase()
    .transform((value) => value === 'true')
    .default(false),

  PG_HOST: required,
  PG_PORT: port.default(5432),
  PG_DATABASE: required,
  PG_USER: required,
  PG_PASSWORD: required,
  PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),

  MONGO_HOST: required,
  MONGO_PORT_INTERNAL: port.default(27017),
  MONGO_DATABASE: required,
  MONGO_USER: required,
  MONGO_PASSWORD: required,
  MONGO_AUTH_SOURCE: z.string().min(1).default('admin'),

  SIMULATION_MAX_RECORDS: z.coerce.number().int().min(1).max(50000).default(5000),
  SIMULATION_ASYNC_THRESHOLD: z.coerce.number().int().min(1).max(50000).default(500),
  CORS_ORIGINS: z.string().default(''),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Solo se informan nombres de variables, nunca sus valores.
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Variables de entorno faltantes o inválidas: ${names.join(', ')}`);
  }
  return result.data;
}
