# API Híbrida SQL–NoSQL — E-Commerce UTXJ

Documentación principal del proyecto de la **Unidad 3 de Optativa I: Bases de Datos en la Nube**, de la Universidad Tecnológica de Xicotepec de Juárez.

La solución implementa una API con **Node.js, TypeScript y Express** que ofrece servicios REST y GraphQL para un E-Commerce. PostgreSQL conserva las entidades relacionales y transaccionales; MongoDB almacena documentos complementarios y trazabilidad. MySQL forma parte de la infraestructura general del VPS, pero no aparece como dependencia del endpoint de disponibilidad de esta API.

> Este README describe la configuración observada y las operaciones declaradas en el contrato OpenAPI y el código. Que una ruta o mutación esté documentada no significa que todas sus operaciones hayan sido ejecutadas individualmente. Los resultados comprobados y los pendientes se distinguen expresamente.

## 1. Acceso a la API

**URL base del VPS:** `http://5.183.9.45:40908`

| Servicio | Dirección | Función |
|---|---|---|
| API | `http://5.183.9.45:40908` | Origen de la aplicación |
| REST | `http://5.183.9.45:40908/api/v1` | Recursos del E-Commerce |
| Swagger UI | `http://5.183.9.45:40908/docs` | Explorar y ejecutar endpoints |
| OpenAPI | `http://5.183.9.45:40908/openapi.json` | Contrato JSON OpenAPI 3.1 |
| GraphQL | `http://5.183.9.45:40908/graphql` | Consultas y mutaciones por `POST` |
| Health | `http://5.183.9.45:40908/health` | Estado del proceso API |
| Readiness | `http://5.183.9.45:40908/api/v1/health/ready` | Estado de PostgreSQL y MongoDB |

**Transporte:** en la verificación del 15 de diciembre de 2026 el endpoint público respondió por HTTP, no HTTPS. No transmitas contraseñas, tokens ni datos sensibles desde redes no confiables. Antes de exponer credenciales externamente debe habilitarse TLS mediante un proxy seguro.

### Puertos de infraestructura

Los puertos administrativos y de bases de datos están enlazados a `127.0.0.1` en el VPS. No deben exponerse directamente a Internet.

| Servicio | Puerto del VPS | Dirección local |
|---|---:|---|
| PostgreSQL | 40709 | `127.0.0.1:40709` |
| MySQL | 40710 | `127.0.0.1:40710` |
| pgAdmin | 40711 | `http://127.0.0.1:40711` |
| phpMyAdmin | 40713 | `http://127.0.0.1:40713` |
| MongoDB | 40907 | `127.0.0.1:40907` |
| Mongo Express | 40906 | `http://127.0.0.1:40906` |
| API | 40908 | `http://5.183.9.45:40908` |

Para consultar las interfaces administrativas desde Windows, abre un túnel SSH y mantén la sesión abierta:

```powershell
ssh -L 40711:127.0.0.1:40711 `
    -L 40713:127.0.0.1:40713 `
    -L 40906:127.0.0.1:40906 `
    -L 40907:127.0.0.1:40907 `
    -L 40709:127.0.0.1:40709 `
    -L 40710:127.0.0.1:40710 `
    diego.garrido@5.183.9.45
```

Con el túnel activo, abre pgAdmin en `http://127.0.0.1:40711`, phpMyAdmin en `http://127.0.0.1:40713` y Mongo Express en `http://127.0.0.1:40906`.

## 2. Arquitectura y funcionamiento

```text
Cliente / Swagger / consumidor GraphQL
                 |
                 v
       API Node.js + Express
          |             |
          |             +---- POST /graphql
          |
          +---- REST /api/v1
                 |
           JWT + RBAC + validación
                 |
        +--------+---------+
        |                  |
        v                  v
   PostgreSQL            MongoDB
   db_test_7b          db_test_7b_mongo
   datos SQL            documentos y logs
```

