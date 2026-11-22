import { format as formatJalali } from 'date-fns-jalali';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export type MessageKey = keyof typeof messages;

/** Seed catalog — screens copy strings in later phases from designs. */
export const messages = {
  'app.name': 'شرقی گلد',
  'nav.home': 'خانه',
  'nav.assets': 'دارایی‌ها',
  'nav.trade': 'معامله',
  'nav.transactions': 'تراکنش‌ها',
  'nav.account': 'حساب',
  'health.ok': 'سامانه در دسترس است',
  'health.down': 'ارتباط با سرور برقرار نشد',
  'admin.dashboard': 'داشبورد',
  'admin.desk': 'میز معاملات',
  'admin.orders': 'سفارش‌ها',
  'admin.pricing': 'قیمت‌گذاری',
  'admin.customers': 'مشتریان',
  'admin.settings': 'تنظیمات',

  // ---- Phase 2 — copied verbatim from the designs unless marked PROVISIONAL (OPEN_QUESTIONS P2-11)
  'common.toman': 'تومان',
  'common.cancel': 'انصراف',
  'common.loading': 'در حال بارگذاری…',
  /** PROVISIONAL */
  'common.error': 'خطا در دریافت اطلاعات. دوباره تلاش کنید.',
  /** PROVISIONAL */
  'common.empty': 'موردی برای نمایش نیست.',
  /** PROVISIONAL */
  'common.retry': 'تلاش دوباره',
  /** PROVISIONAL */
  'common.offline': 'اتصال اینترنت برقرار نیست.',

  // Login / OTP (Login.dc.html, Otp.dc.html)
  'login.title': 'ورود یا ثبت‌نام',
  'login.subtitle': 'شماره موبایلی را وارد کنید که به نام خودتان ثبت شده است.',
  'login.mobile': 'شماره موبایل',
  'login.mobileHint': 'کد تأیید ۶ رقمی به این شماره پیامک می‌شود.',
  'login.terms': 'قوانین و مقررات و حریم خصوصی شرقی گلد را خوانده‌ام و می‌پذیرم.',
  'login.termsRequired': 'برای ادامه، قوانین را بپذیرید.',
  'login.submit': 'دریافت کد تأیید',
  'otp.title': 'کد تأیید را وارد کنید',
  'otp.subtitle': 'کد ۶ رقمی را که به شماره زیر پیامک شد وارد کنید.',
  'otp.sentTo': 'ارسال‌شده به',
  'otp.edit': 'ویرایش',
  'otp.resend': 'ارسال دوباره کد',
  'otp.warning': 'کد را با هیچ‌کس، حتی پشتیبانی شرقی گلد، در میان نگذارید.',
  'otp.submit': 'تأیید و ادامه',

  // KYC (Kyc.dc.html, Verification.dc.html)
  'kyc.title': 'احراز هویت',
  'kyc.heading': 'اطلاعات هویتی',
  'kyc.subtitle': 'برای خرید و فروش طلا، هویت شما یک بار تأیید می‌شود.',
  'kyc.nationalId': 'کد ملی',
  'kyc.birthDate': 'تاریخ تولد',
  'kyc.day': 'روز',
  'kyc.month': 'ماه',
  'kyc.year': 'سال',
  'kyc.birthHint': 'مطابق کارت ملی؛ از هر فهرست انتخاب کنید.',
  'kyc.matchHint': 'شماره موبایل و کد ملی باید متعلق به یک نفر باشد؛ در غیر این صورت تأیید انجام نمی‌شود.',
  'kyc.submit': 'تأیید هویت',
  /** PROVISIONAL */
  'kyc.underReview': 'اطلاعات شما برای بررسی ارسال شد.',
  'verification.title': 'سطح کاربری',
  'verification.subtitle': 'با هر سطح، سقف معاملات روزانه شما بالاتر می‌رود.',
  'verification.current': 'سطح فعلی شما',
  'verification.dailyBuy': 'خرید روزانه',
  'verification.dailyWithdraw': 'برداشت روزانه',
  'verification.disabled': 'غیرفعال',
  'verification.upgradeL3': 'ارتقا به سطح ۳',
  'verification.l3Docs': 'تصویر کارت ملی و ویدیوی کوتاه سلفی',
  'level.L0': 'سطح ۰',
  'level.L1': 'سطح ۱',
  'level.L2': 'سطح ۲',
  'level.L3': 'سطح ۳',

  // Wallet (Wallet.dc.html)
  'wallet.title': 'دارایی‌ها',
  'wallet.cashWallet': 'کیف پول تومانی',
  'wallet.available': 'قابل استفاده',
  'wallet.pendingDeposit': 'واریز در حال بررسی',
  'wallet.reservedWithdrawal': 'رزرو برای برداشت',
  'wallet.pendingNote': 'مبلغ در حال بررسی تا تأیید، جزو موجودی قابل استفاده نیست.',
  'wallet.deposit': 'واریز',
  'wallet.withdraw': 'برداشت',
  'wallet.gold': 'طلای آب‌شده ۱۸ عیار',
  'wallet.coin': 'سکه امامی',
  'wallet.gram': 'گرم',
  'wallet.piece': 'عدد',

  // Deposit (Deposit.dc.html, DepositResult.dc.html, DepositRejected.dc.html)
  'deposit.title': 'واریز تومان',
  'deposit.step1': 'به این کارت واریز کنید',
  'deposit.holder': 'به نام',
  'deposit.cardNumber': 'شماره کارت',
  'deposit.iban': 'شماره شبا',
  'deposit.step2': 'اطلاعات واریز را ثبت کنید',
  'deposit.amount': 'مبلغ واریزشده',
  'deposit.amountHint': 'دقیقاً همان مبلغی که در رسید بانک آمده است',
  'deposit.fromCard': 'از کارت',
  'deposit.addCard': 'افزودن کارت',
  'deposit.tracking': 'شماره پیگیری بانک',
  'deposit.trackingHint': 'در رسید با عنوان «شماره پیگیری» یا «شماره مرجع» آمده است.',
  'deposit.paidAt': 'تاریخ و ساعت واریز',
  'deposit.receipt': 'تصویر رسید',
  'deposit.matchNote': 'رسید شما با صورت‌حساب بانک تطبیق داده می‌شود؛ شماره پیگیری تکراری پذیرفته نمی‌شود.',
  'deposit.submit': 'ثبت درخواست واریز',
  'deposit.submitted': 'درخواست واریز ثبت شد',
  'deposit.status': 'وضعیت واریز',
  'deposit.afterApproval': 'پس از تأیید رسید، به کیف پول تومانی شما اضافه می‌شود.',
  'deposit.notAvailableYet': 'تا زمان تأیید، این مبلغ جزو موجودی قابل استفاده شما نیست.',
  'deposit.rejected': 'رسید تأیید نشد',
  'deposit.notCredited': 'مبلغی به کیف پول شما اضافه نشد.',
  'deposit.reason': 'دلیل',
  'deposit.retryOwnCard': 'ثبت دوباره با کارت خودم',
  'deposit.requestCode': 'کد درخواست',
  'deposit.backToWallet': 'بازگشت به دارایی‌ها',
  'deposit.viewTransactions': 'مشاهده تراکنش‌ها',
  'deposit.awaitingStatement': 'منتظر صورت‌حساب',
  /** reasons the customer sees (brief §10). CARD_OWNER_MISMATCH / DUPLICATE_TRACKING are from the designs. */
  'depositReject.CARD_OWNER_MISMATCH': 'نام صاحب کارت واریزکننده با نام شما یکی نیست.',
  'depositReject.DUPLICATE_TRACKING': 'کد پیگیری قبلاً استفاده شده',
  /** PROVISIONAL */
  'depositReject.NOT_IN_STATEMENT': 'این واریز در صورت‌حساب بانک پیدا نشد.',
  /** PROVISIONAL */
  'depositReject.AMOUNT_MISMATCH': 'مبلغ ثبت‌شده با مبلغ صورت‌حساب بانک یکی نیست.',
  /** PROVISIONAL */
  'depositReject.UNREADABLE_IMAGE': 'تصویر رسید خوانا نیست.',

  // Withdraw (Withdraw.dc.html, WithdrawStatus.dc.html)
  'withdraw.title': 'برداشت تومان',
  'withdraw.amount': 'مبلغ برداشت',
  'withdraw.all': 'همه موجودی',
  'withdraw.availableLabel': 'قابل برداشت:',
  'withdraw.toAccount': 'واریز به حساب',
  'withdraw.addAccount': 'افزودن حساب',
  'withdraw.payaNote': 'واریز با پایا در چرخه بعدی؛ معمولاً تا ۴ ساعت در روزهای کاری.',
  'withdraw.submit': 'ثبت برداشت',
  'withdraw.status': 'وضعیت برداشت',
  'withdraw.submitted': 'درخواست برداشت ثبت شد',
  'withdraw.reservedNote': 'تا زمان واریز، این مبلغ از موجودی قابل برداشت شما کسر شده است.',
  'withdraw.cancelled': 'درخواست برداشت لغو شد',
  'withdraw.cancelledNote': 'مبلغ به کیف پول تومانی شما برگشت و دوباره قابل استفاده است.',
  'withdraw.cancel': 'لغو درخواست',
  'withdraw.cancelConfirm': 'درخواست برداشت لغو شود؟',
  'withdraw.cancelAction': 'لغو برداشت',
  'withdraw.trackingCode': 'کد پیگیری',
  'withdraw.backHome': 'بازگشت به خانه',
  /** PROVISIONAL (step-up sheet title; design shows only the OTP pattern) */
  'withdraw.otpTitle': 'کد تأیید را وارد کنید',

  // Transactions, bank accounts, notifications, profile
  'tx.title': 'تراکنش‌ها',
  'tx.all': 'همه',
  'tx.deposit': 'واریز تومان',
  'tx.withdraw': 'برداشت تومان',
  'tx.pending': 'در حال بررسی',
  'tx.waiting': 'در انتظار',
  'tx.failed': 'تأیید نشد',
  'tx.returned': 'برگشت به کیف پول',
  /** PROVISIONAL */
  'tx.done': 'انجام شد',
  'bank.title': 'حساب‌های بانکی',
  'bank.ownOnly': 'فقط کارت و حساب‌هایی که به نام خودتان است ثبت می‌شوند.',
  'bank.card': 'شماره کارت',
  'bank.iban': 'شبا',
  'bank.pending': 'در انتظار تأیید',
  'bank.pendingNote': 'تأیید حساب جدید معمولاً چند دقیقه طول می‌کشد.',
  'bank.add': 'افزودن حساب بانکی',
  'bank.save': 'ثبت حساب',
  'bank.ibanNumber': 'شماره شبا',
  /** PROVISIONAL */
  'bank.rejected': 'به نام شما نیست',
  /** PROVISIONAL */
  'bank.remove': 'حذف حساب',
  'notifications.title': 'اعلان‌ها',
  'notifications.readAll': 'خواندن همه',
  /** notification titles: deposit pending / withdrawal processing come from Notifications.dc.html */
  'notification.DEPOSIT_SUBMITTED': 'رسید واریز شما در حال بررسی است',
  'notification.WITHDRAWAL_REQUESTED': 'برداشت در حال پردازش است',
  /** PROVISIONAL */
  'notification.DEPOSIT_APPROVED': 'واریز شما تأیید شد',
  'notification.DEPOSIT_REJECTED': 'رسید تأیید نشد',
  /** PROVISIONAL */
  'notification.WITHDRAWAL_PAID': 'برداشت به حساب شما واریز شد',
  'notification.WITHDRAWAL_CANCELLED': 'درخواست برداشت لغو شد',
  /** PROVISIONAL */
  'notification.WITHDRAWAL_RETURNED': 'برداشت برگشت خورد',
  /** PROVISIONAL */
  'notification.KYC_DECIDED': 'وضعیت احراز هویت شما تغییر کرد',
  'profile.title': 'حساب کاربری',
  'profile.verified': 'احراز هویت شده',
  'profile.personal': 'اطلاعات شخصی',
  'profile.banks': 'حساب‌های بانکی',
  'profile.level': 'سطح کاربری و سقف معاملات',
  'profile.logout': 'خروج از حساب',
  'personal.readonly': 'این اطلاعات از احراز هویت گرفته شده و قابل ویرایش نیست.',
  'personal.name': 'نام و نام خانوادگی',
  'personal.nationalId': 'کد ملی',
  'personal.mobile': 'شماره موبایل',

  // Admin (AdminLogin, AdminDeposits, AdminWithdrawals, AdminKyc, AdminCustomers)
  'admin.login.title': 'ورود کارکنان',
  'admin.login.subtitle': 'با نام کاربری سازمانی و کد برنامه تأیید دومرحله‌ای وارد شوید.',
  'admin.login.username': 'نام کاربری',
  'admin.login.password': 'رمز عبور',
  'admin.login.totp': 'کد تأیید دومرحله‌ای',
  'admin.login.totpHint': 'کد هر ۳۰ ثانیه عوض می‌شود.',
  'admin.login.submit': 'ورود به پنل',
  'admin.logout': 'خروج',
  'admin.deposits': 'واریزها',
  'admin.withdrawals': 'برداشت‌ها',
  'admin.kyc': 'احراز هویت',
  'admin.state.pending': 'در انتظار',
  'admin.state.approved': 'تأییدشده',
  'admin.state.rejected': 'ردشده',
  'admin.deposit.approved': 'تأیید شد',
  'admin.deposit.rejectedOne': 'رد شد',
  'admin.deposit.secondPerson': 'نزد نفر دوم',
  'admin.deposit.awaitingStatement': 'منتظر صورت‌حساب',
  'admin.customer': 'مشتری',
  'admin.amountToman': 'مبلغ (تومان)',
  'admin.status': 'وضعیت',
  'admin.level': 'سطح',
  'admin.withdraw.pendingPay': 'در انتظار پرداخت',
  'admin.withdraw.paid': 'پرداخت‌شده',
  'admin.withdraw.returned': 'برگشتی',
  'admin.withdraw.ready': 'آماده پرداخت',
  'admin.withdraw.hold': 'نگهداشت',
  'admin.withdraw.untraded': 'واریز هنوز معامله نشده',
  'admin.withdraw.batch': 'ساخت فایل پرداخت گروهی',
  'admin.withdraw.payWithTracking': 'ثبت پرداخت با کد پیگیری',
  'admin.withdraw.destIban': 'شبای مقصد',
  'admin.kyc.pending': 'در انتظار بررسی',
  'admin.customers.active': 'فعال',
  'admin.customers.blocked': 'مسدود',
  'admin.secondApproval': 'تأیید دوم',
  /** PROVISIONAL */
  'admin.importStatement': 'بارگذاری صورت‌حساب بانک',
  /** PROVISIONAL */
  'admin.approve': 'تأیید',
  /** PROVISIONAL */
  'admin.reject': 'رد',
  /** PROVISIONAL */
  'admin.release': 'آزادسازی',
  /** PROVISIONAL */
  'admin.return': 'برگشت',
  /** PROVISIONAL */
  'admin.requestCorrection': 'درخواست اصلاح',
  /** PROVISIONAL */
  'admin.block': 'مسدودسازی',
  /** PROVISIONAL */
  'admin.unblock': 'رفع مسدودی',
} as const;

