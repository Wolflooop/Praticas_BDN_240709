import type { BusinessRole } from './rbac.js';

export interface Actor {
  id: number;
  email: string;
  nick: string;
  role: BusinessRole;
}

/** Identidad anónima usada por la auditoría; nunca se almacena en api_user_roles. */
export const ANONYMOUS_ACTOR = {
  id: null,
  role: 'not_registered',
} as const;
