import { supportInfoResponseSchema } from '@sharghi/contracts';
import { useApiQuery } from './api.js';

/** The facts the company publishes (phone, hours, terms, privacy). Public: the sign-in page reads them too. */
export function useSupportInfo() {
  return useApiQuery(['support-info'], '/v1/support/info', supportInfoResponseSchema);
}