- **API:** punto de entrada para REST, GraphQL, autenticación, autorización, validación, manejo uniforme de errores y correlación mediante `request_id`.
- **PostgreSQL (`db_test_7b`):** usuarios, personas, roles, catálogo, carritos, órdenes, pagos y entidades transaccionales.
- **MongoDB (`db_test_7b_mongo`):** domicilios (`col_users_adress`), reseñas (`col_products_reviews`), seguimiento (`col_shipment_tracking`) y bitácora (`col_logs`). Se conserva la grafía `col_users_adress` tal como aparece en el proyecto.
- **MySQL (`db_test_7b`):** servicio de la infraestructura general. Las vistas y triggers documentados en `sql/` proceden del respaldo MySQL. El endpoint de readiness de esta API informa PostgreSQL y MongoDB, no MySQL.
- **GraphQL:** está integrado en el mismo servicio API; no es un contenedor o proceso separado en este despliegue.

### Compose utilizado en el VPS

El despliegue observado utiliza dos proyectos Compose separados:

1. Infraestructura general: `/home/diego.garrido/workspace/Examen_Unidad1/Compose-240709.yaml`.
2. API: `api/compose.api.yaml`, en el directorio de trabajo de la API. `docker inspect examen_240709-api` identificó ese archivo en la etiqueta `com.docker.compose.project.config_files`.

El archivo `docker-compose.yml` de esta entrega es una configuración consolidada para documentar la topología. **No se debe ejecutar a ciegas sobre el VPS** ni asumir que creó los contenedores activos. No ejecutar `docker compose down -v`, `docker system prune`, recreaciones ni comandos que eliminen volúmenes.

## 3. Bases de datos y persistencia

| Motor | Base | Uso principal |
|---|---|---|
| PostgreSQL 17 | `db_test_7b` | Núcleo relacional/transaccional del E-Commerce |
| MongoDB 7.0 | `db_test_7b_mongo` | Documentos complementarios, reseñas, seguimiento y logs |
| MySQL 8.4 | `db_test_7b` | Servicio presente en la infraestructura general; las vistas/triggers aportados corresponden a este motor |

La consistencia entre PostgreSQL y MongoDB no constituye una transacción ACID distribuida. La API incluye componentes de idempotencia y outbox para apoyar la coordinación de operaciones híbridas.

Los scripts SQL y MongoDB de este repositorio se entregan para documentación y aplicación controlada. Antes de ejecutarlos en una instancia con datos, verifica qué objetos existen, revisa permisos y genera respaldos. No se realizan restauraciones ni modificaciones destructivas como parte de estas instrucciones.

## 4. Autenticación y autorización

El inicio de sesión se realiza mediante `POST /api/v1/auth/login`. La respuesta proporciona un `access_token`, `token_type` y `expires_in`. Para los endpoints protegidos se utiliza:

```http
Authorization: Bearer <JWT>
```

Operaciones de autenticación:

| Método | Ruta | Función |
|---|---|---|
| `POST` | `/api/v1/auth/login` | Verifica credenciales y emite JWT |
| `POST` | `/api/v1/auth/register` | Registra una cuenta inicial con rol `common` |
| `GET` | `/api/v1/auth/me` | Devuelve la identidad del token actual |

El código define los roles de negocio `superadmin`, `admin`, `seller`, `buyer`, `support` y `common`. Las solicitudes sin JWT se procesan como anónimas (`not_registered` en el contexto de actor/auditoría; no equivale a un rol persistido). Además del rol se valida la propiedad del recurso: un usuario no debe consultar ni modificar recursos privados de otra persona. Revisa el requisito de autorización que muestra Swagger para cada operación.

## 5. Uso de REST y Swagger

1. Abre `http://5.183.9.45:40908/docs`.
2. Selecciona el grupo funcional y revisa método, parámetros, esquema del cuerpo y respuestas.
3. Para una operación protegida, ejecuta primero `POST /api/v1/auth/login` con una cuenta de prueba.
4. Copia el `access_token` sin compartirlo y utiliza **Authorize** en Swagger con el esquema `Bearer`.
5. Ejecuta la operación y conserva el código HTTP, el cuerpo de respuesta y el encabezado `X-Request-Id`.
6. Verifica la persistencia desde pgAdmin o Mongo Express mediante consultas de lectura. Las altas y cambios del escenario académico deben realizarse desde Swagger cuando así lo exige la guía.

Ejemplo de consulta pública al catálogo:

```http
GET http://5.183.9.45:40908/api/v1/products?page=1&limit=5
```

El catálogo documenta paginación con `page` y `limit`; el límite máximo general indicado en la documentación es 100. Los filtros disponibles dependen del módulo. Para parámetros y cuerpos exactos, utiliza Swagger y el contrato `openapi.json`.

Ejemplo desde PowerShell:

```powershell
$body = @{
    query = 'query { products(limit: 5) { id name current_price current_stock average_rating total_reviews } }'
} | ConvertTo-Json -Compress

Invoke-RestMethod `
    -Uri 'http://5.183.9.45:40908/graphql' `
    -Method Post `
    -ContentType 'application/json' `
    -Body $body
```

## 6. GraphQL

GraphQL se consume mediante `POST /graphql` con `Content-Type: application/json`. El cuerpo lleva `query` y puede incluir `variables` y `operationName`. No usar `GET /graphql`; el manual documenta que no está habilitado.

### Queries declaradas en el esquema

| Query | Función |
|---|---|
| `me` | Identidad del usuario autenticado |
| `user(id)` | Consulta de usuario, restringida por autorización/propiedad |
| `products(limit, search, category)` | Catálogo de productos y agregados de reseñas |
| `product(id)` | Detalle de un producto |
| `orders` | Pedidos visibles para el actor según rol |
| `order(id)` | Pedido individual con control de acceso |
| `profile(id)` | Perfil y datos relacionados, según autorización |
| `reviews(productId, limit)` | Reseñas de un producto |

### Mutations declaradas en el esquema

| Mutation | Función |
|---|---|
| `updateMyProfile(nick, givenNames, phone)` | Actualiza el perfil del usuario autenticado |
| `addReview(productId, rating, comment)` | Registra una reseña con validaciones |
| `cancelOrder(orderId, reason)` | Solicita cancelación según rol y estado |
| `setOrderStatus(orderId, status)` | Cambia el estado del pedido según transición y permisos |

La presencia de una mutation en el esquema no significa que se haya ejecutado en las pruebas. Las mutations requieren autenticación y controles de autorización cuando corresponde.

## 7. Funcionalidades de la API

La API organiza sus operaciones en estas áreas:

- **Autenticación e identidad:** registro, login, consulta de identidad y administración de usuarios/personas.
- **Catálogo:** categorías, productos, asociación de categorías y proveedores, detalle híbrido y reseñas.
- **Perfil y domicilios:** perfil del usuario, domicilios relacionales SQL y documentos de domicilio en MongoDB.
- **Carrito y wishlist:** crear/reactivar carrito, consultar y modificar partidas, administrar lista de deseos.
- **Pedidos:** consulta de pedidos, detalle y partidas, creación híbrida e idempotencia.
- **Pagos:** tipos y métodos de pago, pagos, transacciones y reembolsos.
- **Logística:** envíos, eventos de seguimiento, devoluciones y cancelaciones.
- **Auditoría:** bitácoras SQL y NoSQL, estadísticas y consulta por `request_id`.
- **Simulación:** trabajos para generar datos sintéticos, sujetos a autorización y límites configurados.

El catálogo exhaustivo de métodos y rutas aparece al final de este README. La especificación OpenAPI en `docs/OpenAPI/openapi.json` es la referencia de máquina para parámetros, esquemas y respuestas.

## 8. Respuestas, errores y trazabilidad

La API utiliza respuestas JSON y un identificador de correlación `request_id`. En las solicitudes verificadas se observó el encabezado `X-Request-Id`; el identificador también puede aparecer en el cuerpo JSON.

