# Indices MongoDB

Extraidos de `mongodb/scripts/init_collections.js`:

| Coleccion | Indice | Claves | Restricciones |
|---|---|---|---|
| `col_users_adress` | `idx_user_status` | `{ user_id: 1, status: 1 }` | Compuesto |
| `col_products_reviews` | `idx_product_rating` | `{ product_id: 1, rating: -1 }` | Compuesto |
| `col_shipment_tracking` | `idx_order_id` | `{ order_id: 1 }` | Simple |
| `col_shipment_tracking` | `idx_tracking_unique` | `{ tracking_number: 1 }` | Unico |
| `col_logs` | `idx_logs_date_role` | `{ timestamp: -1, role: 1 }` | Compuesto |

La funcion de inicializacion utiliza `createIndex`; MongoDB conserva el indice existente cuando la definicion coincide.
