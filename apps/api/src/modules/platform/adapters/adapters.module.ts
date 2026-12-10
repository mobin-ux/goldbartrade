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
  LOGIN_SMS_PORT,
  OBJECT_STORAGE_PORT,
  PRICE_FEED_PORT,
  SMS_PORT,
  SUPERVISORY_PORT,
  type ObjectStoragePort,
  type SmsPort,
} from './ports.js';
import { loginSmsAdapter } from './payam-resan/payam-resan-otp.adapter.js';
import { LocalDiskObjectStorage, objectStorageDir } from './local-disk-storage.js';
import { STAGING_SMS_INBOX, StagingSmsInbox, stagingSmsInboxEnabled } from './staging-sms-inbox.js';

@Global()
@Module({
  providers: [
    // Staging only (DEPLOY_ENV=staging + SMS_ADAPTER=staging-inbox); null everywhere else.
    { provide: STAGING_SMS_INBOX, useFactory: (): StagingSmsInbox | null => (stagingSmsInboxEnabled(process.env) ? new StagingSmsInbox() : null) },
    { provide: SMS_PORT, useFactory: (inbox: StagingSmsInbox | null) => inbox ?? new FakeSmsAdapter(), inject: [STAGING_SMS_INBOX] },
    // Real SMS for customer sign-in only when LOGIN_SMS_ADAPTER=payam-resan; otherwise the adapter above.
    { provide: LOGIN_SMS_PORT, useFactory: (sms: SmsPort) => loginSmsAdapter(process.env, sms), inject: [SMS_PORT] },
    { provide: PRICE_FEED_PORT, useClass: FakePriceFeedAdapter },
    { provide: IDENTITY_INQUIRY_PORT, useClass: FakeIdentityInquiryAdapter },
    // P5-32: a folder shared by the API and the worker when OBJECT_STORAGE_DIR is set; memory otherwise
    {
      provide: OBJECT_STORAGE_PORT,
      useFactory: (): ObjectStoragePort => {
        const dir = objectStorageDir(process.env);
        return dir ? new LocalDiskObjectStorage(dir) : new FakeObjectStorageAdapter();
      },
    },
    { provide: CARD_IBAN_INQUIRY_PORT, useClass: FakeCardIbanInquiryAdapter },
    { provide: BANK_STATEMENT_IMPORT_PORT, useClass: FakeBankStatementImportAdapter },
    { provide: SUPERVISORY_PORT, useClass: FakeSupervisoryAdapter },
  ],
  exports: [
    STAGING_SMS_INBOX,
    SMS_PORT,
    LOGIN_SMS_PORT,
    PRICE_FEED_PORT,
    IDENTITY_INQUIRY_PORT,
    OBJECT_STORAGE_PORT,
    CARD_IBAN_INQUIRY_PORT,
    BANK_STATEMENT_IMPORT_PORT,
    SUPERVISORY_PORT,
  ],
})
export class AdaptersModule {}
