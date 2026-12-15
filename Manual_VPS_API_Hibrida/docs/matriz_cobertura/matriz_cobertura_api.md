# Matriz de cobertura API ↔ modelo SQL/NoSQL

Esta matriz vincula las 25 tablas del modelo PostgreSQL indicado por `sql/schema_postgres.sql` y las colecciones funcionales MongoDB del manual. Las rutas están bajo `/api/v1` salvo GraphQL (`/graphql`) y health (`/health`, `/api/v1/health/ready`). El CRUD se ofrece como recursos de negocio compuestos; no se expone edición de bitácoras ni CRUD irrestricto de tablas puente.

| # | Tabla SQL | Recurso / ruta API | Cobertura / regla |
|---:|---|---|---|
| 1 | `tb_carts` | `/users/{id}/cart`, `/users/{id}/cart/items` | CRUD de carrito y líneas; acceso del propietario o roles operativos autorizados. |
| 2 | `tb_logs` | `/logs/sql`, `/logs`, `/logs/requests/{requestId}`, `/logs/statistics` | Solo lectura y filtros; no hay POST/PATCH/DELETE de auditoría. |
| 3 | `tb_order_cancellations` | `/cancellations`, `/cancellations/{id}/items` | Solicitud y resolución de cancelaciones; restricciones de estado. |
| 4 | `tb_orders` | `/orders`, `/orders/{id}`, `/orders/{id}/detail` | Consulta, creación híbrida, actualización de estado y baja controlada según propiedad/rol. |
| 5 | `tb_payment_methods` | `/payment-methods`, `/users/{id}/payment-methods` | Catálogo operativo y métodos vinculados a identidad; campos de pago sensibles limitados. |
| 6 | `tb_payment_transaction` | `/payments/{id}/transactions` | Consulta y registro/actualización restringida de transacciones. |
| 7 | `tb_payments` | `/payments`, `/payments/{id}` | Gestión restringida; no se expone información completa de tarjeta/credenciales. |
| 8 | `tb_people` | `/users/{id}/person`, `/users/{id}/profile` | Datos personales de perfil; propietario y roles autorizados. |
| 9 | `tb_products` | `/products`, `/products/{id}`, `/products/{id}/detail` | Catálogo y gestión de producto propio por seller o administración. |
| 10 | `tb_refunds` | `/refunds`, `/refunds/{id}` | Operación restringida por rol y estado de pago. |
| 11 | `tb_returns` | `/returns`, `/returns/{id}/items` | Solicitud y resolución de devoluciones con control de propiedad/estado. |
| 12 | `tb_shipments` | `/shipments`, `/shipments/{id}` | Gestión SQL de envío; historial de seguimiento funcional se guarda en MongoDB. |
| 13 | `tb_user_addresses` | `/users/{id}/sql-addresses` | CRUD controlado de domicilio SQL histórico; no sustituye la colección de Unidad 2. |
| 14 | `tb_users` | `/auth/login`, `/auth/register`, `/auth/me`, `/users` | Identidad, login, registro con rol común, perfil y desactivación; contraseñas no se exponen. |
| 15 | `tbc_categories` | `/categories` | Consulta pública; alta/edición/desactivación por roles administrativos. |
| 16 | `tbc_payment_methods_types` | `/payment-method-types` | Catálogo restringido de tipos de pago. |
| 17 | `tbd_address_components` | `/users/{id}/sql-addresses/{addressId}/components` | CRUD de componentes subordinado a domicilio y propietario. |
| 18 | `tbd_cancellation_items` | `/cancellations/{id}/items` | Operación compuesta y controlada por cancelación. |
| 19 | `tbd_cart_items` | `/users/{id}/cart/items` | Alta/ajuste/baja de líneas, comprobando producto/proveedor y propietario. |
| 20 | `tbd_order_items` | `/orders/{id}/items`, `/orders/{id}/detail` | Consulta y operaciones subordinadas; reglas de pedido/estado. |
| 21 | `tbd_products_categories` | `/products/{id}/categories` | Asociación/desasociación controlada; integridad de producto y categoría. |
| 22 | `tbd_products_users_providers` | `/products/{id}/providers` | Asociación de proveedor; seller no administra productos ajenos. |
| 23 | `tbd_return_items` | `/returns/{id}/items` | Operación compuesta por devolución y sus restricciones. |
| 24 | `tbd_user_payment_methods` | `/users/{id}/payment-methods` | Métodos vinculados al usuario; propiedad y campos sensibles protegidos. |
| 25 | `tbd_users_wishlist_products` | `/users/{id}/wishlist` | Lista de deseos del propietario. |

## Colecciones MongoDB funcionales

| Colección | Rutas REST | Validación/referencia |
|---|---|---|
| `col_users_adress` | `/users/{id}/addresses` | `user_id` debe existir y estar activo en `tb_users`; propietario, baja lógica. |
| `col_products_reviews` | `/products/{id}/reviews` | Producto y autor existentes; calificación 1–5; política de reseña única por producto/autor y compra verificada cuando aplica. |
| `col_shipment_tracking` | `/orders/{id}/tracking` | Pedido SQL existente; estados/carriers válidos; historial protegido. |

`col_logs` es la colección de auditoría, no una cuarta colección funcional. Las cinco vistas MongoDB previas se mantienen declaradas en `api/mongo/init_collections.js`.

## Roles de negocio

- `superadmin`: administración integral, roles, simulación y auditoría autorizada.
- `admin`: gestión operativa conforme a permisos; no puede elevarse a `superadmin`.
- `seller`: productos propios y operaciones de venta/pedido correspondientes; sin acceso a productos ajenos.
- `buyer`: perfil, domicilios, pedidos y reseñas permitidas; seguimiento propio.
- `support`: consulta y cambios expresamente autorizados; no acceso indiscriminado a datos sensibles.
- `common`: catálogo y perfil propio/operaciones básicas.
- `not_registered`: actor anónimo sin JWT; solo catálogo/reseñas públicas y registro de rol `common`.

La matriz debe verificarse con casos AU/SQL/NS/INT/GQL/SIM/LOG/VAL/VPS del manual. El código compilado no equivale a evidencia de pruebas runtime.
