# Triggers

- `003_api_audit_triggers.sql`: triggers de auditoria PostgreSQL de la API, aplicados a las 24 tablas de negocio; `tb_logs` queda excluida para evitar recursividad.
- `mysql_audit_triggers.sql`: 72 definiciones de triggers extraidas del respaldo MySQL `db_test_7b`, sin datos de tablas y sin el DEFINER original.

El archivo `schema_postgres.sql` incluye ademas la funcion y los triggers `fn_v2_set_last_update` para actualizar `last_update`. Los archivos son material de entrega; no se ejecutaron durante esta preparacion.