Códigos habituales documentados por el contrato y el manejo de errores: `200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `500` y `503`, según la operación. En GraphQL, una respuesta HTTP 200 puede contener un arreglo `errors`; siempre revisa el cuerpo JSON y no solo el estado HTTP.

## 9. Ejecución local de la API

Requisitos de desarrollo: Node.js 22 o superior y npm. Desde la carpeta `api/`:

```powershell
npm ci
npm run typecheck
npm run build
npm test
npm run dev
```

Scripts disponibles en `api/package.json`:

| Script | Función |
|---|---|
| `start` | Ejecuta `dist/server.js` |
| `dev` | Inicia modo desarrollo con recarga |
| `typecheck` | Comprueba TypeScript sin emitir archivos |
| `build` | Compila TypeScript en `dist/` |
| `test` | Ejecuta pruebas unitarias de `test/unit` |
| `test:integration` | Ejecuta pruebas que requieren PostgreSQL y MongoDB reales |
| `test:all` | Ejecuta el conjunto de pruebas |
| `seed` | Ejecuta el script de carga definido por el proyecto; usar solo en ambiente aislado autorizado |
| `openapi:export` | Exporta el contrato OpenAPI |
| `check:db` | Comprueba conexiones de base de datos |

Configura variables a partir de `.env.example` y sustituye los valores de ejemplo por secretos propios del ambiente local. No subas `.env`, JWT, contraseñas ni llaves al repositorio. Las pruebas de integración no deben apuntar a las bases del VPS ni a producción; utiliza bases locales aisladas.

## 10. Resultados de validación comprobados

### Pruebas locales — 15 de diciembre de 2026

| Verificación | Resultado |
|---|---|
| `node -v` | `v24.20.0` |
| `npm.cmd -v` | `11.19.0` |
| `npm.cmd ci` | Instaló 201 paquetes; reportó 2 vulnerabilidades moderadas |
| `npm.cmd run typecheck` | Correcto, sin errores |
| `npm.cmd run build` | Correcto |
| `npm.cmd test` | 1 archivo y 8 pruebas unitarias aprobadas |

No se ejecutó `npm audit fix --force`, para evitar actualizaciones potencialmente incompatibles. Las pruebas de integración con motores reales siguen pendientes de ejecutarse en un ambiente aislado.

### Verificaciones en el VPS — 15 de diciembre de 2026

| Verificación | Resultado observado |
|---|---|
| Contenedor `examen_240709-api` | `Up` y `healthy`; puerto host 40908 → contenedor 3000 |
| `GET /health` | HTTP 200; `{"status":"ok"}` |
| `GET /api/v1/health/ready` | HTTP 200; PostgreSQL `up`, MongoDB `up` |
| `GET /docs` | HTTP 200 |
| `GET /openapi.json` | HTTP 200; 270192 bytes en la prueba |
| `GET /api/v1/products?limit=5` | HTTP 200; 5 productos, total 13753 |
| `POST /graphql` con `products(limit: 5)` | HTTP 200; devolvió 5 productos y `request_id` |

Estos resultados prueban disponibilidad, dependencias y consultas de catálogo. No prueban por sí solos todas las operaciones del contrato ni el escenario académico completo de compra.

## 11. Estado de pendientes

- Ejecutar `test:integration` contra PostgreSQL y MongoDB locales aislados.
- Completar y evidenciar desde Swagger el escenario de compra de los 13 pasos solicitado por la guía.
- Verificar con capturas la persistencia relacionada en SQL y MongoDB para el mismo escenario.
- Demostrar desde Swagger el control RBAC con un rol sin privilegios.
- Incorporar exportaciones oficiales de Archify (MR, Schemas NoSQL y diccionarios), si son exigidas como exportaciones originales. Los archivos derivados del repositorio no deben etiquetarse como exportaciones oficiales.
- Incorporar el video demostrativo continuo solicitado por la guía docente, si aplica a la entrega.

Consulta `tests/resultados/registro_pruebas.md` para el estado detallado y los archivos de evidencia.

## 12. Archivos de referencia del repositorio

- `api/src/app.ts`: montaje de routers y middleware.
- `api/src/modules/`: módulos de rutas y lógica de negocio.
- `api/src/security/`: autenticación, RBAC y tipos de seguridad.
- `api/src/modules/graphql.ts`: resolvers GraphQL.
- `graphql/schema.graphql`: esquema SDL entregado.
- `docs/OpenAPI/openapi.json`: contrato OpenAPI.
- `sql/`: cambios, roles, triggers y vistas SQL.
- `mongodb/`: esquemas, índices, vistas y scripts.
- `tests/`: casos, peticiones y resultados.

---


## 13. Catálogo exhaustivo de operaciones REST/HTTP

Las rutas de dominio se publican bajo el prefijo `/api/v1`. Las rutas `/health`, `/api/v1/health/ready` y `/graphql` se publican en el nivel indicado y no deben recibir otro prefijo. `Público/token opcional` indica que el contrato permite acceso sin JWT; `JWT requerido` indica autenticación obligatoria. La autorización fina por rol y propiedad se valida en el código.



Las rutas de dominio se publican bajo el prefijo `/api/v1`. Las rutas `/health`, `/api/v1/health/ready` y `/graphql` se publican en el nivel indicado y no deben recibir otro prefijo. `Público/token opcional` indica que el contrato permite acceso sin JWT; `JWT requerido` indica autenticación obligatoria. La autorización fina por rol y propiedad se valida en el código.

### Auditoría (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/logs` | Bitácora SQL + MongoDB | JWT requerido |
| `GET` | `/api/v1/logs/nosql` | Bitácora MongoDB | JWT requerido |
| `GET` | `/api/v1/logs/requests/{requestId}` | Trazabilidad por request_id | JWT requerido |
| `GET` | `/api/v1/logs/sql` | Bitácora PostgreSQL | JWT requerido |
| `GET` | `/api/v1/logs/statistics` | Agregados de auditoría | JWT requerido |

