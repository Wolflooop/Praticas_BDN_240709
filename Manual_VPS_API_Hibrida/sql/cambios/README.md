# Cambios SQL

- `schema_postgres.sql`: esquema aditivo PostgreSQL `db_test_7b`; declara 25 tablas, claves/indices y triggers de actualizacion `last_update`. Usa `CREATE TABLE IF NOT EXISTS` y no contiene `DROP TABLE` ni `DELETE`.
- `001_api_identity_audit.sql`: agrega tabla de roles de la API y columnas/indices de auditoria.
- `002_api_hybrid_outbox.sql`: agrega outbox e idempotencia.

Orden de referencia: revisar el esquema existente y respaldo; aplicar el esquema base solo donde corresponda; despues migraciones 001 y 002; finalmente revisar 003 en `../triggers/`. No ejecutar directamente contra el VPS sin ventana, respaldo y autorizacion DBA. Las migraciones son aditivas, pero eso no sustituye una validacion previa del estado real.
