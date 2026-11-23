import { Global, Module } from '@nestjs/common';
import {
  FakeBankStatementImportAdapter,
  FakeCardIbanInquiryAdapter,
  FakeIdentityInquiryAdapter,
  FakeObjectStorageAdapter,
  FakePriceFeedAdapter,
  FakeSmsAdapter,
  FakeSupervisoryAdapter,
} from './fakes.js';
import {
  BANK_STATEMENT_IMPORT_PORT,
  CARD_IBAN_INQUIRY_PORT,
  IDENTITY_INQUIRY_PORT,
  OBJECT_STORAGE_PORT,
  PRICE_FEED_PORT,
  SMS_PORT,
  SUPERVISORY_PORT,
} from './ports.js';

@Global()
@Module({
  providers: [
    { provide: SMS_PORT, useClass: FakeSmsAdapter },
    { provide: PRICE_FEED_PORT, useClass: FakePriceFeedAdapter },
    { provide: IDENTITY_INQUIRY_PORT, useClass: FakeIdentityInquiryAdapter },
    { provide: OBJECT_STORAGE_PORT, useClass: FakeObjectStorageAdapter },
    { provide: CARD_IBAN_INQUIRY_PORT, useClass: FakeCardIbanInquiryAdapter },
    { provide: BANK_STATEMENT_IMPORT_PORT, useClass: FakeBankStatementImportAdapter },
    { provide: SUPERVISORY_PORT, useClass: FakeSupervisoryAdapter },
  ],
  exports: [
    SMS_PORT,
    PRICE_FEED_PORT,
    IDENTITY_INQUIRY_PORT,
    OBJECT_STORAGE_PORT,
    CARD_IBAN_INQUIRY_PORT,
    BANK_STATEMENT_IMPORT_PORT,
    SUPERVISORY_PORT,
  ],
})
export class AdaptersModule {}
