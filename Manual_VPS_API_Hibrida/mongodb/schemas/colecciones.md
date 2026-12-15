# Schemas MongoDB derivados del validador implementado

La fuente ejecutable es `../scripts/init_collections.js`. El archivo define validadores `$jsonSchema` para cuatro colecciones fisicas: tres colecciones funcionales y una coleccion de auditoria.

## `col_users_adress`

Campos requeridos: `user_id` (int), `street` (string, minimo 3), `city` (string, minimo 2), `state` (string, minimo 2), `postal_code` (string de 5 digitos) y `status` (`active` o `inactive`). `is_default` es booleano.

## `col_products_reviews`

Campos requeridos: `product_id` (int), `user_id` (int), `rating` (int de 1 a 5), `comment` (string, minimo 5) y `created_at` (date). `verified_purchase` es booleano.

## `col_shipment_tracking`

Campos requeridos: `order_id` (int), `tracking_number` (string, minimo 5), `carrier` (DHL, FedEx, Estafeta o UPS), `status` (Preparando, En transito, En reparto, Entregado o Incidencia), `location` (string, minimo 3) y `event_date` (date).

## `col_logs` (auditoria)

Campos requeridos: `timestamp` (date), `operation` (CREATE, READ, UPDATE, DELETE o AUTH_DENIED), `user`, `role`, `ip_address`, `collection`, `document_id`, `description` (string) y `status` (success, denied o error). `previous_data` y `new_data` aceptan objeto o null.

**Alcance:** la matriz del proyecto considera tres colecciones funcionales (`col_users_adress`, `col_products_reviews`, `col_shipment_tracking`); `col_logs` es auxiliar de auditoria. Estos schemas proceden del codigo, no de una exportacion de Archify.