### Autenticación (3 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Inicia sesión y obtiene un JWT | Público/token opcional |
| `GET` | `/api/v1/auth/me` | Identidad del token actual | JWT requerido |
| `POST` | `/api/v1/auth/register` | Registra una cuenta con rol common | Público/token opcional |

### Cancelaciones (9 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/cancellations` | Lista cancelaciones | JWT requerido |
| `POST` | `/api/v1/cancellations` | Solicita cancelación | JWT requerido |
| `GET` | `/api/v1/cancellations/{id}` | Obtiene cancelación | JWT requerido |
| `PATCH` | `/api/v1/cancellations/{id}` | Resuelve cancelación | JWT requerido |
| `DELETE` | `/api/v1/cancellations/{id}` | Rechaza cancelación | JWT requerido |
| `GET` | `/api/v1/cancellations/{id}/items` | Partidas de cancelación | JWT requerido |
| `POST` | `/api/v1/cancellations/{id}/items` | Agrega partida de cancelación | JWT requerido |
| `PATCH` | `/api/v1/cancellations/{id}/items/{itemId}` | Actualiza partida | JWT requerido |
| `DELETE` | `/api/v1/cancellations/{id}/items/{itemId}` | Elimina partida | JWT requerido |

### Carrito (8 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/cart` | Carrito e ítems | JWT requerido |
| `POST` | `/api/v1/users/{id}/cart` | Crea o reactiva carrito | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/cart` | Cambia estado del carrito | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/cart` | Desactiva carrito | JWT requerido |
| `GET` | `/api/v1/users/{id}/cart/items` | Ítems del carrito | JWT requerido |
| `POST` | `/api/v1/users/{id}/cart/items` | Agrega o consolida ítem | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/cart/items/{productId}/{providerId}` | Cambia cantidad | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/cart/items/{productId}/{providerId}` | Quita ítem | JWT requerido |

### Catálogo (15 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/categories` | Lista categorías activas | Público/token opcional |
| `POST` | `/api/v1/categories` | Crea una categoría | JWT requerido |
| `GET` | `/api/v1/categories/{id}` | Obtiene una categoría | Público/token opcional |
| `PATCH` | `/api/v1/categories/{id}` | Actualiza una categoría | JWT requerido |
| `DELETE` | `/api/v1/categories/{id}` | Desactiva una categoría | JWT requerido |
| `GET` | `/api/v1/products` | Lista productos activos | Público/token opcional |
| `POST` | `/api/v1/products` | Crea un producto con categoría y proveedor | JWT requerido |
| `GET` | `/api/v1/products/{id}` | Obtiene un producto | Público/token opcional |
| `PATCH` | `/api/v1/products/{id}` | Actualiza un producto | JWT requerido |
| `DELETE` | `/api/v1/products/{id}` | Desactiva un producto | JWT requerido |
| `POST` | `/api/v1/products/{id}/categories` | Asocia categoría | JWT requerido |
| `DELETE` | `/api/v1/products/{id}/categories/{categoryId}` | Desasocia categoría | JWT requerido |
| `GET` | `/api/v1/products/{id}/providers` | Proveedores del producto | JWT requerido |
| `POST` | `/api/v1/products/{id}/providers` | Asocia proveedor | JWT requerido |
| `DELETE` | `/api/v1/products/{id}/providers/{userId}` | Desasocia proveedor | JWT requerido |

