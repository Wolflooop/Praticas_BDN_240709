# Modelo relacional derivado del DDL PostgreSQL

> Representacion tecnica derivada de `sql/cambios/schema_postgres.sql`. No sustituye el archivo de modelo relacional exportado desde Archify que pide la guia.

El DDL contiene **25 tablas** y 43 relaciones FK explicitas detectadas.

## Entidades

- `tb_carts`
- `tb_logs`
- `tb_order_cancellations`
- `tb_orders`
- `tb_payment_methods`
- `tb_payment_transaction`
- `tb_payments`
- `tb_people`
- `tb_products`
- `tb_refunds`
- `tb_returns`
- `tb_shipments`
- `tb_user_addresses`
- `tb_users`
- `tbc_categories`
- `tbc_payment_methods_types`
- `tbd_address_components`
- `tbd_cancellation_items`
- `tbd_cart_items`
- `tbd_order_items`
- `tbd_products_categories`
- `tbd_products_users_providers`
- `tbd_return_items`
- `tbd_user_payment_methods`
- `tbd_users_wishlist_products`

## Relaciones FK detectadas

- `tb_carts`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_tb_carts_ibfk_1`).
- `tb_order_cancellations`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_order_cancellations_order`).
- `tb_order_cancellations`.`requested_by` -> `tb_users`.`id` (constraint `fk_v2_fk_order_cancellations_user`).
- `tb_orders`.`buyer_id` -> `tb_users`.`id` (constraint `fk_v2_fk_orders_buyer`).
- `tb_orders`.`purchase_group_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_orders_purchase_group`).
- `tb_orders`.`seller_id` -> `tb_users`.`id` (constraint `fk_v2_tb_orders_ibfk_1`).
- `tb_payment_methods`.`payment_method_type_id` -> `tbc_payment_methods_types`.`id` (constraint `fk_v2_fk_tb_payment_methods_type`).
- `tb_payment_transaction`.`payment_id` -> `tb_payments`.`id` (constraint `fk_v2_fk_trans_payment`).
- `tb_payments`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_payments_order`).
- `tb_payments`.`purchase_group_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_payments_purchase_group`).
- `tb_payments`.`user_payment_method_id` -> `tbd_user_payment_methods`.`id` (constraint `fk_v2_fk_payments_user_method`).
- `tb_people`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_fk_people_users`).
- `tb_refunds`.`payment_id` -> `tb_payments`.`id` (constraint `fk_v2_fk_refunds_payment`).
- `tb_returns`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_returns_order_hdr`).
- `tb_returns`.`requested_by` -> `tb_users`.`id` (constraint `fk_v2_fk_returns_user`).
- `tb_shipments`.`address_id` -> `tb_user_addresses`.`id` (constraint `fk_v2_fk_shipments_address`).
- `tb_shipments`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_shipments_order`).
- `tb_shipments`.`product_id` -> `tb_products`.`id` (constraint `fk_v2_fk_shipments_product`).
- `tb_shipments`.`return_id` -> `tb_returns`.`id` (constraint `fk_v2_fk_shipments_return`).
- `tb_user_addresses`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_fk_addresses_users`).
- `tbc_categories`.`sup_id_category` -> `tbc_categories`.`id` (constraint `fk_v2_fk_superior_category`).
- `tbd_address_components`.`address_id` -> `tb_user_addresses`.`id` (constraint `fk_v2_fk_component_address`).
- `tbd_address_components`.`address_id, address_sup_id` -> `tbd_address_components`.`address_id, id` (constraint `fk_v2_fk_component_parent`).
- `tbd_cancellation_items`.`cancellation_id` -> `tb_order_cancellations`.`id` (constraint `fk_v2_fk_cancellation_items_header`).
- `tbd_cancellation_items`.`order_item_id` -> `tbd_order_items`.`id` (constraint `fk_v2_fk_cancellation_order_item`).
- `tbd_cancellation_items`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_cancellations_order`).
- `tbd_cancellation_items`.`requested_by` -> `tb_users`.`id` (constraint `fk_v2_fk_cancellations_user`).
- `tbd_cart_items`.`cart_id` -> `tb_carts`.`id` (constraint `fk_v2_fk_cart_items_cart`).
- `tbd_cart_items`.`provider_id, product_id` -> `tbd_products_users_providers`.`user_id, product_id` (constraint `fk_v2_fk_cart_items_provider_product`).
- `tbd_order_items`.`seller_order_id` -> `tb_orders`.`id` (constraint `fk_v2_tbd_order_items_ibfk_1`).
- `tbd_order_items`.`product_id, provider_id` -> `tbd_products_users_providers`.`product_id, user_id` (constraint `fk_v2_tbd_order_items_ibfk_2`).
- `tbd_products_categories`.`category_id` -> `tbc_categories`.`id` (constraint `fk_v2_fk_pc_category`).
- `tbd_products_categories`.`product_id` -> `tb_products`.`id` (constraint `fk_v2_fk_pc_product`).
- `tbd_products_users_providers`.`product_id` -> `tb_products`.`id` (constraint `fk_v2_fk_products2`).
- `tbd_products_users_providers`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_fk_user1`).
- `tbd_return_items`.`return_id` -> `tb_returns`.`id` (constraint `fk_v2_fk_return_items_header`).
- `tbd_return_items`.`product_id` -> `tb_products`.`id` (constraint `fk_v2_fk_return_items_product`).
- `tbd_return_items`.`order_id` -> `tb_orders`.`id` (constraint `fk_v2_fk_returns_order`).
- `tbd_user_payment_methods`.`payment_method_id` -> `tb_payment_methods`.`id` (constraint `fk_v2_fk_user_payment_methods_catalog`).
- `tbd_user_payment_methods`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_tbd_user_payment_methods_ibfk_1`).
- `tbd_user_payment_methods`.`payment_method_type_id` -> `tbc_payment_methods_types`.`id` (constraint `fk_v2_tbd_user_payment_methods_ibfk_2`).
- `tbd_users_wishlist_products`.`product_id` -> `tb_products`.`id` (constraint `fk_v2_fk_products3`).
- `tbd_users_wishlist_products`.`user_id` -> `tb_users`.`id` (constraint `fk_v2_fk_user2`).

## Exportacion Archify pendiente

La guia solicita adjuntar el MR vigente generado en Archify y cotejarlo con las estructuras desplegadas. Ese archivo no estaba dentro del ZIP suministrado; debe exportarse desde Archify y reemplazar/complementar esta representacion.
