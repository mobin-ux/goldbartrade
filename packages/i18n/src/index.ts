import { format as formatJalali, newDate as newJalaliDate } from 'date-fns-jalali';
import type { adminMessages } from './admin-messages.js';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** `admin.*` keys have text only where `@sharghi/i18n/admin` is imported (the staff panel). */
export type MessageKey = keyof typeof messages | keyof typeof adminMessages;

/** Seed catalog — screens copy strings in later phases from designs. */
export const messages = {
  'app.name': 'شرقی گلد',
  'app.brandName': 'شرقی',
  'app.brandAccent': 'گلد',
  'common.back': 'بازگشت',
  'home.totalValue': 'ارزش کل دارایی',
  'home.hideBalances': 'پنهان کردن موجودی',
  'home.showBalances': 'نمایش موجودی',
  'home.hiddenAmount': 'مبلغ پنهان است',
  'home.gold': 'طلای آب‌شده',
  'home.depositPendingBefore': 'واریز',
  'home.depositPendingAfter': 'تومان در حال بررسی است',
  'home.buyGold': 'خرید طلا',
  'home.sellGold': 'فروش طلا',
  'home.updated': 'به‌روز',
  // The price tile keeps its size without a live price (P3-54).
  'home.priceUpdating': 'در حال به‌روزرسانی',
  'home.noPrice': 'قیمت اعلام نشده',
  'home.perGram': 'تومان، هر گرم',
  'home.perCoin': 'تومان، هر عدد',
  'home.firstDepositNote': 'پس از اولین واریز، دارایی شما اینجا نمایش داده می‌شود.',
  'home.start.title': 'شروع کنید',
  'home.start.of': 'از',
  'home.start.done': 'تأیید شد',
  'home.start.pending': 'در حال بررسی',
  'home.start.kyc': 'احراز هویت',
  'home.start.kycTodo': 'نام و کد ملی برای خرید و فروش طلا',
  'home.start.bank': 'افزودن حساب بانکی',
  'home.start.bankTodo': 'برای واریز و برداشت',
  'home.start.deposit': 'اولین واریز',
  'home.start.depositTodo': 'کیف پول را شارژ کنید تا طلا بخرید',
  'home.start.depositDone': 'انجام شد',
  'prices.titleGold': 'طلای آب‌شده ۱۸ عیار',
  'prices.titleCoin': 'سکه امامی',
  'prices.makeAlert': 'ساخت هشدار قیمت',
  'prices.current': 'قیمت فعلی',
  'prices.youBuyAt': 'قیمتی که شما با آن می‌خرید',
  'prices.live': 'قیمت لحظه‌ای',
  'prices.perGram': 'برای هر گرم',
  'prices.perCoin': 'برای هر سکه',
  'prices.up24h': 'تومان گران‌تر از ۲۴ ساعت پیش',
  'prices.down24h': 'تومان ارزان‌تر از ۲۴ ساعت پیش',
  'prices.flat24h': 'بدون تغییر نسبت به ۲۴ ساعت پیش',
  'prices.convTitle': 'با پول شما چقدر طلا می‌شود؟',
  'prices.convPresets': 'مبلغ نمونه',
  'prices.million': 'میلیون',
  'prices.convWith': 'با {amount} تومان می‌خرید',
  'prices.convUnit': 'گرم طلای ۱۸ عیار',
  'prices.feeNoteGold': 'کارمزد {fee} در این عدد حساب شده است. لازم نیست یک گرم کامل بخرید.',
  'prices.feeNoteCoin': 'کارمزد {fee} در این عدد حساب شده است. فقط سکه کامل معامله می‌شود.',
  'prices.coinTitle': 'برای یک سکه چقدر لازم است؟',
  'prices.coinNeed': 'برای خرید ۱ سکه لازم دارید',
  'prices.chartTitle': 'قیمت در گذر زمان',
  'prices.rangeTabs': 'بازه زمانی نمودار',
  'prices.range.day': '۱ روز',
  'prices.range.week': '۱ هفته',
  'prices.range.month': '۱ ماه',
  'prices.range.year': '۱ سال',
  'prices.rangeLong.day': '۲۴ ساعت',
  'prices.rangeLong.week': 'یک هفته',
  'prices.rangeLong.month': 'یک ماه',
  'prices.rangeLong.year': 'یک سال',
  'prices.chartHint': 'انگشت خود را روی نمودار بکشید تا قیمت هر لحظه را ببینید.',
  'prices.chartLabel': 'نمودار قیمت خرید {name} در بازه {range}، از {from} تا {to} تومان',
  'prices.chartEmpty': 'هنوز قیمتی در این بازه اعلام نشده است.',
  'prices.highIn': 'بیشترین در {range}',
  'prices.lowIn': 'کمترین در {range}',
  'prices.now': 'اکنون',
  'prices.today': 'امروز',
  'prices.yesterday': 'دیروز',
  'prices.faqTitle': 'سؤال‌های رایج',
  'prices.faq.karatQ': '۱۸ عیار یعنی چه؟',
  'prices.faq.karatA': '۷۵۰ قسمت از هر ۱۰۰۰ قسمت آن طلای خالص است؛ همان عیاری که در طلافروشی‌ها می‌بینید.',
  'prices.faq.minQ': 'از چه مبلغی می‌توانم بخرم؟',
  'prices.faq.minA': 'از {min} تومان. طلا به‌اندازه پول شما، تا یک‌هزارم گرم، به دارایی‌تان اضافه می‌شود.',
  'prices.faq.coinQ': 'سکه امامی چیست؟',
  'prices.faq.coinA': 'سکه تمام بهار آزادی طرح امامی، با وزن ۸٫۱۳۳ گرم و عیار ۹۰۰.',
  'prices.faq.sealQ': '«بانکی» یعنی چه؟',
  'prices.faq.sealA': 'سکه در بسته‌بندی پلمب بانک مرکزی است و بدون نیاز به کارشناسی معامله می‌شود.',
  'prices.faq.deliveryGoldQ': 'می‌توانم طلا را تحویل بگیرم؟',
  'prices.faq.deliveryCoinQ': 'می‌توانم سکه را تحویل بگیرم؟',
  'prices.faq.deliveryA': 'بله. از بخش دارایی‌ها نوبت تحویل بگیرید و با کارت ملی به شعبه بروید.',
  'prices.faq.sellQ': 'چرا فقط قیمت خرید را می‌بینم؟',
  'prices.faq.sellA': 'قیمت فروش کمی پایین‌تر است و وقتی «فروش» را بزنید، پیش از تأیید نمایش داده می‌شود.',
  'prices.faq.waitQ': 'چرا سفارش بلافاصله انجام نمی‌شود؟',
  'prices.faq.waitA': 'هر سفارش پس از ثبت حداکثر {minutes} دقیقه بررسی می‌شود. در این مدت قیمت شما ثابت است و مبلغ برایتان رزرو می‌ماند؛ اگر انجام نشود، کامل برمی‌گردد.',
  'prices.stepsTitle': 'خرید در سه قدم',
  'prices.step1': 'کیف پول تومانی را شارژ کنید.',
  'prices.step2Gold': 'مبلغ به تومان یا وزن به گرم را وارد کنید و سفارش را ثبت کنید.',
  'prices.step2Coin': 'تعداد سکه را انتخاب کنید و سفارش را ثبت کنید.',
  'prices.step3': 'سفارش حداکثر {minutes} دقیقه بعد با همان قیمت تأیید می‌شود.',
  'prices.sell': 'فروش',
  'prices.buyGold': 'خرید طلا',
  'prices.buyCoin': 'خرید سکه',
  'alerts.title': 'هشدار قیمت',
  'alerts.intro': 'وقتی قیمت به عدد مورد نظر شما برسد، با اعلان در برنامه خبرتان می‌کنیم.',
  'alerts.asset': 'دارایی',
  'alerts.gold': 'طلای آب‌شده',
  'alerts.coin': 'سکه امامی',
  'alerts.when': 'وقتی قیمت خرید',
  'alerts.condition': 'شرط هشدار',
  'alerts.above': 'بالاتر رفت از',
  'alerts.below': 'پایین‌تر آمد از',
  'alerts.target': 'قیمت هدف',
  'alerts.currentPrice': 'قیمت فعلی خرید: {price} تومان',
  'alerts.listTitle': 'هشدارهای فعال',
  'alerts.aboveShort': 'بالاتر از {price} تومان',
  'alerts.belowShort': 'پایین‌تر از {price} تومان',
  'alerts.reached': 'رسید',
  'alerts.new': 'جدید',
  'alerts.switch': 'فعال بودن هشدار {name}، {cond}',

  // ---- Phase 6 slice b — Delivery.dc.html, DeliveryDone.dc.html
  'delivery.title': 'تحویل فیزیکی',
  'delivery.intro': 'طلا یا سکه خود را حضوری و با کارت ملی تحویل بگیرید. مقدار تحویلی تا روز مراجعه برای شما رزرو می‌شود.',
  'delivery.what': 'چه چیزی تحویل می‌گیرید؟',
  'delivery.gold': 'طلای آب‌شده ۱۸ عیار',
  'delivery.coin': 'سکه امامی',
  'delivery.balanceGold': 'موجودی {grams} گرم',
  'delivery.balanceCoin': 'موجودی {count} عدد',
  'delivery.barSize': 'اندازه شمش',
  'delivery.grams': '{grams} گرم',
  'delivery.sizeHint': 'طلا به‌صورت شمش‌های استاندارد تحویل می‌شود؛ اندازه‌های بیشتر از موجودی شما غیرفعال است. سکه فقط به‌صورت عدد کامل تحویل می‌شود.',
  'delivery.count': 'تعداد',
  'delivery.countLess': 'یکی کمتر',
  'delivery.countMore': 'یکی بیشتر',
  'delivery.toYou': 'تحویل به شما',
  'delivery.toYouBars': '{grams} گرم، {bars}',
  'delivery.oneBar': 'یک شمش',
  'delivery.nBars': '{n} شمش',
  'delivery.nCoins': '{n} عدد سکه',
  'delivery.remaining': 'باقی‌مانده در حساب',
  'delivery.nPieces': '{n} عدد',
  'delivery.fee': 'هزینه ساخت و تحویل',
  'delivery.feeValue': '{toman} تومان',
  'delivery.place': 'محل تحویل',
  'delivery.when': 'زمان مراجعه',
  'delivery.dayGroup': 'روز مراجعه',
  'delivery.timeGroup': 'ساعت مراجعه',
  'delivery.slot': '{from} تا {to}',
  'delivery.fullHint': 'بازه‌های خط‌خورده پر شده‌اند.',
  'delivery.noSlots': 'فعلاً در روزهای پیش رو نوبت خالی نیست؛ کمی بعد دوباره سر بزنید.',
  'delivery.submit': 'ثبت درخواست تحویل',
  'delivery.closedTitle': 'تحویل فیزیکی به‌زودی',
  'delivery.closed': 'تعرفه ساخت و تحویل هنوز تعیین نشده است؛ پس از آن می‌توانید نوبت بگیرید.',
  'delivery.notEnoughGold': 'موجودی طلای شما به کوچک‌ترین شمش ({grams} گرم) نمی‌رسد.',
  'delivery.notEnoughCoin': 'سکه‌ای در دارایی شما نیست.',
  'delivery.notEnoughCash': 'موجودی نقدی شما برای هزینه تحویل کافی نیست.',
  'delivery.yours': 'نوبت‌های شما',
  'delivery.error.DELIVERY_SLOT_FULL': 'این بازه همین حالا پر شد؛ بازه دیگری انتخاب کنید.',
  'delivery.error.DELIVERY_SLOT_INVALID': 'این زمان دیگر قابل انتخاب نیست؛ زمان دیگری انتخاب کنید.',
  'delivery.error.DELIVERY_UNAVAILABLE': 'تعرفه ساخت و تحویل هنوز تعیین نشده است؛ پس از آن می‌توانید نوبت بگیرید.',
  'delivery.error.INSUFFICIENT_FUNDS': 'موجودی شما برای این درخواست کافی نیست.',
  'delivery.error.KYC_LEVEL_REQUIRED': 'برای تحویل حضوری، اول احراز هویت را کامل کنید.',
  'delivery.error.CUSTOMER_RESTRICTED': 'حساب شما محدود شده است؛ با پشتیبانی تماس بگیرید.',
  'delivery.done.title': 'درخواست تحویل',
  'delivery.done.REQUESTED': 'نوبت تحویل ثبت شد',
  'delivery.done.READY': 'آماده تحویل است',
  'delivery.done.DELIVERED': 'تحویل شد',
  'delivery.done.CANCELLED': 'درخواست لغو شد',
  'delivery.done.messageGold': 'طلای آب‌شده ۱۸ عیار. کد تحویل و کارت ملی را هنگام مراجعه همراه داشته باشید.',
  'delivery.done.messageCoin': 'سکه امامی. کد تحویل و کارت ملی را هنگام مراجعه همراه داشته باشید.',
  'delivery.done.messageDelivered': 'در گالری به شما تحویل داده شد.',
  'delivery.done.messageCancelled': 'مقدار رزروشده و هزینه تحویل به حساب شما برگشت.',
  'delivery.done.time': 'زمان مراجعه',
  'delivery.done.place': 'محل',
  'delivery.done.code': 'کد تحویل',
  'delivery.done.slotLine': '{day}، {from} تا {to}',
  'delivery.done.reservedGold': '{grams} گرم از موجودی شما تا زمان تحویل رزرو شده و قابل فروش نیست.',
  'delivery.done.reservedCoin': '{n} سکه از موجودی شما تا زمان تحویل رزرو شده و قابل فروش نیست.',
  'delivery.done.codeLater': 'وقتی آماده شد، کد شش‌رقمی تحویل را با پیامک برایتان می‌فرستیم.',
  'delivery.done.codeSent': 'کد شش‌رقمی تحویل با پیامک برایتان فرستاده شد؛ آن را فقط در گالری به کارمند بگویید.',
  'delivery.done.home': 'بازگشت به خانه',
  'delivery.done.calendar': 'افزودن به تقویم',
  'delivery.done.calendarAdded': 'نوبت تحویل به تقویم شما اضافه شد.',
  'delivery.done.calendarEvent': 'تحویل فیزیکی، {code}',
  'delivery.cancel': 'لغو درخواست',
  'delivery.cancelTitle': 'درخواست تحویل لغو شود؟',
  'delivery.cancelText': '{what} به موجودی شما برمی‌گردد و هزینه تحویل بازپرداخت می‌شود.',
  'delivery.cancelAction': 'بله، لغو شود',
  'assets.delivery': 'تحویل فیزیکی طلا یا سکه',
  'assets.deliveryNote': 'نوبت‌گیری برای دریافت در شعبه',
  'alerts.submit': 'ثبت هشدار',
  'alerts.created': 'هشدار ثبت شد. وقتی قیمت برسد خبرتان می‌کنیم.',
  'alerts.err.empty': 'قیمت هدف را وارد کنید.',
  'alerts.err.reachedAbove': 'قیمت خرید هم‌اکنون از این عدد بالاتر است.',
  'alerts.err.reachedBelow': 'قیمت خرید هم‌اکنون از این عدد پایین‌تر است.',
  'alerts.err.limit': 'حداکثر {max} هشدار روشن می‌توانید داشته باشید.',
  'alerts.err.noPrice': 'قیمت این دارایی هنوز اعلام نشده است.',
  'alerts.err.generic': 'ثبت هشدار انجام نشد. دوباره تلاش کنید.',
  'alerts.err.toggle': 'تغییر هشدار انجام نشد. دوباره تلاش کنید.',
  'assets.totalValue': 'ارزش کل دارایی',
  'assets.mixLabelBefore': 'ترکیب دارایی:',
  'assets.mixCash': 'تومان',
  'assets.mixMetal': 'طلا و سکه',
  'assets.percentWord': 'درصد',
  'assets.and': 'و',
  'assets.metals': 'طلا و سکه',
  'assets.transactions': 'تراکنش‌ها',
  'tx.filter': 'نوع تراکنش',
  'tx.filter.all': 'همه',
  'tx.filter.buy': 'خرید',
  'tx.filter.sell': 'فروش',
  'tx.filter.deposit': 'واریز',
  'tx.filter.withdraw': 'برداشت',
  'tx.today': 'امروز',
  'tx.yesterday': 'دیروز',
  'tx.title.deposit': 'واریز تومان',
  'tx.title.withdraw': 'برداشت تومان',
  /** PROVISIONAL */
  'tx.title.adjustment': 'اصلاح موجودی',
  'tx.title.BUY.GOLD_750': 'خرید طلا',
  'tx.title.SELL.GOLD_750': 'فروش طلا',
  'tx.title.BUY.EMAMI_COIN': 'خرید سکه امامی',
  'tx.title.SELL.EMAMI_COIN': 'فروش سکه امامی',
  'tx.status.underReview': 'در حال بررسی',
  'tx.status.waiting': 'در انتظار',
  'tx.status.notDone': 'انجام نشد',
  'tx.status.notApproved': 'تأیید نشد',
  'tx.status.failed': 'ناموفق',
  'tx.status.done': 'انجام شد',
  'tx.status.cancelled': 'لغو شد',
  'tx.note.depositPending': 'تا تأیید رسید، به موجودی اضافه نمی‌شود',
  'tx.note.refundedCash': 'مبلغ به کیف پول برگشت',
  'tx.note.refundedMetal': 'دارایی به حساب شما برگشت',
  'tx.note.returned': 'برگشت به کیف پول',
  /** PROVISIONAL */
  'tx.note.adjustment': 'اگر سؤالی دارید، از پشتیبانی بپرسید',
  'tx.reason.CARD_OWNER_MISMATCH': 'کارت به نام شما نبود',
  'tx.reason.NOT_IN_STATEMENT': 'در صورت‌حساب بانک پیدا نشد',
  'tx.reason.DUPLICATE_TRACKING': 'کد پیگیری تکراری بود',
  'tx.reason.AMOUNT_MISMATCH': 'مبلغ با صورت‌حساب یکی نبود',
  'tx.reason.UNREADABLE_IMAGE': 'تصویر رسید خوانا نبود',
  'tx.detail': 'جزئیات تراکنش',
  'tx.row.asset': 'دارایی',
  'tx.row.paid': 'مبلغ پرداختی',
  'tx.row.soldQty': 'مقدار فروخته‌شده',
  'tx.row.soldCount': 'تعداد فروخته‌شده',
  'tx.row.buyRate.GOLD_750': 'نرخ خرید هر گرم',
  'tx.row.sellRate.GOLD_750': 'نرخ فروش هر گرم',
  'tx.row.buyRate.EMAMI_COIN': 'قیمت خرید هر سکه',
  'tx.row.sellRate.EMAMI_COIN': 'قیمت فروش هر سکه',
  'tx.row.fee': 'کارمزد معامله',
  'tx.row.paidTo': 'واریز به',
  'tx.row.date': 'تاریخ',
  'tx.row.code': 'کد پیگیری',
  'tx.row.method': 'روش',
  'tx.row.methodCardReceipt': 'کارت به کارت، تأیید رسید',
  'tx.row.card': 'کارت',
  'tx.row.bankTracking': 'شماره پیگیری بانک',
  'tx.row.approvedAt': 'تأیید شده در',
  'tx.row.destination': 'حساب مقصد',
  'tx.copyCode': 'کپی کد پیگیری',
  'tx.copied': 'کد پیگیری کپی شد.',
  'tx.coinUnit': 'سکه',
  'tx.withdrawReturned': 'برداشت ناموفق بود. مبلغ به کیف پول شما برگشت.',
  'tx.retry': 'تلاش دوباره',
  'tx.manageBanks': 'مدیریت حساب‌های بانکی',
  'notifications.unreadBefore': 'اعلان‌ها،',
  'notifications.unreadAfter': 'مورد خوانده‌نشده',
  'nav.home': 'خانه',
  'nav.assets': 'دارایی‌ها',
  'nav.trade': 'معامله',
  'nav.transactions': 'تراکنش‌ها',
  'nav.account': 'حساب',
  'nav.main': 'پیمایش اصلی',
  'health.ok': 'سامانه در دسترس است',
  'health.down': 'ارتباط با سرور برقرار نشد',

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
  /** {terms} and {privacy}: `support.terms` and `support.privacy`, each a link to its page. */
  'login.terms': '{terms} و {privacy} شرقی گلد را خوانده‌ام و می‌پذیرم.',
  'login.termsRequired': 'برای ادامه، قوانین را بپذیرید.',
  'login.submit': 'دریافت کد تأیید',
  'otp.title': 'کد تأیید را وارد کنید',
  'otp.subtitle': 'کد ۶ رقمی را که به شماره زیر پیامک شد وارد کنید.',
  'otp.sentTo': 'ارسال‌شده به',
  'otp.edit': 'ویرایش',
  'otp.resend': 'ارسال دوباره کد',
  'otp.warning': 'کد را با هیچ‌کس، حتی پشتیبانی شرقی گلد، در میان نگذارید.',
  'otp.submit': 'تأیید و ادامه',
  'login.tagline': 'طلای ۱۸ عیار و سکه امامی را با قیمت لحظه‌ای بخرید، بفروشید و امن نگه دارید.',
  'login.mobileInvalid': 'شماره موبایل را کامل وارد کنید؛ مثل ۰۹۱۲۳۴۵۶۷۸۹.',
  'otp.barTitle': 'تأیید شماره',
  'otp.editLabel': 'ویرایش شماره موبایل',
  'otp.codeLabel': 'کد تأیید ۶ رقمی',
  'otp.resendShort': 'ارسال دوباره',
  'otp.resent': 'کد تازه پیامک شد.',
  'otp.noNumber': 'برای دریافت کد، اول شماره موبایل خود را وارد کنید.',
  'kyc.idValid': 'کد ملی معتبر است.',
  'profile.bankCount': '{count} حساب',
  'profile.logoutTitle': 'از حساب خارج می‌شوید؟',
  'profile.logoutText': 'برای ورود دوباره، کد تأیید به شماره موبایل شما پیامک می‌شود.',
  'profile.logoutConfirm': 'خروج',
  'profile.cancel': 'انصراف',
  'profile.unverified': 'احراز هویت نشده',
  'verification.name.L1': 'سطح ۱، موبایل',
  'verification.name.L2': 'سطح ۲، هویت',
  'verification.name.L3': 'سطح ۳، تصویری',
  'verification.desc.L1': 'تأیید شماره موبایل',
  'verification.desc.L2': 'کد ملی و تاریخ تولد',
  'verification.desc.L3': 'تصویر کارت ملی و ویدیوی کوتاه سلفی',
  'verification.idCard': 'تصویر کارت ملی',
  'verification.selfie': 'ویدیوی کوتاه سلفی',
  'verification.choose': 'انتخاب فایل',
  'verification.videoTypes': 'ویدیوی MP4 یا WebM',
  'verification.fileReady': '{size} کیلوبایت، آماده ارسال',
  'verification.idCardHint': 'تصویر JPG یا PNG',
  'notifications.unread': 'خوانده‌نشده',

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
  'deposit.copyCard': 'کپی شماره کارت',
  'deposit.cardCopied': 'شماره کارت کپی شد.',
  'deposit.copyIban': 'کپی شماره شبا',
  'deposit.ibanCopied': 'شماره شبا کپی شد.',
  'deposit.ownCardNote': 'فقط از کارت یا حساب به نام خودتان واریز کنید. واریز از حساب دیگران تأیید نمی‌شود و به همان حساب برمی‌گردد.',
  'deposit.pickDate': 'انتخاب تاریخ و ساعت',
  /** PROVISIONAL (date picker sheet; the board shows only the calendar button) */
  'deposit.pickDay': 'روز واریز',
  /** PROVISIONAL */
  'deposit.pickTime': 'ساعت واریز',
  /** PROVISIONAL */
  'deposit.pickApply': 'ثبت زمان',
  /** PROVISIONAL */
  'deposit.paidAtInvalid': 'تاریخ و ساعت را مثل ۱۴۰۵/۰۸/۲۴ ۱۹:۳۵ بنویسید.',
  /** PROVISIONAL */
  'deposit.paidAtFuture': 'زمان واریز نمی‌تواند بعد از اکنون باشد.',
  /** PROVISIONAL */
  'deposit.minAmount': 'حداقل مبلغ واریز {amount} تومان است.',
  /** PROVISIONAL */
  'deposit.trackingInvalid': 'شماره پیگیری را همان‌طور که در رسید آمده وارد کنید.',
  /** PROVISIONAL */
  'deposit.noCard': 'برای واریز، اول کارت بانکی به نام خودتان را ثبت کنید.',
  /** PROVISIONAL */
  'deposit.receiptEmpty': 'تصویر رسید را انتخاب کنید',
  /** PROVISIONAL */
  'deposit.receiptTypes': 'تصویر JPG یا PNG',
  /** PROVISIONAL */
  'deposit.receiptPick': 'انتخاب',
  'deposit.receiptReplace': 'تعویض',
  'deposit.receiptReady': '{size} کیلوبایت، بارگذاری شد',
  /** PROVISIONAL */
  'deposit.receiptTooLarge': 'حجم تصویر بیشتر از حد مجاز است؛ تصویر کوچک‌تری انتخاب کنید.',
  /** PROVISIONAL */
  'deposit.receiptType': 'فقط تصویر JPG یا PNG پذیرفته می‌شود.',
  'deposit.stepSubmitted': 'ثبت درخواست',
  'deposit.stepReview': 'بررسی رسید و تطبیق با بانک',
  'deposit.stepReviewNote': 'معمولاً در ساعات کاری کمتر از یک ساعت',
  'deposit.stepCredit': 'اضافه شدن به کیف پول',
  'deposit.stepCreditNote': 'با پیامک و اعلان خبرتان می‌کنیم',
  'deposit.reviewedAt': 'زمان بررسی',
  'deposit.paidAtRow': 'زمان واریز',
  'deposit.refundNote': 'مبلغ واریزشده از حساب دیگران ظرف یک روز کاری به همان حساب برگشت داده می‌شود. اگر کارت به نام خودتان است، با پشتیبانی تماس بگیرید.',
  /** PROVISIONAL (spoken state of a timeline step) */
  'progress.done': 'انجام شد',
  /** PROVISIONAL */
  'progress.current': 'در حال انجام',
  /** PROVISIONAL */
  'progress.todo': 'مرحله بعد',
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
  'withdraw.ownOnlyNote': 'برداشت فقط به حساب‌های تأییدشده به نام خودتان انجام می‌شود. مبلغ‌های رزروشده برای سفارش یا برداشت دیگر، قابل برداشت نیستند.',
  /** PROVISIONAL */
  'withdraw.noAccount': 'برای برداشت، اول شماره شبای حساب به نام خودتان را ثبت کنید.',
  /** PROVISIONAL */
  'withdraw.overAvailable': 'این مبلغ از موجودی قابل برداشت شما بیشتر است.',
  'withdraw.to': 'به {bank}،',
  'withdraw.stepSubmitted': 'ثبت درخواست',
  'withdraw.stepSend': 'بررسی و ارسال به بانک',
  'withdraw.stepSendNote': 'در حال انجام',
  'withdraw.stepPaid': 'واریز به حساب شما',
  /** PROVISIONAL (the board shows a forecast time; there is no data for it yet) */
  'withdraw.stepPaidNote': 'با پیامک و اعلان خبرتان می‌کنیم',
  'withdraw.createdAt': 'تاریخ ثبت',
  'withdraw.cancelText': 'مبلغ {amount} تومان به کیف پول شما برمی‌گردد. برای برداشت دوباره باید درخواست جدید ثبت کنید.',
  /** PROVISIONAL */
  'withdraw.paid': 'به حساب شما واریز شد',
  /** PROVISIONAL */
  'withdraw.paidAt': 'زمان واریز',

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
  'bank.removeTitle': 'حساب {bank} حذف شود؟',
  'bank.removeText': 'از این پس نمی‌توانید با این کارت واریز یا به این حساب برداشت کنید. برای استفاده دوباره باید آن را دوباره ثبت کنید.',
  'bank.removeLabel': 'حذف {bank}',
  /** PROVISIONAL */
  'bank.removed': 'حساب حذف شد.',
  /** PROVISIONAL (an account whose bank is not known) */
  'bank.unknownBank': 'حساب بانکی',
  /** PROVISIONAL (the board looks the IBAN up from the card; that inquiry is not built, UI-14) */
  'bank.addIntro': 'شماره کارت بانکی به نام خودتان را وارد کنید. برای برداشت، شماره شبای همان حساب را هم وارد کنید.',
  /** PROVISIONAL */
  'bank.ibanHint': 'برای برداشت تومان لازم است؛ با IR شروع می‌شود.',
  /** PROVISIONAL */
  'bank.cardInvalid': 'شماره کارت باید ۱۶ رقم باشد.',
  /** PROVISIONAL */
  'bank.ibanInvalid': 'شماره شبا باید با IR و ۲۴ رقم باشد.',
  /** PROVISIONAL */
  'bank.cardRejected': 'این کارت به نام شما نیست.',
  /** PROVISIONAL */
  'bank.ibanRejected': 'این شبا به نام شما نیست.',
  'bank.holderIs': 'کارت به نام {name} است.',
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
  /** PROVISIONAL */
  'notification.WALLET_ADJUSTED': 'موجودی شما اصلاح شد',
  /** PROVISIONAL */
  'notification.WALLET_ADJUSTED.CREDIT': '{amount} به موجودی شما اضافه شد',
  /** PROVISIONAL */
  'notification.WALLET_ADJUSTED.DEBIT': '{amount} از موجودی شما کم شد',
  'profile.title': 'حساب کاربری',
  'profile.verified': 'احراز هویت شده',
  'profile.personal': 'اطلاعات شخصی',
  'profile.banks': 'حساب‌های بانکی',
  'profile.level': 'سطح کاربری و سقف معاملات',
  'profile.logout': 'خروج از حساب',
  'profile.priceAlerts': 'هشدارهای قیمت',
  'personal.readonly': 'این اطلاعات از احراز هویت گرفته شده و قابل ویرایش نیست.',
  'personal.name': 'نام و نام خانوادگی',
  'personal.nationalId': 'کد ملی',
  'personal.mobile': 'شماره موبایل',

  // ---- Phase 3 — pricing and market (AdminPricing, AdminMarket, TradeClosed) unless PROVISIONAL
  'instrument.GOLD_750': 'طلای ۱۸ عیار',
  'instrument.EMAMI_COIN': 'سکه امامی',
  'instrument.short.GOLD_750': 'طلای ۱۸',
  'instrument.short.EMAMI_COIN': 'سکه امامی',
  'unit.perGram': 'هر گرم',
  'unit.perCoin': 'هر عدد',
  'common.to': 'تا',
  'unit.grams': 'گرم',
  'unit.coins': 'عدد',
  'market.closed': 'بازار بسته است',
  'market.open': 'بازار باز است',
  'weekday.sat': 'شنبه',
  'weekday.sun': 'یکشنبه',
  'weekday.mon': 'دوشنبه',
  'weekday.tue': 'سه‌شنبه',
  'weekday.wed': 'چهارشنبه',
  'weekday.thu': 'پنجشنبه',
  'weekday.fri': 'جمعه',

  // ---- Phase 3 — trade shell (BuyGold, BuyCoin, SellGold, SellCoin, *Confirm, BuyPending, *Receipt, BuyRejected, TradeClosed)
  'trade.title.BUY.GOLD_750': 'خرید طلای ۱۸ عیار',
  'trade.title.BUY.EMAMI_COIN': 'خرید سکه امامی',
  'trade.title.SELL.GOLD_750': 'فروش طلا',
  'trade.title.SELL.EMAMI_COIN': 'فروش سکه امامی',
  'trade.confirm.BUY': 'تأیید خرید',
  'trade.confirm.SELL': 'تأیید فروش',
  'trade.receipt.BUY': 'رسید خرید',
  'trade.receipt.SELL': 'رسید فروش',
  'trade.pendingTitle': 'سفارش در انتظار تأیید',
  'trade.buy': 'خرید',
  'trade.sell': 'فروش',
  'trade.live': 'لحظه‌ای',
  'trade.balance': 'موجودی:',
  'trade.all': 'همه',
  'trade.sellAll': 'فروش همه',
  'trade.buyPrice': 'قیمت خرید',
  'trade.sellPrice': 'قیمت فروش',
  'trade.buyAmount': 'مبلغ خرید',
  'trade.goldAmount': 'مقدار طلا',
  'trade.coinCount': 'تعداد سکه',
  'trade.sellAmount': 'مقدار فروش',
  'trade.sellCount': 'تعداد فروش',
  'trade.payTotal': 'مبلغ قابل پرداخت',
  'trade.paid': 'مبلغ پرداختی',
  'trade.goldReceived': 'طلای دریافتی',
  'trade.walletCredit': 'مبلغ واریزی به کیف پول',
  'trade.lockedPrice': 'قیمت ثابت‌شده',
  'trade.fee': 'کارمزد',
  'trade.continue.BUY': 'ادامه خرید',
  'trade.continue.SELL': 'ادامه فروش',
  'trade.submit.BUY': 'ثبت سفارش خرید',
  'trade.submit.SELL': 'ثبت سفارش فروش',
  /** {window}: the desk review window («۲ دقیقه»); {held}: «مبلغ» / «طلای» / «سکه‌های». */
  'trade.reviewNote': 'پس از ثبت، سفارش حداکثر {window} برای تأیید نهایی بررسی می‌شود. قیمت شما ثابت می‌ماند و {held} این سفارش تا آن زمان رزرو است.',
  'trade.awaiting': 'در انتظار تأیید',
  'trade.finalizing': 'در حال تأیید نهایی',
  'trade.notifyNote': 'نتیجه را با اعلان هم خبر می‌دهیم.',
  'trade.failed': 'سفارش انجام نشد',
  'trade.reason': 'دلیل',
  'trade.trackingCode': 'کد پیگیری',
  'trade.time': 'زمان',
  'trade.backHome': 'بازگشت به خانه',
  'trade.newPriceOrder': 'سفارش با قیمت جدید',
  /** PROVISIONAL: the company cannot cover the order (P6-59); nothing was held */
  'trade.notCovered': 'این سفارش الان انجام‌شدنی نیست و چیزی از موجودی شما کم یا رزرو نشد. مقدار کمتری را امتحان کنید یا کمی بعد دوباره سفارش دهید.',
  'trade.priceChanged': 'قیمت تغییر کرد',
  'trade.continueNewPrice': 'ادامه با قیمت جدید',
  'trade.editAmount': 'ویرایش مقدار',
  /** {window}: the quote validity («۳۰ ثانیه»). */
  'trade.newPriceLock': 'قیمت جدید دوباره {window} برای شما ثابت می‌ماند.',
  'trade.depositToman': 'واریز تومان',
  'trade.insufficient.IRR': 'موجودی نقدی کافی نیست',
  'trade.insufficient.GOLD_750': 'موجودی طلای شما کافی نیست',
  'trade.insufficient.EMAMI_COIN': 'تعداد سکه‌های شما کافی نیست',
  'trade.refund.IRR': 'مبلغ کامل به کیف پول تومانی شما برگشت.',
  'trade.refund.GOLD_750': 'طلای شما به موجودی‌تان برگشت.',
  'trade.refund.EMAMI_COIN': 'سکه‌های شما به موجودی‌تان برگشت.',
  'orderOutcome.PRICE_MOVE': 'قیمت بازار در زمان بررسی بیش از حد مجاز تغییر کرد.',
  'orderOutcome.EXPIRED': 'زمان بررسی سفارش تمام شد و سفارش به‌طور خودکار لغو شد.',
  'orderOutcome.CAPACITY': 'موجودی قابل معامله شرکت در این لحظه کافی نبود.',
  /** from AdminDeskReject («مشتری می‌بیند») */
  'orderOutcome.OTHER': 'سفارش انجام نشد و مبلغ به کیف پول شما برگشت.',
  /** PROVISIONAL */
  'trade.underReview': 'سفارش شما در حال بررسی است.',
  /** PROVISIONAL */
  'trade.quoteExpired': 'زمان قیمت ثابت تمام شد.',
  /** PROVISIONAL */
  'trade.done': 'انجام شد',
  /** PROVISIONAL */
  'trade.priceStale': 'در حال به‌روزرسانی قیمت',
  'trade.close': 'بستن',
  'trade.header.GOLD_750': 'خرید و فروش طلا',
  'trade.header.EMAMI_COIN': 'خرید و فروش سکه',
  'trade.receiptTitle': 'رسید معامله',
  'trade.statusTitle': 'وضعیت سفارش',
  'trade.sideGroup': 'نوع معامله',
  'trade.give.BUY': 'تومان می‌پردازید',
  'trade.get.BUY.GOLD_750': 'طلا می‌گیرید',
  'trade.get.BUY.EMAMI_COIN': 'سکه می‌گیرید',
  'trade.give.SELL.GOLD_750': 'طلا می‌فروشید',
  'trade.give.SELL.EMAMI_COIN': 'سکه می‌فروشید',
  'trade.get.SELL': 'تومان می‌گیرید',
  'trade.orderDetails': 'جزئیات سفارش',
  'trade.rate.BUY.GOLD_750': 'قیمت خرید هر گرم',
  'trade.rate.BUY.EMAMI_COIN': 'قیمت خرید هر سکه',
  'trade.rate.SELL.GOLD_750': 'قیمت فروش هر گرم',
  'trade.rate.SELL.EMAMI_COIN': 'قیمت فروش هر سکه',
  'trade.sellValue': 'مبلغ فروش',
  'trade.useAll': 'استفاده از کل موجودی',
  'trade.clearAmount': 'پاک کردن مبلغ',
  'trade.unitTo.gram': 'تغییر واحد به گرم',
  'trade.unitTo.toman': 'تغییر واحد به تومان',
  'trade.presets': 'مقادیر پیشنهادی',
  'trade.qtyPresets': 'تعداد پیشنهادی',
  'trade.million': 'میلیون',
  'trade.maxBuyable': 'حداکثر قابل خرید',
  'trade.holdings': 'موجودی',
  'trade.pickMax': 'انتخاب حداکثر تعداد',
  'trade.coinMore': 'یک سکه بیشتر',
  'trade.coinLess': 'یک سکه کمتر',
  /** {amount}: the larger of the minimum notional and the minimum quantity's value, in Toman. */
  'trade.minAmount': 'حداقل مبلغ معامله {amount} تومان است',
  'trade.shortfall': 'برای این خرید {amount} تومان کم دارید.',
  'trade.feeExplain': 'کارمزد؛ توضیح نرخ کارمزد',
  /** {fee}: «۰٫۵٪»; {asset}: «طلا» / «سکه». */
  'trade.feeHint.byToman': 'کارمزد {fee} مبلغ خرید است و از همین مبلغ کم می‌شود.',
  'trade.feeHint.BUY': 'کارمزد {fee} ارزش {asset} است و به مبلغ پرداختی اضافه می‌شود.',
  'trade.feeHint.SELL': 'کارمزد {fee} ارزش {asset} است و از مبلغ فروش کم می‌شود.',
  'trade.asset.GOLD_750': 'طلا',
  'trade.asset.EMAMI_COIN': 'سکه',
  'trade.feeRow': 'کارمزد ({fee})',
  'trade.goldValue': 'ارزش طلا',
  'trade.coinValue': 'ارزش سکه',
  'trade.afterBuy': 'موجودی کیف پول پس از خرید',
  'trade.afterSell.GOLD_750': 'موجودی طلا پس از فروش',
  'trade.afterSell.EMAMI_COIN': 'موجودی سکه پس از فروش',
  'trade.held.BUY': 'مبلغ',
  'trade.held.GOLD_750': 'طلای',
  'trade.held.EMAMI_COIN': 'سکه‌های',
  'trade.seconds': '{n} ثانیه',
  'trade.minutes': '{n} دقیقه',
  'trade.timerLabel': 'قیمت تا {n} ثانیه ثابت است',
  'trade.priceChangedText': 'زمان ثابت ماندن قیمت تمام شد و قیمت به‌روز شد. مبالغ با نرخ جدید دوباره محاسبه شد.',
  'trade.priceChangedInvalid': 'قیمت به‌روز شد و با نرخ جدید، مقدار انتخابی شما دیگر معتبر نیست. لطفاً مقدار را دوباره وارد کنید.',
  'trade.rateKind.BUY.GOLD_750': 'نرخ خرید هر گرم',
  'trade.rateKind.BUY.EMAMI_COIN': 'نرخ خرید هر سکه',
  'trade.rateKind.SELL.GOLD_750': 'نرخ فروش هر گرم',
  'trade.rateKind.SELL.EMAMI_COIN': 'نرخ فروش هر سکه',
  'trade.prevPrice': 'قیمت قبلی',
  'trade.newPrice': 'قیمت جدید',
  'trade.placed.BUY.GOLD_750': 'سفارش خرید طلا ثبت شد',
  'trade.placed.BUY.EMAMI_COIN': 'سفارش خرید سکه ثبت شد',
  'trade.placed.SELL.GOLD_750': 'سفارش فروش طلا ثبت شد',
  'trade.placed.SELL.EMAMI_COIN': 'سفارش فروش سکه ثبت شد',
  'trade.timeLeft': 'زمان باقی‌مانده {time}',
  'trade.lockedRate.GOLD_750': 'نرخ ثابت‌شده هر گرم',
  'trade.lockedRate.EMAMI_COIN': 'قیمت ثابت‌شده هر سکه',
  'trade.heldCash': '{amount} تومان از کیف پول شما تا پایان بررسی رزرو شده است. اگر سفارش انجام نشود، کامل برمی‌گردد. در این مدت امکان لغو سفارش نیست.',
  'trade.heldMetal': '{amount} از موجودی شما تا پایان بررسی رزرو شده است. اگر سفارش انجام نشود، کامل برمی‌گردد. در این مدت امکان لغو سفارش نیست.',
  'trade.retryNote': 'قیمت لحظه‌ای عوض شده است. اگر هنوز می‌خواهید معامله کنید، سفارش را با قیمت جدید ثبت کنید.',
  'trade.success.BUY': 'خرید با موفقیت انجام شد',
  'trade.success.SELL': 'فروش با موفقیت انجام شد',
  'trade.doneMsg.BUY.GOLD_750': 'طلا به موجودی شما اضافه شد.',
  'trade.doneMsg.BUY.EMAMI_COIN': 'سکه به موجودی شما اضافه شد.',
  'trade.doneMsg.SELL': 'مبلغ به کیف پول تومانی شما واریز شد.',
  'trade.unitRate.GOLD_750': 'نرخ هر گرم',
  'trade.unitRate.EMAMI_COIN': 'قیمت هر سکه',
  'trade.soldQty.GOLD_750': 'مقدار فروخته‌شده',
  'trade.soldQty.EMAMI_COIN': 'تعداد فروخته‌شده',
  'trade.newBalance.GOLD_750': 'موجودی طلای جدید',
  'trade.newBalance.EMAMI_COIN': 'موجودی سکه جدید',
  'trade.leftBalance.GOLD_750': 'موجودی طلای باقی‌مانده',
  'trade.leftBalance.EMAMI_COIN': 'موجودی سکه باقی‌مانده',
  'trade.atTime': '{date}، ساعت {time}',
  'trade.sheet.buyGold': 'خرید طلای آب‌شده',
  'trade.sheet.buyCoin': 'خرید سکه امامی',
  'trade.sheet.sell': 'فروش طلا یا سکه',
  'trade.sheet.sellNote': 'از دارایی شما، با قیمت لحظه‌ای',
  'trade.sheet.delivery': 'تحویل فیزیکی',
  'trade.sheet.deliveryNote': 'دریافت طلا یا سکه در شعبه',
  'trade.sheet.perGram': 'هر گرم {price} تومان',
  'trade.sheet.perCoin': 'هر عدد {price} تومان',
  'trade.closed.status': 'وضعیت بازار',
  /** {day}: «شنبه ۲۹ آبان»; {time}: «۱۰:۰۰». */
  'trade.closed.reopens': 'خرید و فروش {day} از ساعت {time} دوباره باز می‌شود. تا آن زمان قیمت لحظه‌ای اعلام نمی‌شود و سفارشی ثبت نمی‌شود.',
  /** PROVISIONAL: no next session within the look-ahead window. */
  'trade.closed.later': 'تا باز شدن دوباره بازار قیمت لحظه‌ای اعلام نمی‌شود و سفارشی ثبت نمی‌شود.',
  'trade.closed.lastPrice.BUY.GOLD_750': 'آخرین قیمت خرید، هر گرم',
  'trade.closed.lastPrice.BUY.EMAMI_COIN': 'آخرین قیمت خرید، هر سکه',
  'trade.closed.lastPrice.SELL.GOLD_750': 'آخرین قیمت فروش، هر گرم',
  'trade.closed.lastPrice.SELL.EMAMI_COIN': 'آخرین قیمت فروش، هر سکه',
  'trade.closed.holdings': 'موجودی شما',
  'trade.closed.gold': 'طلای ۱۸ عیار',
  'market.closedTitle': 'بازار بسته است',
  'market.notifyOnOpen': 'وقتی باز شد خبرم کن',
  /** PROVISIONAL */
  'notification.ORDER_COMPLETED': 'سفارش شما انجام شد',
  'notification.ORDER_REJECTED': 'سفارش انجام نشد',
  /** PROVISIONAL */
  'notification.ORDER_EXPIRED': 'زمان بررسی سفارش تمام شد',
  'notification.PRICE_ALERT': 'قیمت به هدف هشدار شما رسید',
  'notification.DELIVERY_READY': 'سفارش تحویل شما آماده است',
  /* Phase 6 slice c — Settings.dc.html, Security.dc.html, Passcode.dc.html */
  'notification.NEW_DEVICE_LOGIN': 'ورود از دستگاه جدید: {device}',
  'profile.security': 'امنیت و ورود',
  'profile.settings': 'تنظیمات',
  'settings.title': 'تنظیمات',
  'settings.securityGroup': 'امنیت',
  'settings.securityRow': 'امنیت و ورود',
  'settings.securityHint': 'رمز ورود، دستگاه‌های فعال',
  'settings.notifications': 'اعلان‌ها',
  'settings.notify.transactions': 'تراکنش‌ها و برداشت‌ها',
  'settings.notify.transactionsLabel': 'اعلان تراکنش‌ها و برداشت‌ها',
  'settings.notify.alerts': 'هشدارهای قیمت',
  'settings.notify.alertsLabel': 'اعلان هشدارهای قیمت',
  'settings.notify.news': 'اطلاعیه‌ها و اخبار',
  'settings.notify.newsLabel': 'اعلان اطلاعیه‌ها و اخبار',
  'settings.display': 'نمایش',
  'settings.hide': 'پنهان کردن موجودی‌ها',
  'settings.hideHint': 'در صفحه اصلی، تا وقتی روی آن بزنید',
  'settings.unit': 'واحد پیش‌فرض ورود مبلغ خرید',
  'settings.unitLabel': 'واحد پیش‌فرض خرید',
  'settings.unit.TOMAN': 'تومان',
  'settings.unit.GRAM': 'گرم',
  'settings.about': 'درباره',
  'settings.version': 'نسخه برنامه',
  'settings.saveFailed': 'تغییر ذخیره نشد. دوباره تلاش کنید.',
  'security.title': 'امنیت و ورود',
  'security.login': 'ورود به برنامه',
  'security.passcode': 'رمز ورود ۴ رقمی',
  'security.passcodeChanged': 'آخرین تغییر: {date}',
  'security.passcodeOff': 'خاموش',
  'security.withdrawSms': 'تأیید پیامکی برای برداشت',
  'security.withdrawSmsHint': 'کد یک‌بارمصرف برای هر برداشت',
  'security.withdrawSmsLocked': 'برای امنیت برداشت‌ها همیشه روشن است.',
  'security.devices': 'دستگاه‌های فعال',
  'security.deviceName': '{browser} روی {system}',
  'security.browser.CHROME': 'Chrome',
  'security.browser.SAFARI': 'Safari',
  'security.browser.FIREFOX': 'Firefox',
  'security.browser.EDGE': 'Edge',
  'security.browser.SAMSUNG': 'Samsung Internet',
  'security.browser.OPERA': 'Opera',
  'security.browser.OTHER': 'مرورگر',
  'security.system.ANDROID': 'Android',
  'security.system.IOS': 'iPhone',
  'security.system.WINDOWS': 'Windows',
  'security.system.MACOS': 'Mac',
  'security.system.LINUX': 'Linux',
  'security.system.OTHER': 'دستگاه دیگر',
  'security.now': 'اکنون فعال',
  'security.lastSeen': 'آخرین فعالیت: {when}',
  'security.thisDevice': 'این دستگاه',
  'security.signOut': 'خروج',
  'security.signOutLabel': 'خروج {name}',
  'security.signOutOthers': 'خروج از دستگاه‌های دیگر',
  'security.signedOutOthers': 'از دستگاه‌های دیگر خارج شدید.',
  'security.signedOutOne': 'از {name} خارج شدید.',
  'passcode.titleChange': 'تغییر رمز ورود',
  'passcode.titleSet': 'تعیین رمز ورود',
  'passcode.new': 'رمز جدید را وارد کنید',
  'passcode.newSub': 'رمزی انتخاب کنید که حدس زدنش سخت باشد؛ مثلاً تاریخ تولد نباشد.',
  'passcode.repeat': 'رمز را دوباره وارد کنید',
  'passcode.repeatSub': 'برای اطمینان، همان ۴ رقم را تکرار کنید.',
  'passcode.mismatch': 'رمزها یکسان نبودند. دوباره رمز جدید را وارد کنید.',
  'passcode.filled': 'وارد شده: {n} از ۴ رقم',
  'passcode.backspace': 'پاک کردن آخرین رقم',
  'passcode.changed': 'رمز ورود تغییر کرد',
  'passcode.enabled': 'رمز ورود فعال شد',
  'passcode.doneNote': 'از ورود بعدی، رمز جدید را وارد کنید.',
  'passcode.doneNoteSet': 'از این پس، اگر برنامه {minutes} دقیقه بی‌کار بماند، رمز را می‌پرسیم.',
  'passcode.back': 'بازگشت',
  'passcode.otpTitle': 'تأیید با کد پیامکی',
  'passcode.turnOff': 'خاموش کردن رمز ورود',
  'passcode.turnedOff': 'رمز ورود خاموش شد.',
  'lock.title': 'رمز ورود را وارد کنید',
  'lock.sub': 'برای ادامه، رمز ۴ رقمی برنامه را وارد کنید.',
  'lock.wrong': 'رمز اشتباه است. {n} بار دیگر می‌توانید امتحان کنید.',
  'lock.forgot': 'رمز را فراموش کرده‌ام',
  'notification.DELIVERY_DONE': 'تحویل فیزیکی انجام شد',
  'notification.DELIVERY_CANCELLED': 'درخواست تحویل لغو شد',
  'notification.DELIVERY_RESCHEDULED': 'زمان مراجعه برای تحویل تغییر کرد',
  /* Phase 6 slice d — Support.dc.html; the ticket screens have no board (PROVISIONAL, P6-32) */
  /** PROVISIONAL */
  // Slice 6d, part 2: staff messages. The full-message page and the home banner have no board (P6-46).
  'news.title': 'پیام شرقی گلد',
  'news.banner': 'پیام شرقی گلد',
  'news.close': 'بستن پیام',
  'notification.BROADCAST': 'پیام شرقی گلد',
  'notification.SUPPORT_REPLY': 'پشتیبانی به تیکت #{number} پاسخ داد',
  'profile.support': 'پشتیبانی و سؤالات متداول',
  'settings.support': 'پشتیبانی و سؤالات متداول',
  'support.title': 'پشتیبانی',
  'support.search': 'جستجو در سؤالات متداول',
  'support.call': 'تماس تلفنی',
  'support.ticket': 'ارسال تیکت',
  'support.ticketSub': 'پیگیری در همین برنامه',
  'support.faq': 'سؤالات متداول',
  /** PROVISIONAL */
  'support.faqNone': 'سؤالی با این عبارت پیدا نشد. می‌توانید تیکت بفرستید.',
  'support.faq.storageQ': 'طلای خریداری‌شده کجا نگهداری می‌شود؟',
  'support.faq.waitQ': 'چرا سفارش من بلافاصله انجام نمی‌شود؟',
  'support.faq.waitA': 'هر سفارش پس از ثبت حداکثر {minutes} دقیقه بررسی و تأیید می‌شود. در این مدت قیمت شما ثابت است و مبلغ یا طلای شما رزرو می‌ماند و قابل لغو نیست. اگر سفارش انجام نشود، کامل برمی‌گردد.',
  'support.faq.depositQ': 'واریز من کی به کیف پول اضافه می‌شود؟',
  'support.faq.depositA': 'پس از ثبت رسید، واحد مالی آن را با صورت‌حساب بانک تطبیق می‌دهد؛ معمولاً در ساعات کاری کمتر از یک ساعت. فقط واریز از کارت یا حساب به نام خودتان پذیرفته می‌شود.',
  'support.faq.hoursQ': 'ساعات معامله چیست؟',
  'support.faq.hoursA': '{hours}. وقتی بازار بسته است، قیمت به‌روز نمی‌شود و سفارش ثبت نمی‌شود؛ موجودی شما بدون تغییر می‌ماند.',
  'support.faq.deliveryQ': 'چطور طلا یا سکه را تحویل بگیرم؟',
  'support.faq.deliveryA': 'از بخش دارایی‌ها، «تحویل فیزیکی» را بزنید، مقدار و زمان مراجعه را انتخاب کنید و با کارت ملی به شعبه مراجعه کنید.',
  'support.faq.payoutQ': 'واریز برداشت چقدر طول می‌کشد؟',
  'support.faq.payoutA': 'برداشت‌ها با پایا در چرخه بعدی به حساب شما واریز می‌شوند. وضعیت هر برداشت را در «تراکنش‌ها» ببینید.',
  'support.faq.feeQ': 'کارمزد معاملات چقدر است؟',
  'support.faq.feeA': 'کارمزد هر معامله پیش از تأیید، در صفحه تأیید خرید یا فروش نمایش داده می‌شود و پس از آن تغییر نمی‌کند.',
  'support.faq.spreadQ': 'چرا قیمت خرید و فروش متفاوت است؟',
  'support.faq.spreadA': 'قیمت فروش همیشه کمی پایین‌تر از قیمت خرید است. قیمت فروش را پس از انتخاب «فروش» می‌بینید.',
  'support.terms': 'قوانین و مقررات',
  'support.privacy': 'حریم خصوصی',
  /** PROVISIONAL — the ticket screens */
  'support.myTickets': 'تیکت‌های من',
  'support.newTicket': 'تیکت جدید',
  'support.ticketsEmpty': 'هنوز تیکتی نفرستاده‌اید.',
  'support.number': 'تیکت #{n}',
  'support.topic': 'موضوع',
  'support.topic.TRADE': 'معامله',
  'support.topic.DEPOSIT': 'واریز',
  'support.topic.WITHDRAWAL': 'برداشت',
  'support.topic.KYC': 'احراز هویت',
  'support.topic.DELIVERY': 'تحویل',
  'support.topic.ACCOUNT': 'حساب',
  'support.topic.OTHER': 'سایر',
  'support.subject': 'عنوان',
  'support.subjectPlaceholder': 'در یک جمله، موضوع چیست؟',
  'support.body': 'متن پیام',
  'support.count': '{n} از {max} نویسه',
  'support.link': 'مورد مرتبط',
  'support.linkNone': 'بدون مورد مرتبط',
  'support.linkHint': 'اگر سؤال درباره یک سفارش، واریز، برداشت یا تحویل است، آن را انتخاب کنید.',
  'support.link.order': 'سفارش {code}',
  'support.link.deposit': 'واریز {amount} تومان',
  'support.link.withdrawal': 'برداشت {amount} تومان',
  'support.link.delivery': 'تحویل {code}',
  'support.send': 'ارسال تیکت',
  'support.sent': 'تیکت شما ثبت شد',
  'support.limit': 'حداکثر {n} تیکت باز می‌توانید داشته باشید. پیش از تیکت تازه، یکی را ببندید.',
  'support.failed': 'تیکت ثبت نشد. دوباره تلاش کنید.',
  'support.status.OPEN': 'در انتظار پاسخ',
  'support.status.WAITING_CUSTOMER': 'پاسخ داده شد',
  'support.status.CLOSED': 'بسته',
  'support.you': 'شما',
  'support.staff': 'پشتیبانی',
  'support.reply': 'پاسخ شما',
  'support.replySend': 'ارسال پاسخ',
  'support.replied': 'پیام شما فرستاده شد',
  'support.close': 'بستن تیکت',
  'support.closeConfirm': 'این تیکت بسته شود؟',
  'support.closeConfirmBody': 'پس از بستن نمی‌توانید در این تیکت پیام بدهید. برای سؤال تازه، تیکت جدید بفرستید.',
  'support.closedToast': 'تیکت بسته شد',
  'support.closedNote': 'این تیکت بسته شده است. برای سؤال تازه، تیکت جدید بفرستید.',
  'support.waitNote': 'پاسخ پشتیبانی در همین صفحه و در اعلان‌ها به شما می‌رسد.',
  'orderReject.short.PRICE_MOVE': 'جابه‌جایی قیمت',
  /** PROVISIONAL */
  'orderReject.short.CAPACITY_OR_LIQUIDITY': 'ظرفیت یا نقدینگی',
  /** PROVISIONAL */
  'orderReject.short.ACCOUNT_RESTRICTION': 'محدودیت حساب',
  /** PROVISIONAL */
  'orderReject.short.SUSPECTED_FRAUD': 'مشکوک به تقلب',
  'orderReject.short.OTHER': 'سایر',
  'orderReject.PRICE_MOVE': 'جابه‌جایی قیمت بیش از حد مجاز',
  'orderReject.CAPACITY_OR_LIQUIDITY': 'ظرفیت یا نقدینگی کافی نیست',
  'orderReject.ACCOUNT_RESTRICTION': 'محدودیت حساب یا مغایرت اطلاعات',
  'orderReject.SUSPECTED_FRAUD': 'مشکوک به تقلب — نیاز به بررسی',
  'orderReject.OTHER': 'سایر',
  /** PROVISIONAL — timeline event names */
  'orderEvent.quote_locked': 'استعلام قیمت صادر شد',
  'orderEvent.reserved': 'سفارش ثبت شد و رزرو شد',
  'orderEvent.queued': 'به میز رفت',
  'orderEvent.claim': 'سفارش را برداشت',
  'orderEvent.release': 'سفارش رها شد',
  'orderEvent.handover': 'سفارش واگذار شد',
  'orderEvent.approve': 'تأیید شد',
  'orderEvent.autoApprove': 'تأیید خودکار',
  'orderEvent.complete': 'سند حسابداری ثبت شد',
  'orderEvent.reject': 'رد شد',
  'orderEvent.expire': 'منقضی شد',
  'orderEvent.escalate': 'به بررسی دستی رفت',
  'orderEvent.fail': 'ناموفق',
  /** PROVISIONAL — ledger account names for the ledger preview */
  'ledgerAccount.customer.available': 'کیف پول مشتری',
  'ledgerAccount.customer.reserved_order': 'رزرو سفارش مشتری',
  'ledgerAccount.customer.reserved_order.XAU750_MG': 'طلای رزروشده مشتری',
  /** PROVISIONAL */
  'ledgerAccount.customer.reserved_order.EMAMI_PC': 'سکه رزروشده مشتری',
  'ledgerAccount.company.trading_position_xau': 'موقعیت معاملاتی طلا',
  'ledgerAccount.company.trading_position_emami': 'موقعیت معاملاتی سکه',
  'ledgerAccount.company.trading_position_irr': 'موقعیت معاملاتی ریال',
  'ledgerAccount.company.fee_revenue': 'درآمد کارمزد',
  'ledgerUnit.IRR': 'ریال',
  'ledgerUnit.XAU750_MG': 'میلی‌گرم',
  /** PROVISIONAL */
  'ledgerUnit.EMAMI_PC': 'عدد',
} as const;

