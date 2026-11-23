import type { RequestMeta } from '../../../../common/http.js';

export interface TreasuryStaff {
  id: string;
  roleCode: string;
  permissions: ReadonlySet<string>;
}

export const NO_META: RequestMeta = { ip: null, userAgent: null };