### Catálogo híbrido (1 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/products/{id}/detail` | Producto + categorías + reseñas MongoDB | JWT requerido |

### Devoluciones (9 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/returns` | Lista devoluciones | JWT requerido |
| `POST` | `/api/v1/returns` | Solicita devolución | JWT requerido |
| `GET` | `/api/v1/returns/{id}` | Obtiene devolución | JWT requerido |
| `PATCH` | `/api/v1/returns/{id}` | Resuelve devolución | JWT requerido |
| `DELETE` | `/api/v1/returns/{id}` | Rechaza devolución | JWT requerido |
| `GET` | `/api/v1/returns/{id}/items` | Partidas de devolución | JWT requerido |
| `POST` | `/api/v1/returns/{id}/items` | Agrega partida de devolución | JWT requerido |
| `PATCH` | `/api/v1/returns/{id}/items/{itemId}` | Actualiza partida | JWT requerido |
| `DELETE` | `/api/v1/returns/{id}/items/{itemId}` | Rechaza partida | JWT requerido |

### Disponibilidad (2 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/health/ready` | Estado de dependencias PostgreSQL y MongoDB | Público/token opcional |
| `GET` | `/health` | Health del proceso sin datos sensibles | Público/token opcional |

### Domicilios MongoDB (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/addresses` | Lista domicilios MongoDB | JWT requerido |
| `POST` | `/api/v1/users/{id}/addresses` | Crea domicilio MongoDB | JWT requerido |
| `GET` | `/api/v1/users/{id}/addresses/{addressId}` | Obtiene domicilio MongoDB | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/addresses/{addressId}` | Actualiza domicilio MongoDB | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/addresses/{addressId}` | Desactiva domicilio MongoDB | JWT requerido |

### Domicilios SQL (9 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/sql-addresses` | Lista domicilios SQL | JWT requerido |
| `POST` | `/api/v1/users/{id}/sql-addresses` | Crea domicilio SQL | JWT requerido |
| `GET` | `/api/v1/users/{id}/sql-addresses/{addressId}` | Obtiene domicilio SQL | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/sql-addresses/{addressId}` | Actualiza domicilio SQL | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/sql-addresses/{addressId}` | Desactiva domicilio SQL | JWT requerido |
| `GET` | `/api/v1/users/{id}/sql-addresses/{addressId}/components` | Componentes del domicilio | JWT requerido |
| `POST` | `/api/v1/users/{id}/sql-addresses/{addressId}/components` | Agrega componente | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/sql-addresses/{addressId}/components/{componentId}` | Actualiza componente | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/sql-addresses/{addressId}/components/{componentId}` | Desactiva componente | JWT requerido |

### Envíos (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/shipments` | Lista envíos | JWT requerido |
| `POST` | `/api/v1/shipments` | Crea envío SQL | JWT requerido |
| `GET` | `/api/v1/shipments/{id}` | Obtiene envío | JWT requerido |
| `PATCH` | `/api/v1/shipments/{id}` | Actualiza envío | JWT requerido |
| `DELETE` | `/api/v1/shipments/{id}` | Marca envío fallido | JWT requerido |

### GraphQL (1 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `POST` | `/graphql` | Query o mutation GraphQL; resolvers de escritura autenticados | Público/token opcional |

### Híbridos (1 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/profile` | Perfil SQL + domicilios MongoDB | JWT requerido |

### Lista de deseos (3 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/wishlist` | Lista de deseos | JWT requerido |
| `POST` | `/api/v1/users/{id}/wishlist` | Agrega producto | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/wishlist/{productId}` | Quita producto | JWT requerido |

### Métodos de pago (4 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/payment-methods` | Métodos del usuario | JWT requerido |
| `POST` | `/api/v1/users/{id}/payment-methods` | Registra método del usuario | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/payment-methods/{methodId}` | Actualiza método del usuario | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/payment-methods/{methodId}` | Desactiva método del usuario | JWT requerido |

