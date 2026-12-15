// Inicialización idempotente de las colecciones, validadores, índices y vistas
// documentadas en el respaldo MongoDB de la Unidad 2. Se ejecuta solo cuando el
// volumen es nuevo (docker-entrypoint-initdb.d). No elimina colecciones.
const database = db.getSiblingDB(process.env.MONGO_DATABASE || 'db_test_7b');

function ensureCollection(name, validator, indexes) {
  const exists = database.getCollectionNames().includes(name);
  if (!exists) {
    database.createCollection(name, {
      validator,
      validationLevel: 'strict',
      validationAction: 'error',
    });
  } else {
    database.runCommand({ collMod: name, validator, validationLevel: 'strict', validationAction: 'error' });
  }
  for (const index of indexes) {
    database.getCollection(name).createIndex(index.key, index.options || {});
  }
}

ensureCollection(
  'col_users_adress',
  {
    $jsonSchema: {
      bsonType: 'object',
      required: ['user_id', 'street', 'city', 'state', 'postal_code', 'status'],
      properties: {
        user_id: { bsonType: 'int' },
        street: { bsonType: 'string', minLength: 3 },
        city: { bsonType: 'string', minLength: 2 },
        state: { bsonType: 'string', minLength: 2 },
        postal_code: { bsonType: 'string', pattern: '^[0-9]{5}$' },
        is_default: { bsonType: 'bool' },
        status: { enum: ['active', 'inactive'] },
      },
    },
  },
  [{ key: { user_id: 1, status: 1 }, options: { name: 'idx_user_status' } }],
);

ensureCollection(
  'col_products_reviews',
  {
    $jsonSchema: {
      bsonType: 'object',
      required: ['product_id', 'user_id', 'rating', 'comment', 'created_at'],
      properties: {
        product_id: { bsonType: 'int' },
        user_id: { bsonType: 'int' },
        rating: { bsonType: 'int', minimum: 1, maximum: 5 },
        comment: { bsonType: 'string', minLength: 5 },
        verified_purchase: { bsonType: 'bool' },
        created_at: { bsonType: 'date' },
      },
    },
  },
  [{ key: { product_id: 1, rating: -1 }, options: { name: 'idx_product_rating' } }],
);

ensureCollection(
  'col_shipment_tracking',
  {
    $jsonSchema: {
      bsonType: 'object',
      required: ['order_id', 'tracking_number', 'carrier', 'status', 'location', 'event_date'],
      properties: {
        order_id: { bsonType: 'int' },
        tracking_number: { bsonType: 'string', minLength: 5 },
        carrier: { enum: ['DHL', 'FedEx', 'Estafeta', 'UPS'] },
        status: { enum: ['Preparando', 'En tránsito', 'En reparto', 'Entregado', 'Incidencia'] },
        location: { bsonType: 'string', minLength: 3 },
        event_date: { bsonType: 'date' },
      },
    },
  },
  [
    { key: { order_id: 1 }, options: { name: 'idx_order_id' } },
    { key: { tracking_number: 1 }, options: { name: 'idx_tracking_unique', unique: true } },
  ],
);

ensureCollection(
  'col_logs',
  {
    $jsonSchema: {
      bsonType: 'object',
      required: ['timestamp', 'operation', 'user', 'role', 'ip_address', 'collection', 'document_id', 'description', 'status'],
      properties: {
        timestamp: { bsonType: 'date' },
        operation: { enum: ['CREATE', 'READ', 'UPDATE', 'DELETE', 'AUTH_DENIED'] },
        user: { bsonType: 'string' },
        role: { bsonType: 'string' },
        ip_address: { bsonType: 'string' },
        collection: { bsonType: 'string' },
        document_id: { bsonType: 'string' },
        description: { bsonType: 'string' },
        previous_data: { bsonType: ['object', 'null'] },
        new_data: { bsonType: ['object', 'null'] },
        status: { enum: ['success', 'denied', 'error'] },
      },
    },
  },
  [{ key: { timestamp: -1, role: 1 }, options: { name: 'idx_logs_date_role' } }],
);

function ensureView(name, source, pipeline) {
  if (!database.getCollectionNames().includes(name)) {
    database.createView(name, source, pipeline);
  }
}

ensureView('vw_active_user_addresses', 'col_users_adress', [{ $match: { status: 'active' } }]);
ensureView('vw_active_shipments', 'col_shipment_tracking', [
  { $match: { status: { $in: ['Preparando', 'En tránsito', 'En reparto'] } } },
]);
ensureView('vw_product_ratings_summary', 'col_products_reviews', [
  {
    $group: {
      _id: '$product_id',
      average_rating: { $avg: '$rating' },
      total_reviews: { $sum: 1 },
      verified_reviews: { $sum: { $cond: ['$verified_purchase', 1, 0] } },
    },
  },
]);
ensureView('vw_top_verified_reviews', 'col_products_reviews', [
  { $match: { verified_purchase: true } },
  { $sort: { rating: -1, created_at: -1 } },
]);
ensureView('vw_logs_audit_summary', 'col_logs', [
  { $group: { _id: { role: '$role', operation: '$operation', status: '$status' }, total: { $sum: 1 }, latest: { $max: '$timestamp' } } },
]);

// Cuenta técnica de mínimo privilegio para la API. Solo se crea si no existe.
const apiUser = process.env.API_MONGO_USER;
const apiPassword = process.env.API_MONGO_PASSWORD;
if (apiUser && apiPassword) {
  const target = database.getSiblingDB(process.env.MONGO_DATABASE || 'db_test_7b');
  const exists = target.getUser(apiUser);
  if (!exists) {
    target.createUser({
      user: apiUser,
      pwd: apiPassword,
      roles: [
        { role: 'readWrite', db: process.env.MONGO_DATABASE || 'db_test_7b' },
      ],
    });
  }
}

print('MongoDB: colecciones, validadores, índices y vistas verificados.');
