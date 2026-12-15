# Diccionario de datos MongoDB

| Coleccion | Campo | Tipo/regla |
|---|---|---|
| `col_users_adress` | `user_id` | int requerido |
| `col_users_adress` | `street`, `city`, `state` | string; longitudes minimas 3/2/2 |
| `col_users_adress` | `postal_code` | string de cinco digitos |
| `col_users_adress` | `is_default` | boolean opcional |
| `col_users_adress` | `status` | enum `active` / `inactive` |
| `col_products_reviews` | `product_id`, `user_id` | int requeridos |
| `col_products_reviews` | `rating` | int entre 1 y 5 |
| `col_products_reviews` | `comment` | string de al menos cinco caracteres |
| `col_products_reviews` | `verified_purchase` | boolean opcional |
| `col_products_reviews` | `created_at` | date requerido |
| `col_shipment_tracking` | `order_id` | int requerido |
| `col_shipment_tracking` | `tracking_number` | string minimo cinco caracteres |
| `col_shipment_tracking` | `carrier` | DHL, FedEx, Estafeta o UPS |
| `col_shipment_tracking` | `status` | enum de cinco estados definidos en el validador |
| `col_shipment_tracking` | `location` | string minimo tres caracteres |
| `col_shipment_tracking` | `event_date` | date requerido |
| `col_logs` | `timestamp`, `operation`, `user`, `role`, `ip_address`, `collection`, `document_id`, `description`, `status` | campos de auditoria requeridos |
| `col_logs` | `previous_data`, `new_data` | objeto o null |

Fuente: `mongodb/scripts/init_collections.js`. Cotejo Archify pendiente.
