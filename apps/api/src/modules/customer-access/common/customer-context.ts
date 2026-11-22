import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { ApiException } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import { CustomerAuthService } from '../../platform/identity-access/application/customer-auth.service.js';
import type { CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';

export interface CustomerContext {
  id: string;
  mobileE164: string;
  status: 'ACTIVE' | 'RESTRICTED' | 'BLOCKED';
}

/** Loads the signed-in customer's current status (restrictions apply to money actions). */
@Injectable()
export class CustomerContextLoader {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(CustomerAuthService) private readonly customers: CustomerAuthService,
  ) {}

  async load(principal: CustomerPrincipal): Promise<CustomerContext> {
    const c = await this.customers.findCustomerWithStatus(principal.id, this.db);
    if (!c || c.status === 'BLOCKED') {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Account is not active');
    }
    return c;
  }
}
