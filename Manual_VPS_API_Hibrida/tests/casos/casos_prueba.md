# Casos de prueba de la entrega

Los tests ejecutables existentes se conservan en `api/test/unit/app.test.ts` y `api/test/integration/db.test.ts`.

| ID | Tipo | Caso | Resultado esperado | Evidencia requerida |
|---|---|---|---|---|
| UT-01 | Unitario | `GET /health` genera `X-Request-Id` propio | 200 y UUID en cabecera | Salida `npm test` |
| UT-02 | Unitario | readiness con PostgreSQL/Mongo falsos activos | 200, dependencias `up` | Salida `npm test` |
| UT-03 | Unitario | readiness con Mongo caido | 503 sin filtrar secreto | Salida `npm test` |
| UT-04 | Unitario | catalogo publico sin JWT | 200 | Salida `npm test` |
| UT-05 | Unitario | recurso privado sin JWT | 401 `AUTH_REQUIRED` | Salida `npm test` |
| UT-06 | Unitario | ruta inexistente | 404 `NOT_FOUND` | Salida `npm test` |
| UT-07 | Unitario | JSON invalido | 400 `INVALID_JSON` | Salida `npm test` |
| UT-08 | Unitario | variables invalidas no filtran valores | error con nombres de variables | Salida `npm test` |
| INT-01 | Integracion | conexiones reales PostgreSQL y MongoDB | readiness 200 | Salida con `.env` de pruebas |
| INT-02 | Integracion | credenciales invalidas | readiness 503 | Solo ambiente local aislado |
| GQL-01 | API | consulta publica de productos | data GraphQL | HTTP response + request_id |
| VPS-01 | VPS | REST y Swagger | HTTP/HTTPS segun proxy | captura del navegador |
| VPS-02 | VPS | GraphQL query | respuesta y persistencia | captura/respuesta JSON |
| VPS-03 | VPS | reinicio controlado y persistencia | datos conservados | consultas antes/despues |

No se marca un caso como aprobado por la sola existencia del archivo de prueba.
