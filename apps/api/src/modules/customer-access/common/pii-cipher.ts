import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  IDENTITY_SECRETS,
  decryptField,
  encryptField,
  type IdentitySecrets,
} from '../../platform/identity-access/infra/secrets.js';

const ENC_PREFIX = 'enc:';

/**
 * Field-level protection for customer identifiers (brief §11): AES-256-GCM ciphertext with an
 * `enc:` prefix for storage, and a keyed blind index (HMAC) for equality lookups / uniqueness.
 * The index key is derived from the field key so a leaked index cannot be reversed without it.
 */
@Injectable()
export class PiiCipher {
  private readonly indexKey: Buffer;

  constructor(@Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets) {
    this.indexKey = createHmac('sha256', secrets.fieldKey).update('sharghi:blind-index:v1').digest();
  }

  encrypt(plaintext: string): string {
    return `${ENC_PREFIX}${encryptField(this.secrets.fieldKey, plaintext)}`;
  }

  decrypt(stored: string): string {
    if (!stored.startsWith(ENC_PREFIX)) {
      throw new Error('Field is not encrypted');
    }
    return decryptField(this.secrets.fieldKey, stored.slice(ENC_PREFIX.length));
  }

  blindIndex(purpose: 'national_id' | 'bank_number', value: string): string {
    return createHmac('sha256', this.indexKey).update(`${purpose}:${value}`).digest('hex');
  }
}