### Pagos (17 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/payment-method-types` | Tipos de método de pago | JWT requerido |
| `POST` | `/api/v1/payment-method-types` | Crea tipo | JWT requerido |
| `PATCH` | `/api/v1/payment-method-types/{id}` | Actualiza tipo | JWT requerido |
| `DELETE` | `/api/v1/payment-method-types/{id}` | Desactiva tipo | JWT requerido |
| `GET` | `/api/v1/payment-methods` | Catálogo de métodos | JWT requerido |
| `POST` | `/api/v1/payment-methods` | Crea método | JWT requerido |
| `PATCH` | `/api/v1/payment-methods/{id}` | Actualiza método | JWT requerido |
| `DELETE` | `/api/v1/payment-methods/{id}` | Desactiva método | JWT requerido |
| `GET` | `/api/v1/payments` | Lista pagos | JWT requerido |
| `POST` | `/api/v1/payments` | Registra pago | JWT requerido |
| `GET` | `/api/v1/payments/{id}` | Obtiene pago | JWT requerido |
| `PATCH` | `/api/v1/payments/{id}` | Actualiza pago | JWT requerido |
| `DELETE` | `/api/v1/payments/{id}` | Rechaza pago | JWT requerido |
| `GET` | `/api/v1/payments/{id}/transactions` | Transacciones del pago | JWT requerido |
| `POST` | `/api/v1/payments/{id}/transactions` | Registra transacción | JWT requerido |
| `PATCH` | `/api/v1/payments/{id}/transactions/{transactionId}` | Actualiza transacción | JWT requerido |
| `DELETE` | `/api/v1/payments/{id}/transactions/{transactionId}` | Desactiva transacción | JWT requerido |

### Partidas (4 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/orders/{id}/items` | Partidas del pedido | JWT requerido |
| `POST` | `/api/v1/orders/{id}/items` | Agrega partida | JWT requerido |
| `PATCH` | `/api/v1/orders/{id}/items/{itemId}` | Actualiza partida | JWT requerido |
| `DELETE` | `/api/v1/orders/{id}/items/{itemId}` | Elimina partida | JWT requerido |

### Pedidos (4 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/orders` | Lista pedidos según rol | JWT requerido |
| `GET` | `/api/v1/orders/{id}` | Obtiene pedido y partidas | JWT requerido |
| `PATCH` | `/api/v1/orders/{id}` | Actualiza pedido o estado | JWT requerido |
| `DELETE` | `/api/v1/orders/{id}` | Desactiva pedido | JWT requerido |

### Pedidos híbridos (2 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `POST` | `/api/v1/orders` | Crea pedido con seguimiento MongoDB e idempotencia | JWT requerido |
| `GET` | `/api/v1/orders/{id}/detail` | Pedido + partidas + seguimiento MongoDB | JWT requerido |

### Personas (4 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users/{id}/person` | Datos personales | JWT requerido |
| `PUT` | `/api/v1/users/{id}/person` | Crea o reemplaza datos personales | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/person` | Actualiza datos personales | JWT requerido |
| `DELETE` | `/api/v1/users/{id}/person` | Desactiva datos personales | JWT requerido |

### Reembolsos (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/refunds` | Lista reembolsos | JWT requerido |
| `POST` | `/api/v1/refunds` | Registra reembolso | JWT requerido |
| `GET` | `/api/v1/refunds/{id}` | Obtiene reembolso | JWT requerido |
| `PATCH` | `/api/v1/refunds/{id}` | Corrige motivo | JWT requerido |
| `DELETE` | `/api/v1/refunds/{id}` | Elimina reembolso | JWT requerido |

### Reseñas MongoDB (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/products/{id}/reviews` | Lista reseñas (público) | Público/token opcional |
| `POST` | `/api/v1/products/{id}/reviews` | Publica reseña | JWT requerido |
| `GET` | `/api/v1/products/{id}/reviews/{reviewId}` | Obtiene reseña (público) | Público/token opcional |
| `PATCH` | `/api/v1/products/{id}/reviews/{reviewId}` | Edita reseña propia | JWT requerido |
| `DELETE` | `/api/v1/products/{id}/reviews/{reviewId}` | Elimina reseña propia | JWT requerido |

