# Scripts MongoDB

- `init_collections.js`: crea/ajusta validadores, indices, cinco vistas y, si recibe variables de entorno, crea el usuario tecnico si no existe.
- `api_service_role.js`: crea el rol tecnico `api_service` y lo asigna a un usuario existente despues de sustituir el marcador.
- `consultas_verificacion.js`: consulta colecciones, conteos, indices y vistas; no modifica documentos.

Ejecutar los scripts de inicializacion/privilegios solamente con una cuenta administrativa autorizada y despues de revisar la base destino. `consultas_verificacion.js` es de solo lectura. No se incluye el respaldo BSON ni el archivo de datos MySQL/PostgreSQL.
