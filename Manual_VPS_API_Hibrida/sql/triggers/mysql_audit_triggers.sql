-- Definiciones DDL de triggers extraidas del respaldo MySQL db_test_7b (2026-12-13).

-- Se excluyeron INSERT/UPDATE/DELETE de datos y se retiró el DEFINER root@localhost.

-- No ejecutar en una base activa sin revisar nombres existentes y respaldar previamente.

-- La cuenta que ejecute el script quedará como DEFINER de los triggers.

DELIMITER ;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_carts_ai` AFTER INSERT ON `tb_carts` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_carts', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tb_carts. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_carts_au` AFTER UPDATE ON `tb_carts` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_carts', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tb_carts. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_carts_ad` AFTER DELETE ON `tb_carts` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_carts', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tb_carts. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_order_cancellations_ai` AFTER INSERT ON `tb_order_cancellations` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_order_cancellations',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado. Datos: ',
            JSON_OBJECT(
                'ID', NEW.ID,
                'order_ID', NEW.order_ID,
                'requested_by', NEW.requested_by,
                'reason', NEW.reason,
                'status', NEW.status,
                'creation_date', NEW.creation_date,
                'last_update', NEW.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_order_cancellations_au` AFTER UPDATE ON `tb_order_cancellations` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_order_cancellations',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Actualización. Anterior: ',
            JSON_OBJECT(
                'order_ID', OLD.order_ID,
                'requested_by', OLD.requested_by,
                'reason', OLD.reason,
                'status', OLD.status
            ),
            ' | Nuevo: ',
            JSON_OBJECT(
                'order_ID', NEW.order_ID,
                'requested_by', NEW.requested_by,
                'reason', NEW.reason,
                'status', NEW.status
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_order_cancellations_ad` AFTER DELETE ON `tb_order_cancellations` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_order_cancellations',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado. Datos anteriores: ',
            JSON_OBJECT(
                'ID', OLD.ID,
                'order_ID', OLD.order_ID,
                'requested_by', OLD.requested_by,
                'reason', OLD.reason,
                'status', OLD.status,
                'creation_date', OLD.creation_date,
                'last_update', OLD.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_orders_ai` AFTER INSERT ON `tb_orders` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_orders',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tb_orders. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'purchase_group_id', NEW.purchase_group_id,
                    'seller_ID', NEW.seller_ID,
                    'buyer_ID', NEW.buyer_ID,
                    'subtotal', NEW.subtotal,
                    'shipping_cost', NEW.shipping_cost,
                    'fulfillment_status', NEW.fulfillment_status,
                    'status', CAST(NEW.status AS UNSIGNED),
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_orders_au` AFTER UPDATE ON `tb_orders` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_orders',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tb_orders. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'purchase_group_id', NEW.purchase_group_id,
                    'seller_ID', NEW.seller_ID,
                    'buyer_ID', NEW.buyer_ID,
                    'subtotal', NEW.subtotal,
                    'shipping_cost', NEW.shipping_cost,
                    'fulfillment_status', NEW.fulfillment_status,
                    'status', CAST(NEW.status AS UNSIGNED),
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update,
                    'OLD', JSON_OBJECT(
                        'subtotal', OLD.subtotal,
                        'shipping_cost', OLD.shipping_cost,
                        'fulfillment_status', OLD.fulfillment_status,
                        'status', CAST(OLD.status AS UNSIGNED)
                    )
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_orders_ad` AFTER DELETE ON `tb_orders` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_orders',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado en tb_orders. ',
            CAST(
                JSON_OBJECT(
                    'ID', OLD.ID,
                    'purchase_group_id', OLD.purchase_group_id,
                    'seller_ID', OLD.seller_ID,
                    'buyer_ID', OLD.buyer_ID,
                    'subtotal', OLD.subtotal,
                    'shipping_cost', OLD.shipping_cost,
                    'fulfillment_status', OLD.fulfillment_status,
                    'status', CAST(OLD.status AS UNSIGNED),
                    'creation_date', OLD.creation_date,
                    'last_update', OLD.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_methods_ai` AFTER INSERT ON `tb_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_methods', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tb_payment_methods. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_methods_au` AFTER UPDATE ON `tb_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_methods', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tb_payment_methods. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_methods_ad` AFTER DELETE ON `tb_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_methods', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tb_payment_methods. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_transaction_ai` AFTER INSERT ON `tb_payment_transaction` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_transaction', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tb_payment_transaction. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_transaction_au` AFTER UPDATE ON `tb_payment_transaction` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_transaction', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tb_payment_transaction. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payment_transaction_ad` AFTER DELETE ON `tb_payment_transaction` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_payment_transaction', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tb_payment_transaction. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payments_ai` AFTER INSERT ON `tb_payments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_payments',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tb_payments. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'order_ID', NEW.order_ID,
                    'purchase_group_id', NEW.purchase_group_id,
                    'user_payment_method_ID', NEW.user_payment_method_ID,
                    'amount', NEW.amount,
                    'installment_number', NEW.installment_number,
                    'installment_total', NEW.installment_total,
                    'payment_status', NEW.payment_status,
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payments_au` AFTER UPDATE ON `tb_payments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_payments',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tb_payments. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'order_ID', NEW.order_ID,
                    'purchase_group_id', NEW.purchase_group_id,
                    'user_payment_method_ID', NEW.user_payment_method_ID,
                    'amount', NEW.amount,
                    'installment_number', NEW.installment_number,
                    'installment_total', NEW.installment_total,
                    'payment_status', NEW.payment_status,
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update,
                    'OLD', JSON_OBJECT(
                        'order_ID', OLD.order_ID,
                        'purchase_group_id', OLD.purchase_group_id,
                        'user_payment_method_ID', OLD.user_payment_method_ID,
                        'amount', OLD.amount,
                        'installment_number', OLD.installment_number,
                        'installment_total', OLD.installment_total,
                        'payment_status', OLD.payment_status
                    )
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_payments_ad` AFTER DELETE ON `tb_payments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_payments',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado en tb_payments. ',
            CAST(
                JSON_OBJECT(
                    'ID', OLD.ID,
                    'order_ID', OLD.order_ID,
                    'purchase_group_id', OLD.purchase_group_id,
                    'user_payment_method_ID', OLD.user_payment_method_ID,
                    'amount', OLD.amount,
                    'installment_number', OLD.installment_number,
                    'installment_total', OLD.installment_total,
                    'payment_status', OLD.payment_status,
                    'creation_date', OLD.creation_date,
                    'last_update', OLD.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_people_ai` AFTER INSERT ON `tb_people` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_people',
        NEW.person_ID,
        'Create',
        CASE SUBSTRING_INDEX(USER(), '@', 1)
            WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
            WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
            ELSE USER()
        END,
        CONCAT('Registro creado en tb_people. ID=', NEW.person_ID)
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_people_au` AFTER UPDATE ON `tb_people` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_people',
        NEW.person_ID,
        'Update',
        CASE SUBSTRING_INDEX(USER(), '@', 1)
            WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
            WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
            ELSE USER()
        END,
        CONCAT('Registro actualizado en tb_people. ID=', NEW.person_ID)
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_people_ad` AFTER DELETE ON `tb_people` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_people',
        OLD.person_ID,
        'Delete',
        CASE SUBSTRING_INDEX(USER(), '@', 1)
            WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
            WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
            ELSE USER()
        END,
        CONCAT('Registro eliminado en tb_people. ID=', OLD.person_ID)
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_products_after_insert` AFTER INSERT ON `tb_products` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_products',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Producto creado: "',
            NEW.name,
            '". SKU: ',
            NEW.SKU,
            ', Precio: $',
            NEW.current_price,
            ', Stock inicial: ',
            NEW.current_stock
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_products_after_update` AFTER UPDATE ON `tb_products` FOR EACH ROW BEGIN
    DECLARE changes_detail TEXT DEFAULT '';

    IF NOT (OLD.SKU <=> NEW.SKU) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'SKU: "',
            OLD.SKU,
            '" -> "',
            NEW.SKU,
            '"; '
        );
    END IF;

    IF NOT (OLD.name <=> NEW.name) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'Nombre: "',
            OLD.name,
            '" -> "',
            NEW.name,
            '"; '
        );
    END IF;

    IF NOT (OLD.description <=> NEW.description) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'Descripcion: "',
            COALESCE(OLD.description, 'NULL'),
            '" -> "',
            COALESCE(NEW.description, 'NULL'),
            '"; '
        );
    END IF;

    IF NOT (OLD.current_price <=> NEW.current_price) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'Precio: $',
            OLD.current_price,
            ' -> $',
            NEW.current_price,
            '; '
        );
    END IF;

    IF NOT (OLD.current_stock <=> NEW.current_stock) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'Stock: ',
            OLD.current_stock,
            ' -> ',
            NEW.current_stock,
            '; '
        );
    END IF;

    IF NOT (OLD.status <=> NEW.status) THEN
        SET changes_detail = CONCAT(
            changes_detail,
            'Estado: ',
            COALESCE(CAST(OLD.status AS UNSIGNED), 0),
            ' -> ',
            COALESCE(CAST(NEW.status AS UNSIGNED), 0),
            '; '
        );
    END IF;

    IF changes_detail <> '' THEN
        INSERT INTO tb_logs (
            table_name,
            record_id,
            table_operation,
            db_user,
            table_description
        )
        VALUES (
            'tb_products',
            NEW.ID,
            'Update',
            USER(),
            TRIM(changes_detail)
        );
    END IF;
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_products_after_delete` AFTER DELETE ON `tb_products` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description,
        operation_date,
        operation_status
    )
    VALUES (
        'tb_products',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Producto eliminado. ID=',
            OLD.ID,
            ', SKU=',
            OLD.SKU,
            ', nombre=',
            OLD.name,
            ', descripcion=',
            COALESCE(OLD.description, 'NULL'),
            ', precio=',
            OLD.current_price,
            ', stock=',
            OLD.current_stock,
            ', status=',
            COALESCE(CAST(OLD.status AS UNSIGNED), 0)
        ),
        CURRENT_TIMESTAMP,
        b'1'
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_refunds_ai` AFTER INSERT ON `tb_refunds` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_refunds',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado. Datos: ',
            JSON_OBJECT(
                'ID', NEW.ID,
                'payment_ID', NEW.payment_ID,
                'amount', NEW.amount,
                'reason', NEW.reason,
                'creation_date', NEW.creation_date,
                'last_update', NEW.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_refunds_au` AFTER UPDATE ON `tb_refunds` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_refunds',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Actualización. Anterior: ',
            JSON_OBJECT(
                'payment_ID', OLD.payment_ID,
                'amount', OLD.amount,
                'reason', OLD.reason
            ),
            ' | Nuevo: ',
            JSON_OBJECT(
                'payment_ID', NEW.payment_ID,
                'amount', NEW.amount,
                'reason', NEW.reason
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_refunds_ad` AFTER DELETE ON `tb_refunds` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_refunds',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado. Datos anteriores: ',
            JSON_OBJECT(
                'ID', OLD.ID,
                'payment_ID', OLD.payment_ID,
                'amount', OLD.amount,
                'reason', OLD.reason,
                'creation_date', OLD.creation_date,
                'last_update', OLD.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_returns_ai` AFTER INSERT ON `tb_returns` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_returns', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tb_returns. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_returns_au` AFTER UPDATE ON `tb_returns` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_returns', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tb_returns. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_returns_ad` AFTER DELETE ON `tb_returns` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_returns', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tb_returns. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_shipments_ai` AFTER INSERT ON `tb_shipments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_shipments',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado. Datos: ',
            JSON_OBJECT(
                'ID', NEW.ID,
                'order_ID', NEW.order_ID,
                'address_ID', NEW.address_ID,
                'return_ID', NEW.return_ID,
                'product_ID', NEW.product_ID,
                'quantity', NEW.quantity,
                'tracking_number', NEW.tracking_number,
                'carrier', NEW.carrier,
                'shipping_status', NEW.shipping_status,
                'shipped_date', NEW.shipped_date,
                'delivered_date', NEW.delivered_date,
                'last_update', NEW.last_update,
                'pickup_point_code', NEW.pickup_point_code,
                'pickup_point_name', NEW.pickup_point_name,
                'pickup_point_address', NEW.pickup_point_address,
                'pickup_point_phone', NEW.pickup_point_phone,
                'pickup_point_hours', NEW.pickup_point_hours,
                'delivery_attempt_date', NEW.delivery_attempt_date,
                'pickup_available_date', NEW.pickup_available_date,
                'collected_date', NEW.collected_date
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_shipments_au` AFTER UPDATE ON `tb_shipments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_shipments',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Actualizacion. Anterior: ',
            JSON_OBJECT(
                'order_ID', OLD.order_ID,
                'address_ID', OLD.address_ID,
                'return_ID', OLD.return_ID,
                'product_ID', OLD.product_ID,
                'quantity', OLD.quantity,
                'tracking_number', OLD.tracking_number,
                'carrier', OLD.carrier,
                'shipping_status', OLD.shipping_status,
                'shipped_date', OLD.shipped_date,
                'delivered_date', OLD.delivered_date,
                'pickup_point_code', OLD.pickup_point_code,
                'pickup_point_name', OLD.pickup_point_name,
                'pickup_point_address', OLD.pickup_point_address,
                'pickup_point_phone', OLD.pickup_point_phone,
                'pickup_point_hours', OLD.pickup_point_hours,
                'delivery_attempt_date', OLD.delivery_attempt_date,
                'pickup_available_date', OLD.pickup_available_date,
                'collected_date', OLD.collected_date
            ),
            ' | Nuevo: ',
            JSON_OBJECT(
                'order_ID', NEW.order_ID,
                'address_ID', NEW.address_ID,
                'return_ID', NEW.return_ID,
                'product_ID', NEW.product_ID,
                'quantity', NEW.quantity,
                'tracking_number', NEW.tracking_number,
                'carrier', NEW.carrier,
                'shipping_status', NEW.shipping_status,
                'shipped_date', NEW.shipped_date,
                'delivered_date', NEW.delivered_date,
                'pickup_point_code', NEW.pickup_point_code,
                'pickup_point_name', NEW.pickup_point_name,
                'pickup_point_address', NEW.pickup_point_address,
                'pickup_point_phone', NEW.pickup_point_phone,
                'pickup_point_hours', NEW.pickup_point_hours,
                'delivery_attempt_date', NEW.delivery_attempt_date,
                'pickup_available_date', NEW.pickup_available_date,
                'collected_date', NEW.collected_date
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_shipments_ad` AFTER DELETE ON `tb_shipments` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tb_shipments',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado. Datos anteriores: ',
            JSON_OBJECT(
                'ID', OLD.ID,
                'order_ID', OLD.order_ID,
                'address_ID', OLD.address_ID,
                'return_ID', OLD.return_ID,
                'product_ID', OLD.product_ID,
                'quantity', OLD.quantity,
                'tracking_number', OLD.tracking_number,
                'carrier', OLD.carrier,
                'shipping_status', OLD.shipping_status,
                'shipped_date', OLD.shipped_date,
                'delivered_date', OLD.delivered_date,
                'last_update', OLD.last_update,
                'pickup_point_code', OLD.pickup_point_code,
                'pickup_point_name', OLD.pickup_point_name,
                'pickup_point_address', OLD.pickup_point_address,
                'pickup_point_phone', OLD.pickup_point_phone,
                'pickup_point_hours', OLD.pickup_point_hours,
                'delivery_attempt_date', OLD.delivery_attempt_date,
                'pickup_available_date', OLD.pickup_available_date,
                'collected_date', OLD.collected_date
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_user_addresses_ai` AFTER INSERT ON `tb_user_addresses` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_user_addresses', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tb_user_addresses. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_user_addresses_au` AFTER UPDATE ON `tb_user_addresses` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_user_addresses', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tb_user_addresses. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tb_user_addresses_ad` AFTER DELETE ON `tb_user_addresses` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tb_user_addresses', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tb_user_addresses. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_users_after_insert` AFTER INSERT ON `tb_users` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description,
        operation_date,
        operation_status
    )
    VALUES (
        'tb_users',
        NEW.ID,
        'Create',
        CASE SUBSTRING_INDEX(USER(), '@', 1)
            WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
            WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
            ELSE USER()
        END,
        CONCAT(
            'Usuario creado. ID=',
            NEW.ID,
            ', email=',
            NEW.email,
            ', nick=',
            NEW.nick,
            ', creation_date=',
            NEW.creation_date,
            ', status=',
            COALESCE(CAST(NEW.status AS UNSIGNED), 0)
        ),
        CURRENT_TIMESTAMP,
        b'1'
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_users_after_update` AFTER UPDATE ON `tb_users` FOR EACH ROW BEGIN
    IF NOT (
        OLD.email <=> NEW.email
        AND OLD.nick <=> NEW.nick
        AND OLD.last_login <=> NEW.last_login
        AND OLD.status <=> NEW.status
    ) THEN

        INSERT INTO tb_logs (
            table_name,
            record_id,
            table_operation,
            db_user,
            table_description,
            operation_date,
            operation_status
        )
        VALUES (
            'tb_users',
            NEW.ID,
            'Update',
            CASE SUBSTRING_INDEX(USER(), '@', 1)
                WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
                WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
                ELSE USER()
            END,
            CONCAT(
                'Usuario actualizado. ID=',
                NEW.ID,
                ', email anterior=',
                OLD.email,
                ', email nuevo=',
                NEW.email,
                ', nick anterior=',
                OLD.nick,
                ', nick nuevo=',
                NEW.nick,
                ', last_login anterior=',
                COALESCE(CAST(OLD.last_login AS CHAR), 'NULL'),
                ', last_login nuevo=',
                COALESCE(CAST(NEW.last_login AS CHAR), 'NULL'),
                ', status anterior=',
                COALESCE(CAST(OLD.status AS UNSIGNED), 0),
                ', status nuevo=',
                COALESCE(CAST(NEW.status AS UNSIGNED), 0)
            ),
            CURRENT_TIMESTAMP,
            b'1'
        );

    END IF;
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_users_after_delete` AFTER DELETE ON `tb_users` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description,
        operation_date,
        operation_status
    )
    VALUES (
        'tb_users',
        OLD.ID,
        'Delete',
        CASE SUBSTRING_INDEX(USER(), '@', 1)
            WHEN 'app_web' THEN 'app_web@DESKTOP-DH292'
            WHEN 'app_mobile' THEN 'app_mobile@Samsung-Galaxy-S24'
            ELSE USER()
        END,
        CONCAT(
            'Usuario eliminado. ID=',
            OLD.ID,
            ', email=',
            OLD.email,
            ', nick=',
            OLD.nick,
            ', creation_date=',
            OLD.creation_date,
            ', last_update=',
            COALESCE(CAST(OLD.last_update AS CHAR), 'NULL'),
            ', last_login=',
            COALESCE(CAST(OLD.last_login AS CHAR), 'NULL'),
            ', status=',
            COALESCE(CAST(OLD.status AS UNSIGNED), 0)
        ),
        CURRENT_TIMESTAMP,
        b'1'
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_categories_after_insert` AFTER INSERT ON `tbc_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_categories', NEW.ID, 'Create', USER(), CONCAT('Categoria creada: "', NEW.name, '"'));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_categories_after_update` AFTER UPDATE ON `tbc_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_categories', NEW.ID, 'Update', USER(), CONCAT('Categoria actualizada. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_categories_after_delete` AFTER DELETE ON `tbc_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_categories', OLD.ID, 'Delete', USER(), CONCAT('Categoria eliminada. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_payment_methods_types_ai` AFTER INSERT ON `tbc_payment_methods_types` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_payment_methods_types', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tbc_payment_methods_types. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_payment_methods_types_au` AFTER UPDATE ON `tbc_payment_methods_types` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_payment_methods_types', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tbc_payment_methods_types. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbc_payment_methods_types_ad` AFTER DELETE ON `tbc_payment_methods_types` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbc_payment_methods_types', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tbc_payment_methods_types. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_address_components_ai` AFTER INSERT ON `tbd_address_components` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_address_components', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tbd_address_components. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_address_components_au` AFTER UPDATE ON `tbd_address_components` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_address_components', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tbd_address_components. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_address_components_ad` AFTER DELETE ON `tbd_address_components` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_address_components', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tbd_address_components. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cancellation_items_ai` AFTER INSERT ON `tbd_cancellation_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_cancellation_items',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado. Datos: ',
            JSON_OBJECT(
                'ID', NEW.ID,
                'cancellation_ID', NEW.cancellation_ID,
                'order_ID', NEW.order_ID,
                'order_item_ID', NEW.order_item_ID,
                'quantity', NEW.quantity,
                'reason', NEW.reason,
                'requested_by', NEW.requested_by,
                'creation_date', NEW.creation_date,
                'last_update', NEW.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cancellation_items_au` AFTER UPDATE ON `tbd_cancellation_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_cancellation_items',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Actualización. Anterior: ',
            JSON_OBJECT(
                'cancellation_ID', OLD.cancellation_ID,
                'order_ID', OLD.order_ID,
                'order_item_ID', OLD.order_item_ID,
                'quantity', OLD.quantity,
                'reason', OLD.reason,
                'requested_by', OLD.requested_by
            ),
            ' | Nuevo: ',
            JSON_OBJECT(
                'cancellation_ID', NEW.cancellation_ID,
                'order_ID', NEW.order_ID,
                'order_item_ID', NEW.order_item_ID,
                'quantity', NEW.quantity,
                'reason', NEW.reason,
                'requested_by', NEW.requested_by
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cancellation_items_ad` AFTER DELETE ON `tbd_cancellation_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_cancellation_items',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado. Datos anteriores: ',
            JSON_OBJECT(
                'ID', OLD.ID,
                'cancellation_ID', OLD.cancellation_ID,
                'order_ID', OLD.order_ID,
                'order_item_ID', OLD.order_item_ID,
                'quantity', OLD.quantity,
                'reason', OLD.reason,
                'requested_by', OLD.requested_by,
                'creation_date', OLD.creation_date,
                'last_update', OLD.last_update
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cart_items_ai` AFTER INSERT ON `tbd_cart_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_cart_items',
        NEW.cart_ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tbd_cart_items. ',
            'cart_ID=', NEW.cart_ID,
            ', provider_ID=', NEW.provider_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cart_items_au` AFTER UPDATE ON `tbd_cart_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_cart_items',
        NEW.cart_ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tbd_cart_items. ',
            'Clave anterior: cart_ID=', OLD.cart_ID,
            ', provider_ID=', OLD.provider_ID,
            ', product_ID=', OLD.product_ID,
            '. Clave nueva: cart_ID=', NEW.cart_ID,
            ', provider_ID=', NEW.provider_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_cart_items_ad` AFTER DELETE ON `tbd_cart_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_cart_items',
        OLD.cart_ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado de tbd_cart_items. ',
            'cart_ID=', OLD.cart_ID,
            ', provider_ID=', OLD.provider_ID,
            ', product_ID=', OLD.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_order_items_ai` AFTER INSERT ON `tbd_order_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_order_items',
        NEW.ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tbd_order_items. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'seller_order_ID', NEW.seller_order_ID,
                    'product_ID', NEW.product_ID,
                    'provider_ID', NEW.provider_ID,
                    'product_name', NEW.product_name,
                    'quantity', NEW.quantity,
                    'unit_price', NEW.unit_price,
                    'subtotal', NEW.subtotal,
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_order_items_au` AFTER UPDATE ON `tbd_order_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_order_items',
        NEW.ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tbd_order_items. ',
            CAST(
                JSON_OBJECT(
                    'ID', NEW.ID,
                    'seller_order_ID', NEW.seller_order_ID,
                    'product_ID', NEW.product_ID,
                    'provider_ID', NEW.provider_ID,
                    'product_name', NEW.product_name,
                    'quantity', NEW.quantity,
                    'unit_price', NEW.unit_price,
                    'subtotal', NEW.subtotal,
                    'creation_date', NEW.creation_date,
                    'last_update', NEW.last_update,
                    'OLD', JSON_OBJECT(
                        'seller_order_ID', OLD.seller_order_ID,
                        'product_ID', OLD.product_ID,
                        'provider_ID', OLD.provider_ID,
                        'product_name', OLD.product_name,
                        'quantity', OLD.quantity,
                        'unit_price', OLD.unit_price,
                        'subtotal', OLD.subtotal
                    )
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_order_items_ad` AFTER DELETE ON `tbd_order_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (
        table_name,
        record_id,
        table_operation,
        db_user,
        table_description
    )
    VALUES (
        'tbd_order_items',
        OLD.ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado en tbd_order_items. ',
            CAST(
                JSON_OBJECT(
                    'ID', OLD.ID,
                    'seller_order_ID', OLD.seller_order_ID,
                    'product_ID', OLD.product_ID,
                    'provider_ID', OLD.provider_ID,
                    'product_name', OLD.product_name,
                    'quantity', OLD.quantity,
                    'unit_price', OLD.unit_price,
                    'subtotal', OLD.subtotal,
                    'creation_date', OLD.creation_date,
                    'last_update', OLD.last_update
                ) AS CHAR
            )
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_categories_ai` AFTER INSERT ON `tbd_products_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_categories',
        NEW.product_Id,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tbd_products_categories. ',
            'product_Id=', NEW.product_Id,
            ', category_Id=', NEW.category_Id
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_categories_au` AFTER UPDATE ON `tbd_products_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_categories',
        NEW.product_Id,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tbd_products_categories. ',
            'Clave anterior: product_Id=', OLD.product_Id,
            ', category_Id=', OLD.category_Id,
            '. Clave nueva: product_Id=', NEW.product_Id,
            ', category_Id=', NEW.category_Id
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_categories_ad` AFTER DELETE ON `tbd_products_categories` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_categories',
        OLD.product_Id,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado de tbd_products_categories. ',
            'product_Id=', OLD.product_Id,
            ', category_Id=', OLD.category_Id
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_users_providers_ai` AFTER INSERT ON `tbd_products_users_providers` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_users_providers',
        NEW.product_ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tbd_products_users_providers. ',
            'user_ID=', NEW.user_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_users_providers_au` AFTER UPDATE ON `tbd_products_users_providers` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_users_providers',
        NEW.product_ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tbd_products_users_providers. ',
            'Clave anterior: user_ID=', OLD.user_ID,
            ', product_ID=', OLD.product_ID,
            '. Clave nueva: user_ID=', NEW.user_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_products_users_providers_ad` AFTER DELETE ON `tbd_products_users_providers` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_products_users_providers',
        OLD.product_ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado de tbd_products_users_providers. ',
            'user_ID=', OLD.user_ID,
            ', product_ID=', OLD.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_return_items_ai` AFTER INSERT ON `tbd_return_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_return_items', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tbd_return_items. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_return_items_au` AFTER UPDATE ON `tbd_return_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_return_items', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tbd_return_items. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_return_items_ad` AFTER DELETE ON `tbd_return_items` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_return_items', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tbd_return_items. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_user_payment_methods_ai` AFTER INSERT ON `tbd_user_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_user_payment_methods', NEW.ID, 'Create', USER(), CONCAT('Registro creado en tbd_user_payment_methods. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_user_payment_methods_au` AFTER UPDATE ON `tbd_user_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_user_payment_methods', NEW.ID, 'Update', USER(), CONCAT('Registro actualizado en tbd_user_payment_methods. ID=', NEW.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_user_payment_methods_ad` AFTER DELETE ON `tbd_user_payment_methods` FOR EACH ROW BEGIN
    INSERT INTO tb_logs (table_name, record_id, table_operation, db_user, table_description)
    VALUES ('tbd_user_payment_methods', OLD.ID, 'Delete', USER(), CONCAT('Registro eliminado en tbd_user_payment_methods. ID=', OLD.ID));
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_users_wishlist_products_ai` AFTER INSERT ON `tbd_users_wishlist_products` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_users_wishlist_products',
        NEW.user_ID,
        'Create',
        USER(),
        CONCAT(
            'Registro creado en tbd_users_wishlist_products. ',
            'user_ID=', NEW.user_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_users_wishlist_products_au` AFTER UPDATE ON `tbd_users_wishlist_products` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_users_wishlist_products',
        NEW.user_ID,
        'Update',
        USER(),
        CONCAT(
            'Registro actualizado en tbd_users_wishlist_products. ',
            'Clave anterior: user_ID=', OLD.user_ID,
            ', product_ID=', OLD.product_ID,
            '. Clave nueva: user_ID=', NEW.user_ID,
            ', product_ID=', NEW.product_ID
        )
    );
END */;;

/*!50003 CREATE*/ /*!50003 TRIGGER `trg_tbd_users_wishlist_products_ad` AFTER DELETE ON `tbd_users_wishlist_products` FOR EACH ROW BEGIN
    INSERT INTO tb_logs
        (table_name, record_id, table_operation, db_user, table_description)
    VALUES (
        'tbd_users_wishlist_products',
        OLD.user_ID,
        'Delete',
        USER(),
        CONCAT(
            'Registro eliminado de tbd_users_wishlist_products. ',
            'user_ID=', OLD.user_ID,
            ', product_ID=', OLD.product_ID
        )
    );
END */;;

DELIMITER ;