### Seguimiento MongoDB (5 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/orders/{id}/tracking` | Seguimiento del pedido | JWT requerido |
| `POST` | `/api/v1/orders/{id}/tracking` | Registra evento de seguimiento | JWT requerido |
| `GET` | `/api/v1/orders/{id}/tracking/{trackingId}` | Obtiene evento | JWT requerido |
| `PATCH` | `/api/v1/orders/{id}/tracking/{trackingId}` | Corrige evento | JWT requerido |
| `DELETE` | `/api/v1/orders/{id}/tracking/{trackingId}` | Historial inmutable (403) | JWT requerido |

### Simulación (4 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/simulation/jobs` | Lista trabajos de simulación | JWT requerido |
| `GET` | `/api/v1/simulation/jobs/{id}` | Consulta un trabajo | JWT requerido |
| `POST` | `/api/v1/simulation/run` | Genera usuarios, productos o pedidos sintéticos | JWT requerido |
| `GET` | `/api/v1/simulation/statistics` | Conteos y estado de trabajos | JWT requerido |

### Usuarios (6 operaciones)

| Método | Ruta | Función declarada | Acceso |
|---|---|---|---|
| `GET` | `/api/v1/users` | Lista identidades | JWT requerido |
| `POST` | `/api/v1/users` | Crea una identidad con rol | JWT requerido |
| `GET` | `/api/v1/users/{id}` | Obtiene una identidad | JWT requerido |
| `PATCH` | `/api/v1/users/{id}` | Actualiza nick, correo o estado | JWT requerido |
| `DELETE` | `/api/v1/users/{id}` | Desactiva una identidad | JWT requerido |
| `PATCH` | `/api/v1/users/{id}/role` | Reasigna el rol de negocio | JWT requerido |

### Parámetros, respuestas y errores

- La paginación habitual acepta `page` y `limit`; el contrato define normalmente `limit` entre 1 y 100, con valor por defecto 20.
- Los filtros varían por módulo; el catálogo anterior identifica las rutas. Los parámetros exactos y cuerpos deben consultarse en `/docs` y `openapi.json`.
- Los errores se devuelven en JSON con código, mensaje y `request_id` cuando aplica. Códigos observados/documentados incluyen `400`, `401`, `403`, `404`, `409`, `422`, `500` y `503`.
- La API devuelve `X-Request-Id` como encabezado de correlación y el cuerpo de las respuestas puede repetir `request_id`.

### Evidencia previa registrada en la guía funcional

| Verificación | Resultado |
|---|---|
| `GET /health` en VPS | HTTP 200, `{"status":"ok"}` |
| `GET /api/v1/health/ready` en VPS | HTTP 200; PostgreSQL y MongoDB `up` |
| `GET /docs` | HTTP 200 |
| `GET /openapi.json` | HTTP 200; contrato servido |
| `GET /api/v1/products?limit=5` | HTTP 200; cinco productos, total 13,753 |
| `POST /graphql` con `products(limit:5)` | HTTP 200; cinco productos y `request_id` |
| Validación local TypeScript | `npm.cmd run typecheck` correcta |
| Build local | `npm.cmd run build` correcto |
| Pruebas unitarias locales | 8/8 aprobadas |

Estas verificaciones cubren disponibilidad, catálogo y una query GraphQL. No demuestran por sí mismas el flujo completo de compra, todas las mutaciones ni todas las rutas del catálogo.

### Fuentes de rutas y funcionalidades

- Contrato: `docs/OpenAPI/openapi.json` y `api/docs/openapi.json`.
- Código de montaje/rutas: `api/src/app.ts` y `api/src/modules/*.ts`.
- RBAC: `api/src/security/rbac.ts` y middleware por módulo.
- GraphQL: `api/src/modules/graphql.ts` y `graphql/schema.graphql`.
- Resultados: `tests/resultados/registro_pruebas.md` y evidencias de VPS.

Al modificar rutas o esquemas, regenerar el contrato desde `api/` con `npm run openapi:export`, revisar el diff y actualizar este catálogo. No cambiar la configuración del VPS como parte de la regeneración.
