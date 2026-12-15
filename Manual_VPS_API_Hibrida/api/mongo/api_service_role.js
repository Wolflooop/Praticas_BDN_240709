// Rol técnico de MongoDB para el único usuario de servicio de la API.
// Ejecutar con una cuenta administrativa. No altera ni elimina roles/usuarios existentes.
// Después, reemplazar API_MONGO_USER por el nombre de la cuenta API ya creada.

const targetDb = 'db_test_7b';
const apiUserName = 'REEMPLAZAR_API_MONGO_USER';
const database = db.getSiblingDB(targetDb);
const roleName = 'api_service';

if (!database.getRole(roleName)) {
  database.createRole({
    role: roleName,
    privileges: [
      { resource: { db: targetDb, collection: 'col_users_adress' }, actions: ['find', 'insert', 'update'] },
      { resource: { db: targetDb, collection: 'col_products_reviews' }, actions: ['find', 'insert', 'update', 'remove'] },
      { resource: { db: targetDb, collection: 'col_shipment_tracking' }, actions: ['find', 'insert', 'update'] },
      { resource: { db: targetDb, collection: 'col_logs' }, actions: ['find', 'insert'] }
    ],
    roles: []
  });
  print(`Rol técnico creado: ${roleName}`);
} else {
  print(`Rol técnico ya existente; no se modifica: ${roleName}`);
}

if (apiUserName !== 'REEMPLAZAR_API_MONGO_USER') {
  if (database.getUser(apiUserName)) {
    database.grantRolesToUser(apiUserName, [{ role: roleName, db: targetDb }]);
    print(`Rol ${roleName} asignado a ${apiUserName}`);
  } else {
    print(`No existe ${apiUserName}; el script no crea usuarios ni contraseñas`);
  }
} else {
  print('Reemplaza apiUserName y vuelve a ejecutar para otorgar el rol a tu cuenta API');
}
