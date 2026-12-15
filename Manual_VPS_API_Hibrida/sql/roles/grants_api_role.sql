-- Plantilla de privilegios mínimos para la cuenta PostgreSQL de la API.
-- 1) Sustituye el valor de api_role por el nombre REAL de una cuenta ya creada.
-- 2) Ejecuta después de aplicar migrations/001, 002 y 003.
-- 3) No crea usuarios, no asigna contraseñas y no modifica datos.
\set api_role 'REEMPLAZAR_API_PG_USER'

GRANT USAGE ON SCHEMA public TO :"api_role";

GRANT SELECT ON
    public.tb_users,
    public.tb_people,
    public.tb_products,
    public.tb_orders,
    public.tbd_order_items,
    public.tbd_products_users_providers,
    public.tbd_products_categories,
    public.tbc_categories,
    public.tb_user_addresses,
    public.tbd_address_components,
    public.tbd_user_payment_methods,
    public.tbd_users_wishlist_products,
    public.tb_carts,
    public.tbd_cart_items,
    public.tb_payment_methods,
    public.tbc_payment_methods_types,
    public.tb_payments,
    public.tb_payment_transaction,
    public.tb_refunds,
    public.tb_shipments,
    public.tb_returns,
    public.tbd_return_items,
    public.tb_order_cancellations,
    public.tbd_cancellation_items,
    public.tb_logs,
    public.api_user_roles,
    public.api_outbox,
    public.api_idempotency
TO :"api_role";

GRANT INSERT, UPDATE ON
    public.tb_users,
    public.tb_people,
    public.tb_products,
    public.tb_orders,
    public.tbd_order_items,
    public.tbd_products_users_providers,
    public.tbd_products_categories,
    public.tbc_categories,
    public.tb_user_addresses,
    public.tbd_address_components,
    public.tbd_user_payment_methods,
    public.tbd_users_wishlist_products,
    public.tb_carts,
    public.tbd_cart_items,
    public.tb_payment_methods,
    public.tbc_payment_methods_types,
    public.tb_payments,
    public.tb_payment_transaction,
    public.tb_refunds,
    public.tb_shipments,
    public.tb_returns,
    public.tbd_return_items,
    public.tb_order_cancellations,
    public.tbd_cancellation_items,
    public.tb_logs,
    public.api_user_roles,
    public.api_outbox,
    public.api_idempotency
TO :"api_role";

GRANT DELETE ON
    public.tbd_cart_items,
    public.tbd_cancellation_items,
    public.tb_refunds
TO :"api_role";

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"api_role";
