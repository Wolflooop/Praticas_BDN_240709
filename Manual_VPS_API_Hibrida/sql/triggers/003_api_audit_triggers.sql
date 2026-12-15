-- Auditoría SQL aditiva para las 24 tablas de negocio (tb_logs queda excluida
-- para evitar recursión). Los triggers leen el actor y el request_id que la API
-- propaga con set_config('app.actor_id'|'app.actor_role'|'app.request_id').
-- No elimina, reinicia ni reescribe datos existentes.
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_api_audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_actor_id BIGINT;
    v_actor_role VARCHAR(20);
    v_request_id VARCHAR(64);
    v_record_id BIGINT;
    v_operation VARCHAR(6);
    v_payload JSONB;
BEGIN
    v_actor_id := NULLIF(current_setting('app.actor_id', TRUE), '')::BIGINT;
    v_actor_role := COALESCE(NULLIF(current_setting('app.actor_role', TRUE), ''), 'not_registered');
    v_request_id := NULLIF(current_setting('app.request_id', TRUE), '');

    IF TG_OP = 'DELETE' THEN
        v_operation := 'Delete';
        v_payload := to_jsonb(OLD);
    ELSIF TG_OP = 'UPDATE' THEN
        v_operation := 'Update';
        v_payload := to_jsonb(NEW);
    ELSE
        v_operation := 'Create';
        v_payload := to_jsonb(NEW);
    END IF;

    v_record_id := COALESCE(
        NULLIF(v_payload->>'id', '')::BIGINT,
        NULLIF(v_payload->>'person_id', '')::BIGINT,
        NULLIF(v_payload->>'order_id', '')::BIGINT
    );

    INSERT INTO public.tb_logs
        (table_name, record_id, table_operation, db_user, table_description,
         operation_date, operation_status, request_id, actor_id, actor_role,
         engine, resource, endpoint, outcome, source)
    VALUES
        (TG_TABLE_NAME, v_record_id, v_operation::public.log_operation, SESSION_USER,
         format('%s sobre %s; actor_id=%s; actor_role=%s; request_id=%s',
                v_operation, TG_TABLE_NAME, COALESCE(v_actor_id::text, 'trigger'),
                v_actor_role, COALESCE(v_request_id, '-')),
         CURRENT_TIMESTAMP, TRUE, v_request_id, v_actor_id, v_actor_role,
         'postgres', TG_TABLE_NAME, NULL, 'SUCCESS', 'trigger');
    RETURN NULL;
END;
$$;

-- 24 tablas × INSERT/UPDATE/DELETE. Los nombres son estables e idempotentes.
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'tb_carts', 'tb_order_cancellations', 'tb_orders', 'tb_payment_methods',
        'tb_payment_transaction', 'tb_payments', 'tb_people', 'tb_products',
        'tb_refunds', 'tb_returns', 'tb_shipments', 'tb_user_addresses', 'tb_users',
        'tbc_categories', 'tbc_payment_methods_types', 'tbd_address_components',
        'tbd_cancellation_items', 'tbd_cart_items', 'tbd_order_items',
        'tbd_products_categories', 'tbd_products_users_providers', 'tbd_return_items',
        'tbd_user_payment_methods', 'tbd_users_wishlist_products'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'trg_api_audit_' || t || '_ai'
               AND tgrelid = format('public.%I', t)::regclass
        ) THEN
            EXECUTE format(
                'CREATE TRIGGER %I AFTER INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_api_audit_row()',
                'trg_api_audit_' || t || '_ai', t);
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'trg_api_audit_' || t || '_au'
               AND tgrelid = format('public.%I', t)::regclass
        ) THEN
            EXECUTE format(
                'CREATE TRIGGER %I AFTER UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_api_audit_row()',
                'trg_api_audit_' || t || '_au', t);
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'trg_api_audit_' || t || '_ad'
               AND tgrelid = format('public.%I', t)::regclass
        ) THEN
            EXECUTE format(
                'CREATE TRIGGER %I AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_api_audit_row()',
                'trg_api_audit_' || t || '_ad', t);
        END IF;
    END LOOP;
END $$;

COMMIT;