export function t(key: MessageKey): string {
  return messages[key];
}

/** Lookup for keys built at runtime (e.g. `depositReject.${code}`); falls back to the raw key. */
export function tDynamic(key: string): string {
  return (messages as Record<string, string>)[key] ?? key;
}

/** Integer Rial as a decimal string -> Persian Toman text (floor; whole Toman only). */
export function formatTomanFromRial(rial: string | bigint): string {
  const value = typeof rial === 'bigint' ? rial : BigInt(rial);
  const neg = value < 0n;
  const toman = (neg ? -value : value) / 10n;
  return `${neg ? '-' : ''}${formatToman(toman)}`;
}

/** Normalise Persian / Arabic / Latin digits to Latin digits for validation. */
export function normaliseDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    if (p >= 0) {
      out += String(p);
      continue;
    }
    const a = ARABIC_DIGITS.indexOf(ch);
    if (a >= 0) {
      out += String(a);
      continue;
    }
    out += ch;
  }
  return out;
}

export function toPersianDigits(input: string | number | bigint): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]!);
}

/** Format integer Toman with Persian digits and Persian thousands separator. */
export function formatToman(toman: bigint): string {
  const latin = toman.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return toPersianDigits(latin.replace(/,/g, '٬'));
}

/** Format milligrams as grams with three decimals (Persian). */
export function formatGramsFromMg(mg: bigint): string {
  const neg = mg < 0n;
  const abs = neg ? -mg : mg;
  const whole = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, '0');
  const body = `${whole.toString()}٫${frac}`;
  return toPersianDigits(neg ? `-${body}` : body);
}

export function formatTehranJalali(date: Date, pattern = 'yyyy/MM/dd HH:mm'): string {
  return toPersianDigits(formatJalali(date, pattern));
}
