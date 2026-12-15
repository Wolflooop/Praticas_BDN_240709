/**
 * Genera docs/openapi.json (OpenAPI 3.1) a partir de la tabla de rutas.
 * Ejecutar: npm run openapi:export
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

interface RouteSpec {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  public?: boolean;
  body?: boolean;
  params?: string[];
}

const routes: RouteSpec[] = [
  { method: 'post', path: '/auth/login', tag: 'Autenticación', summary: 'Inicia sesión y obtiene un JWT', public: true, body: true },
  { method: 'post', path: '/auth/register', tag: 'Autenticación', summary: 'Registra una cuenta con rol common', public: true, body: true },
  { method: 'get', path: '/auth/me', tag: 'Autenticación', summary: 'Identidad del token actual' },

  { method: 'get', path: '/categories', tag: 'Catálogo', summary: 'Lista categorías activas', public: true },
  { method: 'get', path: '/categories/{id}', tag: 'Catálogo', summary: 'Obtiene una categoría', public: true, params: ['id'] },
  { method: 'post', path: '/categories', tag: 'Catálogo', summary: 'Crea una categoría', body: true },
  { method: 'patch', path: '/categories/{id}', tag: 'Catálogo', summary: 'Actualiza una categoría', params: ['id'], body: true },
  { method: 'delete', path: '/categories/{id}', tag: 'Catálogo', summary: 'Desactiva una categoría', params: ['id'] },
  { method: 'get', path: '/products', tag: 'Catálogo', summary: 'Lista productos activos', public: true },
  { method: 'get', path: '/products/{id}', tag: 'Catálogo', summary: 'Obtiene un producto', public: true, params: ['id'] },
  { method: 'get', path: '/products/{id}/detail', tag: 'Catálogo híbrido', summary: 'Producto + categorías + reseñas MongoDB', params: ['id'] },
  { method: 'post', path: '/products', tag: 'Catálogo', summary: 'Crea un producto con categoría y proveedor', body: true },
  { method: 'patch', path: '/products/{id}', tag: 'Catálogo', summary: 'Actualiza un producto', params: ['id'], body: true },
  { method: 'delete', path: '/products/{id}', tag: 'Catálogo', summary: 'Desactiva un producto', params: ['id'] },
  { method: 'get', path: '/products/{id}/providers', tag: 'Catálogo', summary: 'Proveedores del producto', params: ['id'] },
  { method: 'post', path: '/products/{id}/providers', tag: 'Catálogo', summary: 'Asocia proveedor', params: ['id'], body: true },
  { method: 'delete', path: '/products/{id}/providers/{userId}', tag: 'Catálogo', summary: 'Desasocia proveedor', params: ['id', 'userId'] },
  { method: 'post', path: '/products/{id}/categories', tag: 'Catálogo', summary: 'Asocia categoría', params: ['id'], body: true },
  { method: 'delete', path: '/products/{id}/categories/{categoryId}', tag: 'Catálogo', summary: 'Desasocia categoría', params: ['id', 'categoryId'] },

  { method: 'post', path: '/users', tag: 'Usuarios', summary: 'Crea una identidad con rol', body: true },
  { method: 'get', path: '/users', tag: 'Usuarios', summary: 'Lista identidades' },
  { method: 'get', path: '/users/{id}', tag: 'Usuarios', summary: 'Obtiene una identidad', params: ['id'] },
  { method: 'patch', path: '/users/{id}', tag: 'Usuarios', summary: 'Actualiza nick, correo o estado', params: ['id'], body: true },
  { method: 'patch', path: '/users/{id}/role', tag: 'Usuarios', summary: 'Reasigna el rol de negocio', params: ['id'], body: true },
  { method: 'delete', path: '/users/{id}', tag: 'Usuarios', summary: 'Desactiva una identidad', params: ['id'] },
  { method: 'get', path: '/users/{id}/person', tag: 'Personas', summary: 'Datos personales', params: ['id'] },
  { method: 'put', path: '/users/{id}/person', tag: 'Personas', summary: 'Crea o reemplaza datos personales', params: ['id'], body: true },
  { method: 'patch', path: '/users/{id}/person', tag: 'Personas', summary: 'Actualiza datos personales', params: ['id'], body: true },
  { method: 'delete', path: '/users/{id}/person', tag: 'Personas', summary: 'Desactiva datos personales', params: ['id'] },

  { method: 'get', path: '/users/{id}/sql-addresses', tag: 'Domicilios SQL', summary: 'Lista domicilios SQL', params: ['id'] },
  { method: 'post', path: '/users/{id}/sql-addresses', tag: 'Domicilios SQL', summary: 'Crea domicilio SQL', params: ['id'], body: true },
  { method: 'get', path: '/users/{id}/sql-addresses/{addressId}', tag: 'Domicilios SQL', summary: 'Obtiene domicilio SQL', params: ['id', 'addressId'] },
  { method: 'patch', path: '/users/{id}/sql-addresses/{addressId}', tag: 'Domicilios SQL', summary: 'Actualiza domicilio SQL', params: ['id', 'addressId'], body: true },
  { method: 'delete', path: '/users/{id}/sql-addresses/{addressId}', tag: 'Domicilios SQL', summary: 'Desactiva domicilio SQL', params: ['id', 'addressId'] },
  { method: 'get', path: '/users/{id}/sql-addresses/{addressId}/components', tag: 'Domicilios SQL', summary: 'Componentes del domicilio', params: ['id', 'addressId'] },
  { method: 'post', path: '/users/{id}/sql-addresses/{addressId}/components', tag: 'Domicilios SQL', summary: 'Agrega componente', params: ['id', 'addressId'], body: true },
  { method: 'patch', path: '/users/{id}/sql-addresses/{addressId}/components/{componentId}', tag: 'Domicilios SQL', summary: 'Actualiza componente', params: ['id', 'addressId', 'componentId'], body: true },
  { method: 'delete', path: '/users/{id}/sql-addresses/{addressId}/components/{componentId}', tag: 'Domicilios SQL', summary: 'Desactiva componente', params: ['id', 'addressId', 'componentId'] },

  { method: 'get', path: '/users/{id}/payment-methods', tag: 'Métodos de pago', summary: 'Métodos del usuario', params: ['id'] },
  { method: 'post', path: '/users/{id}/payment-methods', tag: 'Métodos de pago', summary: 'Registra método del usuario', params: ['id'], body: true },
  { method: 'patch', path: '/users/{id}/payment-methods/{methodId}', tag: 'Métodos de pago', summary: 'Actualiza método del usuario', params: ['id', 'methodId'], body: true },
  { method: 'delete', path: '/users/{id}/payment-methods/{methodId}', tag: 'Métodos de pago', summary: 'Desactiva método del usuario', params: ['id', 'methodId'] },

  { method: 'get', path: '/users/{id}/wishlist', tag: 'Lista de deseos', summary: 'Lista de deseos', params: ['id'] },
  { method: 'post', path: '/users/{id}/wishlist', tag: 'Lista de deseos', summary: 'Agrega producto', params: ['id'], body: true },
  { method: 'delete', path: '/users/{id}/wishlist/{productId}', tag: 'Lista de deseos', summary: 'Quita producto', params: ['id', 'productId'] },

  { method: 'get', path: '/users/{id}/cart', tag: 'Carrito', summary: 'Carrito e ítems', params: ['id'] },
  { method: 'post', path: '/users/{id}/cart', tag: 'Carrito', summary: 'Crea o reactiva carrito', params: ['id'] },
  { method: 'patch', path: '/users/{id}/cart', tag: 'Carrito', summary: 'Cambia estado del carrito', params: ['id'], body: true },
  { method: 'delete', path: '/users/{id}/cart', tag: 'Carrito', summary: 'Desactiva carrito', params: ['id'] },
  { method: 'get', path: '/users/{id}/cart/items', tag: 'Carrito', summary: 'Ítems del carrito', params: ['id'] },
  { method: 'post', path: '/users/{id}/cart/items', tag: 'Carrito', summary: 'Agrega o consolida ítem', params: ['id'], body: true },
  { method: 'patch', path: '/users/{id}/cart/items/{productId}/{providerId}', tag: 'Carrito', summary: 'Cambia cantidad', params: ['id', 'productId', 'providerId'], body: true },
  { method: 'delete', path: '/users/{id}/cart/items/{productId}/{providerId}', tag: 'Carrito', summary: 'Quita ítem', params: ['id', 'productId', 'providerId'] },

  { method: 'get', path: '/orders', tag: 'Pedidos', summary: 'Lista pedidos según rol' },
  { method: 'post', path: '/orders', tag: 'Pedidos híbridos', summary: 'Crea pedido con seguimiento MongoDB e idempotencia', body: true },
  { method: 'get', path: '/orders/{id}', tag: 'Pedidos', summary: 'Obtiene pedido y partidas', params: ['id'] },
  { method: 'patch', path: '/orders/{id}', tag: 'Pedidos', summary: 'Actualiza pedido o estado', params: ['id'], body: true },
  { method: 'delete', path: '/orders/{id}', tag: 'Pedidos', summary: 'Desactiva pedido', params: ['id'] },
  { method: 'get', path: '/orders/{id}/detail', tag: 'Pedidos híbridos', summary: 'Pedido + partidas + seguimiento MongoDB', params: ['id'] },
  { method: 'get', path: '/orders/{id}/items', tag: 'Partidas', summary: 'Partidas del pedido', params: ['id'] },
  { method: 'post', path: '/orders/{id}/items', tag: 'Partidas', summary: 'Agrega partida', params: ['id'], body: true },
  { method: 'patch', path: '/orders/{id}/items/{itemId}', tag: 'Partidas', summary: 'Actualiza partida', params: ['id', 'itemId'], body: true },
  { method: 'delete', path: '/orders/{id}/items/{itemId}', tag: 'Partidas', summary: 'Elimina partida', params: ['id', 'itemId'] },

  { method: 'get', path: '/payment-method-types', tag: 'Pagos', summary: 'Tipos de método de pago' },
  { method: 'post', path: '/payment-method-types', tag: 'Pagos', summary: 'Crea tipo', body: true },
  { method: 'patch', path: '/payment-method-types/{id}', tag: 'Pagos', summary: 'Actualiza tipo', params: ['id'], body: true },
  { method: 'delete', path: '/payment-method-types/{id}', tag: 'Pagos', summary: 'Desactiva tipo', params: ['id'] },
  { method: 'get', path: '/payment-methods', tag: 'Pagos', summary: 'Catálogo de métodos' },
  { method: 'post', path: '/payment-methods', tag: 'Pagos', summary: 'Crea método', body: true },
  { method: 'patch', path: '/payment-methods/{id}', tag: 'Pagos', summary: 'Actualiza método', params: ['id'], body: true },
  { method: 'delete', path: '/payment-methods/{id}', tag: 'Pagos', summary: 'Desactiva método', params: ['id'] },
  { method: 'get', path: '/payments', tag: 'Pagos', summary: 'Lista pagos' },
  { method: 'get', path: '/payments/{id}', tag: 'Pagos', summary: 'Obtiene pago', params: ['id'] },
  { method: 'post', path: '/payments', tag: 'Pagos', summary: 'Registra pago', body: true },
  { method: 'patch', path: '/payments/{id}', tag: 'Pagos', summary: 'Actualiza pago', params: ['id'], body: true },
  { method: 'delete', path: '/payments/{id}', tag: 'Pagos', summary: 'Rechaza pago', params: ['id'] },
  { method: 'get', path: '/payments/{id}/transactions', tag: 'Pagos', summary: 'Transacciones del pago', params: ['id'] },
  { method: 'post', path: '/payments/{id}/transactions', tag: 'Pagos', summary: 'Registra transacción', params: ['id'], body: true },
  { method: 'patch', path: '/payments/{id}/transactions/{transactionId}', tag: 'Pagos', summary: 'Actualiza transacción', params: ['id', 'transactionId'], body: true },
  { method: 'delete', path: '/payments/{id}/transactions/{transactionId}', tag: 'Pagos', summary: 'Desactiva transacción', params: ['id', 'transactionId'] },
  { method: 'get', path: '/refunds', tag: 'Reembolsos', summary: 'Lista reembolsos' },
  { method: 'get', path: '/refunds/{id}', tag: 'Reembolsos', summary: 'Obtiene reembolso', params: ['id'] },
  { method: 'post', path: '/refunds', tag: 'Reembolsos', summary: 'Registra reembolso', body: true },
  { method: 'patch', path: '/refunds/{id}', tag: 'Reembolsos', summary: 'Corrige motivo', params: ['id'], body: true },
  { method: 'delete', path: '/refunds/{id}', tag: 'Reembolsos', summary: 'Elimina reembolso', params: ['id'] },

  { method: 'get', path: '/shipments', tag: 'Envíos', summary: 'Lista envíos' },
  { method: 'get', path: '/shipments/{id}', tag: 'Envíos', summary: 'Obtiene envío', params: ['id'] },
  { method: 'post', path: '/shipments', tag: 'Envíos', summary: 'Crea envío SQL', body: true },
  { method: 'patch', path: '/shipments/{id}', tag: 'Envíos', summary: 'Actualiza envío', params: ['id'], body: true },
  { method: 'delete', path: '/shipments/{id}', tag: 'Envíos', summary: 'Marca envío fallido', params: ['id'] },
  { method: 'get', path: '/returns', tag: 'Devoluciones', summary: 'Lista devoluciones' },
  { method: 'get', path: '/returns/{id}', tag: 'Devoluciones', summary: 'Obtiene devolución', params: ['id'] },
  { method: 'post', path: '/returns', tag: 'Devoluciones', summary: 'Solicita devolución', body: true },
  { method: 'patch', path: '/returns/{id}', tag: 'Devoluciones', summary: 'Resuelve devolución', params: ['id'], body: true },
  { method: 'delete', path: '/returns/{id}', tag: 'Devoluciones', summary: 'Rechaza devolución', params: ['id'] },
  { method: 'get', path: '/returns/{id}/items', tag: 'Devoluciones', summary: 'Partidas de devolución', params: ['id'] },
  { method: 'post', path: '/returns/{id}/items', tag: 'Devoluciones', summary: 'Agrega partida de devolución', params: ['id'], body: true },
  { method: 'patch', path: '/returns/{id}/items/{itemId}', tag: 'Devoluciones', summary: 'Actualiza partida', params: ['id', 'itemId'], body: true },
  { method: 'delete', path: '/returns/{id}/items/{itemId}', tag: 'Devoluciones', summary: 'Rechaza partida', params: ['id', 'itemId'] },
  { method: 'get', path: '/cancellations', tag: 'Cancelaciones', summary: 'Lista cancelaciones' },
  { method: 'get', path: '/cancellations/{id}', tag: 'Cancelaciones', summary: 'Obtiene cancelación', params: ['id'] },
  { method: 'post', path: '/cancellations', tag: 'Cancelaciones', summary: 'Solicita cancelación', body: true },
  { method: 'patch', path: '/cancellations/{id}', tag: 'Cancelaciones', summary: 'Resuelve cancelación', params: ['id'], body: true },
  { method: 'delete', path: '/cancellations/{id}', tag: 'Cancelaciones', summary: 'Rechaza cancelación', params: ['id'] },
  { method: 'get', path: '/cancellations/{id}/items', tag: 'Cancelaciones', summary: 'Partidas de cancelación', params: ['id'] },
  { method: 'post', path: '/cancellations/{id}/items', tag: 'Cancelaciones', summary: 'Agrega partida de cancelación', params: ['id'], body: true },
  { method: 'patch', path: '/cancellations/{id}/items/{itemId}', tag: 'Cancelaciones', summary: 'Actualiza partida', params: ['id', 'itemId'], body: true },
  { method: 'delete', path: '/cancellations/{id}/items/{itemId}', tag: 'Cancelaciones', summary: 'Elimina partida', params: ['id', 'itemId'] },

  { method: 'get', path: '/users/{id}/addresses', tag: 'Domicilios MongoDB', summary: 'Lista domicilios MongoDB', params: ['id'] },
  { method: 'post', path: '/users/{id}/addresses', tag: 'Domicilios MongoDB', summary: 'Crea domicilio MongoDB', params: ['id'], body: true },
  { method: 'get', path: '/users/{id}/addresses/{addressId}', tag: 'Domicilios MongoDB', summary: 'Obtiene domicilio MongoDB', params: ['id', 'addressId'] },
  { method: 'patch', path: '/users/{id}/addresses/{addressId}', tag: 'Domicilios MongoDB', summary: 'Actualiza domicilio MongoDB', params: ['id', 'addressId'], body: true },
  { method: 'delete', path: '/users/{id}/addresses/{addressId}', tag: 'Domicilios MongoDB', summary: 'Desactiva domicilio MongoDB', params: ['id', 'addressId'] },

  { method: 'get', path: '/products/{id}/reviews', tag: 'Reseñas MongoDB', summary: 'Lista reseñas (público)', public: true, params: ['id'] },
  { method: 'get', path: '/products/{id}/reviews/{reviewId}', tag: 'Reseñas MongoDB', summary: 'Obtiene reseña (público)', public: true, params: ['id', 'reviewId'] },
  { method: 'post', path: '/products/{id}/reviews', tag: 'Reseñas MongoDB', summary: 'Publica reseña', params: ['id'], body: true },
  { method: 'patch', path: '/products/{id}/reviews/{reviewId}', tag: 'Reseñas MongoDB', summary: 'Edita reseña propia', params: ['id', 'reviewId'], body: true },
  { method: 'delete', path: '/products/{id}/reviews/{reviewId}', tag: 'Reseñas MongoDB', summary: 'Elimina reseña propia', params: ['id', 'reviewId'] },

  { method: 'get', path: '/orders/{id}/tracking', tag: 'Seguimiento MongoDB', summary: 'Seguimiento del pedido', params: ['id'] },
  { method: 'post', path: '/orders/{id}/tracking', tag: 'Seguimiento MongoDB', summary: 'Registra evento de seguimiento', params: ['id'], body: true },
  { method: 'get', path: '/orders/{id}/tracking/{trackingId}', tag: 'Seguimiento MongoDB', summary: 'Obtiene evento', params: ['id', 'trackingId'] },
  { method: 'patch', path: '/orders/{id}/tracking/{trackingId}', tag: 'Seguimiento MongoDB', summary: 'Corrige evento', params: ['id', 'trackingId'], body: true },
  { method: 'delete', path: '/orders/{id}/tracking/{trackingId}', tag: 'Seguimiento MongoDB', summary: 'Historial inmutable (403)', params: ['id', 'trackingId'] },

  { method: 'get', path: '/users/{id}/profile', tag: 'Híbridos', summary: 'Perfil SQL + domicilios MongoDB', params: ['id'] },
  { method: 'get', path: '/logs', tag: 'Auditoría', summary: 'Bitácora SQL + MongoDB' },
  { method: 'get', path: '/logs/nosql', tag: 'Auditoría', summary: 'Bitácora MongoDB' },
  { method: 'get', path: '/logs/sql', tag: 'Auditoría', summary: 'Bitácora PostgreSQL' },
  { method: 'get', path: '/logs/statistics', tag: 'Auditoría', summary: 'Agregados de auditoría' },
  { method: 'get', path: '/logs/requests/{requestId}', tag: 'Auditoría', summary: 'Trazabilidad por request_id', params: ['requestId'] },

  { method: 'post', path: '/simulation/run', tag: 'Simulación', summary: 'Genera usuarios, productos o pedidos sintéticos', body: true },
  { method: 'get', path: '/simulation/jobs', tag: 'Simulación', summary: 'Lista trabajos de simulación' },
  { method: 'get', path: '/simulation/jobs/{id}', tag: 'Simulación', summary: 'Consulta un trabajo', params: ['id'] },
  { method: 'get', path: '/simulation/statistics', tag: 'Simulación', summary: 'Conteos y estado de trabajos' },
  { method: 'post', path: '/graphql', tag: 'GraphQL', summary: 'Query o mutation GraphQL; resolvers de escritura autenticados', public: true, body: true },
  { method: 'get', path: '/health', tag: 'Disponibilidad', summary: 'Health del proceso sin datos sensibles', public: true },
  { method: 'get', path: '/api/v1/health/ready', tag: 'Disponibilidad', summary: 'Estado de dependencias PostgreSQL y MongoDB', public: true },

];

function operationFor(route: RouteSpec) {
  const parameters: Record<string, unknown>[] = (route.params ?? []).map((name) => ({
    name,
    in: 'path',
    required: true,
    schema: name.endsWith('Id') || name === 'id' ? { type: 'string' } : { type: 'string' },
  }));
  const paginatedRoutes = new Set([
    '/products',
    '/products/{id}/reviews',
    '/users',
    '/users/{id}/sql-addresses',
    '/orders',
    '/users/{id}/addresses',
    '/orders/{id}/tracking',
    '/shipments',
    '/returns',
    '/cancellations',
    '/payments',
    '/refunds',
    '/logs',
    '/logs/sql',
    '/logs/nosql',
  ]);

  if (route.method === 'get' && paginatedRoutes.has(route.path)) {
    parameters.push(
      { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
      { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
    );
  }

  if (route.method === 'get' && route.path === '/categories') {
    parameters.push(
      { name: 'parent_id', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
    );
  }

  if (route.method === 'get' && route.path === '/products') {
    parameters.push(
      { name: 'search', in: 'query', required: false, schema: { type: 'string', maxLength: 100 } },
      { name: 'category_id', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
      { name: 'seller_id', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
      { name: 'min_price', in: 'query', required: false, schema: { type: 'number', minimum: 0 } },
      { name: 'max_price', in: 'query', required: false, schema: { type: 'number', minimum: 0 } },
    );
  }

  if (route.method === 'get' && route.path === '/products/{id}/reviews') {
    parameters.push(
      { name: 'rating', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 5 } },
    );
  }
  const logFilters: Record<string, string[]> = {
    '/logs': ['actor_id', 'role', 'from', 'to', 'operation', 'request_id'],
    '/logs/sql': ['actor_id', 'role', 'from', 'to', 'operation', 'outcome', 'resource', 'request_id'],
    '/logs/nosql': ['actor_id', 'role', 'from', 'to', 'operation', 'outcome', 'resource', 'request_id'],
    '/logs/statistics': ['role', 'from', 'to', 'operation', 'outcome'],
  };

  for (const name of logFilters[route.path] ?? []) {
    parameters.push({
      name,
      in: 'query',
      required: false,
      schema: { type: 'string' },
    });
  }
  const operation: Record<string, unknown> = {
    tags: [route.tag],
    summary: route.summary,
    description: route.path === '/graphql'
      ? 'Endpoint GraphQL conservado en la raíz /graphql. Queries públicas se limitan a catálogo/reseñas; mutations y datos personales requieren JWT y reglas de rol/propiedad. GraphQL registra request_id y errores en tb_logs y col_logs.'
      : route.path === '/health' || route.path === '/api/v1/health/ready'
        ? 'Endpoint de disponibilidad en la raíz del servicio; no expone secretos.'
        : 'Acceso protegido por JWT salvo rutas públicas. La API aplica RBAC y comprobación de propiedad; la matriz de cobertura documenta recursos y restricciones.',
    ...(route.path === '/graphql' || route.path === '/health' || route.path === '/api/v1/health/ready'
      ? { servers: [
          { url: 'http://127.0.0.1:3000', description: 'Local' },
          { url: 'http://127.0.0.1:40908', description: 'VPS por túnel SSH' },
        ] }
      : {}),
    operationId: `${route.method}_${route.path.replace(/[{}/]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')}`,
    parameters,
    responses: {
      '200': { description: 'Operación exitosa' },
      '201': { description: 'Recurso creado' },
      '202': { description: 'Trabajo aceptado y pendiente; consultar job_id' },
      '204': { description: 'Sin contenido' },
      '400': { $ref: '#/components/responses/Error' },
      '401': { $ref: '#/components/responses/Error' },
      '403': { $ref: '#/components/responses/Error' },
      '404': { $ref: '#/components/responses/Error' },
      '409': { $ref: '#/components/responses/Error' },
      '422': { $ref: '#/components/responses/Error' },
      '500': { $ref: '#/components/responses/Error' },
      '503': { $ref: '#/components/responses/Error' },
    },
  };
  if (!route.public) operation.security = [{ bearerAuth: [] }];
  else operation.security = [{}, { bearerAuth: [] }];
  if (route.body) {
    operation.requestBody = {
      required: true,
      content: {
        'application/json': {
          schema: route.path === '/graphql'
            ? { type: 'object', required: ['query'], properties: {
                query: { type: 'string', maxLength: 20000 },
                variables: { type: 'object', additionalProperties: true },
                operationName: { type: 'string' },
              }, additionalProperties: false }
            : route.path === '/simulation/run'
              ? { type: 'object', required: ['count'], properties: {
                  entity: { type: 'string', enum: ['users', 'products', 'orders', 'addresses', 'reviews', 'tracking', 'all'], default: 'all' },
                  count: { type: 'integer', minimum: 1, maximum: 50000 },
                }, additionalProperties: false }
              : { type: 'object', additionalProperties: true, description: 'Campos validados por el esquema de negocio del recurso.' },
        },
      },
    };
  }
  return operation;
}

const paths: Record<string, Record<string, unknown>> = {};
for (const route of routes) {
  const pathOperations = paths[route.path] ?? {};
  pathOperations[route.method] = operationFor(route);
  paths[route.path] = pathOperations;
}

const document = {
  openapi: '3.1.0',
  info: {
    title: 'API híbrida SQL-NoSQL · E-Commerce UTXJ',
    version: '1.0.0',
    description:
      'API REST y GraphQL sobre PostgreSQL (25 tablas) y MongoDB (3 colecciones funcionales). ' +
      'Autenticación JWT HS256, siete perfiles de acceso (incluido not_registered anónimo), ' +
      'auditoría en tb_logs y col_logs, simulación masiva y operaciones híbridas.',
  },
  servers: [
    { url: 'http://127.0.0.1:3000/api/v1', description: 'REST local (base /api/v1)' },
    { url: 'http://127.0.0.1:40908/api/v1', description: 'REST VPS por túnel SSH (base /api/v1)' },
  ],
  tags: [...new Set(routes.map((route) => route.tag))].map((name) => ({ name })),
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} },
          },
          request_id: { type: 'string', format: 'uuid' },
        },
      },
    },
    responses: {
      Error: {
        description: 'Error uniforme con request_id',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
    },
  },
  paths,
};

const output = path.resolve(process.cwd(), 'docs', 'openapi.json');
mkdirSync(path.dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
console.log(`OpenAPI generado: ${output} (${routes.length} operaciones)`);
