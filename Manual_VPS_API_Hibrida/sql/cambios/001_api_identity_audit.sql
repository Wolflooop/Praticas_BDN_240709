-- Migración aditiva para autenticación y trazabilidad de la API.
-- No elimina ni reinicializa datos existentes. Ejecutar una sola vez con un rol autorizado.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.api_user_roles (
    user_id BIGINT PRIMARY KEY REFERENCES public.tb_users(id) ON DELETE RESTRICT,
    role VARCHAR(20) NOT NULL CHECK (role IN ('superadmin', 'admin', 'seller', 'buyer', 'support', 'common')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_by BIGINT NULL REFERENCES public.tb_users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS ix_api_user_roles_role_active
    ON public.api_user_roles(role, active);

ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS request_id VARCHAR(64);
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS actor_id BIGINT;
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(20);
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS engine VARCHAR(16) DEFAULT 'postgres';
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS resource VARCHAR(100);
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS endpoint TEXT;
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS outcome VARCHAR(16);
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS http_status SMALLINT;
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'trigger';
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE public.tb_logs ADD COLUMN IF NOT EXISTS ip_address INET;

CREATE INDEX IF NOT EXISTS ix_tb_logs_request_id
    ON public.tb_logs(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_tb_logs_actor_date
    ON public.tb_logs(actor_id, operation_date DESC);

COMMIT;

-- La tabla de roles queda vacía intencionalmente: no se infieren roles de negocio
-- a partir de cuentas técnicas de PostgreSQL/MongoDB ni de usuarios del respaldo.
-- Asignar un único rol por identidad con un INSERT revisado por el responsable.
-- El rol not_registered es anónimo y no se almacena en esta tabla.
