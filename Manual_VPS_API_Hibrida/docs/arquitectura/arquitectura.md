# Arquitectura de la API hibrida

## Componentes

- **API REST (Node.js 22 / TypeScript / Express 5):** recursos bajo `/api/v1`, Swagger UI en `/docs`, OpenAPI en `/openapi.json` y health/readiness.
- **GraphQL:** integrado en el mismo proceso HTTP en `/graphql`; no es un contenedor independiente.
- **PostgreSQL 17:** persistencia relacional, identidad y transacciones; esquema de 25 tablas.
- **MongoDB 7.0:** domicilios, resenas, tracking y bitacora NoSQL. La implementacion define 3 colecciones funcionales y `col_logs` para auditoria.
- **MySQL 8.4:** se conserva como servicio de la infraestructura previa; el README del proyecto delimita la API de esta unidad a PostgreSQL + MongoDB.
- **Herramientas administrativas:** pgAdmin, phpMyAdmin y Mongo Express. Los puertos de bases y paneles quedan publicados en `HOST_BIND` (por defecto `127.0.0.1`) y requieren tunel/ acceso privado.

## Flujo

```mermaid
flowchart LR
    C[Cliente / pruebas] -->|REST /api/v1| API[API Node.js / Express]
    C -->|GraphQL /graphql| API
    API --> PG[(PostgreSQL 17)]
    API --> MG[(MongoDB 7.0)]
    API -. infraestructura previa .-> MY[(MySQL 8.4)]
    PG --- PA[pgAdmin]
    MY --- PM[phpMyAdmin]
    MG --- ME[Mongo Express]
```

## Redes y persistencia

El Compose base descargado del VPS declara `postgres_network`, `mongo_network`, `mysql_network` y `application_network`; usa volumenes persistentes para MySQL, PostgreSQL, pgAdmin y MongoDB. La API comparte `postgres_network` y `application_network`, permitiendo acceso a PostgreSQL y MongoDB por DNS de servicio. El archivo de entrega consolida el servicio API con la infraestructura de ese Compose.

## Publicacion

La configuracion de API que acompana al codigo actual publica `40908:3000` en `0.0.0.0`; el Compose consolidado mantiene esa referencia mediante `API_BIND`. Los paneles y motores conservan `HOST_BIND=127.0.0.1`. No se verifico en esta preparacion la terminacion HTTPS/proxy inverso ni la accesibilidad externa actual.

## Seguridad y trazabilidad

JWT, roles de negocio, comprobacion de propiedad, request IDs, auditoria REST/GraphQL, migraciones de identidad/outbox/idempotencia, triggers SQL y `col_logs`. Nunca se versiona `.env` real.