const catalogue: Record<string, string> = { ...messages };

/** Adds a catalogue that only one app needs. */
export function addMessages(extra: Readonly<Record<string, string>>): void {
  Object.assign(catalogue, extra);
}

export function t(key: MessageKey): string {
  return catalogue[key]!;
}

/** True when `key` names a message (for keys built from server codes, with a fallback). */
export function hasMessage(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(catalogue, key);
}

/** Lookup for keys built at runtime (e.g. `depositReject.${code}`); falls back to the raw key. */
export function tDynamic(key: string): string {
  return catalogue[key] ?? key;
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

/** Milligrams as grams with three decimals and thousands grouped (۱٬۲۴۸٫۴۲۰), for headline figures. */
export function formatGramsGrouped(mg: bigint): string {
  const neg = mg < 0n;
  const abs = neg ? -mg : mg;
  const whole = (abs / 1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const body = `${whole}٫${(abs % 1000n).toString().padStart(3, '0')}`;
  return toPersianDigits(neg ? `-${body}` : body);
}

/** Parts-per-million as a Persian percentage with two decimals (5000 -> ۰٫۵۰٪), truncated. */
export function formatPpmPercent(ppm: string | bigint): string {
  const value = typeof ppm === 'bigint' ? ppm : BigInt(ppm);
  const neg = value < 0n;
  const hundredths = (neg ? -value : value) / 100n;
  const body = `${(hundredths / 100n).toString()}٫${(hundredths % 100n).toString().padStart(2, '0')}`;
  return `${toPersianDigits(neg ? `-${body}` : body)}٪`;
}

const TEHRAN_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

/**
 * A Date whose *local* fields read as Tehran's wall clock at `date`, so date-fns formats Tehran time
 * on any device (CI runs in UTC; customers may travel).
 */
function tehranWallClock(date: Date): Date {
  const p: Record<string, number> = {};
  for (const part of TEHRAN_PARTS.formatToParts(date)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return new Date(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

export function formatTehranJalali(date: Date, pattern = 'yyyy/MM/dd HH:mm'): string {
  return toPersianDigits(formatJalali(tehranWallClock(date), pattern));
}

/**
 * Reads a Tehran wall-clock time written as Jalali `yyyy/MM/dd HH:mm` (Persian or Latin digits)
 * and returns the instant, or null when the text is not a real date and time.
 */
export function parseTehranJalali(text: string): Date | null {
  const m = /^\s*(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s+(\d{1,2})\s*:\s*(\d{2})\s*$/.exec(normaliseDigits(text));
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const day = newJalaliDate(y, mo - 1, d);
  if (Number.isNaN(day.getTime()) || formatJalali(day, 'yyyy/M/d') !== `${y}/${mo}/${d}`) return null;
  const wall = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), h, mi);
  let at = wall - 210 * 60_000;
  for (let i = 0; i < 3; i += 1) {
    const w = tehranWallClock(new Date(at));
    const seen = Date.UTC(w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes());
    if (seen === wall) break;
    at += wall - seen;
  }
  return new Date(at);
}

/** A Jalali date written "1374/04/12" (a birth date) as the boards write it, "۱۲ تیر ۱۳۷۴"; null when it is not a real date. */
export function formatJalaliDay(text: string): string | null {
  const m = /^\s*(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*$/.exec(normaliseDigits(text));
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number) as [number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const day = newJalaliDate(y, mo - 1, d);
  if (Number.isNaN(day.getTime()) || formatJalali(day, 'yyyy/M/d') !== `${y}/${mo}/${d}`) return null;
  return toPersianDigits(formatJalali(day, 'd MMMM yyyy'));
}

/**
 * Hundredths of a percent as signed Persian text, as on the boards: 82 → "+۰٫۸۲٪", -31 → "–۰٫۳۱٪"
 * (en dash), 0 → "۰٫۰۰٪". Render inside `dir="ltr"`.
 */
export function formatSignedPercent(hundredths: bigint): string {
  const neg = hundredths < 0n;
  const abs = neg ? -hundredths : hundredths;
  const body = `${(abs / 100n).toString()}٫${(abs % 100n).toString().padStart(2, '0')}٪`;
  const sign = hundredths > 0n ? '+' : neg ? '–' : '';
  return `${sign}${toPersianDigits(body)}`;
}

/** Iranian banks by the 3-digit code in an IBAN (`IRkk0BBB…`) — reference data for display only. */
const BANK_NAMES: Record<string, string> = {
  '010': 'بانک مرکزی',
  '011': 'بانک صنعت و معدن',
  '012': 'بانک ملت',
  '013': 'بانک رفاه',
  '014': 'بانک مسکن',
  '015': 'بانک سپه',
  '016': 'بانک کشاورزی',
  '017': 'بانک ملی',
  '018': 'بانک تجارت',
  '019': 'بانک صادرات',
  '020': 'بانک توسعه صادرات',
  '021': 'پست بانک',
  '022': 'بانک توسعه تعاون',
  '053': 'بانک کارآفرین',
  '054': 'بانک پارسیان',
  '055': 'بانک اقتصاد نوین',
  '056': 'بانک سامان',
  '057': 'بانک پاسارگاد',
  '058': 'بانک سرمایه',
  '059': 'بانک سینا',
  '060': 'بانک مهر ایران',
  '061': 'بانک شهر',
  '062': 'بانک آینده',
  '064': 'بانک گردشگری',
  '066': 'بانک دی',
  '069': 'بانک ایران زمین',
  '070': 'بانک رسالت',
  '078': 'بانک خاورمیانه',
};

/** Card issuer prefixes (first six digits) → bank code. */
const CARD_BINS: Record<string, string> = {
  '627961': '011',
  '610433': '012',
  '991975': '012',
  '589463': '013',
  '628023': '014',
  '589210': '015',
  '603770': '016',
  '639217': '016',
  '603799': '017',
  '627353': '018',
  '585983': '018',
  '603769': '019',
  '627648': '020',
  '627760': '021',
  '502908': '022',
  '627488': '053',
  '502910': '053',
  '622106': '054',
  '639194': '054',
  '627412': '055',
  '621986': '056',
  '502229': '057',
  '639347': '057',
  '639607': '058',
  '639346': '059',
  '606373': '060',
  '502806': '061',
  '504706': '061',
  '636214': '062',
  '505416': '064',
  '502938': '066',
  '505785': '069',
  '504172': '070',
  '585947': '078',
};

/** The bank's name for a 3-digit code, or null when unknown. */
export function bankNameFa(code: string | null | undefined): string | null {
  return code ? (BANK_NAMES[code] ?? null) : null;
}

/** The issuing bank's code from a card number or a masked card (`6104-33**-****-4218`). */
export function cardBankCode(card: string): string | null {
  const bin = normaliseDigits(card).replace(/[^0-9]/g, '').slice(0, 6);
  return bin.length === 6 ? (CARD_BINS[bin] ?? null) : null;
}

/**
 * A server-masked card or IBAN in the boards' grouping, Persian digits, hidden digits as bullets:
 * `6104-33**-****-4218` → `۶۱۰۴ ۳۳•• •••• ۴۲۱۸`; `IR56-****-****-9031` → `IR۵۶ •••• •••• ۹۰۳۱`.
 * Never reveals more than the server's mask.
 */
export function formatMaskedAccount(masked: string): string {
  return toPersianDigits(masked.replace(/\*/g, '•').replace(/-/g, ' '));
}

/**
 * Tehran calendar day label for grouping: "امروز", "دیروز", else "۲۳ آبان" (with the year when it
 * differs from today's).
 */
export function formatDayLabel(date: Date, now: Date = new Date()): string {
  const key = (d: Date) => formatJalali(tehranWallClock(d), 'yyyy/MM/dd');
  const today = key(now);
  const yesterday = key(new Date(now.getTime() - 86_400_000));
  const day = key(date);
  if (day === today) return messages['tx.today'];
  if (day === yesterday) return messages['tx.yesterday'];
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatTehranJalali(date, sameYear ? 'd MMMM' : 'd MMMM yyyy');
}

/** A fee in ppm as a short Persian percentage, trailing zeros trimmed: 5000 → "۰٫۵٪", 10000 → "۱٪". */
export function formatFeePercent(ppm: string | bigint): string {
  const value = typeof ppm === 'bigint' ? ppm : BigInt(ppm);
  if (value < 0n) throw new Error('Fee cannot be negative');
  const whole = value / 10_000n;
  const frac = (value % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${toPersianDigits(frac === '' ? whole.toString() : `${whole.toString()}٫${frac}`)}٪`;
}

const WORD_UNITS: ReadonlyArray<readonly [bigint, string]> = [
  [1_000_000_000_000n, 'هزار میلیارد'],
  [1_000_000_000n, 'میلیارد'],
  [1_000_000n, 'میلیون'],
  [1_000n, 'هزار'],
];

/** A Toman amount in grouped words, as under the order form's input: 10500000 → "۱۰ میلیون و ۵۰۰ هزار تومان". */
export function tomanInWords(toman: bigint): string {
  if (toman <= 0n) return '';
  let rest = toman;
  const parts: string[] = [];
  for (const [size, word] of WORD_UNITS) {
    const q = rest / size;
    if (q > 0n) {
      parts.push(`${toPersianDigits(q)} ${word}`);
      rest -= q * size;
    }
  }
  if (rest > 0n) parts.push(toPersianDigits(rest));
  return `${parts.join(' و ')} ${messages['common.toman']}`;
}

/** The server's masked mobile ("+98912***4510") as the boards write it: "۰۹۱۲ ••• ۴۵۱۰". Render inside `dir="ltr"`. */
export function formatMaskedMobile(masked: string): string {
  const m = /^\+98(\d{3})\*+(\d{4})$/.exec(masked);
  return toPersianDigits(m ? `0${m[1]!} ••• ${m[2]!}` : masked);
}

/** Replaces `{name}` placeholders in a message. */
export function fillMessage(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/** "۲۴ آبان ۱۴۰۵، ۱۹:۵۹" — the boards' date-and-time line. */
export function formatDateTimeLine(date: Date): string {
  return formatTehranJalali(date, 'd MMMM yyyy، HH:mm');
}
