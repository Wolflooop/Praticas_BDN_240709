# Vistas MongoDB

Las cinco vistas se declaran en `mongodb/scripts/init_collections.js` mediante `ensureView`:

| Vista | Coleccion origen | Pipeline funcional |
|---|---|---|
| `vw_active_user_addresses` | `col_users_adress` | Filtra `status: active`. |
| `vw_active_shipments` | `col_shipment_tracking` | Conserva estados Preparando, En transito y En reparto. |
| `vw_product_ratings_summary` | `col_products_reviews` | Agrupa por producto; calcula promedio, total y verificadas. |
| `vw_top_verified_reviews` | `col_products_reviews` | Filtra compras verificadas y ordena por rating/fecha descendente. |
| `vw_logs_audit_summary` | `col_logs` | Agrupa por rol, operacion y estado; calcula total y ultima fecha. |

La inicializacion crea una vista cuando no existe; si existe, no reemplaza su pipeline automaticamente.
