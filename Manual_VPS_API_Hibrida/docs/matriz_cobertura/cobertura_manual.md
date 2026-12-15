# Cobertura técnica de la guía

La implementación actual se organiza en los módulos REST, GraphQL, PostgreSQL y MongoDB. Este documento informa cobertura de código; no certifica resultados runtime. Las pruebas AU/SQL/NS/INT/GQL/SIM/LOG/VAL/VPS quedan pendientes de ejecución en el stack local y luego en VPS.

## Componentes del alcance
- Express + TypeScript; conexión a PostgreSQL y MongoDB.
- JWT propio, bcrypt, RBAC y comprobación de propiedad.
- Recursos REST de las 25 tablas SQL mediante rutas de negocio compuestas. La tabla `tb_logs` es de solo lectura para API.
- CRUD controlado de las tres colecciones funcionales: `col_users_adress`, `col_products_reviews`, `col_shipment_tracking`.
- Integración híbrida de perfil, detalle de producto, detalle de pedido y creación de pedido con outbox/idempotencia.
- GraphQL en endpoint raíz `/graphql`, con queries de catálogo/reseñas y mutaciones autenticadas.
- Simulación por entidad para usuarios, productos, pedidos, domicilios, reseñas y seguimiento; modo coordinado `all`, trabajos y estadísticas; rol requerido `superadmin`.
- Auditoría REST y GraphQL en `tb_logs` y `col_logs`, con `request_id`, actor, rol, operación, outcome, HTTP status y duración.
- Swagger/OpenAPI con 136 operaciones declaradas en el exportador de rutas; revisar la cobertura de esquemas específicos en la etapa de prueba/documentación.

## Matriz SQL
Consultar `../docs/matriz_cobertura_api.md` para el mapa de las 25 tablas y rutas.

## MongoDB
`api/mongo/init_collections.js` conserva definiciones de las cuatro colecciones (tres funcionales más `col_logs`), índices y cinco vistas. Las vistas e índices deben cotejarse contra el backup real de Unidad 2 antes de aplicar scripts en bases activas.

## Seguridad / conservación
- Las migraciones 001–003 son aditivas; no contienen DROP ni TRUNCATE.
- `api_user_roles` no se completa automáticamente con roles derivados de cuentas técnicas.
- `seed.ts` crea/activa identidades demo de rol especificado, y se detiene si detecta un rol previo distinto; requiere secretos demo desde `.env`.
- No ejecutar migraciones/seed sobre VPS sin respaldo y revisión DBA.
- El archivo `.env` y credenciales no deben entrar al repositorio o ZIP compartido.

## Entregables documentales de Archify
El ZIP recibido no incluye exportaciones actuales de Archify (diagrama MR, diccionarios SQL/NoSQL y schemas editables). Se incluye una matriz técnica derivada del esquema del proyecto como base de cotejo, pero las exportaciones oficiales de Archify deben adjuntarse por el equipo; no se simulan como si se hubieran exportado.
