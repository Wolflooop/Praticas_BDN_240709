# Roles SQL

`grants_api_role.sql` asigna privilegios minimos a una cuenta PostgreSQL que ya debe existir. Reemplazar `REEMPLAZAR_API_PG_USER` por el nombre exacto de la cuenta de servicio revisada. El script no crea usuarios ni contrasenas. La migracion `001_api_identity_audit.sql` define los roles de negocio persistidos en `api_user_roles`: `superadmin`, `admin`, `seller`, `buyer`, `support` y `common`. El actor anonimo `not_registered` no se almacena en esa tabla.

El respaldo MySQL proporcionado no incluye DDL verificable de usuarios/roles/GRANT para reproducir las cuentas; no se inventan.
