import { Global, Module } from '@nestjs/common';
import {
  FakeIdentityInquiryAdapter,
  FakeObjectStorageAdapter,
  FakePriceFeedAdapter,
  FakeSmsAdapter,
} from './fakes.js';
import {
  IDENTITY_INQUIRY_PORT,
  OBJECT_STORAGE_PORT,
  PRICE_FEED_PORT,
  SMS_PORT,
} from './ports.js';

@Global()
@Module({
  providers: [
    { provide: SMS_PORT, useClass: FakeSmsAdapter },
    { provide: PRICE_FEED_PORT, useClass: FakePriceFeedAdapter },
    { provide: IDENTITY_INQUIRY_PORT, useClass: FakeIdentityInquiryAdapter },
    { provide: OBJECT_STORAGE_PORT, useClass: FakeObjectStorageAdapter },
  ],
  exports: [SMS_PORT, PRICE_FEED_PORT, IDENTITY_INQUIRY_PORT, OBJECT_STORAGE_PORT],
})
export class AdaptersModule {}
