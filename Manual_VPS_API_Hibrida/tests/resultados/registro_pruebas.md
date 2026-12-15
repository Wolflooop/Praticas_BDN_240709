# Registro de resultados y evidencias

**Fecha de actualización:** 15 de diciembre de 2026.

## Validaciones locales de la API

| Validación | Resultado comprobado | Evidencia |
|---|---|---|
| Node.js / npm | Node.js v24.20.0; npm 11.19.0 | `evidencia_pruebas_locales.txt` |
| `npm.cmd ci` | 201 paquetes instalados; 202 auditados en 59 s | `evidencia_pruebas_locales.txt` |
| TypeScript | `npm.cmd run typecheck` terminó sin errores | `evidencia_pruebas_locales.txt` |
| Build | `npm.cmd run build` terminó correctamente | `evidencia_pruebas_locales.txt` |
| Unit tests | 1 archivo; 8 de 8 pruebas aprobadas | `evidencia_pruebas_locales.txt` |

npm reportó dos vulnerabilidades moderadas y un aviso de script de instalación pendiente de aprobación para esbuild. No se ejecutó `npm audit fix --force` ni se alteraron versiones para evitar cambios incompatibles.

## Validaciones del VPS

| Validación | Resultado comprobado | Evidencia |
|---|---|---|
| Contenedores del proyecto | 7 contenedores en ejecución; API, PostgreSQL, MySQL y MongoDB healthy | `evidencia_docker_vps.txt` |
| API `/health` | HTTP 200, `status=ok` | `evidencia_salud_api_vps.txt` |
| API `/api/v1/health/ready` | HTTP 200; PostgreSQL y MongoDB `up` | `evidencia_salud_api_vps.txt` |
| Swagger `/docs` | HTTP 200 | `evidencia_rest_graphql_vps.txt` |
| OpenAPI `/openapi.json` | HTTP 200; 270192 bytes | `evidencia_rest_graphql_vps.txt` |
| REST catálogo | HTTP 200; 5 productos devueltos; total 13753 | `evidencia_rest_graphql_vps.txt` |
| GraphQL catálogo | HTTP 200; 5 productos; `request_id` registrado | `evidencia_rest_graphql_vps.txt` |

## Evidencia visual extraída del manual suministrado

Se extrajeron 11 imágenes de las Figuras 1 a 11 del PDF `Manual_VPS_API_HIBRIDA.pdf`. Se guardaron en `evidencias/` y se documentó su página y contenido en `evidencias/indice_evidencias.md`. Las imágenes conservan la procedencia del documento fuente; no se atribuye una fecha de captura nueva.

## Pruebas pendientes

- Ejecutar `npm.cmd run test:integration` únicamente contra bases de prueba aisladas; no apuntar a las bases activas del VPS.
- Completar y grabar el escenario de compra solicitado en la guía desde Swagger, conservando los identificadores de una misma ejecución.
- Documentar desde Swagger la creación de usuario, carrito, método de pago, transacción, autorización, orden, envío, entrega y reseña.
- Acreditar en PostgreSQL y MongoDB la persistencia de los registros generados por ese mismo escenario y correlacionar `request_id` en auditoría.
- Completar el rechazo RBAC desde Swagger con un usuario/rol de prueba sin permiso.
- Incorporar exportaciones oficiales de Archify para MR, Schemas NoSQL y diccionarios, si la actividad exige esos archivos como exportación oficial. Los documentos actuales derivados del DDL/validadores no se presentan como exportaciones oficiales.
- Capturas nuevas de Swagger, REST y GraphQL pueden añadirse si el docente exige evidencia visual de la sesión de validación más reciente. Las capturas existentes del PDF se conservan con su procedencia original.

## Seguridad y límites

No se ejecutaron mutaciones GraphQL, escrituras manuales en los gestores, reinicios de contenedores, restauraciones, `docker compose up/down`, ni operaciones destructivas. No se probó persistencia mediante reinicio para no alterar los servicios. No se incluyen secretos ni archivos `.env` reales.
