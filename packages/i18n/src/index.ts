import { format as formatJalali, newDate as newJalaliDate } from 'date-fns-jalali';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export type MessageKey = keyof typeof messages;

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

  // Admin (AdminLogin, AdminDeposits, AdminWithdrawals, AdminKyc, AdminCustomers)
  'admin.login.title': 'ورود کارکنان',
  'admin.login.subtitle': 'با نام کاربری سازمانی و کد برنامه تأیید دومرحله‌ای وارد شوید.',
  'admin.login.username': 'نام کاربری',
  'admin.login.password': 'رمز عبور',
  'admin.login.totp': 'کد تأیید دومرحله‌ای',
  'admin.login.totpHint': 'کد هر ۳۰ ثانیه عوض می‌شود.',
  'admin.login.submit': 'ورود به پنل',
  'admin.login.panel': 'پنل مدیریت',
  'admin.login.totpPlaceholder': '۶ رقم از برنامه تأیید',
  'admin.login.noteOffice': 'ورود فقط از شبکه دفتر مجاز است. ',
  'admin.login.note': 'هر ورود، موفق یا ناموفق، در گزارش فعالیت ثبت می‌شود و پس از {count} تلاش ناموفق حساب قفل می‌شود.',
  'admin.login.err.INVALID_CREDENTIALS': 'نام کاربری، رمز عبور یا کد تأیید درست نیست.',
  'admin.login.err.ACCOUNT_LOCKED': 'حساب پس از تلاش‌های ناموفق موقتاً قفل شده است. کمی بعد دوباره تلاش کنید.',
  'admin.login.err.IP_NOT_ALLOWED': 'ورود از این شبکه مجاز نیست. از شبکه دفتر یا VPN شرکت وارد شوید.',
  'admin.login.err.MFA_NOT_ENROLLED': 'تأیید دومرحله‌ای این حساب فعال نیست. با مدیر کل تماس بگیرید.',
  'admin.login.err.other': 'ورود انجام نشد. دوباره تلاش کنید.',
  'admin.set.subtitle': 'قواعدی که میز، قیمت، پرداخت و خزانه با آن کار می‌کنند. تغییرهای پولی و قیمتی پس از تأیید نفر دوم اعمال می‌شوند.',
  'admin.set.save': 'ذخیره برای تأیید دوم',
  'admin.set.sent': 'تغییرها برای تأیید دوم فرستاده شد',
  'admin.set.saved': 'تغییرها ذخیره شد',
  'admin.set.invalid': 'یکی از مقدارها درست نیست؛ فقط عدد، بدون گرد کردن.',
  'admin.set.pending': 'در انتظار تأیید دوم',
  'admin.set.nav': 'بخش‌های تنظیمات',
  'admin.set.nav.desk': 'قوانین میز',
  'admin.set.nav.limits': 'سقف‌ها و کارمزد',
  'admin.set.nav.delivery': 'تحویل فیزیکی',
  'admin.set.nav.payments': 'واریز و برداشت',
  'admin.set.nav.treasury': 'سیاست‌های خزانه',
  'admin.set.nav.connections': 'اتصال‌ها',
  'admin.set.seconds': 'ثانیه',
  'admin.set.gram': 'گرم',
  'admin.set.coin': 'سکه',
  'admin.set.band': '± گرم',
  'admin.set.million': 'میلیون',
  'admin.set.millionToman': 'میلیون تومان',
  'admin.set.monthlyPercent': '٪ ماهانه',
  'admin.set.rw': 'مهلت تصمیم برای هر سفارش',
  'admin.set.rw.hint': 'پس از آن سفارش منقضی و رزرو آزاد می‌شود',
  'admin.set.autoCap': 'سقف تأیید خودکار',
  'admin.set.autoCap.hint': 'سفارش کوچک‌تر، اگر قیمت در حد مجاز و ظرفیت کافی باشد، فوراً اجرا می‌شود',
  'admin.set.autoCap.grams': 'سقف تأیید خودکار به گرم',
  'admin.set.autoCap.coins': 'سقف تأیید خودکار به سکه',
  'admin.set.tol': 'حد مجاز جابه‌جایی قیمت',
  'admin.set.tol.hint': 'بیشتر از آن فقط با مجوز «تأیید خارج از محدوده»',
  'admin.set.expiry': 'وقتی مهلت تمام شد',
  'admin.set.expiry.hint': 'به‌طور پیش‌فرض رد و آزادسازی رزرو',
  'admin.set.expiry.label': 'رفتار پایان مهلت',
  'admin.set.expiry.auto_reject': 'رد خودکار و آزادسازی',
  'admin.set.expiry.auto_approve_in_tolerance': 'تأیید خودکار داخل حد مجاز',
  'admin.set.expiry.manual_review': 'بررسی دستی',
  'admin.set.unknown': 'اگر پاسخ سامانه ناظر نامعلوم بود',
  'admin.set.unknown.hint': 'رزرو تا روشن شدن نتیجه نگه داشته می‌شود',
  'admin.set.manualReview': 'بررسی دستی',
  'admin.set.tiers': 'سقف‌ها به تفکیک سطح',
  'admin.set.tier': 'سطح',
  'admin.set.tier.min': 'حداقل سفارش',
  'admin.set.tier.max': 'حداکثر هر سفارش',
  'admin.set.tier.buy': 'خرید روزانه',
  'admin.set.tier.withdraw': 'برداشت روزانه',
  'admin.set.level': 'سطح {n}',
  'admin.set.minOrder': '{g} گرم · {c} سکه',
  'admin.set.fee': 'کارمزد هر معامله',
  'admin.set.fee.hint': 'جدا از اسپرد و جدا به مشتری نمایش داده می‌شود',
  'admin.set.fee.each': 'طلا {g} · سکه {c}',
  'admin.set.manage': 'مدیریت',
  'admin.set.rounding': 'گرد کردن',
  'admin.set.rounding.hint': 'گرم به پایین تا ۱ میلی‌گرم؛ کارمزد به بالا تا ۱ ریال',
  // AdminSettings — physical delivery (Phase 6b)
  'admin.set.dlv.sizes': 'اندازه‌های قابل تحویل',
  'admin.set.dlv.sizes.hint': 'مانده کمتر از کوچک‌ترین شمش در حساب مشتری می‌ماند',
  'admin.set.dlv.size': '{g} گرم',
  'admin.set.dlv.fee': 'کارمزد تحویل',
  /** PROVISIONAL — P6-2: one fee per bar size and per coin (the board shows one field) */
  'admin.set.dlv.fee.hint': 'برای هر شمش یا سکه، به تومان. تا همه تعیین نشوند نوبت‌گیری بسته است؛ تغییر با تأیید دوم.',
  'admin.set.dlv.fee.unset': 'هنوز تعیین نشده است',
  'admin.set.dlv.fee.bar': 'کارمزد شمش {g} گرم',
  'admin.set.dlv.fee.coin': 'کارمزد هر سکه',
  'admin.set.dlv.coin': 'سکه',
  'admin.set.dlv.place': 'محل تحویل',
  'admin.set.dlv.place.name': 'نام گالری',
  'admin.set.dlv.place.address': 'نشانی',
  'admin.set.dlv.place.hours': 'ساعت کاری',
  'admin.set.dlv.lead': 'حداقل فاصله تا نوبت',
  'admin.set.dlv.lead.hint': 'برای آماده‌سازی شمش از گاوصندوق',
  'admin.set.hours': 'ساعت',
  'admin.set.toman': 'تومان',
  'admin.set.fixed': 'ثابت',
  'admin.set.account': 'حساب‌های دریافت واریز',
  'admin.set.account.hint': 'شبایی که به مشتری نشان داده می‌شود',
  'admin.set.account.iban': 'شبای شرکت',
  'admin.set.account.holder': 'صاحب حساب: {name}',
  'admin.set.single': 'سقف تأیید یک‌نفره',
  'admin.set.single.hint': 'بیشتر از آن تأیید نفر دوم لازم است',
  'admin.set.noTrade': 'نگهداشت وجه معامله‌نشده',
  'admin.set.noTrade.hint': 'وجهی که واریز شده و بدون معامله برداشت می‌شود',
  'admin.set.noTrade.label': 'قاعده نگهداشت',
  'admin.set.noTrade.manual_review': 'بررسی دستی',
  'admin.set.noTrade.hold': 'نگهداشت {h} ساعت',
  'admin.set.noTrade.none': 'بدون نگهداشت',
  'admin.set.minGold': 'حداقل طلای شرکت',
  'admin.set.minGold.hint': 'زیر آن تأیید خودکار خرید متوقف و پیشنهاد خرید ساخته می‌شود',
  'admin.set.target': 'هدف و محدوده',
  'admin.set.target.value': 'هدف موجودی طلا به گرم',
  'admin.set.target.band': 'محدوده مجاز به گرم',
  'admin.set.liquidity': 'حداقل نقدینگی آزاد',
  'admin.set.liquidity.hint': 'زیر آن تأیید خودکار فروش مشتری متوقف می‌شود',
  'admin.set.p2g': 'تبدیل درآمد به طلا',
  'admin.set.p2g.hint': 'درصد نتیجه خالص پس از ذخیره مالیات',
  'admin.set.sup': 'سامانه ناظر',
  'admin.set.sup.hint': 'ثبت هر معامله پیش از اجرا · فعلاً خاموش و قابل روشن‌شدن بدون تغییر طراحی',
  'admin.set.sources': 'منابع قیمت',
  'admin.set.sources.hint': 'اصلی و پشتیبان',
  'admin.audit.subtitle': 'هر کار کارکنان و سیستم با زمان، شخص و جزئیات ثبت می‌شود. این گزارش فقط افزوده می‌شود و قابل ویرایش یا حذف نیست.',
  'admin.audit.export': 'خروجی',
  'admin.audit.exported': 'خروجی گزارش فعالیت ساخته شد',
  'admin.audit.exportFailed': 'خروجی ساخته نشد. دوباره تلاش کنید.',
  'admin.audit.search': 'جستجو در رویدادها',
  'admin.audit.who': 'کارمند',
  'admin.audit.whoAll': 'همه کارکنان',
  'admin.audit.sectionLabel': 'بخش',
  'admin.audit.sectionAll': 'همه بخش‌ها',
  'admin.audit.dayLabel': 'روز',
  'admin.audit.day.today': 'امروز',
  'admin.audit.day.yesterday': 'دیروز',
  'admin.audit.day.week': '۷ روز اخیر',
  'admin.audit.col.time': 'زمان',
  'admin.audit.col.who': 'کاربر',
  'admin.audit.col.section': 'بخش',
  'admin.audit.col.event': 'رویداد',
  'admin.audit.col.details': 'جزئیات',
  'admin.audit.col.ip': 'IP',
  'admin.audit.system': 'سیستم',
  'admin.audit.customer': 'مشتری',
  'admin.audit.anonymous': 'ناشناس',
  'admin.audit.reason': 'دلیل: {reason}',
  'admin.audit.empty': 'رویدادی با این فیلترها نیست.',
  'admin.audit.count': '{shown} از {total} رویداد {what}',
  'admin.audit.what.today': 'امروز',
  'admin.audit.what.yesterday': 'دیروز',
  'admin.audit.what.week': 'در ۷ روز اخیر',
  'admin.audit.page': '{page} از {pages}',
  'admin.audit.prev': 'صفحه قبل',
  'admin.audit.next': 'صفحه بعد',
  'admin.audit.section.login': 'ورود',
  'admin.audit.section.staff': 'کارکنان',
  'admin.audit.section.desk': 'میز',
  'admin.audit.section.pricing': 'قیمت',
  'admin.audit.section.deposit': 'واریز',
  'admin.audit.section.withdrawal': 'برداشت',
  'admin.audit.section.vault': 'گاوصندوق',
  'admin.audit.section.settings': 'تنظیمات',
  'admin.audit.section.kyc': 'احراز هویت',
  'admin.audit.section.customers': 'مشتری',
  'admin.audit.section.hedging': 'پوشش',
  'admin.audit.section.reconciliation': 'تطبیق',
  'admin.audit.section.finance': 'مالی',
  'admin.audit.section.approvals': 'تأیید دوم',
  'admin.audit.section.other': 'سایر',
  'admin.audit.act.staff.login': 'ورود موفق',
  'admin.audit.act.staff.login.failed': 'ورود ناموفق',
  'admin.audit.act.staff.locked': 'قفل شدن حساب',
  'admin.audit.act.staff.logout': 'خروج',
  'admin.audit.act.staff.provisioned': 'افزودن کارمند',
  'admin.audit.act.staff.created': 'افزودن کارمند',
  'admin.audit.act.staff.role_changed': 'تغییر نقش کارمند',
  'admin.audit.act.staff.disabled': 'غیرفعال کردن کارمند',
  'admin.audit.act.staff.enabled': 'فعال کردن کارمند',
  'admin.audit.act.staff.2fa_reset': 'بازنشانی تأیید دومرحله‌ای',
  'admin.audit.act.staff.handoff_read': 'دیدن جزئیات ورود',
  'admin.audit.act.staff.password_changed': 'تغییر رمز',
  'admin.audit.act.staff.password_change_failed': 'تغییر رمز ناموفق',
  'admin.audit.act.order.submitted': 'ثبت سفارش',
  'admin.audit.act.order.claim': 'برداشتن سفارش',
  'admin.audit.act.order.release': 'رها کردن سفارش',
  'admin.audit.act.order.handover': 'واگذاری سفارش',
  'admin.audit.act.order.approve': 'تأیید سفارش',
  'admin.audit.act.order.autoApprove': 'تأیید خودکار سفارش',
  'admin.audit.act.order.complete': 'اجرای سفارش',
  'admin.audit.act.order.fail': 'ناموفق شدن سفارش',
  'admin.audit.act.order.reject': 'رد سفارش',
  'admin.audit.act.order.expire': 'پایان مهلت سفارش',
  'admin.audit.act.order.escalate': 'ارجاع سفارش به بررسی دستی',
  'admin.audit.act.order.note': 'یادداشت سفارش',
  'admin.audit.act.pricing.published': 'انتشار قیمت',
  'admin.audit.act.pricing.tick.rejected': 'رد قیمت منبع',
  'admin.audit.act.deposit.submitted': 'ثبت واریز',
  'admin.audit.act.deposit.approve': 'تأیید واریز',
  'admin.audit.act.deposit.reject': 'رد واریز',
  'admin.audit.act.deposit.statement_matched': 'تطبیق واریز با صورت‌حساب',
  'admin.audit.act.deposit.receipt_viewed': 'دیدن رسید واریز',
  'admin.audit.act.deposit.self_second_approval_denied': 'رد تأیید دوم توسط ثبت‌کننده',
  'admin.audit.act.deposit.duplicate_tracking_refused': 'رد شماره پیگیری تکراری',
  'admin.audit.act.withdrawal.requested': 'درخواست برداشت',
  'admin.audit.act.withdrawal.step_up_requested': 'درخواست کد برداشت',
  'admin.audit.act.withdrawal.step_up_failed': 'کد برداشت نادرست',
  'admin.audit.act.withdrawal.approve': 'تأیید برداشت',
  'admin.audit.act.withdrawal.reject': 'رد برداشت',
  'admin.audit.act.withdrawal.hold': 'نگه‌داشتن برداشت',
  'admin.audit.act.withdrawal.release': 'آزاد کردن برداشت',
  'admin.audit.act.withdrawal.pay': 'پرداخت برداشت',
  'admin.audit.act.withdrawal.clear': 'تسویه برداشت',
  'admin.audit.act.withdrawal.return': 'برگشت برداشت',
  'admin.audit.act.withdrawal.cancel': 'لغو برداشت',
  'admin.audit.act.payout_batch.created': 'ساخت فایل پرداخت',
  'admin.audit.act.payout_batch.file_downloaded': 'دریافت فایل پرداخت',
  'admin.audit.act.safe.requested': 'درخواست باز کردن گاوصندوق',
  'admin.audit.act.safe.opened': 'باز کردن گاوصندوق',
  'admin.audit.act.vault_count.started': 'شروع شمارش گاوصندوق',
  'admin.audit.act.vault_count.completed': 'پایان شمارش گاوصندوق',
  'admin.audit.act.vault_count.cancelled': 'لغو شمارش گاوصندوق',
  'admin.audit.act.inventory.intake': 'ورود شمش',
  'admin.audit.act.inventory.hedge_receive': 'دریافت شمش از همکار',
  'admin.audit.act.inventory.receive': 'دریافت شمش',
  'admin.audit.act.inventory.reserve': 'رزرو شمش',
  'admin.audit.act.inventory.unreserve': 'آزادسازی شمش',
  'admin.audit.act.inventory.deliver': 'تحویل شمش',
  'admin.audit.act.inventory.convert': 'تبدیل شمش',
  'admin.audit.act.setting.changed': 'تغییر تنظیمات',
  'admin.audit.act.market.kill_set': 'توقف کامل معاملات',
  'admin.audit.act.market.kill_cleared': 'ازسرگیری معاملات',
  'admin.audit.act.market.special_day_saved': 'ثبت روز ویژه بازار',
  'admin.audit.act.market.special_day_deleted': 'حذف روز ویژه بازار',
  'admin.audit.act.kyc.approve': 'تأیید احراز هویت',
  'admin.audit.act.kyc.reject': 'رد احراز هویت',
  'admin.audit.act.kyc.escalate': 'ارجاع احراز هویت',
  'admin.audit.act.kyc.level_changed': 'تغییر سطح کاربری',
  'admin.audit.act.kyc.identity_viewed': 'دیدن اطلاعات هویتی',
  'admin.audit.act.kyc.document_viewed': 'دیدن مدرک هویتی',
  'admin.audit.act.customer.login': 'ورود مشتری',
  'admin.audit.act.customer.login.failed': 'ورود ناموفق مشتری',
  'admin.audit.act.customer.logout': 'خروج مشتری',
  'admin.audit.act.customer.otp.requested': 'درخواست کد ورود مشتری',
  'admin.audit.act.customer.status_changed': 'تغییر وضعیت مشتری',
  'admin.audit.act.customer.sessions_revoked': 'خروج مشتری از همه دستگاه‌ها',
  'admin.audit.act.customer.note': 'یادداشت مشتری',
  'admin.audit.act.bank_instrument.added': 'افزودن حساب بانکی',
  'admin.audit.act.bank_instrument.deleted': 'حذف حساب بانکی',
  'admin.audit.act.hedge.proposal_accepted': 'پذیرش پیشنهاد پوشش',
  'admin.audit.act.counterparty.created': 'افزودن همکار',
  'admin.audit.act.counterparty.updated': 'ویرایش همکار',
  'admin.audit.act.counterparty.credit_changed': 'تغییر اعتبار همکار',
  'admin.audit.act.counterparty_statement.entered': 'ثبت صورت‌حساب همکار',
  'admin.audit.act.reconciliation.run': 'اجرای تطبیق',
  'admin.audit.act.reconciliation.waived': 'چشم‌پوشی در تطبیق',
  'admin.audit.act.reconciliation.case.matched': 'تطبیق مورد باز',
  'admin.audit.act.reconciliation.case.corrected': 'اصلاح مورد باز',
  'admin.audit.act.reconciliation.case.carried_forward': 'انتقال مورد به روز بعد',
  'admin.audit.act.reconciliation.case.settled_by_transfer': 'تسویه مورد با انتقال',
  'admin.audit.act.business_day.close_requested': 'درخواست بستن روز',
  'admin.audit.act.business_day.closed': 'بستن روز',
  'admin.audit.act.bank_statement.recorded_by_hand': 'ثبت مانده‌ی روز از موبایل‌بانک',
  'admin.audit.act.bank_statement.imported': 'بارگذاری صورت‌حساب بانک',
  'admin.audit.act.bank_statement.rematched': 'تطبیق دوباره صورت‌حساب',
  'admin.audit.act.ledger.check.completed': 'بررسی دفتر کل',
  'admin.audit.act.ledger.finding.waived': 'چشم‌پوشی از یافته دفتر کل',
  'admin.audit.act.finance.exported': 'خروجی مالی',
  'admin.audit.act.expense.recorded': 'ثبت هزینه',
  'admin.audit.act.capital.recorded': 'ثبت جابه‌جایی سرمایه',
  'admin.audit.act.treasury.transfer.approved': 'تأیید انتقال خزانه',
  'admin.audit.act.treasury.transfer.executed': 'اجرای انتقال خزانه',
  'admin.audit.act.treasury.transfer.cancelled': 'لغو انتقال خزانه',
  'admin.audit.act.treasury.segregation.shortfall': 'کسری تفکیک وجوه',
  'admin.audit.act.report.generated': 'ساخت گزارش',
  'admin.audit.act.report.downloaded': 'دریافت گزارش',
  'admin.audit.act.approval.submitted': 'ثبت درخواست تأیید دوم',
  'admin.audit.act.approval.approved': 'تأیید دوم',
  'admin.audit.act.approval.rejected': 'رد در تأیید دوم',
  'admin.audit.act.approval.self_decision_denied': 'رد تصمیم روی درخواست خود',
  'admin.audit.act.audit.exported': 'خروجی گزارش فعالیت',
  'admin.audit.act.staging.sms_inbox.viewed': 'دیدن صندوق پیامک آزمایشی',
  'admin.audit.why.bad_totp': 'کد تأیید نادرست',
  'admin.audit.why.bad_password': 'رمز عبور نادرست',
  'admin.audit.why.unknown_user': 'نام کاربری ناشناخته',
  'admin.audit.why.disabled': 'حساب غیرفعال',
  'admin.audit.why.locked': 'حساب قفل',
  'admin.audit.why.ip_not_allowed': 'IP غیرمجاز',
  'admin.audit.why.mfa_not_enrolled': 'تأیید دومرحله‌ای فعال نیست',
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
  'admin.stagingSms': 'پیامک‌های آزمایشی',
  'admin.stagingSms.notice': 'فقط در محیط آزمایشی: هیچ پیامکی واقعاً ارسال نمی‌شود. کد ورود مشتری را از این صفحه بخوانید. کدها حداکثر ۱۵ دقیقه نگه داشته می‌شوند و هر بار مشاهده ثبت می‌شود.',
  'admin.stagingSms.mobile': 'شماره موبایل',
  'admin.stagingSms.code': 'کد یک‌بارمصرف',
  'admin.stagingSms.sentAt': 'زمان ارسال',
  'admin.stagingSms.empty': 'در ۱۵ دقیقهٔ گذشته پیامکی ارسال نشده است.',
  'admin.stagingSms.disabled': 'صندوق پیامک آزمایشی در این محیط فعال نیست.',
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
  'admin.market': 'بازار و ساعات معامله',
  'admin.market.subtitle': 'وضعیت لحظه‌ای بازار، کلید توقف هر طرف و برنامه ساعات. همه تغییرها در گزارش فعالیت ثبت می‌شود.',
  'admin.market.status': 'وضعیت بازار',
  'admin.market.closesAt': 'بسته می‌شود ساعت',
  /** PROVISIONAL */
  'admin.market.reopensAt': 'بازگشایی',
  'admin.market.stopAll': 'توقف همه معاملات',
  /** PROVISIONAL */
  'admin.market.resumeAll': 'ازسرگیری همه معاملات',
  /** PROVISIONAL */
  'admin.market.globalKill': 'همه معاملات متوقف است',
  'admin.market.kills': 'کلیدهای توقف هر طرف',
  'admin.market.killsHint': 'توقف یک طرف فقط همان دکمه را در اپ غیرفعال می‌کند و مشتری پیام «موقتاً متوقف» را می‌بیند. سفارش‌های در میز ادامه دارند.',
  'admin.market.asset': 'دارایی',
  'admin.market.customerBuy': 'خرید مشتری',
  'admin.market.customerSell': 'فروش مشتری',
  'admin.market.active': 'فعال',
  'admin.market.paused': 'موقتاً متوقف',
  'admin.market.weekly': 'برنامه هفتگی معامله',
  'admin.market.day': 'روز',
  'admin.market.hours': 'ساعات معامله',
  'admin.market.closedSession': 'بسته',
  'admin.market.spread': 'اسپرد',
  'admin.market.orderCap': 'سقف هر سفارش',
  'admin.market.specialDays': 'روزهای خاص',
  'admin.market.addSpecialDay': 'افزودن روز خاص',
  'admin.market.shortHours': 'ساعت کوتاه',
  /** PROVISIONAL */
  'admin.market.holiday': 'تعطیل',
  'admin.market.closedMessage': 'پیام بازار بسته در اپ',
  'admin.market.messageText': 'متن پیام',
  'admin.market.messageHint': 'مشتری به‌جای دکمه خرید و فروش این پیام را می‌بیند و می‌تواند هشدار بازگشایی بگیرد.',
  'admin.market.killsTitle': 'کلیدهای توقف',
  'admin.market.killsCaption': 'برای قطع اینترنت، اختلال درگاه یا نوسان شدید',
  'admin.market.weeklyTitle': 'برنامه هفتگی',
  'admin.market.rule': 'قاعده',
  'admin.market.normal': 'عادی',
  'admin.market.range': '{from} تا {to}',
  'admin.market.spreadRule': 'اسپرد +{pct}',
  'admin.market.capRule': 'سقف هر سفارش {qty} گرم',
  'admin.market.dayCapRule': 'سقف سفارش {qty} گرم',
  'admin.market.openSince': 'از {time}',
  'admin.market.closesLine': 'بسته می‌شود ساعت {time}',
  'admin.market.leftHm': '{h} ساعت و {m} دقیقه مانده',
  'admin.market.leftM': '{m} دقیقه مانده',
  /** PROVISIONAL */
  'admin.market.reopensLine': 'بازگشایی {when}',
  'admin.market.previewClosed': 'پیش‌نمایش پیام بسته‌بودن',
  /** PROVISIONAL */
  'admin.market.previewTitle': 'پیام بازار بسته در اپ مشتری',
  /** PROVISIONAL */
  'admin.market.stopAllHint': 'همه دکمه‌های خرید و فروش در اپ غیرفعال می‌شود؛ سفارش‌های در میز ادامه دارند.',
  /** PROVISIONAL */
  'admin.market.resumeAllHint': 'دکمه‌های خرید و فروش طبق برنامه ساعات دوباره فعال می‌شود.',
  'admin.market.addDay': 'افزودن روز',
  'admin.market.closedTag': 'بسته',
  'admin.market.shortTag': 'کوتاه',
  /** PROVISIONAL */
  'admin.market.allDay': 'تمام روز بسته',
  'admin.market.officialHolidays': 'تعطیلات رسمی',
  'admin.market.officialHolidaysHint': 'از تقویم رسمی خوانده می‌شود و در آن روزها معامله بسته است',
  /** PROVISIONAL */
  'admin.market.deleteDay': 'حذف {day}',
  /** PROVISIONAL */
  'admin.market.dayGregorian': 'تاریخ (میلادی، مثل 2026-11-30)',
  /** PROVISIONAL */
  'admin.market.kind': 'نوع روز',
  /** PROVISIONAL */
  'admin.market.openTime': 'شروع',
  /** PROVISIONAL */
  'admin.market.closeTime': 'پایان',
  /** PROVISIONAL */
  'admin.market.capMg': 'سقف هر سفارش (میلی‌گرم)',
  'admin.market.saved': 'تغییر ثبت شد',
  'admin.close': 'بستن',
  'admin.finance.million': 'میلیون',
  'admin.finance.period': 'دوره گزارش',
  'admin.finance.millionToman': 'میلیون تومان',
  'admin.finance.kpi.spreadHint': 'از {from} · {share} درآمد',
  'admin.finance.kpi.startOf': 'شروع {month}:',
  'admin.reconcile.headStatus': '{day} · {n} از ۴ تطبیق‌شده',
  /** PROVISIONAL */
  'admin.reconcile.uploaded': 'صورت‌حساب بارگذاری شد.',
  'admin.counterparties.millionShort': '{n} م',
  'admin.counterparties.millionToman': '{n} میلیون تومان',
  'admin.counterparties.typeLabel': 'نوع همکار',
  /** PROVISIONAL */
  'admin.counterparties.added': 'همکار ثبت شد.',
  'admin.counterparties.settledDiff': 'تسویه · اختلاف {qty}',
  'admin.counterparties.daysN': '{n} روز',
  'admin.counterparties.since': '{type} · همکار از {when}',
  'admin.counterparties.tolerancePer': '{g} گرم در هر ۱۰۰ گرم',
  'admin.counterparties.side.BUY': 'خرید',
  'admin.counterparties.side.SELL': 'فروش',
  /** PROVISIONAL */
  'admin.counterparties.sentForSecond': 'درخواست برای تأیید دوم ثبت شد.',
  /** PROVISIONAL */
  'admin.counterparties.saved': 'شرایط همکار ذخیره شد.',
  /** PROVISIONAL */
  'admin.counterparties.saveTerms': 'ذخیره شرایط',
  /** PROVISIONAL */
  'admin.counterparties.now': 'فعلی',
  /** PROVISIONAL */
  'admin.counterparties.creditHint': 'تغییر سقف اعتبار پس از تأیید نفر دوم اعمال می‌شود.',
  /** PROVISIONAL */
  'admin.counterparties.suspendText':
    'تا رفع تعلیق، معامله تازه با این همکار ثبت نمی‌شود. تعلیق پس از تأیید نفر دوم اعمال می‌شود.',
  /** PROVISIONAL */
  'admin.counterparties.reactivateText': 'رفع تعلیق پس از تأیید نفر دوم اعمال می‌شود.',
  'admin.hedge.coinQty': '{n} عدد سکه',
  'admin.hedge.ofMillions': '{value} از {max} میلیون تومان',
  'admin.hedge.ofToman': '{value} از {max} تومان',
  'admin.hedge.ofGrams': '{value} از {max} گرم',
  'admin.hedge.ofHours': '{value} از {max} ساعت',
  'admin.hedge.durHM': '{h} ساعت {m} دقیقه',
  'admin.hedge.durM': '{m} دقیقه',
  'admin.hedge.targetShort': 'هدف',
  'admin.hedge.gaugeNote':
    'فروش کم، شرکت را بلند (+) و خرید زیاد مشتریان، کوتاه (−) می‌کند. بیرون از نوار سبز، پوشش اجباری است.',
  'admin.hedge.policyNote': 'سیاست: پشت‌به‌پشت برای سفارش‌های بالای {n} گرم؛ محدوده خالص برای بقیه',
  'admin.hedge.instrument': 'دارایی',
  'admin.hedge.instrument.GOLD_750': 'طلای ۷۵۰',
  'admin.hedge.col.quote': 'قیمت اعلامی همکار',
  'admin.hedge.score': 'امتیاز {n}',
  'admin.hedge.quoteOf': 'قیمت اعلامی {name}',
  'admin.hedge.shareOf': 'سهم {name}',
  'admin.hedge.proposalSell': 'پیشنهاد: فروش {qty} به همکاران',
  'admin.hedge.proposalBuy': 'پیشنهاد: خرید {qty} از همکاران',
  'admin.hedge.ineligible.NOT_ACTIVE': 'غیرفعال',
  'admin.hedge.ineligible.WRONG_UNIT': 'دارایی دیگر',
  'admin.hedge.ineligible.BELOW_MIN_LOT': 'زیر حداقل',
  'admin.hedge.ineligible.NO_CREDIT': 'بدون اعتبار',
  'admin.hedge.sum': 'جمع {qty} · میانگین {avg} تومان · {total} تومان',
  'admin.hedge.sumOnly': 'جمع {qty}',
  'admin.hedge.newQuotes': 'قیمت‌های تازه',
  'admin.hedge.split': 'تغییر تقسیم',
  'admin.hedge.splitBack': 'تقسیم پیشنهادی',
  'admin.hedge.recorded': 'معامله پوشش ثبت شد؛ پایه‌های نقدی و طلایی باز شدند',
  'admin.hedge.linesN': '{n} همکار',
  'admin.hedge.policyLabel': 'سیاست پوشش',
  'admin.hedge.suggested': 'پیشنهاد سیستم',
  'admin.hedge.openReceivable': 'باز · طلب {qty}',
  'admin.hedge.openPayable': 'باز · بدهی {qty}',
  'admin.hedge.total': 'مبلغ کل با کارمزد',
  'admin.hedge.tracking': 'کد پیگیری بانکی',
  'admin.hedge.trackingHint': 'با کد پیگیری، ردیف صورتحساب خودکار تطبیق می‌شود.',
  'admin.hedge.cancelReason': 'دلیل لغو',
  'admin.hedge.cancelled': 'درخواست لغو ثبت شد.',
  'admin.hedge.settled': 'پایه نقدی ثبت شد.',
  'admin.hedge.pickCounterparty': 'همکار را انتخاب کنید',
  'admin.treasury.barOf': 'شمش {size} گرم',
  'admin.treasury.coinBatch': 'دسته {n} عددی · پلمب {seal}',
  'admin.treasury.fromSource': 'از {name}',
  'admin.treasury.barCode': 'کد شمش {code}',
  'admin.treasury.intakeDone': 'قطعه ثبت شد.',
  'admin.treasury.intakeSubmit': 'ثبت قطعه',
  'admin.treasury.safeRequested': 'درخواست ثبت شد؛ نفر دوم باید تأیید کند.',
  'admin.treasury.sourceLedgerShort': 'از دفتر کل · قطعه‌ای ثبت نشده',
  'admin.treasury.vaultHint': 'معادل ۷۵۰ · {n} قطعه',
  'admin.treasury.holders': 'موجودی {n} مشتری',
  'admin.treasury.coinHint': 'تعهد {owed} · متعلق به شرکت {owned}',
  'admin.treasury.waived': 'اختلاف بسته شد.',
  'admin.treasury.waiveText':
    'اختلاف {amount} بدون اصلاح دفتر کل بسته می‌شود و در گزارش فعالیت می‌ماند.',
  'admin.treasury.filter': 'نوع قطعه',
  'admin.treasury.search': 'کد قطعه یا انگ',
  'admin.treasury.showing': '{n} از {total} قلم',
  'admin.treasury.count.doneAt': 'انجام شد · ساعت {time}',
  'admin.treasury.count.notYet': 'هنوز انجام نشده',
  'admin.treasury.count.review': 'بررسی شمارش امروز',
  'admin.treasury.count.awaitingText':
    '{name} {counted} شمرده است. نفر دوم باید همین را تأیید کند.',
  'admin.treasury.count.submit': 'ثبت شمارش',
  'admin.treasury.count.started': 'شمارش ثبت شد؛ نفر دوم باید تأیید کند.',
  'admin.treasury.count.confirmed': 'شمارش تأیید شد.',
  'admin.treasury.count.cancelled': 'شمارش لغو شد.',
  'admin.treasury.count.hint':
    'گاوصندوق باید برای شمارش باز شده باشد. اختلاف با دفتر کل را سرور حساب می‌کند.',
  'admin.treasury.barNoneOf': '{n} · ناموجود',
  'admin.treasury.safeRequestShort': 'درخواست باز کردن',
  'admin.treasury.safeOpened': 'گاوصندوق باز شد.',
  'admin.treasury.safeClosed': 'گاوصندوق بسته شد.',
  'admin.treasury.safeCancel': 'لغو درخواست',
  'admin.treasury.safeEmpty': 'هنوز گاوصندوق باز نشده است.',
  'admin.treasury.safeNoteLabel': 'شرح (اختیاری)',
  'admin.treasury.form.pickSession': 'یک جلسه باز را انتخاب کنید',
  'admin.kyc.subtitle':
    'بیشتر درخواست‌ها با استعلام خودکار تأیید می‌شوند. اینجا فقط مواردی می‌آیند که مغایرت دارند یا مدرک دستی می‌خواهند.',
  'admin.kyc.kpi.oldest': 'قدیمی‌ترین {age} پیش',
  'admin.kyc.kpi.empty': 'صف خالی است',
  'admin.kyc.kpi.approvedToday': 'تأییدشده امروز',
  'admin.kyc.kpi.split': '{auto} خودکار · {manual} دستی',
  'admin.kyc.kpi.rejectedToday': 'ردشده امروز',
  'admin.kyc.kpi.topReason': 'بیشتر: {reason}',
  'admin.kyc.kpi.noReject': 'ردی ثبت نشده',
  'admin.kyc.kpi.avg': 'میانگین زمان بررسی',
  'admin.kyc.kpi.minutes': 'دقیقه',
  'admin.kyc.kpi.avgHint': 'از ثبت درخواست تا تصمیم کارشناس',
  'admin.kyc.age.minutes': '{n} دقیقه',
  'admin.kyc.age.hours': '{n} ساعت',
  'admin.kyc.age.days': '{n} روز',
  'admin.kyc.queueCount': '{n} درخواست · قدیمی‌ترین {age}',
  'admin.kyc.empty': 'درخواستی در انتظار بررسی نیست',
  'admin.kyc.pick': 'یک درخواست را از صف انتخاب کنید',
  'admin.kyc.step': 'سطح {from} ← {to}',
  'admin.kyc.flag.mobile': 'موبایل مغایر',
  'admin.kyc.flag.registry': 'مغایرت با ثبت احوال',
  'admin.kyc.flag.unknown': 'استعلام بی‌پاسخ',
  'admin.kyc.flag.bankMismatch': 'نام حساب مغایر',
  'admin.kyc.flag.bank': 'حساب بانکی ثبت شد',
  'admin.kyc.flag.docs': 'کارت ملی و ویدیو سلفی',
  'admin.kyc.flag.docsMissing': 'مدرک ناقص',
  'admin.kyc.flag.manual': 'بررسی دستی',
  'admin.kyc.levels': 'سطح‌های احراز',
  'admin.kyc.levels.edit': 'ویرایش',
  'admin.kyc.col.level': 'سطح',
  'admin.kyc.col.rule': 'شرط',
  'admin.kyc.col.buy': 'سقف خرید روزانه',
  'admin.kyc.col.withdraw': 'برداشت روزانه',
  'admin.kyc.rule.L1': 'موبایل و کد ملی، تطبیق خودکار',
  'admin.kyc.rule.L2': '+ حساب بانکی به نام خود',
  'admin.kyc.rule.L3': '+ کارت ملی و ویدیوی سلفی',
  'admin.kyc.reviewTitle': '{name} · درخواست {level}',
  'admin.kyc.f.nationalId': 'کد ملی',
  'admin.kyc.f.birthDate': 'تاریخ تولد',
  'admin.kyc.f.mobile': 'موبایل',
  'admin.kyc.f.bank': 'حساب بانکی',
  'admin.kyc.f.holder': 'نام صاحب حساب',
  'admin.kyc.iban': 'شبای',
  'admin.kyc.card': 'کارت',
  'admin.kyc.checks': 'بررسی‌ها',
  'admin.kyc.check.mobile': 'موبایل به نام همین کد ملی است',
  'admin.kyc.check.mobileBad': 'موبایل به نام این کد ملی نیست',
  'admin.kyc.check.registry': 'نام و تاریخ تولد با ثبت احوال یکی است',
  'admin.kyc.check.registryBad': 'نام یا تاریخ تولد با ثبت احوال یکی نیست',
  'admin.kyc.check.bank': 'حساب بانکی به نام خود مشتری است',
  'admin.kyc.check.bankBad': 'نام صاحب حساب با مشتری یکی نیست',
  'admin.kyc.check.bankNone': 'هنوز حساب بانکی ثبت نشده',
  'admin.kyc.src.auto': 'استعلام خودکار · {time}',
  'admin.kyc.src.IBAN': 'استعلام شبا · {time}',
  'admin.kyc.src.CARD': 'استعلام کارت · {time}',
  'admin.kyc.src.noAnswer': 'استعلام بی‌پاسخ · {time}',
  'admin.kyc.src.waiting': 'در انتظار استعلام',
  'admin.kyc.src.bankNone': 'لازم برای سطح ۲',
  'admin.kyc.doc.NATIONAL_ID_CARD': 'تصویر کارت ملی',
  'admin.kyc.doc.SELFIE_VIDEO': 'ویدیوی سلفی',
  'admin.kyc.doc.open': 'نمایش {doc}',
  'admin.kyc.approveLevel': 'تأیید {level}',
  'admin.kyc.reject': 'رد',
  'admin.kyc.correction': 'درخواست اصلاح',
  'admin.kyc.approveTitle': 'تأیید {level} برای {name}؟',
  'admin.kyc.approveText': 'سطح مشتری به {level} می‌رسد و سقف‌های این سطح برایش فعال می‌شود.',
  'admin.kyc.rejectTitle': 'رد درخواست {name}',
  'admin.kyc.correctionTitle': 'درخواست اصلاح از {name}',
  'admin.kyc.reason': 'دلیل',
  'admin.kyc.reasonHint': 'مشتری این متن را در برنامه می‌بیند.',
  'admin.kyc.approved': 'احراز تأیید شد',
  'admin.kyc.rejected': 'درخواست رد شد',
  'admin.kyc.correctionSent': 'درخواست اصلاح فرستاده شد',
  'admin.cd.memberSince': 'عضو از {month}',
  'admin.cd.message': 'پیام به مشتری',
  'admin.cd.correction': 'ثبت اصلاحیه موجودی',
  'admin.cd.blockReason': 'دلیل مسدودسازی',
  'admin.cd.blockHint': 'سفارش‌ها و برداشت‌ها متوقف می‌شوند و مشتری از همه دستگاه‌ها خارج می‌شود.',
  'admin.cd.blocked': 'مشتری مسدود شد',
  'admin.cd.unblocked': 'مسدودی برداشته شد',
  'admin.cd.kpi.wallet': 'کیف پول قابل استفاده',
  'admin.cd.kpi.walletHint': 'رزرو برای برداشت: {amount}',
  'admin.cd.kpi.pending': 'واریز در حال بررسی',
  'admin.cd.kpi.pendingHint': 'جدا از موجودی قابل استفاده',
  'admin.cd.kpi.gold': 'طلای ۱۸ عیار',
  'admin.cd.kpi.goldHint': 'رزرو {reserved} · آزاد {free}',
  'admin.cd.kpi.coins': 'سکه امامی',
  'admin.cd.kpi.coinsHint': 'رزرو {n}',
  'admin.cd.kpi.noReserve': 'بدون رزرو',
  'admin.cd.kpi.total': 'ارزش کل دارایی',
  'admin.cd.kpi.totalHint': 'به قیمت خرید فعلی',
  'admin.cd.tabs': 'بخش‌های پرونده',
  'admin.cd.tab.orders': 'سفارش‌ها',
  'admin.cd.tab.tx': 'تراکنش‌ها',
  'admin.cd.tab.dw': 'واریز و برداشت',
  'admin.cd.tab.delivery': 'تحویل',
  'admin.cd.tab.notes': 'یادداشت‌ها',
  'admin.cd.col.time': 'زمان',
  'admin.cd.col.kind': 'نوع',
  'admin.cd.col.tracking': 'کد پیگیری',
  'admin.cd.col.iban': 'شبای مقصد',
  'admin.cd.ordersShowing': '{n} از {total} سفارش',
  'admin.cd.noOrders': 'این مشتری هنوز سفارشی ثبت نکرده',
  'admin.cd.noTx': 'تراکنشی ثبت نشده',
  'admin.cd.tx.deposit': 'واریز',
  'admin.cd.tx.withdraw': 'برداشت',
  'admin.cd.deliverySoon': 'تحویل فیزیکی با فاز تحویل فعال می‌شود.',
  'admin.cd.notes.add': 'افزودن یادداشت',
  'admin.cd.notes.label': 'یادداشت داخلی',
  'admin.cd.notes.hint': 'مشتری یادداشت‌ها را نمی‌بیند؛ یادداشت ثبت‌شده ویرایش نمی‌شود.',
  'admin.cd.notes.empty': 'یادداشتی ثبت نشده',
  'admin.cd.notes.saved': 'یادداشت ثبت شد',
  'admin.cd.activity': 'فعالیت‌های اخیر',
  'admin.cd.activity.empty': 'فعالیتی ثبت نشده',
  'admin.cd.act.orderDesk': 'سفارش {side} {qty} ثبت شد و به میز رفت',
  'admin.cd.act.orderAuto': '{side} {qty} با تأیید خودکار',
  'admin.cd.act.orderDone': '{side} {qty} انجام شد',
  'admin.cd.act.orderNot': 'سفارش {side} {qty} انجام نشد',
  'admin.cd.act.orderSub': '{when} · سفارش {code}',
  'admin.cd.act.deposit': 'رسید واریز {amount} تومان فرستاد',
  'admin.cd.act.depositPending': 'در صف بررسی واریز',
  'admin.cd.act.depositApproved': 'به کیف پول اضافه شد',
  'admin.cd.act.depositRejected': 'رد شد',
  'admin.cd.act.withdrawal': 'درخواست برداشت {amount} تومان',
  'admin.cd.act.withdrawalOpen': 'در انتظار پرداخت',
  'admin.cd.act.withdrawalPaid': 'پرداخت شد',
  'admin.cd.act.withdrawalReturned': 'برگشت به کیف پول',
  'admin.cd.act.login': 'از {device} وارد شد',
  'admin.cd.act.kyc': 'درخواست احراز {level} فرستاد',
  'admin.cd.device.android': 'اندروید',
  'admin.cd.device.ios': 'آیفون',
  'admin.cd.device.web': 'مرورگر',
  'admin.cd.kyc': 'احراز هویت',
  'admin.cd.kyc.mobile': 'شماره موبایل به نام خود مشتری است',
  'admin.cd.kyc.mobileHint': 'استعلام تطبیق کد ملی و موبایل',
  'admin.cd.kyc.identity': 'مشخصات با ثبت احوال یکی است',
  'admin.cd.kyc.identityHint': 'نام، نام خانوادگی و تاریخ تولد',
  'admin.cd.kyc.banks': '{n} حساب بانکی به نام مشتری تأیید شده',
  'admin.cd.kyc.banksHint': 'فقط همین حساب‌ها مقصد برداشت‌اند',
  'admin.cd.kyc.docs': 'تصویر کارت ملی و ویدیوی سلفی',
  'admin.cd.kyc.docsHint': 'لازم برای سطح ۳',
  'admin.cd.kyc.docsDone': 'سطح ۳ تأیید شده',
  'admin.cd.limits': 'محدودیت‌ها',
  'admin.cd.limit.buy': 'خرید روزانه',
  'admin.cd.limit.sell': 'فروش روزانه',
  'admin.cd.limit.withdraw': 'برداشت روزانه',
  'admin.cd.limit.of': '{used} از {cap}',
  'admin.cd.limit.noCap': '{used} · بدون سقف',
  'admin.cd.limit.notAllowed': 'برای این سطح مجاز نیست',
  'admin.cd.limit.change': 'تغییر محدودیت‌ها',
  'admin.cd.security': 'ورود و امنیت',
  'admin.cd.sec.last': 'آخرین ورود',
  'admin.cd.sec.devices': 'دستگاه‌های فعال',
  'admin.cd.sec.passcode': 'رمز ورود اپ',
  'admin.cd.sec.passcodeOn': 'فعال',
  'admin.cd.sec.passcodeOff': 'غیرفعال',
  'admin.cd.sec.banks': 'حساب‌های بانکی',
  'admin.cd.sec.banksValue': '{n} تأییدشده',
  'admin.cd.sec.revoke': 'خروج از همه دستگاه‌ها',
  'admin.cd.sec.revokeTitle': 'خروج مشتری از همه دستگاه‌ها؟',
  'admin.cd.sec.revokeHint': 'همه نشست‌های {name} بسته می‌شود و برای ورود دوباره کد یک‌بارمصرف لازم است.',
  'admin.cd.sec.revoked': 'نشست‌های مشتری بسته شد',
  'admin.cust.subtitle': 'همه حساب‌های مشتری با سطح احراز، موجودی و وضعیت. ورود به پروفایل برای جزئیات، محدودیت‌ها و اقدام‌ها.',
  'admin.cust.exported': 'فهرست مشتریان فیلترشده ساخته شد',
  'admin.cust.kpi.all': 'همه مشتریان',
  'admin.cust.kpi.allHint': '{n} با احراز کامل',
  'admin.cust.kpi.active': 'فعال این ماه',
  'admin.cust.kpi.activeHint': 'حداقل یک معامله',
  'admin.cust.kpi.signups': 'ثبت‌نام امروز',
  'admin.cust.kpi.signupsHint': '{n} نفر احراز سطح ۱ را تمام کردند',
  'admin.cust.kpi.blocked': 'مسدود یا زیر نظر',
  'admin.cust.kpi.blockedHint': 'قواعد ضدپول‌شویی',
  'admin.cust.filter': 'فیلتر',
  'admin.cust.tab.all': 'همه',
  'admin.cust.tab.verified': 'احراز کامل',
  'admin.cust.tab.pending': 'در انتظار احراز',
  'admin.cust.tab.blocked': 'مسدود',
  'admin.cust.search': 'نام، موبایل یا کد ملی',
  'admin.cust.allLevels': 'همه سطح‌ها',
  'admin.cust.sort': 'مرتب‌سازی',
  'admin.cust.sort.activity': 'آخرین فعالیت',
  'admin.cust.sort.gold': 'بیشترین موجودی طلا',
  'admin.cust.sort.toman': 'بیشترین موجودی تومانی',
  'admin.cust.sort.newest': 'جدیدترین',
  'admin.cust.list': 'فهرست مشتریان',
  'admin.cust.col.wallet': 'کیف پول (تومان)',
  'admin.cust.col.gold': 'طلا (گرم)',
  'admin.cust.col.coins': 'سکه',
  'admin.cust.col.last': 'آخرین فعالیت',
  'admin.cust.st.active': 'فعال',
  'admin.cust.st.watched': 'فعال · زیر نظر',
  'admin.cust.st.pending': 'در انتظار احراز',
  'admin.cust.st.restricted': 'محدود',
  'admin.cust.st.blocked': 'مسدود',
  'admin.cust.showing': '{n} از {total} مشتری',
  // AdminWithdrawals (admin slice C)
  'admin.wd.subtitle': 'پرداخت فقط به حساب تأییدشده به نام خود مشتری. هر پرداخت با کد پیگیری بانک بسته می‌شود.',

  // ---- Phase 6 slice b — AdminDelivery
  'admin.dlv.subtitle': 'تحویل فقط در اندازه‌های کامل شمش و سکه، حضوری در گالری. طلای درخواست‌شده تا تحویل رزرو می‌ماند.',
  'admin.dlv.kpi.requested': 'درخواست جدید',
  'admin.dlv.kpi.requestedShort': '{n} مورد منتظر شمش یا سکه در گاوصندوق',
  'admin.dlv.kpi.requestedOk': 'همه قابل آماده‌سازی',
  'admin.dlv.kpi.ready': 'آماده تحویل',
  'admin.dlv.kpi.nextSlot': 'نوبت {when}',
  'admin.dlv.kpi.noSlot': 'نوبتی در پیش نیست',
  'admin.dlv.kpi.month': 'تحویل این ماه',
  'admin.dlv.kpi.monthUnit': 'درخواست',
  'admin.dlv.kpi.monthHint': '{grams} گرم و {coins} سکه',
  'admin.dlv.filter': 'فیلتر',
  'admin.dlv.tab.ALL': 'همه',
  'admin.dlv.tab.REQUESTED': 'جدید',
  'admin.dlv.tab.READY': 'آماده تحویل',
  'admin.dlv.tab.DELIVERED': 'تحویل‌شده',
  'admin.dlv.tab.CANCELLED': 'لغوشده',
  'admin.dlv.search': 'شماره درخواست یا مشتری',
  'admin.dlv.list': 'درخواست‌های تحویل',
  'admin.dlv.col.number': 'شماره',
  'admin.dlv.col.items': 'اقلام',
  'admin.dlv.col.total': 'وزن کل',
  'admin.dlv.col.slot': 'نوبت در گالری',
  'admin.dlv.empty': 'درخواستی در این فهرست نیست.',
  'admin.dlv.st.REQUESTED': 'جدید',
  'admin.dlv.st.short': 'جدید · شمش ناموجود',
  'admin.dlv.st.READY': 'آماده تحویل',
  'admin.dlv.st.DELIVERED': 'تحویل شد',
  'admin.dlv.st.CANCELLED': 'لغو شد',
  'admin.dlv.bars': '{n} شمش {size} گرم',
  'admin.dlv.coins': '{n} سکه امامی',
  'admin.dlv.grams': '{g} گرم',
  'admin.dlv.pieces': '{n} عدد',
  'admin.dlv.pick': 'درخواستی را از فهرست انتخاب کنید.',
  'admin.dlv.detail': 'درخواست {n} · {name}',
  'admin.dlv.d.items': 'اقلام',
  'admin.dlv.d.reserved': 'از موجودی مشتری کسر می‌شود',
  'admin.dlv.d.reservedValue': '{amount} · رزرو شد',
  'admin.dlv.d.left': 'مانده در حساب مشتری',
  'admin.dlv.d.pieces': 'شمش‌های اختصاص‌یافته',
  'admin.dlv.d.piecesCoin': 'سکه‌های اختصاص‌یافته',
  'admin.dlv.d.slot': 'نوبت',
  'admin.dlv.d.place': 'محل',
  'admin.dlv.d.fee': 'کارمزد تحویل',
  'admin.dlv.d.code': 'کد پیگیری',
  'admin.dlv.d.preparedBy': 'آماده‌سازی',
  'admin.dlv.d.deliveredBy': 'تحویل‌دهنده',
  'admin.dlv.d.cancelled': 'لغو',
  'admin.dlv.d.cancelledByCustomer': 'توسط مشتری',
  'admin.dlv.d.codeSent': 'کد تحویل',
  'admin.dlv.d.codeSentValue': 'پیامک شد {when} · {n} از {max} تلاش',
  'admin.dlv.d.none': '—',
  'admin.dlv.setAside': 'آماده‌سازی از گاوصندوق',
  'admin.dlv.setAsideHint': 'دقیقاً {n} مورد را انتخاب کنید؛ تا تحویل از فروش خارج می‌شوند و کد تحویل برای مشتری پیامک می‌شود.',
  'admin.dlv.setAsideCoinHint': 'بسته‌های پلمب را برای {n} سکه انتخاب کنید. اگر بسته‌ای بزرگ‌تر از نیاز باشد، در جلسه خروج گاوصندوق باز و باقی‌مانده با پلمب تازه برمی‌گردد.',
  'admin.dlv.noCandidates': 'فعلاً شمش یا بسته سکه آزاد مناسبی در گاوصندوق نیست.',
  'admin.dlv.piece.bar': '{code} · {g} گرم · {loc}',
  'admin.dlv.piece.coin': '{code} · {n} سکه · پلمب {seal} · {loc}',
  'admin.dlv.splitNeeded': 'یک بسته باز می‌شود: {take} سکه با پلمب فعلی تحویل می‌شود و {rest} سکه با پلمب تازه به گاوصندوق برمی‌گردد.',
  'admin.dlv.remainderSeal': 'شماره پلمب تازه برای باقی‌مانده',
  'admin.dlv.session': 'جلسه خروج گاوصندوق',
  'admin.dlv.pickSession': 'یک جلسه باز را انتخاب کنید',
  'admin.dlv.noSession': 'جلسه خروج باز نیست؛ از صفحه خزانه یک جلسه خروج دونفره باز کنید.',
  'admin.dlv.prepare': 'آماده‌سازی و ارسال کد',
  'admin.dlv.prepared': 'آماده شد؛ کد تحویل برای مشتری پیامک شد',
  'admin.dlv.atHandOver': 'هنگام تحویل',
  'admin.dlv.check.id': 'کارت ملی اصل با تصویر احراز هویت مطابقت دارد',
  'admin.dlv.check.code': 'کد تحویل ۶ رقمی پیامک‌شده را مشتری اعلام کرد',
  'admin.dlv.check.receipt': 'رسید تحویل امضا و اسکن شد',
  'admin.dlv.code': 'کد ۶ رقمی اعلام‌شده',
  'admin.dlv.receiptFile': 'تصویر رسید امضاشده (JPEG یا PNG)',
  'admin.dlv.receiptTooBig': 'تصویر بزرگ‌تر از ۷۰۰ کیلوبایت است.',
  'admin.dlv.handOver': 'ثبت تحویل',
  'admin.dlv.handedOver': 'تحویل ثبت شد؛ {amount} از موجودی مشتری و گاوصندوق کسر شد',
  'admin.dlv.resend': 'ارسال دوباره کد',
  'admin.dlv.resent': 'کد تازه برای مشتری پیامک شد',
  'admin.dlv.reschedule': 'تغییر نوبت',
  'admin.dlv.rescheduleTitle': 'تغییر نوبت درخواست {n}',
  'admin.dlv.newSlot': 'نوبت تازه',
  'admin.dlv.pickSlot': 'یک بازه را انتخاب کنید',
  'admin.dlv.full': 'پر',
  'admin.dlv.rescheduled': 'نوبت تازه برای مشتری اعلام می‌شود',
  'admin.dlv.cancel': 'لغو درخواست',
  'admin.dlv.cancelTitle': 'لغو درخواست {n}',
  'admin.dlv.cancelHint': 'مقدار رزروشده و کارمزد تحویل به حساب مشتری برمی‌گردد و شمش‌های کنارگذاشته به گاوصندوق برمی‌گردند.',
  'admin.dlv.cancelReason': 'دلیل لغو (به مشتری نشان داده نمی‌شود)',
  'admin.dlv.cancelled': 'درخواست لغو شد',
  'admin.dlv.receipt': 'رسید تحویل',
  'admin.dlv.viewReceipt': 'دیدن رسید',
  'admin.wd.kpi.pending': 'در انتظار پرداخت',
  'admin.wd.kpi.unit': 'درخواست',
  'admin.wd.kpi.onHold': 'در نگهداشت',
  'admin.wd.kpi.onHoldHint': 'تا تصمیم مدیر یا پایان مهلت',
  'admin.wd.kpi.reserved': 'رزرو برای برداشت',
  'admin.wd.kpi.reservedHint': 'از موجودی قابل استفاده مشتریان کم شده',
  'admin.wd.tab.pending': 'در انتظار',
  'admin.wd.tab.paid': 'پرداخت‌شده',
  'admin.wd.tab.returned': 'برگشتی',
  'admin.wd.search': 'شماره، مشتری یا شبا',
  'admin.wd.list': 'درخواست‌های برداشت',
  'admin.wd.col.number': 'شماره',
  'admin.wd.col.amount': 'مبلغ (تومان)',
  'admin.wd.col.due': 'موعد پرداخت',
  'admin.wd.select': 'انتخاب {ref}',
  'admin.wd.ownIban': 'شبا به نام خود مشتری',
  'admin.wd.holdManual': 'واریز هنوز معامله نشده',
  'admin.wd.st.requested': 'در حال بررسی',
  'admin.wd.st.ready': 'آماده پرداخت',
  'admin.wd.st.second': 'تأیید دوم',
  'admin.wd.st.hold': 'نگهداشت',
  'admin.wd.st.paid': 'پرداخت‌شده',
  'admin.wd.st.returned': 'برگشتی',
  'admin.wd.st.cancelled': 'لغو مشتری',
  'admin.wd.selected': '{n} مورد انتخاب‌شده · {amount} تومان',
  'admin.wd.noneSelected': 'هیچ ردیفی انتخاب نشده',
  'admin.wd.batch': 'ساخت فایل پرداخت گروهی',
  'admin.wd.batchDone': 'فایل پرداخت گروهی برای بانک ساخته شد',
  'admin.wd.pay': 'ثبت پرداخت با کد پیگیری',
  'admin.wd.payTitle': 'ثبت پرداخت',
  'admin.wd.payHint': 'کد پیگیری بانک را برای هر پرداخت وارد کنید؛ مشتری پیامک می‌گیرد.',
  'admin.wd.tracking': 'کد پیگیری بانک',
  'admin.wd.paidFlash': 'پرداخت ثبت شد',
  'admin.wd.account': 'حساب پرداخت',
  'admin.wd.account.source': 'حساب مبدأ',
  'admin.wd.account.companyIban': 'شبای شرکت',
  'admin.wd.account.balance': 'موجودی',
  'admin.wd.account.paidToday': 'پرداخت‌شده امروز',
  'admin.wd.account.paidTodayValue': '{n} مورد · {amount} تومان',
  'admin.wd.account.none': 'حساب دریافت فعالی ثبت نشده',
  'admin.wd.rules': 'قواعد برداشت',
  'admin.wd.edit': 'ویرایش',
  'admin.wd.rule.ownIban': 'فقط به شبای تأییدشده به نام خود مشتری',
  'admin.wd.rule.second': 'بیشتر از {cap} تومان: تأیید نفر دوم',
  'admin.wd.rule.manual': 'وجه واریزی که هنوز معامله نشده: نگهداشت تا تصمیم مدیر',
  'admin.wd.rule.timed': 'وجه واریزی که هنوز معامله نشده: نگهداشت {h} ساعته',
  'admin.wd.detail': 'برداشت {ref}',
  'admin.wd.detail.customer': 'مشتری',
  'admin.wd.detail.iban': 'شبای مقصد',
  'admin.wd.detail.holder': 'صاحب حساب',
  'admin.wd.detail.amount': 'مبلغ',
  'admin.wd.detail.created': 'ثبت',
  'admin.wd.detail.status': 'وضعیت',
  'admin.wd.detail.firstBy': 'تأیید اول',
  'admin.wd.detail.paidBy': 'پرداخت',
  'admin.wd.detail.reason': 'دلیل',
  'admin.wd.detail.holdUntil': 'پایان نگهداشت',
  'admin.wd.release': 'آزادسازی برای پرداخت',
  'admin.wd.released': 'برای پرداخت آزاد شد',
  'admin.wd.approve': 'تأیید اول',
  'admin.wd.approved': 'تأیید اول ثبت شد؛ پرداخت با نفر دوم',
  'admin.wd.return': 'برگشت وجه به کیف پول',
  'admin.wd.returnReason': 'دلیل برگشت',
  'admin.wd.returned': 'وجه به کیف پول مشتری برگشت',
  'admin.wd.empty': 'درخواستی در این فهرست نیست',
  // AdminDeposits (admin slice C)
  'admin.dep.subtitle': 'واریز با رسید و تأیید دستی. وجه فقط وقتی به کیف پول می‌نشیند که در صورت‌حساب بانک دیده شود و صاحب کارت خود مشتری باشد.',
  'admin.dep.filter': 'فیلتر',
  'admin.dep.tab.pending': 'در انتظار',
  'admin.dep.tab.approved': 'تأییدشده',
  'admin.dep.tab.rejected': 'ردشده',
  'admin.dep.accounts': 'حساب‌های دریافت',
  'admin.dep.kpi.pending': 'در انتظار بررسی',
  'admin.dep.kpi.unit': 'رسید',
  'admin.dep.kpi.approvedToday': 'تأییدشده امروز',
  'admin.dep.kpi.avgReview': 'میانگین زمان بررسی',
  'admin.dep.kpi.minutes': 'دقیقه',
  'admin.dep.kpi.avgHint': 'از ثبت رسید تا تأیید، امروز',
  'admin.dep.kpi.rejectedToday': 'ردشده امروز',
  'admin.dep.kpi.topReason': 'بیشتر: {reason}',
  'admin.dep.kpi.noReject': 'امروز رسیدی رد نشده',
  'admin.dep.amountLine': '{amount} تومان',
  'admin.dep.queue.pending': 'رسیدهای در انتظار',
  'admin.dep.queue.approved': 'رسیدهای تأییدشده',
  'admin.dep.queue.rejected': 'رسیدهای ردشده',
  'admin.dep.queueCount': '{n} مورد · {amount} تومان',
  'admin.dep.word': 'واریز',
  'admin.dep.cardWord': 'کارت',
  'admin.dep.queueCountOnly': '{n} مورد',
  'admin.dep.flag.awaitingStatement': 'منتظر صورت‌حساب',
  'admin.dep.flag.amountMismatch': 'مبلغ با صورت‌حساب نمی‌خواند',
  'admin.dep.flag.cardUnknown': 'استعلام کارت بی‌پاسخ',
  'admin.dep.flag.cardPending': 'در انتظار استعلام',
  'admin.dep.flag.second': 'تأیید دوم',
  'admin.dep.review': 'بررسی رسید',
  'admin.dep.verified': 'حساب تأییدشده',
  'admin.dep.receipt.title': 'رسید انتقال وجه',
  'admin.dep.receipt.amount': 'مبلغ',
  'admin.dep.receipt.fromCard': 'از کارت',
  'admin.dep.receipt.toAccount': 'به حساب',
  'admin.dep.receipt.companyIban': 'شبای شرکت',
  'admin.dep.receipt.tracking': 'شماره پیگیری',
  'admin.dep.receipt.time': 'زمان',
  'admin.dep.receipt.caption': 'تصویر بارگذاری‌شده توسط مشتری',
  'admin.dep.receipt.noImage': 'مشتری تصویر رسید بارگذاری نکرده',
  'admin.dep.receipt.zoom': 'بزرگ‌نمایی رسید',
  'admin.dep.receipt.rotate': 'چرخش تصویر',
  'admin.dep.receipt.download': 'دانلود رسید',
  'admin.dep.receipt.opened': 'رسید در اندازه کامل باز شد',
  'admin.dep.receipt.rotated': 'تصویر چرخانده شد',
  'admin.dep.receipt.downloaded': 'رسید دانلود شد',
  'admin.dep.receipt.image': 'تصویر رسید {ref}',
  'admin.dep.checks': 'بررسی‌ها',
  'admin.dep.check.cardPass': 'نام صاحب کارت با مشتری یکی است',
  'admin.dep.check.cardSub': 'استعلام بانکی کارت مبدأ',
  'admin.dep.check.cardUnknown': 'استعلام کارت پاسخی نداد',
  'admin.dep.check.cardPending': 'استعلام کارت هنوز انجام نشده',
  'admin.dep.check.cardFail': 'صاحب کارت خود مشتری نیست',
  'admin.dep.check.statementFound': 'در صورت‌حساب بانک پیدا شد',
  'admin.dep.check.statementPending': 'هنوز در صورت‌حساب بانک دیده نشده',
  'admin.dep.check.statementPendingSub': 'واریز را در موبایل‌بانک پیدا و ثبت کنید',
  'admin.dep.check.statementMismatch': 'مبلغ با صورت‌حساب بانک یکی نیست',
  'admin.dep.check.tracking': 'کد پیگیری تکراری نیست',
  'admin.dep.check.auto': 'بررسی خودکار',
  'admin.dep.check.single': 'تا {cap}؛ یک تأیید کافی است',
  'admin.dep.check.double': 'بیشتر از {cap}؛ تأیید نفر دوم لازم است',
  'admin.dep.check.twoSig': 'قاعده دو امضایی',
  'admin.dep.check.firstBy': 'تأیید اول: {name}',
  'admin.dep.capMillions': '{n} میلیون',
  'admin.dep.reject': 'رد رسید',
  'admin.dep.approve': 'تأیید و افزودن به کیف پول',
  'admin.dep.approveFirst': 'تأیید اول',
  'admin.dep.approveSecond': 'تأیید دوم و افزودن به کیف پول',
  'admin.dep.recheck': 'استعلام دوباره',
  'admin.dep.rechecked': 'بررسی‌ها دوباره انجام شد',
  'admin.dep.confirmTitle': 'افزودن به کیف پول',
  'admin.dep.confirmFirstTitle': 'ثبت تأیید اول',
  'admin.dep.confirmText': '{amount} تومان به کیف پول {name} اضافه می‌شود. این کار برگشت‌پذیر نیست.',
  'admin.dep.confirmFirstText': 'مبلغ {amount} تومان بیشتر از سقف تأیید یک‌نفره است؛ پس از تأیید شما، نفر دوم باید تأیید کند.',
  'admin.dep.approvedFlash': 'به کیف پول اضافه شد',
  'admin.dep.firstFlash': 'تأیید اول ثبت شد؛ منتظر نفر دوم',
  'admin.dep.rejectTitle': 'رد رسید {ref}',
  'admin.dep.rejectHint': 'دلیل برای مشتری فرستاده می‌شود؛ یادداشت داخلی را فقط کارکنان می‌بینند.',
  'admin.dep.rejectedFlash': 'رسید رد شد',
  'admin.dep.reason': 'دلیل رد',
  'admin.dep.reason.CARD_OWNER_MISMATCH': 'صاحب کارت خود مشتری نیست',
  'admin.dep.reason.NOT_IN_STATEMENT': 'در صورت‌حساب بانک پیدا نشد',
  'admin.dep.reason.DUPLICATE_TRACKING': 'کد پیگیری تکراری است',
  'admin.dep.reason.AMOUNT_MISMATCH': 'مبلغ با صورت‌حساب یکی نیست',
  'admin.dep.reason.UNREADABLE_IMAGE': 'تصویر رسید خوانا نیست',
  'admin.dep.decidedApproved': 'تأیید شد · {name} · {time}',
  'admin.dep.decidedRejected': 'رد شد · {reason}',
  'admin.dep.empty': 'رسیدی در این فهرست نیست',
  'admin.dep.pick': 'یک رسید را از فهرست انتخاب کنید',
  'admin.dep.system': 'سامانه',
  // PROVISIONAL (P6-53 to P6-61): confirming receipts from the bank's file or by hand; no board covers it
  'admin.bank.upload': 'ورود صورت‌حساب بانک',
  'admin.bank.uploadText': 'فایلی را که از سایت یا برنامه بانک گرفته‌اید انتخاب کنید (اکسل یا CSV). رسیدها با شماره پیگیری و مبلغ، خودکار تطبیق داده می‌شوند.',
  'admin.bank.account': 'حساب دریافت',
  'admin.bank.file': 'فایل صورت‌حساب',
  'admin.bank.file.EMPTY': 'این فایل خالی است.',
  'admin.bank.file.BINARY_XLS': 'این فایل اکسل قدیمی است. آن را در اکسل باز کنید، با قالب xlsx ذخیره کنید و دوباره بفرستید.',
  'admin.bank.file.UNSUPPORTED': 'این فایل خوانده نشد. خروجی اکسل یا CSV بانک را بفرستید، نه PDF یا عکس.',
  'admin.bank.file.TOO_MANY_ROWS': 'تعداد ردیف‌های فایل زیاد است. بازه کوتاه‌تری از بانک بگیرید.',
  'admin.bank.file.TOO_LARGE': 'حجم فایل بیشتر از ۴ مگابایت است. بازه کوتاه‌تری از بانک بگیرید.',
  'admin.bank.source.SAVED': 'ستون‌ها مانند دفعه قبل برای این حساب انتخاب شدند. نمونه پایین را نگاه کنید.',
  'admin.bank.source.SUGGESTED': 'ستون‌ها از روی عنوان‌ها حدس زده شدند. پیش از ثبت، درستی آن‌ها را بررسی کنید.',
  'admin.bank.source.GIVEN': 'ستون‌ها را شما انتخاب کردید؛ پس از ثبت، برای دفعه بعد به خاطر سپرده می‌شوند.',
  'admin.bank.source.NONE': 'ستون‌های این فایل شناخته نشد. مشخص کنید هر ستون چیست.',
  'admin.bank.rows': 'ردیف‌های اول فایل',
  'admin.bank.col': 'ستون {n}',
  'admin.bank.row': 'ردیف {n}',
  'admin.bank.choose': 'انتخاب کنید',
  'admin.bank.none': 'ندارد',
  'admin.bank.firstRow': 'اولین ردیف اطلاعات',
  'admin.bank.dateColumn': 'تاریخ',
  'admin.bank.timeColumn': 'ساعت (اگر جداست)',
  'admin.bank.trackingColumn': 'شماره پیگیری',
  'admin.bank.amountColumn': 'مبلغ واریز (بستانکار)',
  'admin.bank.directionColumn': 'نوع: واریز یا برداشت',
  'admin.bank.payerColumn': 'کارت یا شبای واریزکننده',
  'admin.bank.currency': 'واحد مبلغ در فایل',
  'admin.bank.currency.IRR': 'ریال',
  'admin.bank.currency.TOMAN': 'تومان',
  'admin.bank.willRead': '{n} واریز خوانده می‌شود · جمع {amount} تومان',
  'admin.bank.skipped': 'کنار گذاشته می‌شود: {debits} برداشت، {noTracking} واریز بدون شماره پیگیری، {other} ردیف دیگر (عنوان، جمع یا خالی)',
  'admin.bank.sample': 'نمونه واریزهای خوانده‌شده',
  'admin.bank.amountToman': 'مبلغ (تومان)',
  'admin.bank.payer': 'واریزکننده',
  'admin.bank.problem.at': 'ردیف {row}: {problem} («{text}»)',
  'admin.bank.problem.DATE': 'تاریخ خوانده نشد',
  'admin.bank.problem.TIME': 'ساعت خوانده نشد',
  'admin.bank.problem.DATE_FUTURE': 'تاریخ در آینده است',
  'admin.bank.problem.AMOUNT': 'مبلغ خوانده نشد',
  'admin.bank.problem.DIRECTION': 'نوع واریز یا برداشت شناخته نشد',
  'admin.bank.problem.NO_CREDITS': 'با این ستون‌ها هیچ واریزی پیدا نشد. ستون‌ها را بررسی کنید.',
  'admin.bank.import': 'ثبت و تطبیق رسیدها',
  'admin.bank.importing': 'در حال ثبت…',
  'admin.bank.done': '{n} رسید منتظر، در این صورت‌حساب پیدا شد',
  'admin.bank.doneLines': '{inserted} واریز تازه، {known} واریز که از قبل بود، {confirmed} ثبت دستی که بانک آن را تأیید کرد.',
  'admin.bank.conflicts': '{n} شماره پیگیری با مبلغ ثبت‌شده نمی‌خواند',
  'admin.bank.conflictsText': 'چیزی تغییر نکرد. این موارد را با بانک بررسی کنید؛ اگر ثبت دستی است، ممکن است اشتباه یا نادرست ثبت شده باشد.',
  'admin.bank.conflictsTable': 'موارد ناهمخوان',
  'admin.bank.inFile': 'در فایل بانک (تومان)',
  'admin.bank.recorded': 'ثبت‌شده (تومان)',
  'admin.bank.byHand': 'ثبت دستی',
  'admin.bank.hand': 'بررسی در موبایل‌بانک',
  'admin.bank.handText': 'در موبایل‌بانک یا سایت بانک، واریز {amount} تومان در {time} را پیدا کنید. شماره پیگیری رسید:',
  'admin.bank.handConfirm': 'ثبت ردیف بانک',
  'admin.bank.handFlash': 'بررسی بانک ثبت شد',
  'admin.bank.lines': 'ردیف بانک',
  'admin.bank.otherAmount': 'مبلغ با رسید یکی نیست',
  'admin.bank.type': 'ردیف را خودم از بانک وارد می‌کنم',
  'admin.bank.typeSub': 'دقیقاً همان که در بانک می‌بینید، نه آنچه در رسید نوشته شده',
  'admin.bank.amountRial': 'مبلغ در بانک (ریال)',
  'admin.bank.amountHint': 'به ریال، همان‌طور که بانک نشان می‌دهد',
  'admin.bank.equals': 'برابر {amount} تومان',
  'admin.bank.time': 'زمان در بانک',
  'admin.bank.timeHint': 'سال/ماه/روز ساعت:دقیقه، مانند \u2066۱۴۰۵/۰۹/۲۸ ۱۴:۳۰\u2069',
  'admin.bank.payerOptional': 'کارت یا شبای واریزکننده (اختیاری)',
  'admin.bank.payerHint': 'اگر بانک کامل نشان می‌دهد؛ با نام مشتری مقایسه می‌شود',
  'admin.bank.payerBad': 'شماره کارت ۱۶ رقم است و شبا با IR و ۲۴ رقم',
  'admin.bank.afterOne': 'پس از ثبت، می‌توانید همین رسید را تأیید کنید. نام شما کنار این بررسی می‌ماند.',
  /** PROVISIONAL */
  'admin.bank.afterTwo': 'این مبلغ بیشتر از {cap} است؛ جز شما، همکار دیگری هم باید آن را تأیید کند.',
  /** PROVISIONAL */
  'admin.bank.tomanSlip': 'این عدد به تومان است. مبلغ را به ریال بنویسید؛ یک صفر بیشتر.',
  /** PROVISIONAL */
  'admin.bank.differs': 'برابر {amount} تومان؛ با مبلغ رسید ({receipt} تومان) یکی نیست',
  'admin.bank.checkHand': 'در موبایل‌بانک دیده و ثبت شد',
  'admin.bank.checkHandSub': 'ثبت: {name} · {time}',
  'admin.bank.checkLinkedSub': 'پیوند دستی: {name} · {time}',
  'admin.bank.duplicate': 'شاید این واریز قبلاً حساب شده باشد',
  'admin.bank.duplicateText': 'در زمانی نزدیک، واریز دیگری با همین مبلغ و شماره پیگیری دیگری دستی ثبت شده است. پیش از تأیید، هر دو را در بانک ببینید.',
  'admin.bank.otherNumber': 'شماره پیگیری بانک با رسید فرق دارد',
  'admin.bank.err.NETWORK': 'ارتباط برقرار نشد. دوباره بزنید؛ کار دوبار ثبت نمی‌شود.',
  'admin.bank.err.BANK_LINE_MISMATCH': 'مبلغ بانک با مبلغ رسید یکی نیست؛ چیزی ثبت نشد. واحد ریال را بررسی کنید؛ اگر مبلغ واقعاً فرق دارد، رسید را با همین دلیل رد کنید.',
  'admin.bank.err.BANK_DAY_RECORDED': 'مانده‌ی بانک آن روز ثبت شده و این ردیف در آن نیست. ردیف درست را از فهرست انتخاب کنید یا ساعت را اصلاح کنید.',
  'admin.bank.err.BANK_LINE_TAKEN': 'این ردیف بانک قبلاً برای واریز دیگری استفاده شده است.',
  'admin.bank.err.DUPLICATE_TRACKING_NUMBER': 'رسید دیگری با همین شماره پیگیری ثبت شده است. اول آن را بررسی کنید.',
  'admin.bank.err.ILLEGAL_STATE': 'وضعیت این رسید عوض شده است. صفحه را تازه کنید.',
  'admin.bank.err.STATEMENT_INVALID': 'فایل با این ستون‌ها خوانده نشد. ستون‌ها را بررسی کنید.',
  /** PROVISIONAL */
  'admin.save': 'ذخیره',
  /** PROVISIONAL */
  'admin.delete': 'حذف',
  'weekday.sat': 'شنبه',
  'weekday.sun': 'یکشنبه',
  'weekday.mon': 'دوشنبه',
  'weekday.tue': 'سه‌شنبه',
  'weekday.wed': 'چهارشنبه',
  'weekday.thu': 'پنجشنبه',
  'weekday.fri': 'جمعه',
  'admin.pricing.published': 'قیمت منتشرشده',
  'admin.pricing.hint': 'مشتری در هر صفحه فقط یک قیمت می‌بیند؛ در خرید قیمت خرید و در فروش قیمت فروش.',
  'admin.pricing.mid': 'قیمت مرجع (میانه)',
  'admin.pricing.buySpread': 'اسپرد خرید',
  'admin.pricing.sellSpread': 'اسپرد فروش',
  'admin.pricing.fee': 'کارمزد',
  'admin.pricing.feeHint': 'جدا نمایش داده می‌شود',
  'admin.pricing.publishedBuy': 'قیمت خرید منتشرشده',
  'admin.pricing.publishedSell': 'قیمت فروش منتشرشده',
  'admin.pricing.live': 'زنده',
  /** PROVISIONAL */
  'admin.pricing.stale': 'قیمت قدیمی است',
  'admin.pricing.submitSecond': 'ارسال برای تأیید دوم',
  'admin.pricing.submitted': 'تغییر ثبت شد و پس از تأیید نفر دوم منتشر می‌شود',
  'admin.pricing.manual': 'قیمت دستی',
  /** PROVISIONAL */
  'admin.pricing.publish': 'انتشار قیمت',
  /** PROVISIONAL */
  'admin.pricing.ingest': 'دریافت قیمت از منبع',
  /** PROVISIONAL */
  'admin.pricing.capacity': 'ظرفیت فروش (خزانه منهای دارایی مشتریان)',
  'admin.pricing.source': 'منبع',
  'admin.pricing.source.PRIMARY': 'منبع اصلی',
  'admin.pricing.source.BACKUP': 'منبع پشتیبان',
  'admin.pricing.source.MANUAL': 'قیمت دستی',
  /** PROVISIONAL */
  'admin.pricing.none': 'هنوز قیمتی منتشر نشده است.',
  /** PROVISIONAL — percent label for ppm inputs */
  'admin.pricing.ppmHint': 'به ppm (۵۰۰۰ = ۰٫۵٪)',
  // ---- Admin slice A — shell (all Admin* boards)
  'admin.brand.first': 'شرقی',
  'admin.brand.second': 'گلد',
  'admin.brand.tag': 'مدیریت',
  'admin.brand.aria': 'شرقی گلد — داشبورد',
  'admin.nav.aria': 'منوی پنل مدیریت',
  'admin.nav.group.trading': 'معاملات',
  'admin.nav.group.money': 'دارایی و پرداخت',
  'admin.nav.group.customers': 'مشتریان',
  'admin.nav.group.finance': 'مالی',
  'admin.nav.group.system': 'سیستم',
  'admin.nav.dashboard': 'داشبورد',
  'admin.nav.desk': 'میز معاملات',
  'admin.nav.orders': 'سفارش‌ها',
  'admin.nav.pricing': 'قیمت‌گذاری',
  'admin.nav.market': 'بازار و ساعات معامله',
  'admin.nav.hedge': 'پوشش ریسک',
  'admin.nav.counterparties': 'همکاران تجاری',
  'admin.nav.treasury': 'خزانه و موجودی',
  'admin.nav.deposits': 'واریزها',
  'admin.nav.withdrawals': 'برداشت‌ها',
  'admin.nav.delivery': 'تحویل فیزیکی',
  'admin.nav.reconcile': 'تطبیق روزانه',
  'admin.nav.customers': 'مشتریان',
  'admin.nav.kyc': 'احراز هویت',
  'admin.nav.support': 'پشتیبانی',
  'admin.nav.finance': 'مالی و حسابداری',
  'admin.nav.reports': 'گزارش‌ها',
  'admin.nav.approvals': 'تأیید دوم',
  'admin.nav.broadcast': 'اطلاع‌رسانی',
  'admin.nav.settings': 'تنظیمات معاملات',
  'admin.nav.staff': 'کارکنان و دسترسی‌ها',
  'admin.nav.audit': 'گزارش فعالیت',
  'admin.nav.logout': 'خروج',
  'admin.nav.logoutAria': 'خروج از پنل',
  'admin.top.search': 'جستجوی مشتری، شماره سفارش یا کد پیگیری',
  'admin.top.searchAria': 'جستجو در پنل',
  'admin.top.prices': 'قیمت‌های منتشرشده',
  'admin.top.gold': 'طلای ۱۸ · گرم',
  'admin.top.coin': 'سکه امامی',
  'admin.top.buy': 'خرید',
  'admin.top.sell': 'فروش',
  'admin.top.open': 'بازار باز',
  /** PROVISIONAL */
  'admin.top.closed': 'بازار بسته',
  'admin.top.until': 'تا {time}',
  /** PROVISIONAL */
  'admin.top.reopens': 'بازگشایی {time}',
  'admin.top.bellAria': 'اعلان‌ها و موارد منتظر تأیید ({n})',
  'admin.top.accountAria': 'حساب کاربری: {name}، {role}',
  /** PROVISIONAL — pages of later admin slices and Phase 6 */
  'admin.approvals.subtitle': 'کارهای حساس پولی و قیمتی با دو نفر انجام می‌شود: یکی ثبت می‌کند و دیگری تأیید.',
  'admin.approvals.waiting': '{n} در انتظار شما',
  /** PROVISIONAL */
  'admin.approvals.none': 'درخواستی در انتظار تأیید نیست.',
  'admin.approvals.reject': 'رد',
  'admin.approvals.approve': 'تأیید و اجرا',
  'admin.approvals.maker': 'ثبت‌کننده: {name}',
  /** PROVISIONAL */
  'admin.approvals.mid': 'قیمت مرجع: {amount} تومان',
  /** PROVISIONAL */
  'admin.approvals.settingKey': 'تنظیم: {key}',
  /** PROVISIONAL */
  'admin.approvals.own': 'درخواست خودتان است؛ نفر دیگری باید آن را تأیید کند.',
  'admin.approvals.recent': 'تصمیم‌های اخیر',
  'admin.approvals.recentAria': 'تصمیم‌های اخیر تأیید دوم',
  /** PROVISIONAL */
  'admin.approvals.recentEmpty': 'هنوز تصمیمی گرفته نشده است.',
  'admin.approvals.col.request': 'درخواست',
  'admin.approvals.col.maker': 'ثبت‌کننده',
  'admin.approvals.col.checker': 'تأییدکننده',
  'admin.approvals.col.result': 'نتیجه',
  'admin.approvals.col.time': 'زمان',
  'admin.approvals.result.APPROVED': 'تأیید',
  'admin.approvals.result.REJECTED': 'رد',
  'admin.approvals.rules': 'چه کارهایی تأیید دوم می‌خواهند',
  'admin.approvals.rule.price': 'تغییر اسپرد، کارمزد یا قیمت دستی',
  'admin.approvals.rule.payment': 'برداشت و واریز بیشتر از ۳۰۰ میلیون تومان',
  'admin.approvals.rule.journal': 'سند اصلاحی و برگشت سند',
  'admin.approvals.rule.customer': 'تغییر موجودی یا محدودیت مشتری',
  'admin.approvals.rule.kill': 'توقف کامل معاملات',
  'admin.approvals.rule.counterparty': 'تعلیق همکار و تغییر سقف اعتبار',
  'admin.approvals.rule.staff': 'افزودن کارمند یا تغییر نقش',
  'admin.approvals.rulesNote': 'ثبت‌کننده هیچ‌وقت نمی‌تواند درخواست خودش را تأیید کند.',
  /** PROVISIONAL */
  'admin.approvals.approveTitle': 'درخواست تأیید و اجرا شود؟',
  /** PROVISIONAL */
  'admin.approvals.approveText': 'با تأیید شما، تغییر همین حالا اجرا می‌شود.',
  /** PROVISIONAL */
  'admin.approvals.rejectTitle': 'درخواست رد شود؟',
  /** PROVISIONAL */
  'admin.approvals.rejectReason': 'دلیل رد',
  /** PROVISIONAL */
  'admin.approvals.approved': 'درخواست تأیید و اجرا شد',
  /** PROVISIONAL */
  'admin.approvals.rejected': 'درخواست رد شد',
  'admin.approvals.tag.price': 'تغییر قیمت',
  /** PROVISIONAL */
  'admin.approvals.tag.setting': 'تغییر تنظیمات',
  'admin.approvals.tag.journal': 'سند اصلاحی',
  'admin.approvals.tag.payment': 'پرداخت بزرگ',
  /** PROVISIONAL */
  'admin.approvals.tag.staff': 'کارکنان',
  /** PROVISIONAL */
  'admin.approvals.tag.counterparty': 'همکار تجاری',
  /** PROVISIONAL */
  'admin.approvals.tag.treasury': 'خزانه و مالی',
  /** PROVISIONAL */
  'admin.approvals.type.UPDATE_SPREAD_FEE': 'تغییر اسپرد و کارمزد',
  /** PROVISIONAL */
  'admin.approvals.type.SET_MANUAL_PRICE': 'قیمت دستی',
  /** PROVISIONAL */
  'admin.approvals.type.CREATE_STAFF': 'افزودن کارمند',
  /** PROVISIONAL */
  'admin.approvals.type.CHANGE_STAFF_ROLE': 'تغییر نقش کارمند',
  /** PROVISIONAL */
  'admin.approvals.type.UPDATE_SETTING_MONEY': 'تغییر تنظیمات پولی',
  /** PROVISIONAL */
  'admin.approvals.type.REVERSE_JOURNAL': 'برگشت سند',
  /** PROVISIONAL */
  'admin.approvals.type.DEPOSIT_SECOND_APPROVAL': 'تأیید دوم واریز',
  /** PROVISIONAL */
  'admin.approvals.type.WITHDRAWAL_SECOND_APPROVAL': 'تأیید دوم برداشت',
  /** PROVISIONAL */
  'admin.approvals.type.SUSPEND_COUNTERPARTY': 'تعلیق همکار تجاری',
  /** PROVISIONAL */
  'admin.approvals.type.UPDATE_COUNTERPARTY_CREDIT': 'تغییر سقف اعتبار همکار',
  /** PROVISIONAL */
  'admin.approvals.type.HEDGE_DISCREPANCY_SETTLE': 'تسویه اختلاف پوشش ریسک',
  /** PROVISIONAL */
  'admin.approvals.type.TREASURY_TRANSFER': 'انتقال خزانه',
  /** PROVISIONAL */
  'admin.approvals.type.RECORD_EXPENSE': 'ثبت هزینه',
  /** PROVISIONAL */
  'admin.approvals.type.CAPITAL_MOVEMENT': 'جابه‌جایی سرمایه',
  /** PROVISIONAL */
  'admin.approvals.type.CORRECTING_JOURNAL': 'سند اصلاحی',
  /** PROVISIONAL */
  'admin.approvals.type.CARRY_FORWARD_CASE': 'انتقال مورد تطبیق به روز بعد',
  /** PROVISIONAL */
  'admin.approvals.type.CLOSE_BUSINESS_DAY': 'بستن روز کاری',
  'admin.approvals.type.RESET_STAFF_2FA': 'بازنشانی تأیید دومرحله‌ای',
  'admin.approvals.staffNew': '{name} · {username} · {role}',
  'admin.approvals.newRole': 'نقش تازه: {role}',
  'admin.approvals.reset2fa': 'کلید تازه تأیید دومرحله‌ای',
  'admin.approvals.reset2faPw': 'کلید تازه تأیید دومرحله‌ای و رمز موقت',
  'admin.approvals.handoffReady': 'تأیید شد. جزئیات ورود را همین‌جا یک بار ببینید.',
  // AdminStaff (admin slice E2)
  'admin.staff.subtitle': 'هر کس فقط به بخشی دسترسی دارد که کارش لازم دارد. همه کارها با نام شخص در گزارش فعالیت ثبت می‌شود.',
  'admin.staff.members': 'کارکنان',
  'admin.staff.add': 'افزودن کارمند',
  'admin.staff.col.name': 'نام',
  'admin.staff.col.role': 'نقش',
  'admin.staff.col.twofa': 'تأیید دومرحله‌ای',
  'admin.staff.col.last': 'آخرین فعالیت',
  'admin.staff.col.status': 'وضعیت',
  'admin.staff.on': 'فعال',
  'admin.staff.off': 'خاموش',
  'admin.staff.now': 'اکنون',
  'admin.staff.status.active': 'فعال',
  'admin.staff.status.disabled': 'غیرفعال',
  'admin.staff.status.no2fa': 'بدون تأیید دومرحله‌ای',
  'admin.staff.status.locked': 'قفل',
  'admin.staff.status.mustChange': 'در انتظار تغییر رمز',
  'admin.staff.status.pending': 'در انتظار تأیید دوم',
  'admin.staff.pendingRole': 'تغییر نقش در انتظار تأیید',
  'admin.staff.pendingReset': 'بازنشانی در انتظار تأیید',
  'admin.staff.options': 'گزینه‌های {name}',
  'admin.staff.act.role': 'تغییر نقش',
  'admin.staff.act.disable': 'غیرفعال کردن',
  'admin.staff.act.enable': 'فعال کردن',
  'admin.staff.act.reset': 'بازنشانی تأیید دومرحله‌ای',
  'admin.staff.roles': 'نقش‌ها و دسترسی‌ها',
  'admin.staff.roles.caption': 'هر کارمند فقط یک نقش دارد. کارهای پولی همیشه دو نفر لازم دارند.',
  'admin.staff.perm': 'دسترسی',
  'admin.staff.has': 'دارد',
  'admin.staff.hasNot': 'ندارد',
  'admin.staff.perm.view_dashboard_reports': 'دیدن داشبورد و گزارش‌ها',
  'admin.staff.perm.decide_orders': 'تصمیم روی سفارش',
  'admin.staff.perm.approve_out_of_tolerance': 'تأیید خارج از محدوده قیمت',
  /** PROVISIONAL */
  'admin.staff.perm.approve_below_cash_floor': 'تأیید کمتر از کف نقدینگی',
  'admin.staff.perm.submit_price_fee_changes': 'تغییر قیمت و کارمزد (ثبت)',
  'admin.staff.perm.second_approval_money_price': 'تأیید دوم پول و قیمت',
  'admin.staff.perm.approve_deposits': 'تأیید واریز',
  'admin.staff.perm.pay_withdrawals': 'پرداخت برداشت',
  'admin.staff.perm.trade_counterparties': 'معامله با همکاران',
  'admin.staff.perm.open_safe': 'باز کردن گاوصندوق',
  'admin.staff.perm.manage_block_customers': 'مدیریت مشتری و مسدودسازی',
  'admin.staff.perm.kyc_review': 'احراز هویت',
  'admin.staff.perm.answer_tickets': 'پاسخ به تیکت',
  'admin.staff.perm.send_broadcasts': 'ارسال پیام به مشتریان',
  'admin.staff.perm.settings_staff': 'تنظیمات و کارکنان',
  'admin.staff.role.GENERAL_MANAGER': 'مدیر کل',
  'admin.staff.role.DESK': 'مدیر میز معاملات',
  'admin.staff.role.FINANCE': 'مالی',
  'admin.staff.role.TREASURY': 'خزانه‌دار',
  'admin.staff.role.SUPPORT': 'پشتیبانی',
  'admin.staff.role.COMPLIANCE': 'انطباق و احراز هویت',
  'admin.staff.roleShort.GENERAL_MANAGER': 'مدیر کل',
  'admin.staff.roleShort.DESK': 'میز',
  'admin.staff.roleShort.FINANCE': 'مالی',
  'admin.staff.roleShort.TREASURY': 'خزانه',
  'admin.staff.roleShort.SUPPORT': 'پشتیبانی',
  'admin.staff.roleShort.COMPLIANCE': 'انطباق',
  'admin.staff.sec': 'امنیت ورود',
  'admin.staff.sec.2fa': 'تأیید دومرحله‌ای برای همه',
  'admin.staff.sec.2fa.hint': 'بدون آن ورود ممکن نیست',
  'admin.staff.sec.2fa.aria': 'الزام تأیید دومرحله‌ای',
  'admin.staff.sec.ip': 'ورود فقط از IP مجاز',
  'admin.staff.sec.ip.hint': 'شبکه دفتر و VPN شرکت',
  'admin.staff.sec.ip.aria': 'محدودیت IP',
  'admin.staff.sec.idle': 'خروج خودکار پس از',
  'admin.staff.sec.lock': 'قفل پس از تلاش ناموفق',
  'admin.staff.sec.minutes': 'دقیقه',
  'admin.staff.sec.times': 'بار',
  'admin.staff.sec.save': 'ذخیره',
  'admin.staff.sec.saved': 'تنظیمات ورود ذخیره شد',
  'admin.staff.sec.invalid': 'خروج خودکار ۵ تا ۱۴۴۰ دقیقه و قفل ۳ تا ۲۰ بار.',
  'admin.staff.add.text': 'پس از تأیید نفر دوم، رمز موقت و کلید تأیید دومرحله‌ای ساخته می‌شود و فقط یک بار به تأییدکننده نشان داده می‌شود.',
  'admin.staff.add.name': 'نام و نام خانوادگی',
  'admin.staff.add.username': 'نام کاربری',
  'admin.staff.add.username.hint': 'حروف انگلیسی کوچک، عدد، نقطه، خط تیره یا زیرخط؛ ۳ تا ۶۴ نویسه',
  'admin.staff.add.role': 'نقش',
  'admin.staff.submit': 'ارسال برای تأیید دوم',
  'admin.staff.sent': 'درخواست برای تأیید دوم فرستاده شد',
  'admin.staff.role.title': 'تغییر نقش {name}',
  'admin.staff.role.text': 'نقش تازه پس از تأیید نفر دوم اعمال می‌شود.',
  'admin.staff.disable.title': 'غیرفعال کردن {name}',
  'admin.staff.disable.text': 'ورود او همین حالا بسته می‌شود و نشست‌های بازش پایان می‌یابد.',
  'admin.staff.disabled': 'حساب غیرفعال شد',
  'admin.staff.enable.title': 'فعال کردن {name}',
  'admin.staff.enable.text': 'می‌تواند دوباره با همان رمز و همان تأیید دومرحله‌ای وارد شود.',
  'admin.staff.enabled': 'حساب فعال شد',
  'admin.staff.reset.title': 'بازنشانی تأیید دومرحله‌ای {name}',
  'admin.staff.reset.text': 'پس از تأیید نفر دوم، کلید تازه ساخته می‌شود و همه نشست‌های او پایان می‌یابد.',
  'admin.staff.reset.password': 'رمز موقت تازه هم ساخته شود',
  'admin.staff.err.LAST_GENERAL_MANAGER': 'دست‌کم یک مدیر کل فعال باید بماند.',
  'admin.staff.err.CONFLICT': 'برای این کار یک درخواست در انتظار تأیید هست یا نام کاربری تکراری است.',
  'admin.staff.err.FORBIDDEN': 'حساب خودتان را از اینجا نمی‌توانید تغییر دهید.',
  'admin.staff.err.IP_NOT_ALLOWED': 'نشانی خودتان در فهرست IP مجاز نیست؛ با روشن کردن این گزینه بیرون می‌مانید.',
  'admin.staff.err.VALIDATION': 'چیزی تغییر نکرده یا مقدار درست نیست.',
  'admin.staff.err.other': 'انجام نشد. دوباره تلاش کنید.',
  'admin.staff.handoff.title': 'جزئیات ورود آماده است',
  'admin.staff.handoff.caption': 'فقط شما که تأیید کردید می‌توانید آن را ببینید، و فقط یک بار.',
  'admin.staff.handoff.NEW_STAFF': 'کارمند تازه: {name}',
  'admin.staff.handoff.RESET_2FA': 'بازنشانی: {name}',
  'admin.staff.handoff.until': 'تا {time}',
  'admin.staff.handoff.show': 'نمایش یک‌باره',
  'admin.staff.handoff.dialog': 'جزئیات ورود {name}',
  'admin.staff.handoff.warn': 'این جزئیات فقط همین یک بار نشان داده می‌شود. حضوری یا از راه امن به خود شخص بدهید و جایی ذخیره نکنید.',
  'admin.staff.handoff.username': 'نام کاربری',
  'admin.staff.handoff.password': 'رمز موقت',
  'admin.staff.handoff.secret': 'کلید برنامه تأیید دومرحله‌ای',
  'admin.staff.handoff.secretHint': 'در برنامه احراز هویت «افزودن با کلید» را بزنید و این کلید را وارد کنید.',
  'admin.staff.handoff.mustChange': 'در نخستین ورود باید رمز را عوض کند.',
  'admin.staff.handoff.gone': 'این جزئیات پیش‌تر نشان داده شده یا زمانش گذشته است.',
  'admin.staff.handoff.close': 'بستم',
  // first sign-in with a temporary password
  'admin.pw.title': 'تغییر رمز عبور',
  'admin.pw.text': 'با رمز موقت وارد شده‌اید. پیش از ادامه، رمز تازه‌ای بگذارید.',
  'admin.pw.current': 'رمز فعلی',
  'admin.pw.new': 'رمز تازه',
  'admin.pw.repeat': 'تکرار رمز تازه',
  'admin.pw.rule': 'دست‌کم ۱۲ نویسه، متفاوت با رمز فعلی.',
  'admin.pw.mismatch': 'دو رمز تازه یکی نیستند.',
  'admin.pw.submit': 'ذخیره و ادامه',
  'admin.pw.logout': 'خروج',
  'admin.pw.err.INVALID_CREDENTIALS': 'رمز فعلی درست نیست.',
  'admin.pw.err.VALIDATION': 'رمز تازه باید دست‌کم ۱۲ نویسه و با رمز فعلی متفاوت باشد.',
  'admin.pw.err.other': 'تغییر رمز انجام نشد. دوباره تلاش کنید.',
  'admin.pricing.historyAria': 'تاریخچه تغییرات قیمت',

  // ---- Admin slice A — AdminPricing
  'admin.pricing.subtitle': 'قیمت منتشرشده = قیمت مرجع ± اسپرد. مشتری در هر صفحه فقط یک قیمت می‌بیند؛ در خرید قیمت خرید و در فروش قیمت فروش.',
  'admin.pricing.stop': 'توقف قیمت‌دهی',
  /** PROVISIONAL */
  'admin.pricing.resume': 'ادامه قیمت‌دهی',
  /** PROVISIONAL */
  'admin.pricing.stopTitle': 'قیمت‌دهی متوقف شود؟',
  /** PROVISIONAL */
  'admin.pricing.stopText': 'دکمه خرید و فروش برای همه مشتریان غیرفعال می‌شود و پیام بازار بسته نمایش داده می‌شود. سفارش‌های در میز ادامه دارند.',
  /** PROVISIONAL */
  'admin.pricing.resumeTitle': 'قیمت‌دهی ادامه پیدا کند؟',
  /** PROVISIONAL */
  'admin.pricing.resumeText': 'دکمه خرید و فروش طبق ساعات معامله دوباره فعال می‌شود.',
  'admin.pricing.perGram': 'هر گرم · گرد به {step} تومان',
  'admin.pricing.perCoin': 'هر عدد · گرد به {step} تومان',
  'admin.pricing.liveAgo': 'زنده · {ago}',
  /** PROVISIONAL */
  'admin.pricing.staleAgo': 'قدیمی · {ago}',
  /** PROVISIONAL */
  'admin.pricing.manualUntil': 'دستی · تا {time}',
  'admin.pricing.noChange': 'بدون تغییر',
  'admin.pricing.delta': '{sign}{n} نسبت به فعلی',
  'admin.pricing.gap': 'فاصله دو قیمت {gap} تومان · گرد به نزدیک‌ترین {step} تومان',
  'admin.pricing.manualOpen': 'قیمت دستی…',
  /** PROVISIONAL */
  'admin.pricing.percentInvalid': 'درصد را درست وارد کنید.',
  /** PROVISIONAL */
  'admin.pricing.nothingChanged': 'چیزی تغییر نکرده است.',
  'admin.pricing.chartTitle': 'قیمت میانه امروز و محدوده منتشرشده',
  'admin.pricing.legendMid': 'قیمت میانه',
  'admin.pricing.legendRange': 'محدوده بین قیمت فروش و خرید فعلی',
  /** PROVISIONAL */
  'admin.pricing.chartEmpty': 'امروز هنوز قیمتی از منبع نیامده است.',
  'admin.pricing.sources': 'منابع قیمت',
  /** PROVISIONAL — the board promises automatic failover; no backup source exists yet (UI-23) */
  'admin.pricing.sourcesHint': 'منبع پشتیبان هنوز وصل نشده است؛ اگر منبع اصلی قطع شود، با قیمت دستی ادامه دهید.',
  'admin.pricing.col.source': 'منبع',
  'admin.pricing.col.role': 'نقش',
  'admin.pricing.col.last': 'آخرین قیمت',
  'admin.pricing.col.diff': 'اختلاف با میانه',
  'admin.pricing.col.updated': 'به‌روزرسانی',
  'admin.pricing.col.status': 'وضعیت',
  'admin.pricing.src.primary': 'منبع اصلی · سرویس قیمت بازار',
  'admin.pricing.src.backup': 'منبع پشتیبان · سرویس دوم',
  'admin.pricing.src.manual': 'قیمت دستی',
  'admin.pricing.role.primary': 'اصلی',
  'admin.pricing.role.backup': 'پشتیبان',
  'admin.pricing.role.manual': 'اضطراری',
  'admin.pricing.status.active': 'فعال',
  'admin.pricing.status.ready': 'آماده',
  'admin.pricing.status.off': 'خاموش',
  /** PROVISIONAL */
  'admin.pricing.status.notConnected': 'وصل نشده',
  /** PROVISIONAL */
  'admin.pricing.status.stale': 'قطع',
  'admin.pricing.history': 'تاریخچه تغییرات',
  'admin.pricing.col.time': 'زمان',
  'admin.pricing.col.change': 'تغییر',
  'admin.pricing.col.maker': 'ثبت‌کننده',
  'admin.pricing.col.checker': 'تأییدکننده',
  'admin.pricing.state.PUBLISHED': 'منتشر شد',
  'admin.pricing.state.PENDING': 'در انتظار تأیید دوم',
  /** PROVISIONAL */
  'admin.pricing.state.REJECTED': 'رد شد',
  /** PROVISIONAL */
  'admin.pricing.state.ACTIVE': 'فعال',
  'admin.pricing.state.EXPIRED': 'منقضی شد',
  'admin.pricing.field.buySpreadPpm': 'اسپرد خرید',
  'admin.pricing.field.sellSpreadPpm': 'اسپرد فروش',
  'admin.pricing.field.feePpm': 'کارمزد',
  /** PROVISIONAL */
  'admin.pricing.field.stalenessSeconds': 'توقف قیمت‌دهی پس از',
  /** PROVISIONAL */
  'admin.pricing.field.spikePpmPerMinute': 'فیلتر جهش قیمت',
  /** PROVISIONAL */
  'admin.pricing.field.quoteValiditySeconds': 'اعتبار قیمت',
  'admin.pricing.short.GOLD_750': 'طلا',
  'admin.pricing.short.EMAMI_COIN': 'سکه',
  'admin.pricing.manualFor': 'قیمت دستی {instrument} برای {n} دقیقه',
  /** PROVISIONAL */
  'admin.pricing.historyEmpty': 'هنوز تغییری ثبت نشده است.',
  'admin.pricing.rules': 'قواعد قیمت‌دهی',
  'admin.pricing.rule.stale': 'توقف قیمت‌دهی اگر قیمت کهنه‌تر شد از',
  'admin.pricing.rule.staleHint': 'بعد از این زمان دکمه خرید و فروش در اپ غیرفعال می‌شود',
  'admin.pricing.rule.spike': 'فیلتر جهش قیمت',
  'admin.pricing.rule.spikeHint': 'تغییر بیشتر از این مقدار در یک دقیقه نادیده گرفته و هشدار داده می‌شود',
  'admin.pricing.rule.quote': 'اعتبار قیمت در صفحه مشتری',
  'admin.pricing.rule.quoteHint': 'پس از آن، مشتری قیمت تازه را می‌بیند و دوباره تأیید می‌کند',
  'admin.pricing.rule.extra': 'اسپرد اضافه در ساعات خاص',
  'admin.pricing.rule.extraHint': 'جمعه‌ها و ساعت‌های کوتاه — در «بازار و ساعات معامله»',
  'admin.pricing.rule.edit': 'ویرایش',
  'admin.pricing.seconds': 'ثانیه',
  /** PROVISIONAL */
  'admin.pricing.rule.invalid': 'عدد را درست وارد کنید.',
  /** PROVISIONAL */
  'admin.pricing.rule.submitted': 'تغییر قواعد ثبت شد و پس از تأیید نفر دوم اعمال می‌شود',
  /** PROVISIONAL */
  'admin.pricing.manualTitle': 'قیمت دستی {instrument}',
  /** PROVISIONAL */
  'admin.pricing.manualText': 'تا پایان مدت، قیمت مرجع به‌جای منبع از این عدد گرفته می‌شود. پس از تأیید نفر دوم منتشر می‌شود.',
  /** PROVISIONAL */
  'admin.pricing.manualDuration': 'مدت اعتبار',
  /** PROVISIONAL */
  'admin.pricing.minutes': '{n} دقیقه',
  /** PROVISIONAL */
  'admin.pricing.manualPreview': 'خرید {buy} · فروش {sell} تومان',
  /** PROVISIONAL */
  'admin.pricing.midInvalid': 'قیمت مرجع را درست وارد کنید.',
  /** PROVISIONAL */
  'admin.pricing.manualSubmitted': 'قیمت دستی ثبت شد و پس از تأیید نفر دوم منتشر می‌شود',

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

  // ---- Phase 3 — desk (AdminDesk, AdminDeskReject)
  'admin.desk.subtitle': 'سفارش‌هایی که از سقف تأیید خودکار بزرگ‌ترند یا پرچم دارند، اینجا بررسی می‌شوند. اگر مهلت تمام شود، سفارش منقضی و رزرو آزاد می‌شود.',
  /** PROVISIONAL — P4-7 desk red header */
  'admin.desk.exposureBreached': 'وضعیت باز بیرون از محدوده یا سقف ریسک — تأیید خودکار متوقف است',
  'admin.desk.queue': 'صف بررسی',
  /** PROVISIONAL (design text continues with the window length) */
  'admin.desk.queueHint': 'به ترتیب نزدیکی مهلت',
  'admin.desk.capacityGold': 'ظرفیت فروش طلا',
  'admin.desk.freeLiquidity': 'نقدینگی آزاد',
  'admin.desk.forBuyback': 'برای خرید از مشتری',
  'admin.desk.tolerance': 'حد مجاز جابه‌جایی',
  'admin.desk.toleranceHint': 'بیشتر از آن: مجوز مدیر ارشد',
  'admin.desk.free': 'آزاد',
  'admin.desk.mine': 'در دست شما',
  'admin.desk.overCap': 'بیشتر از سقف تأیید خودکار',
  'admin.desk.priceMove': 'جابه‌جایی قیمت',
  'admin.desk.deadline': 'مهلت',
  'admin.desk.valueLocked': 'ارزش به قیمت قفل‌شده',
  'admin.desk.checks': 'بررسی‌های پیش از تأیید',
  'admin.desk.moveSinceLock': 'جابه‌جایی قیمت از لحظه قفل',
  /** PROVISIONAL */
  'admin.desk.belowFloor': 'کمتر از کف می‌ماند',
  /** PROVISIONAL */
  'admin.desk.belowFloorNote': 'با این سفارش، نقدینگی آزاد شرکت از کف {floor} کمتر می‌شود. تأیید آن فقط با مدیر کل است.',
  /** PROVISIONAL */
  'admin.desk.shortNote': 'نقدینگی آزاد شرکت برای پرداخت این سفارش کافی نیست. تا وقتی نقدینگی اضافه نشود، کسی نمی‌تواند آن را تأیید کند.',
  /** PROVISIONAL */
  'admin.desk.approveBelowFloor': 'تأیید کمتر از کف نقدینگی',
  /** PROVISIONAL */
  'admin.err.BELOW_CASH_FLOOR': 'نقدینگی شرکت از کف کمتر می‌شود؛ تأیید این سفارش فقط با مدیر کل است.',
  /** PROVISIONAL */
  'admin.err.FREE_LIQUIDITY_INSUFFICIENT': 'نقدینگی آزاد شرکت برای این کار کافی نیست.',
  /** PROVISIONAL */
  'admin.err.INSUFFICIENT_CAPACITY': 'موجودی آزاد خزانه برای این کار کافی نیست.',
  'admin.desk.outOfToleranceNote': 'قیمت بازار بیش از حد مجاز به زیان شرکت جابه‌جا شده است. تأیید این سفارش مجوز «تأیید خارج از محدوده» می‌خواهد.',
  'admin.desk.claim': 'برداشتن سفارش برای بررسی',
  'admin.desk.claimNote': 'تا وقتی سفارش در دست شماست، دیگران نمی‌توانند روی آن تصمیم بگیرند. برداشتن سفارش مهلت را تمدید نمی‌کند.',
  'admin.desk.reject': 'رد سفارش',
  'admin.desk.approve': 'تأیید و اجرا',
  'admin.desk.approveOutOfTolerance': 'تأیید خارج از محدوده',
  'admin.desk.release': 'رها کردن سفارش',
  'admin.desk.handover': 'درخواست واگذاری',
  'admin.desk.approvedNote': 'تأیید شد. طلا و وجه در یک تراکنش جابه‌جا شد و به مشتری اطلاع داده شد.',
  'admin.desk.rejectedNote': 'رد شد. مبلغ یا طلای رزروشده آزاد شد و مشتری «انجام نشد، وجه برگشت» را می‌بیند.',
  'admin.desk.expiredNote': 'مهلت تمام شد و سیستم سفارش را منقضی کرد. رزرو آزاد شد.',
  'admin.desk.rejectHint': 'دلیل رد از فهرست انتخاب می‌شود تا نرخ رد به تفکیک دلیل و جهت قابل گزارش باشد.',
  'admin.desk.internalNote': 'یادداشت داخلی',
  'admin.desk.customerSees': 'مشتری می‌بیند: «سفارش انجام نشد و مبلغ به کیف پول شما برگشت.»',
  'admin.desk.rejectSubmit': 'ثبت رد و آزاد کردن رزرو',
  'admin.desk.recent': 'تصمیم‌های اخیر',
  'admin.desk.autoApproved': 'تأیید خودکار',
  'admin.desk.number': 'شماره',
  'admin.desk.type': 'نوع',
  'admin.desk.asset': 'دارایی',
  'admin.desk.quantity': 'مقدار',
  'admin.desk.result': 'نتیجه',
  /** PROVISIONAL */
  'admin.desk.manualReview': 'بررسی دستی',
  /** PROVISIONAL */
  'admin.desk.handoverTo': 'واگذاری به (شناسه همکار)',
  'admin.order.COMPLETED': 'تأیید شد',
  'admin.order.REJECTED': 'رد شد',
  'admin.order.EXPIRED': 'منقضی شد',
  /** PROVISIONAL */
  'admin.order.FAILED': 'ناموفق',
  // AdminDesk board, drawn as designed (slice B)
  'admin.desk.autoChip': 'تأیید خودکار تا {grams} گرم و {coins} سکه',
  'admin.desk.autoSwitch': 'تأیید خودکار',
  /** PROVISIONAL — UI-27: the switch only shows the state; it changes in the desk rules. */
  'admin.desk.autoSwitchHint': 'تأیید خودکار از قوانین میز تغییر می‌کند',
  'admin.desk.rules': 'قوانین میز',
  'admin.desk.goldMid': 'قیمت میانگین طلا',
  'admin.desk.coinCapacity': 'سکه: {n} عدد',
  'admin.desk.queueWindow': 'مهلت هر سفارش {window} از ثبت',
  'admin.desk.minutes': '{n} دقیقه',
  'admin.desk.seconds': '{n} ثانیه',
  'admin.desk.openCount': '{n} سفارش باز',
  /** PROVISIONAL */
  'admin.desk.emptyQueue': 'سفارشی در صف بررسی نیست.',
  'admin.desk.orderNo': 'سفارش #{no}',
  'admin.desk.lockedPrice': 'قیمت قفل‌شده {price} تومان',
  'admin.desk.history': '{trades} معامله در {months} ماه',
  'admin.desk.fee': 'کارمزد {fee}',
  'admin.desk.totalBuy': 'مبلغ کل پرداختی مشتری',
  'admin.desk.totalSell': 'خالص واریز به کیف پول مشتری',
  'admin.desk.toleranceMark': 'حد مجاز',
  'admin.desk.inTolerance': 'در محدوده مجاز {tol}',
  'admin.desk.beyondTolerance': 'بیش از حد مجاز {tol} — تأیید فقط با مجوز مدیر ارشد',
  'admin.desk.capSell': 'ظرفیت فروش شرکت',
  'admin.desk.capLiquidity': 'نقدینگی آزاد شرکت',
  'admin.desk.enough': 'کافی',
  /** PROVISIONAL */
  'admin.desk.notEnough': 'ناکافی',
  'admin.desk.limitsOk': 'سقف روزانه و سطح احراز هویت مجاز است',
  'admin.desk.supervisory': 'ثبت در سامانه ناظر: {state}',
  'admin.desk.supervisoryOn': 'فعال',
  'admin.desk.supervisoryOff': 'غیرفعال در تنظیمات',
  'admin.desk.byOther': 'این سفارش در دست {name} است و فقط او می‌تواند تصمیم بگیرد.',
  'admin.desk.largeOrder': 'سفارش بزرگ',
  'admin.desk.detail': 'جزئیات سفارش انتخاب‌شده',
  'admin.desk.recentTable': 'تصمیم‌های اخیر میز',
  'admin.desk.allOrders': 'همه سفارش‌ها',
  'admin.desk.decider': 'تصمیم‌گیرنده',
  'admin.desk.decisionTime': 'زمان تصمیم',
  'admin.desk.clock': 'ساعت',
  'admin.desk.system': 'سیستم',
  'admin.desk.secondsShort': '{n} ث',
  'admin.desk.resultApproved': 'تأیید',
  'admin.desk.resultRejected': 'رد · {reason}',
  'admin.desk.resultExpired': 'منقضی · پایان مهلت',
  'admin.desk.rejectTitle': 'رد سفارش #{no}',
  'admin.desk.reason': 'دلیل رد',
  'admin.desk.notePlaceholder': 'برای سابقه؛ به مشتری نمایش داده نمی‌شود',
  'admin.desk.approvedToast': 'سفارش {no} تأیید شد و در حساب مشتری ثبت شد',
  'admin.desk.rejectedToast': 'رد شد: {reason} — مبلغ رزروشده آزاد شد',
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
  /** PROVISIONAL */
  'admin.desk.customerWatch': 'مشتری تحت نظر',
  /** PROVISIONAL */
  'admin.desk.sessionCap': 'بیشتر از سقف این نوبت',
  /** PROVISIONAL */
  'admin.desk.openDetail': 'جزئیات سفارش',

  // ---- Phase 3 — orders (AdminOrders, AdminOrderDetail)
  'admin.orders.subtitle': 'همه سفارش‌های خرید و فروش مشتریان با وضعیت، تأییدکننده و سند حسابداری.',
  'admin.orders.export': 'خروجی اکسل',
  'admin.orders.today': 'سفارش امروز',
  'admin.orders.value': 'ارزش معاملات',
  'admin.orders.tab.all': 'همه',
  'admin.orders.tab.DESK': 'در انتظار میز',
  'admin.orders.tab.COMPLETED': 'تکمیل',
  'admin.orders.tab.NOT_DONE': 'انجام‌نشده',
  'admin.orders.tab.MANUAL_REVIEW': 'بررسی دستی',
  'admin.orders.allAssets': 'همه دارایی‌ها',
  'admin.orders.bothSides': 'خرید و فروش',
  'admin.orders.buyOnly': 'فقط خرید',
  'admin.orders.sellOnly': 'فقط فروش',
  'admin.orders.lockedPrice': 'قیمت قفل‌شده',
  'admin.orders.totalToman': 'مبلغ کل (تومان)',
  'admin.orders.approver': 'تأییدکننده',
  'admin.orders.hour': 'ساعت',
  'admin.orders.system': 'سیستم',
  'admin.orders.completedAuto': 'تکمیل · خودکار',
  'admin.orders.completed': 'تکمیل',
  'admin.orders.rejected': 'رد شد',
  'admin.orders.expired': 'منقضی',
  /** PROVISIONAL */
  'admin.orders.atDesk': 'در میز',
  /** PROVISIONAL */
  'admin.orders.failed': 'ناموفق',
  /** PROVISIONAL (design: «نمایش ۱ تا ۱۰ از ۱۸۶ سفارش امروز») */
  'admin.orders.showing': 'نمایش',
  'admin.orders.to': 'تا',
  'admin.orders.of': 'از',
  /** PROVISIONAL */
  'admin.orders.prev': 'قبلی',
  /** PROVISIONAL */
  'admin.orders.next': 'بعدی',
  /** PROVISIONAL */
  'admin.orders.from': 'از تاریخ',
  /** PROVISIONAL */
  'admin.orders.toDate': 'تا تاریخ',
  'admin.orders.search': 'شماره سفارش، نام یا موبایل',
  // AdminOrders board, drawn as designed (slice B)
  'admin.orders.filter': 'فیلتر',
  'admin.orders.sideFilter': 'نوع سفارش',
  'admin.orders.range': 'بازه زمانی',
  'admin.orders.range.today': 'امروز',
  'admin.orders.range.7': '۷ روز اخیر',
  'admin.orders.range.30': '۳۰ روز اخیر',
  'admin.orders.range.custom': 'بازه دلخواه…',
  /** PROVISIONAL — UI-31: a search from the top bar looks at every day */
  'admin.orders.range.all': 'همه تاریخ‌ها',
  /** PROVISIONAL */
  'admin.orders.inRange': 'سفارش در این بازه',
  'admin.orders.buysSells': '{buys} خرید · {sells} فروش',
  /** PROVISIONAL — UI-30: the board's average per order needs a rounding rule */
  'admin.orders.completedCount': '{n} سفارش تکمیل‌شده',
  'admin.orders.netBuy': 'خالص خرید مشتریان',
  'admin.orders.netBuyHint': 'خرید {buy} − فروش {sell}',
  'admin.orders.notDoneRate': 'نرخ انجام‌نشده',
  'admin.orders.notDoneHint': 'رد {rejected} · منقضی {expired} · ناظر {supervisory}',
  /** PROVISIONAL */
  'admin.orders.failedHint': 'ناموفق {n}',
  'admin.orders.listLabel': 'فهرست سفارش‌ها',
  'admin.orders.showingLine': 'نمایش {from} تا {to} از {total} {what}',
  'admin.orders.whatToday': 'سفارش امروز',
  'admin.orders.what': 'سفارش',
  'admin.orders.page': '{page} از {pages}',
  'admin.orders.prevPage': 'صفحه قبل',
  'admin.orders.nextPage': 'صفحه بعد',
  'admin.orders.exported': 'فایل سفارش‌های فیلترشده ساخته شد',
  'admin.orderDetail.title': 'سفارش',
  'admin.orderDetail.summary': 'خلاصه سفارش',
  'admin.orderDetail.typeAsset': 'نوع و دارایی',
  'admin.orderDetail.value': 'ارزش',
  'admin.orderDetail.netCredit': 'خالص واریز به کیف پول',
  'admin.orderDetail.quoteId': 'شناسه استعلام قیمت',
  'admin.orderDetail.journal': 'سند حسابداری',
  'admin.orderDetail.ledgerNote': 'دفتر کل به ریال و میلی‌گرم نگه داشته می‌شود؛ هر واحد جداگانه تراز است.',
  'admin.orderDetail.account': 'حساب',
  'admin.orderDetail.debit': 'بدهکار',
  'admin.orderDetail.credit': 'بستانکار',
  'admin.orderDetail.unit': 'واحد',
  'admin.orderDetail.timeline': 'روند سفارش',
  'admin.orderDetail.supervisory': 'ثبت در سامانه ناظر',
  'admin.orderDetail.supervisoryOff': 'غیرفعال در تنظیمات — بعداً قابل روشن‌شدن است',
  /** PROVISIONAL */
  'admin.orderDetail.supervisoryOn': 'فعال؛ پیش از ثبت سند استعلام می‌شود',
  'admin.orderDetail.reversalNote': 'اصلاح یا برگشت سند فقط با سند معکوس و تأیید نفر دوم انجام می‌شود؛ سند اصلی هرگز ویرایش نمی‌شود.',
  /** PROVISIONAL */
  'admin.orderDetail.internalNote': 'یادداشت داخلی',
  /** PROVISIONAL */
  'admin.orderDetail.noJournal': 'هنوز سندی ثبت نشده است.',
  'admin.orderDetail.heading': 'سفارش {no}',
  'admin.orderDetail.completed': 'تکمیل‌شده',
  'admin.orderDetail.print': 'چاپ رسید',
  'admin.orderDetail.printed': 'رسید برای چاپ آماده شد',
  'admin.orderDetail.correction': 'ثبت اصلاحیه',
  'admin.orderDetail.lockedPrice.BUY': 'قیمت قفل‌شده (قیمت خرید منتشرشده)',
  'admin.orderDetail.lockedPrice.SELL': 'قیمت قفل‌شده (قیمت فروش منتشرشده)',
  'admin.orderDetail.feeRate': 'کارمزد {rate}',
  /** PROVISIONAL — the board only shows the SELL line */
  'admin.orderDetail.netDebit': 'مبلغ کل برداشت‌شده از کیف پول',
  'admin.orderDetail.validity': 'اعتبار {secs} ثانیه',
  'admin.orderDetail.idemKey': 'کلید یکتایی درخواست',
  'admin.orderDetail.journalNo': 'سند حسابداری {no}',
  'admin.orderDetail.balanced': 'تراز',
  'admin.orderDetail.unbalanced': 'ناتراز',
  'admin.orderDetail.memberSince': 'عضو از {date}',
  'admin.orderDetail.walletIrr': 'موجودی کیف پول',
  'admin.orderDetail.checks': 'بررسی‌ها در لحظه تأیید',
  'admin.orderDetail.checkLiquidity': 'نقدینگی آزاد شرکت {amount} تومان؛ {verdict} برای خرید',
  /** PROVISIONAL — the BUY counterpart of the board's liquidity line */
  'admin.orderDetail.checkCapacity': 'ظرفیت فروش شرکت {qty}؛ {verdict} برای فروش',
  'admin.orderDetail.checkMoveIn': 'جابه‌جایی قیمت {move}؛ داخل حد {tol}',
  /** PROVISIONAL */
  'admin.orderDetail.checkMoveOut': 'جابه‌جایی قیمت {move}؛ بیش از حد {tol} — با مجوز تأیید خارج از محدوده',
  /** PROVISIONAL */
  'admin.orderDetail.checkAuto': 'تأیید خودکار؛ همه شرط‌های تأیید خودکار برقرار بود',
  /** PROVISIONAL */
  'admin.orderDetail.checkNone': 'این سفارش از میز تأیید نشده است.',
  'admin.orderDetail.noteLabel': 'یادداشت جدید',
  'admin.orderDetail.notePlaceholder': 'یادداشت برای همکاران؛ به مشتری نمایش داده نمی‌شود',
  'admin.orderDetail.addNote': 'افزودن یادداشت',
  'admin.orderDetail.noteAdded': 'یادداشت ثبت شد',
  'admin.orderDetail.tl.quote': '{time} · قیمت {price} برای {secs} ثانیه قفل شد',
  'admin.orderDetail.tl.reserved': 'سفارش ثبت شد و {amount} رزرو شد',
  'admin.orderDetail.tl.deadline': '{time} · مهلت تصمیم تا {deadline}',
  'admin.orderDetail.tl.claim': '{name} سفارش را برداشت',
  'admin.orderDetail.tl.after': '{secs} ثانیه پس از ثبت',
  'admin.orderDetail.tl.move': 'جابه‌جایی قیمت {move}',
  'admin.orderDetail.tl.journal': 'سند {no} · در همان تراکنش تأیید',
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

  // ---- Phase 3 — dashboard (AdminDashboard)
  'admin.dashboardPage.needsAction': 'نیاز به اقدام',
  'admin.dashboardPage.deskOrders': 'سفارش در میز',
  'admin.dashboardPage.nearestDeadline': 'نزدیک‌ترین مهلت',
  'admin.dashboardPage.deposits': 'رسید واریز',
  'admin.dashboardPage.withdrawals': 'درخواست برداشت',
  'admin.dashboardPage.kyc': 'احراز هویت',
  'admin.dashboardPage.approvals': 'تأیید دوم',
  'admin.dashboardPage.coverage': 'پوشش طلای مشتریان',
  'admin.dashboardPage.coverageHint': 'بالای حداقل ۱۰۰٪',
  'admin.dashboardPage.sellCapacity': 'ظرفیت فروش',
  'admin.dashboardPage.sellCapacityHint': 'پس از کسر سفارش‌های باز',
  'admin.dashboardPage.liquidity': 'نقدینگی آزاد شرکت',
  'admin.dashboardPage.liquidityHint': 'جدا از وجوه مشتریان',
  'admin.dashboardPage.emergencyStop': 'توقف اضطراری',
  /** PROVISIONAL */
  'admin.dashboardPage.killsActive': 'توقف‌های فعال',
  /** PROVISIONAL */
  'admin.dashboardPage.coinCoverage': 'پوشش سکه',

  // ---- Phase 5 slice 7a — the complete dashboard (P5-33); verbatim from the design unless marked PROVISIONAL
  'admin.dashboardPage.updated': 'به‌روز',
  'admin.dashboardPage.dayReport': 'خروجی گزارش روز',
  /** PROVISIONAL */
  'admin.dashboardPage.dayReportMade': 'گزارش روز ساخته شد',
  'admin.dashboardPage.openTotal': 'مورد باز در کل صف‌ها',
  'admin.dashboardPage.waiting': 'در انتظار',
  'admin.dashboardPage.oldest': 'قدیمی‌ترین',
  /** PROVISIONAL */
  'admin.dashboardPage.minutesAgo': 'دقیقه پیش',
  'admin.dashboardPage.hoursAgo': 'ساعت پیش',
  /** PROVISIONAL */
  'admin.dashboardPage.daysAgo': 'روز پیش',
  'admin.dashboardPage.secondsAgo': 'ثانیه پیش',
  'admin.dashboardPage.delivery': 'تحویل فیزیکی',
  'admin.dashboardPage.support': 'تیکت پشتیبانی',
  /** PROVISIONAL */
  'admin.dashboardPage.coverageLow': 'زیر حداقل ۱۰۰٪',
  'admin.dashboardPage.companyGold': 'طلای متعلق به شرکت',
  'admin.dashboardPage.companyGoldHint': 'در گاوصندوق، تأییدشده',
  'admin.dashboardPage.goldOpen': 'وضعیت باز طلا',
  'admin.dashboardPage.inBand': 'در محدوده',
  'admin.dashboardPage.outOfBand': 'بیرون از محدوده',
  /** PROVISIONAL */
  'admin.dashboardPage.noTarget': 'هدفی تعیین نشده',
  'admin.dashboardPage.companyCoins': 'سکه متعلق به شرکت',
  'admin.dashboardPage.coverageShort': 'پوشش',
  /** PROVISIONAL: accessible name of the dark positions strip */
  'admin.dashboardPage.positions': 'وضعیت دارایی شرکت',
  'admin.dashboardPage.volumeUnit': 'گرم طلای ۱۸ عیار',
  'admin.dashboardPage.volume': 'حجم معاملات مشتریان',
  'admin.dashboardPage.days14': '۱۴ روز',
  'admin.dashboardPage.days30': '۳۰ روز',
  'admin.dashboardPage.days90': '۹۰ روز',
  'admin.dashboardPage.mid': 'قیمت میانگین طلا امروز',
  'admin.dashboardPage.midHint': 'تومان برای هر گرم · وسط قیمت خرید و فروش',
  /** PROVISIONAL */
  'admin.dashboardPage.midEmpty': 'امروز قیمتی منتشر نشده است.',
  'admin.dashboardPage.publishedBuy': 'قیمت خرید منتشرشده',
  'admin.dashboardPage.publishedSell': 'قیمت فروش منتشرشده',
  'admin.dashboardPage.source': 'منبع',
  'admin.dashboardPage.today': 'امروز در یک نگاه',
  'admin.dashboardPage.fullReport': 'گزارش کامل',
  'admin.dashboardPage.orders': 'سفارش‌ها',
  'admin.dashboardPage.buyAnd': 'خرید،',
  'admin.dashboardPage.coinTrades': 'سکه امامی',
  'admin.dashboardPage.value': 'ارزش معاملات',
  'admin.dashboardPage.income': 'درآمد اسپرد و کارمزد',
  'admin.dashboardPage.autoApproval': 'تأیید خودکار',
  'admin.dashboardPage.of': 'از',
  'admin.dashboardPage.rejectedExpired': 'ردشده / منقضی',
  'admin.dashboardPage.deskTime': 'میانگین زمان تصمیم میز',
  'admin.dashboardPage.seconds': 'ثانیه',
  'admin.dashboardPage.alerts': 'هشدارها',
  /** PROVISIONAL */
  'admin.dashboardPage.noAlerts': 'هشداری نیست.',
  'admin.dashboardPage.latestOrders': 'آخرین سفارش‌ها',
  'admin.dashboardPage.allOrders': 'همه سفارش‌ها',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.SEGREGATION_SHORTFALL': 'کسری حساب وجوه مشتریان',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.SEGREGATION_SHORTFALL.detail': 'باید از حساب عملیاتی جبران شود',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.LEDGER_FINDINGS_OPEN': 'مغایرت در بررسی شبانه دفتر کل',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.COUNT_DIFF_OPEN': 'اختلاف شمارش گاوصندوق باز است',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.openItems': 'مورد باز · تأیید خودکار متوقف است',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.openFindings': 'مورد باز',
  'admin.dashboardPage.alert.EXPOSURE_BREACHED': 'وضعیت باز طلا بیرون از محدوده هدف است',
  'admin.dashboardPage.alert.againstTarget': 'در برابر هدف',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.DAY_NOT_CLOSED': 'روز کاری بسته نشده است',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.daysOpen': 'روز بسته نشده',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.DEPOSIT_CARD_UNVERIFIED': 'مالکیت کارت واریزکننده تأیید نشد',
  'admin.dashboardPage.alert.receipt': 'رسید',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.PRICE_SOURCE_FALLBACK.BACKUP': 'قیمت از منبع پشتیبان منتشر شد',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.PRICE_SOURCE_FALLBACK.MANUAL': 'قیمت دستی منتشر شد',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.PRICE_SOURCE_FALLBACK.PRIMARY': 'قیمت از منبع اصلی منتشر شد',
  'admin.dashboardPage.alert.until': 'تا',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.times': 'بار',
  /** PROVISIONAL */
  'admin.dashboardPage.alert.VAULT_COUNT_PENDING': 'شمارش روزانه گاوصندوق امروز انجام نشده است',
  'admin.dashboardPage.alert.VAULT_COUNT_PENDING.detail': 'دو نفر لازم است: خزانه‌دار و مدیر مالی',

  // ---- Phase 4 — treasury (AdminTreasury); verbatim from the design unless marked PROVISIONAL
  'admin.treasury': 'خزانه و موجودی',
  'admin.treasury.subtitle': 'طلای پشتوانه در گاوصندوق شرکت نگهداری می‌شود. فروش به مشتری فقط تا سقف طلای آزاد ممکن است.',
  'admin.treasury.intake': 'ثبت ورود قطعه',
  'admin.treasury.dailyCount': 'شمارش روزانه',
  'admin.treasury.coverage': 'پوشش طلای مشتریان',
  'admin.treasury.coverageHealthy': 'حداقل مجاز ۱۰۰٪ · وضعیت سالم',
  /** PROVISIONAL */
  'admin.treasury.coverageBreach': 'زیر حداقل مجاز ۱۰۰٪',
  'admin.treasury.vaultGold': 'طلای گاوصندوق',
  'admin.treasury.eq750': 'معادل ۷۵۰',
  'admin.treasury.pieceUnit': 'قطعه',
  'admin.treasury.liabilities': 'تعهد به مشتریان',
  'admin.treasury.sellCapacity': 'ظرفیت فروش',
  'admin.treasury.sellCapacityHint': 'پس از رزرو سفارش‌ها و تحویل‌ها',
  'admin.treasury.coinsUnit': 'عدد',
  'admin.treasury.coinLiability': 'تعهد',
  'admin.treasury.companyOwned': 'متعلق به شرکت',
  /** PROVISIONAL */
  'admin.treasury.ledgerVault': 'موجودی دفتر کل',
  /** PROVISIONAL */
  'admin.treasury.sourceLedger': 'هنوز قطعه‌ای ثبت نشده؛ ظرفیت از دفتر کل خوانده می‌شود',
  'admin.treasury.pieces': 'قطعه‌ها و شمش‌ها',
  'admin.treasury.piecesNote': 'فقط قطعه‌های عیارسنجی‌شده با انگ معتبر پشتوانه حساب می‌شوند. معادل ۷۵۰ = وزن × عیار ÷ ۷۵۰',
  'admin.treasury.filter.ALL': 'همه',
  'admin.treasury.filter.MELTED': 'آبشده',
  'admin.treasury.filter.DELIVERY_BAR': 'شمش تحویل',
  'admin.treasury.filter.COIN_BATCH': 'سکه',
  'admin.treasury.filter.IN_TRANSIT': 'در راه',
  'admin.treasury.col.code': 'کد',
  'admin.treasury.col.kind': 'نوع',
  'admin.treasury.col.weight': 'وزن ترازو',
  'admin.treasury.col.purity': 'عیار',
  'admin.treasury.col.eq750': 'معادل ۷۵۰',
  'admin.treasury.col.assay': 'انگ، آزمایشگاه و محل',
  'admin.treasury.col.status': 'وضعیت',
  'admin.treasury.kind.MELTED': 'آبشده',
  'admin.treasury.kind.DELIVERY_BAR': 'شمش تحویل',
  'admin.treasury.kind.COIN_BATCH': 'سکه امامی',
  'admin.treasury.kind.HEDGE_IN_TRANSIT': 'آبشده (در راه)',
  'admin.treasury.status.FREE': 'آزاد',
  'admin.treasury.status.RESERVED_DELIVERY': 'رزرو تحویل',
  'admin.treasury.status.IN_TRANSIT': 'در انتظار تحویل',
  /** PROVISIONAL */
  'admin.treasury.status.DELIVERED': 'تحویل شد',
  /** PROVISIONAL */
  'admin.treasury.status.CONVERTED': 'تبدیل شد',
  'admin.treasury.assay': 'انگ',
  'admin.treasury.lab': 'آزمایشگاه',
  'admin.treasury.seal': 'پلمب',
  'admin.treasury.batchOf': 'دسته',
  'admin.treasury.grams': 'گرم',
  'admin.treasury.lastCount': 'آخرین شمارش',
  'admin.treasury.counters': 'شمارندگان',
  'admin.treasury.diffWithLedger': 'اختلاف با دفتر کل',
  'admin.treasury.coin': 'سکه',
  'admin.treasury.todayCount': 'شمارش امروز',
  'admin.treasury.startCount': 'شروع شمارش امروز',
  'admin.treasury.bars': 'شمش‌های آماده تحویل',
  'admin.treasury.barSize': 'اندازه',
  'admin.treasury.barFree': 'آزاد',
  'admin.treasury.barReserved': 'رزرو',
  'admin.treasury.barNone': 'ناموجود',
  'admin.treasury.safeAccess': 'دسترسی به گاوصندوق',
  'admin.treasury.safeNote': 'هر باز شدن گاوصندوق دو نفر لازم دارد و در گزارش فعالیت ثبت می‌شود.',
  /** PROVISIONAL — safe session actions and states */
  'admin.treasury.safeRequest': 'درخواست باز کردن گاوصندوق',
  /** PROVISIONAL */
  'admin.treasury.safeConfirm': 'تأیید نفر دوم',
  /** PROVISIONAL */
  'admin.treasury.safeClose': 'بستن گاوصندوق',
  /** PROVISIONAL */
  'admin.treasury.safePurpose': 'هدف',
  /** PROVISIONAL */
  'admin.treasury.purpose.COUNT': 'شمارش روزانه',
  /** PROVISIONAL */
  'admin.treasury.purpose.INTAKE': 'ورود قطعه',
  /** PROVISIONAL */
  'admin.treasury.purpose.OUTBOUND': 'خروج قطعه',
  /** PROVISIONAL */
  'admin.treasury.purpose.INSPECT': 'بازدید',
  /** PROVISIONAL */
  'admin.treasury.safeState.AWAITING_CONFIRM': 'در انتظار نفر دوم',
  /** PROVISIONAL */
  'admin.treasury.safeState.OPEN': 'باز',
  /** PROVISIONAL */
  'admin.treasury.safeState.CLOSED': 'بسته',
  /** PROVISIONAL */
  'admin.treasury.safeState.CANCELLED': 'لغو شد',
  /** PROVISIONAL */
  'admin.treasury.noOpenSession': 'ابتدا گاوصندوق را با تأیید نفر دوم باز کنید.',
  /** PROVISIONAL — intake form */
  'admin.treasury.form.kind': 'نوع قطعه',
  /** PROVISIONAL */
  'admin.treasury.form.inTransit': 'هنوز نرسیده (در راه)',
  /** PROVISIONAL */
  'admin.treasury.form.weightMg': 'وزن ترازو (میلی‌گرم)',
  /** PROVISIONAL */
  'admin.treasury.form.purity': 'عیار (از ۱۰۰۰)',
  /** PROVISIONAL */
  'admin.treasury.form.coinCount': 'تعداد سکه',
  /** PROVISIONAL */
  'admin.treasury.form.location': 'محل نگهداری',
  /** PROVISIONAL */
  'admin.treasury.form.session': 'جلسه گاوصندوق',
  /** PROVISIONAL */
  'admin.treasury.form.serverComputes': 'معادل ۷۵۰ را سرور محاسبه و سند حسابداری را ثبت می‌کند.',
  /** PROVISIONAL — count */
  'admin.treasury.count.goldMg': 'طلای شمرده‌شده (میلی‌گرم معادل ۷۵۰)',
  /** PROVISIONAL */
  'admin.treasury.count.coins': 'سکه شمرده‌شده',
  /** PROVISIONAL */
  'admin.treasury.count.awaiting': 'در انتظار تأیید نفر دوم',
  /** PROVISIONAL */
  'admin.treasury.count.confirm': 'تأیید شمارش',
  /** PROVISIONAL */
  'admin.treasury.count.cancel': 'لغو شمارش',
  /** PROVISIONAL */
  'admin.treasury.count.none': 'هنوز شمارشی انجام نشده است.',
  /** PROVISIONAL */
  'admin.treasury.countDiffOpen': 'اختلاف شمارش باز است؛ تأیید خودکار سفارش‌ها متوقف شد.',
  /** PROVISIONAL */
  'admin.treasury.waive': 'چشم‌پوشی (مدیر کل)',
  /** PROVISIONAL */
  'admin.treasury.waiveNote': 'دلیل',

  // AdminCounterparties (design labels; PROVISIONAL where marked)
  'admin.counterparties': 'همکاران تجاری',
  'admin.counterparties.subtitle': 'عمده‌فروش‌ها، کارگاه‌های ذوب و صرافی‌هایی که شرکت با آن‌ها پوشش می‌گیرد؛ با سقف اعتبار و سابقه عملکرد.',
  'admin.counterparties.add': 'افزودن همکار',
  'admin.counterparties.filter.ALL': 'همه انواع',
  'admin.counterparties.type.WHOLESALE': 'عمده‌فروش',
  'admin.counterparties.type.MELT_ASSAY': 'ذوب و عیارسنجی',
  'admin.counterparties.type.COIN': 'سکه',
  'admin.counterparties.col.name': 'همکار',
  'admin.counterparties.col.terms': 'شرایط تسویه',
  'admin.counterparties.col.lots': 'حداقل و حداکثر',
  'admin.counterparties.col.credit': 'سقف اعتبار',
  'admin.counterparties.col.used': 'مصرف اعتبار',
  'admin.counterparties.col.score': 'امتیاز',
  'admin.counterparties.col.status': 'وضعیت',
  'admin.counterparties.usedSuffix': 'مصرف',
  'admin.counterparties.status.ACTIVE': 'فعال',
  'admin.counterparties.status.LIMITED': 'محدود',
  /** PROVISIONAL */
  'admin.counterparties.status.SUSPENDED': 'معلق',
  'admin.counterparties.mode.PREPAY': 'پیش‌پرداخت',
  'admin.counterparties.mode.DVP': 'تحویل هم‌زمان',
  'admin.counterparties.mode.PAY_AFTER_DELIVERY': 'پرداخت پس از تحویل',
  'admin.counterparties.sameDay': 'همان روز',
  'admin.counterparties.nextDay': 'فردا',
  /** PROVISIONAL */
  'admin.counterparties.days': 'روز',
  'admin.counterparties.to': 'تا',
  'admin.counterparties.grams': 'گرم',
  'admin.counterparties.coins': 'سکه',
  'admin.counterparties.fillRate': 'نرخ انجام معامله',
  'admin.counterparties.avgDelay': 'میانگین تأخیر تحویل',
  'admin.counterparties.assayDiffRate': 'نرخ اختلاف عیار',
  'admin.counterparties.tolerance': 'تحمل اختلاف وزن',
  /** PROVISIONAL */
  'admin.counterparties.perHundredGrams': 'میلی‌گرم در هر ۱۰۰ گرم',
  /** PROVISIONAL */
  'admin.counterparties.hours': 'ساعت',
  'admin.counterparties.openReceivable': 'طلب طلایی باز',
  'admin.counterparties.openCashPayable': 'بدهی نقدی باز',
  'admin.counterparties.editTerms': 'ویرایش شرایط',
  'admin.counterparties.suspend': 'تعلیق',
  /** PROVISIONAL */
  'admin.counterparties.reactivate': 'رفع تعلیق',
  /** PROVISIONAL */
  'admin.counterparties.changeCredit': 'تغییر سقف اعتبار',
  'admin.counterparties.saveForSecond': 'ذخیره برای تأیید دوم',
  /** PROVISIONAL */
  'admin.counterparties.pendingApproval': 'در انتظار تأیید دوم',
  'admin.counterparties.recentTrades': 'آخرین معاملات با این همکار',
  /** PROVISIONAL */
  'admin.counterparties.reason': 'دلیل',
  /** PROVISIONAL */
  'admin.counterparties.form.name': 'نام همکار',
  /** PROVISIONAL */
  'admin.counterparties.form.minLot': 'حداقل (میلی‌گرم یا سکه)',
  /** PROVISIONAL */
  'admin.counterparties.form.maxLot': 'حداکثر (میلی‌گرم یا سکه)',
  /** PROVISIONAL */
  'admin.counterparties.form.feePpm': 'کارمزد (در میلیون)',
  /** PROVISIONAL */
  'admin.counterparties.form.days': 'روز تا تسویه',
  /** PROVISIONAL */
  'admin.counterparties.form.toleranceMg': 'تحمل اختلاف (میلی‌گرم در ۱۰۰ گرم)',
  /** PROVISIONAL */
  'admin.counterparties.form.creditToman': 'سقف اعتبار (تومان)',
  /** PROVISIONAL */
  'admin.counterparties.select': 'برای جزئیات یک همکار را انتخاب کنید.',

  // AdminHedge (design labels; PROVISIONAL where marked)
  'admin.hedge': 'پوشش ریسک',
  'admin.hedge.subtitle': 'میز یک وضعیت خالص را مدیریت می‌کند، نه هر سفارش را جدا. خرید و فروش مشتریان یکدیگر را خنثی می‌کنند و فقط مانده با همکاران معامله می‌شود.',
  'admin.hedge.goldVsTarget': 'وضعیت طلا نسبت به هدف',
  'admin.hedge.vault': 'طلای گاوصندوق (تأییدشده)',
  'admin.hedge.receivable': 'طلب طلایی از همکاران',
  'admin.hedge.payable': 'بدهی طلایی به همکاران',
  'admin.hedge.liabilities': 'تعهد به مشتریان',
  'admin.hedge.hardNet': 'وضعیت خالص قطعی',
  'admin.hedge.economicNet': 'وضعیت خالص با احتساب طلب‌ها',
  'admin.hedge.target': 'هدف شرکت',
  'admin.hedge.open': 'وضعیت باز',
  /** PROVISIONAL */
  'admin.hedge.inBand': 'در محدوده',
  /** PROVISIONAL */
  'admin.hedge.outOfBand': 'بیرون از محدوده',
  /** PROVISIONAL */
  'admin.hedge.breachedTitle': 'سقف ریسک رد شده — تأیید خودکار متوقف است',
  /** PROVISIONAL */
  'admin.hedge.breach.GOLD_BAND': 'وضعیت طلا بیرون از محدوده هدف',
  /** PROVISIONAL */
  'admin.hedge.breach.COIN_BAND': 'وضعیت سکه بیرون از محدوده هدف',
  /** PROVISIONAL */
  'admin.hedge.breach.MAX_LONG': 'سقف وضعیت بلند',
  /** PROVISIONAL */
  'admin.hedge.breach.MAX_SHORT': 'سقف وضعیت کوتاه',
  /** PROVISIONAL */
  'admin.hedge.breach.MAX_EXPOSURE_TOMAN': 'سقف ارزش ریالی وضعیت باز',
  /** PROVISIONAL */
  'admin.hedge.breach.MAX_OPEN_HOURS': 'سقف مدت باز ماندن معامله پوشش',
  'admin.hedge.rankingNote': 'رتبه‌بندی بر اساس قیمت مؤثر پس از کارمزد، سپس حجم، زمان تسویه، اعتبار باقی‌مانده و سابقه.',
  'admin.hedge.col.counterparty': 'همکار',
  'admin.hedge.col.effectivePrice': 'قیمت مؤثر هر گرم',
  'admin.hedge.col.available': 'حجم آماده',
  'admin.hedge.col.settlement': 'تسویه',
  'admin.hedge.col.headroom': 'اعتبار باقی‌مانده',
  'admin.hedge.col.share': 'سهم پیشنهادی',
  'admin.hedge.record': 'ثبت معامله پوشش',
  'admin.hedge.limits': 'سقف‌های ریسک',
  'admin.hedge.limitsNote': 'رد شدن از هر سقف، نوار بالای میز را قرمز و تأیید خودکار را متوقف می‌کند.',
  'admin.hedge.maxLong': 'وضعیت باز بلند',
  'admin.hedge.maxShort': 'وضعیت باز کوتاه',
  'admin.hedge.maxValue': 'ارزش ریالی وضعیت باز',
  'admin.hedge.maxOpen': 'مدت باز ماندن',
  'admin.hedge.coinsInVault': 'سکه در گاوصندوق',
  'admin.hedge.companyOwned': 'متعلق به شرکت',
  'admin.hedge.trades': 'معاملات پوشش',
  'admin.hedge.tradesNote': 'هر معامله پوشش جدا از سفارش مشتری است و فقط با «تخصیص» به آن وصل می‌شود.',
  'admin.hedge.manual': 'معامله دستی',
  'admin.hedge.col.code': 'شماره',
  'admin.hedge.col.side': 'جهت',
  'admin.hedge.col.quantity': 'مقدار',
  'admin.hedge.col.price': 'قیمت هر واحد',
  'admin.hedge.col.cash': 'پایه نقدی',
  'admin.hedge.col.gold': 'پایه طلا',
  'admin.hedge.col.status': 'وضعیت',
  'admin.hedge.side.BUY': 'خرید از همکار',
  'admin.hedge.side.SELL': 'فروش به همکار',
  'admin.hedge.cash.PAID': 'پرداخت شد',
  'admin.hedge.cash.RECEIVED': 'دریافت شد',
  /** PROVISIONAL */
  'admin.hedge.cash.PENDING': 'در انتظار',
  /** PROVISIONAL */
  'admin.hedge.cash.CANCELLED': 'لغو شد',
  'admin.hedge.gold.PENDING_DELIVERY': 'در انتظار تحویل',
  'admin.hedge.gold.DELIVERED': 'تحویل شد',
  /** PROVISIONAL */
  'admin.hedge.gold.DISCREPANCY': 'اختلاف عیار',
  /** PROVISIONAL */
  'admin.hedge.gold.DISCREPANCY_SETTLED': 'اختلاف تسویه شد',
  /** PROVISIONAL */
  'admin.hedge.gold.CANCELLED': 'لغو شد',
  'admin.hedge.state.OPEN': 'باز',
  'admin.hedge.state.SETTLED': 'تسویه',
  'admin.hedge.state.DISCREPANCY': 'اختلاف · تسویه ریالی',
  /** PROVISIONAL */
  'admin.hedge.state.CANCELLED': 'لغو شد',
  /** PROVISIONAL */
  'admin.hedge.pay': 'پرداخت پایه نقدی',
  /** PROVISIONAL */
  'admin.hedge.receive': 'دریافت پایه نقدی',
  /** PROVISIONAL */
  'admin.hedge.cancel': 'لغو معامله',
  /** PROVISIONAL */
  'admin.hedge.purpose': 'هدف معامله',
  /** PROVISIONAL */
  'admin.hedge.purpose.BAND_REBALANCE': 'بازگشت به محدوده',
  /** PROVISIONAL */
  'admin.hedge.purpose.B2B_FILL': 'پشت‌به‌پشت',
  /** PROVISIONAL */
  'admin.hedge.purpose.COIN_REBALANCE': 'تنظیم سکه',
  /** PROVISIONAL */
  'admin.hedge.purpose.OTHER': 'سایر',
  /** PROVISIONAL */
  'admin.hedge.form.quantity': 'مقدار (میلی‌گرم یا سکه)',
  /** PROVISIONAL */
  'admin.hedge.form.price': 'قیمت توافقی (تومان هر گرم یا سکه)',
  /** PROVISIONAL */
  'admin.hedge.form.serverComputes': 'مبلغ پایه نقدی و کارمزد را سرور محاسبه می‌کند.',
  /** PROVISIONAL */
  'admin.hedge.proposal': 'پیشنهاد تقسیم بین همکاران',
  /** PROVISIONAL */
  'admin.hedge.rank': 'رتبه‌بندی',
  /** PROVISIONAL */
  'admin.hedge.policy.BACK_TO_BACK': 'پشت‌به‌پشت',
  /** PROVISIONAL */
  'admin.hedge.policy.NET': 'محدوده خالص',
  /** PROVISIONAL */
  'admin.hedge.unfilled': 'پوشش‌داده‌نشده',
  /** PROVISIONAL */
  'admin.hedge.netReason': 'دلیل معامله خالص بالای آستانه',
  /** PROVISIONAL */
  'admin.hedge.ineligible': 'خارج از رتبه‌بندی',
  // Phase 5 slice 4d — AdminReconcile
  'admin.reconcile': 'تطبیق روزانه',
  'admin.reconcile.intro': 'هر شب دفتر کل با بانک، گاوصندوق و همکاران مقایسه می‌شود. هر اختلاف فقط با سند اصلاحی و تأیید دوم بسته می‌شود.',
  'admin.reconcile.reconciledOf': 'از ۴ تطبیق‌شده',
  'admin.reconcile.day': 'روز تطبیق',
  'admin.reconcile.yesterday': 'دیروز',
  'admin.reconcile.closeDay': 'بستن روز',
  'admin.reconcile.closeDayBlocked': 'تا مغایرت باز هست، روز بسته نمی‌شود',
  'admin.reconcile.matched': 'تطبیق شد',
  'admin.reconcile.mismatch': 'مغایرت',
  'admin.reconcile.difference': 'اختلاف',
  'admin.reconcile.card.bank': 'وجوه مشتریان ↔ بانک',
  'admin.reconcile.card.gold': 'طلای دفتر کل ↔ شمارش گاوصندوق',
  'admin.reconcile.card.coins': 'سکه دفتر کل ↔ شمارش',
  'admin.reconcile.card.counterparties': 'طلب و بدهی همکاران',
  'admin.reconcile.liabilities': 'تعهد ریالی به مشتریان',
  'admin.reconcile.customerFundsBank': 'مانده حساب وجوه مشتریان',
  'admin.reconcile.perLedger': 'طبق دفتر کل',
  'admin.reconcile.counted': 'شمارش',
  'admin.reconcile.counterpartyStatement': 'صورت‌حساب همکاران',
  'admin.reconcile.openCases': 'مغایرت‌های باز',
  'admin.reconcile.col.item': 'مورد',
  'admin.reconcile.col.source': 'منبع',
  'admin.reconcile.col.amount': 'مقدار',
  'admin.reconcile.col.action': 'اقدام',
  'admin.reconcile.source.bank': 'بانک',
  'admin.reconcile.source.vault': 'گاوصندوق',
  'admin.reconcile.source.counterparties': 'همکاران',
  'admin.reconcile.action.correct': 'سند اصلاحی',
  'admin.reconcile.action.match': 'تطبیق دستی',
  'admin.reconcile.pastDays': 'روزهای گذشته',
  'admin.reconcile.col.day': 'روز',
  'admin.reconcile.col.checker': 'تأییدکننده',
  'admin.reconcile.cellOk': 'تطبیق',
  'admin.reconcile.closedSuffix': 'بسته شد',
  'admin.reconcile.statements': 'صورت‌حساب بانک',
  'admin.reconcile.lastUpload': 'آخرین بارگذاری',
  'admin.reconcile.matchedRows': 'ردیف‌های تطبیق‌خورده',
  'admin.reconcile.unmatchedRows': 'بدون ردیف متناظر',
  'admin.reconcile.rowsUnit': 'ردیف',
  'admin.reconcile.upload': 'بارگذاری صورت‌حساب',
  'admin.reconcile.unit.IRR': 'تومان',
  'admin.reconcile.unit.XAU750_MG': 'گرم',
  'admin.reconcile.unit.EMAMI_PC': 'عدد',
  /** PROVISIONAL */
  'admin.reconcile.source.ledger': 'دفتر کل',
  /** PROVISIONAL */
  'admin.reconcile.closeDayHint': 'بستن روز با تأیید دوم یک همکار دیگر انجام می‌شود.',
  /** PROVISIONAL */
  'admin.reconcile.sentForApproval': 'برای تأیید دوم ارسال شد.',
  /** PROVISIONAL */
  'admin.reconcile.run': 'اجرای دوباره تطبیق',
  /** PROVISIONAL */
  'admin.reconcile.empty': 'هنوز روزی تطبیق نشده است. تطبیق هر شب ساعت ۰۰:۳۰ اجرا می‌شود.',
  /** PROVISIONAL */
  'admin.reconcile.state.OPEN': 'باز',
  /** PROVISIONAL */
  'admin.reconcile.state.RECONCILED': 'تطبیق‌شده، آماده بستن',
  /** PROVISIONAL */
  'admin.reconcile.state.CLOSE_REQUESTED': 'در انتظار تأیید بستن',
  /** PROVISIONAL */
  'admin.reconcile.state.CLOSED': 'بسته شد',
  /** PROVISIONAL */
  'admin.reconcile.notDue': 'شمارش لازم نبود',
  /** PROVISIONAL */
  'admin.reconcile.noCount': 'شمارش ثبت نشده',
  /** PROVISIONAL */
  'admin.reconcile.noSnapshot': 'مانده‌ها هنوز ثبت نشده‌اند',
  /** PROVISIONAL */
  'admin.reconcile.noCounterparties': 'طلب یا بدهی بازی با همکاران نیست.',
  /** PROVISIONAL */
  'admin.reconcile.notStated': 'ثبت نشده',
  /** PROVISIONAL */
  'admin.reconcile.enterStatement': 'ثبت صورت‌حساب همکار',
  /** PROVISIONAL */
  'admin.reconcile.statedNet': 'مانده اعلامی همکار (مثبت: طلب ما، منفی: بدهی ما)',
  /** PROVISIONAL */
  'admin.reconcile.counterparty': 'همکار',
  /** PROVISIONAL */
  'admin.reconcile.unitLabel': 'واحد',
  /** PROVISIONAL */
  'admin.reconcile.owedToUs': 'طلب',
  /** PROVISIONAL */
  'admin.reconcile.weOwe': 'بدهی',
  /** PROVISIONAL */
  'admin.reconcile.noOpenCases': 'مغایرت بازی برای این روز نیست.',
  /** PROVISIONAL */
  'admin.reconcile.carriedUntil': 'منتقل به بعد تا',
  /** PROVISIONAL */
  'admin.reconcile.overdue': 'سررسید گذشته؛ بستن روز را متوقف می‌کند',
  /** PROVISIONAL */
  'admin.reconcile.otherBlockers': 'موارد باز دیگر که بستن را متوقف می‌کنند',
  /** PROVISIONAL */
  'admin.reconcile.blocker.overdueCarried': 'مورد منتقل‌شده با سررسید گذشته',
  /** PROVISIONAL */
  'admin.reconcile.blocker.ledgerFindings': 'یافته باز بررسی دفتر کل',
  /** PROVISIONAL */
  'admin.reconcile.blocker.inventoryItems': 'مغایرت باز موجودی',
  /** PROVISIONAL */
  'admin.reconcile.action.carry': 'انتقال به روز بعد',
  /** PROVISIONAL */
  'admin.reconcile.action.transfer': 'تسویه با انتقال',
  /** PROVISIONAL */
  'admin.reconcile.counter': 'طرف سند',
  /** PROVISIONAL */
  'admin.reconcile.counter.suspense': 'حساب معلق (تا روشن شدن مبدأ)',
  /** PROVISIONAL */
  'admin.reconcile.counter.expenses': 'هزینه (کارمزد و هزینه بانکی)',
  /** PROVISIONAL */
  'admin.reconcile.correctHint': 'مبلغ سند از خود مغایرت برداشته می‌شود و پس از تأیید دوم ثبت می‌شود.',
  /** PROVISIONAL */
  'admin.reconcile.note': 'توضیح',
  /** PROVISIONAL */
  'admin.reconcile.expectedBy': 'تا روز',
  /** PROVISIONAL */
  'admin.reconcile.noCandidates': 'حرکتی با همین مبلغ و جهت در این حساب پیدا نشد.',
  /** PROVISIONAL */
  'admin.reconcile.transferPick': 'انتقال اجراشده پس از این روز',
  /** PROVISIONAL */
  'admin.reconcile.noTransfers': 'انتقال اجراشده مناسبی پس از این روز نیست.',
  /** PROVISIONAL */
  'admin.balance.title': 'مانده‌ی بانک در پایان {day}',
  /** PROVISIONAL */
  'admin.balance.text': 'موبایل‌بانک را باز کنید و گردش این روز را ببینید. ردیف‌هایی که بانک نشان می‌دهد علامت‌دار بماند؛ بقیه را بردارید.',
  /** PROVISIONAL */
  'admin.balance.save': 'ثبت مانده',
  /** PROVISIONAL */
  'admin.balance.saved': 'مانده‌ی روز ثبت شد.',
  /** PROVISIONAL */
  'admin.balance.open': 'ثبت مانده‌ی روز',
  /** PROVISIONAL */
  'admin.balance.recorded': 'مانده‌ی بانک در پایان این روز',
  /** PROVISIONAL */
  'admin.balance.rial': 'ریال',
  /** PROVISIONAL */
  'admin.balance.opening': 'مانده‌ی اول روز (ریال)',
  /** PROVISIONAL */
  'admin.balance.openingHint': 'فقط برای بار اول؛ از روز بعد، مانده‌ی ثبت‌شده‌ی قبلی استفاده می‌شود.',
  /** PROVISIONAL */
  'admin.balance.from': 'مانده‌ی قبلی: {amount} · {time}',
  /** PROVISIONAL */
  'admin.balance.none': 'در این روز حرکتی برای این حساب ثبت نشده است.',
  /** PROVISIONAL */
  'admin.balance.lines': 'ثبت‌شده در این روز',
  /** PROVISIONAL */
  'admin.balance.later': 'بعد از این روز ثبت شده؛ فقط اگر بانک در همین روز نشان می‌دهد',
  /** PROVISIONAL */
  'admin.balance.in': 'ورود',
  /** PROVISIONAL */
  'admin.balance.out': 'خروج',
  /** PROVISIONAL */
  'admin.balance.kind.deposit': 'واریز مشتری',
  /** PROVISIONAL */
  'admin.balance.kind.withdrawal': 'برداشت مشتری',
  /** PROVISIONAL */
  'admin.balance.kind.treasury_transfer': 'انتقال بین حساب‌ها',
  /** PROVISIONAL */
  'admin.balance.kind.expense': 'هزینه',
  /** PROVISIONAL */
  'admin.balance.kind.capital_movement': 'سرمایه',
  /** PROVISIONAL */
  'admin.balance.kind.hedge_cash_leg': 'تسویه با همکار',
  /** PROVISIONAL */
  'admin.balance.kind.bank_line': 'واریز بدون رسید',
  /** PROVISIONAL */
  'admin.balance.addOther': 'ردیفی که فقط بانک دارد',
  /** PROVISIONAL */
  'admin.balance.other': 'ردیف بانک {n}',
  /** PROVISIONAL */
  'admin.balance.otherHint': 'مثل کارمزد یا واریز ناشناس. این ردیف‌ها مغایرت می‌شوند تا نفر دوم سند اصلاحی را تأیید کند.',
  /** PROVISIONAL */
  'admin.balance.direction': 'ورود یا خروج',
  /** PROVISIONAL */
  'admin.balance.tracking': 'پیگیری (اختیاری)',
  /** PROVISIONAL */
  'admin.balance.remove': 'حذف این ردیف',
  /** PROVISIONAL */
  'admin.balance.closing': 'مانده‌ی پایان روز در موبایل‌بانک (ریال)',
  /** PROVISIONAL */
  'admin.balance.closingHint': 'مانده‌ی بعد از آخرین تراکنش همان روز، نه موجودی الان.',
  /** PROVISIONAL */
  'admin.balance.agrees': 'مانده با ردیف‌ها می‌خواند.',
  /** PROVISIONAL */
  'admin.balance.more': 'بانک {amount} بیشتر نشان می‌دهد',
  /** PROVISIONAL */
  'admin.balance.less': 'بانک {amount} کمتر نشان می‌دهد',
  /** PROVISIONAL */
  'admin.balance.expected': 'با ردیف‌های علامت‌دار باید {amount} باشد.',
  /** PROVISIONAL */
  'admin.balance.moreHint': 'شاید واریزی هنوز ثبت نشده یا برداشتی در بانک انجام نشده است.',
  /** PROVISIONAL */
  'admin.balance.lessHint': 'شاید واریزی که تأیید شده به بانک نرسیده یا کارمزدی کم شده است.',
  /** PROVISIONAL */
  'admin.balance.err.STATEMENT_PERIOD_OVERLAP': 'مانده‌ی این حساب برای این روز قبلاً ثبت شده است.',
  /** PROVISIONAL */
  'admin.balance.err.RECONCILIATION_TOO_EARLY': 'این روز هنوز تمام نشده است.',
  /** PROVISIONAL */
  'admin.balance.err.STATEMENT_INVALID': 'مانده با ردیف‌ها نمی‌خواند. چیزی ثبت نشد.',
  /** PROVISIONAL */
  'admin.balance.err.DUPLICATE_TRACKING_NUMBER': 'شماره پیگیری یکی از ردیف‌ها قبلاً برای این حساب ثبت شده است.',
  /** PROVISIONAL */
  'admin.balance.err.ILLEGAL_STATE': 'در این فاصله حرکت‌ها تغییر کرده است. پنجره را ببندید و دوباره باز کنید.',
  /** PROVISIONAL */
  'admin.reconcile.hint.VAULT_COUNT_MISSING': 'شمارش را در خزانه ثبت کنید',
  /** PROVISIONAL */
  'admin.reconcile.hint.COUNTERPARTY_STATEMENT_MISSING': 'صورت‌حساب همکار را ثبت کنید',
  /** PROVISIONAL */
  'admin.reconcile.hint.LEDGER_SNAPSHOT_DIFF': 'به تیم فنی اطلاع دهید',
  /** PROVISIONAL */
  'admin.reconcile.hint.BANK_UNMATCHED_JOURNAL': 'منتظر ردیف صورت‌حساب بعدی',
  /** PROVISIONAL */
  'admin.reconcile.hint.unattributed': 'سندی بدون معامله پوشش؛ به تیم فنی اطلاع دهید',
  /** PROVISIONAL */
  'admin.reconcile.kind.BANK_UNMATCHED_LINE': 'ردیف صورت‌حساب بدون سند',
  /** PROVISIONAL */
  'admin.reconcile.kind.BANK_UNMATCHED_JOURNAL': 'در صورت‌حساب نیست',
  /** PROVISIONAL */
  'admin.reconcile.kind.BANK_BALANCE_DIFF': 'اختلاف مانده بانک با دفتر کل',
  /** PROVISIONAL */
  'admin.reconcile.kind.BANK_STATEMENT_MISSING': 'مانده‌ی بانک این روز ثبت نشده',
  /** PROVISIONAL */
  'admin.reconcile.kind.SEGREGATION_SHORTFALL': 'کسری حساب وجوه مشتریان',
  /** PROVISIONAL */
  'admin.reconcile.kind.SEGREGATION_EXCESS': 'مازاد حساب وجوه مشتریان',
  /** PROVISIONAL */
  'admin.reconcile.kind.VAULT_COUNT_MISSING': 'شمارش گاوصندوق انجام نشده',
  /** PROVISIONAL */
  'admin.reconcile.kind.LEDGER_SNAPSHOT_DIFF': 'اختلاف در مانده‌های دفتر کل',
  /** PROVISIONAL */
  'admin.reconcile.kind.COUNTERPARTY_DIFF': 'اختلاف با صورت‌حساب همکار',
  /** PROVISIONAL */
  'admin.reconcile.kind.COUNTERPARTY_STATEMENT_MISSING': 'صورت‌حساب همکار ثبت نشده',
  /** PROVISIONAL */
  'admin.reconcile.journal.DEPOSIT': 'واریز مشتری',
  /** PROVISIONAL */
  'admin.reconcile.journal.WITHDRAWAL_PAID': 'پرداخت برداشت',
  /** PROVISIONAL */
  'admin.reconcile.journal.EXPENSE': 'هزینه',
  /** PROVISIONAL */
  'admin.reconcile.journal.TREASURY_TRANSFER': 'انتقال بین حساب‌ها',
  /** PROVISIONAL */
  'admin.reconcile.journal.CAPITAL_INJECTION': 'افزایش سرمایه',
  /** PROVISIONAL */
  'admin.reconcile.journal.CAPITAL_WITHDRAWAL': 'برداشت سرمایه',
  /** PROVISIONAL */
  'admin.reconcile.journal.HEDGE_CASH_PAY': 'پرداخت به همکار',
  /** PROVISIONAL */
  'admin.reconcile.journal.HEDGE_CASH_RECEIVE': 'دریافت از همکار',
  /** PROVISIONAL */
  'admin.reconcile.movement.withdrawal': 'برداشت مشتری',
  /** PROVISIONAL */
  'admin.reconcile.movement.treasury_transfer': 'انتقال بین حساب‌ها',
  /** PROVISIONAL */
  'admin.reconcile.movement.expense': 'هزینه',
  /** PROVISIONAL */
  'admin.reconcile.movement.capital_movement': 'جابه‌جایی سرمایه',
  /** PROVISIONAL */
  'admin.reconcile.movement.hedge_cash_leg': 'پرداخت یا دریافت همکار',
  /** PROVISIONAL */
  'admin.reconcile.upload.account': 'حساب',
  /** PROVISIONAL */
  'admin.reconcile.upload.from': 'از روز',
  /** PROVISIONAL */
  'admin.reconcile.upload.to': 'تا پایان روز',
  /** PROVISIONAL */
  'admin.reconcile.upload.opening': 'مانده ابتدای دوره (ریال)',
  /** PROVISIONAL */
  'admin.reconcile.upload.closing': 'مانده پایان دوره (ریال)',
  /** PROVISIONAL */
  'admin.reconcile.upload.file': 'فایل CSV صورت‌حساب',
  /** PROVISIONAL */
  'admin.reconcile.noStatement': 'هنوز بارگذاری نشده',
  /** PROVISIONAL */
  'admin.reconcile.inputUnit.IRR': 'تومان',
  /** PROVISIONAL */
  'admin.reconcile.inputUnit.XAU750_MG': 'میلی‌گرم',
  /** PROVISIONAL */
  'admin.reconcile.inputUnit.EMAMI_PC': 'عدد',
  'admin.finance': 'مالی و حسابداری',
  'admin.finance.intro': 'درآمد به تومان و سرمایه به گرم. «معادل طلایی» فقط اندازه‌گیری است؛ رشد واقعی گرم‌ها با خرید و تحویل طلا رخ می‌دهد.',
  /** PROVISIONAL */
  'admin.finance.toToday': 'تا امروز',
  'admin.finance.lastThreeMonths': 'سه ماه اخیر',
  'admin.finance.export': 'خروجی برای حسابدار',
  /** PROVISIONAL */
  'admin.finance.toman': 'تومان',
  'admin.finance.grams': 'گرم',
  'admin.finance.kpi.spread': 'درآمد اسپرد',
  'admin.finance.kpi.commission': 'درآمد کارمزد',
  'admin.finance.kpi.commissionHint': 'جدا به مشتری نمایش داده می‌شود',
  'admin.finance.kpi.expenses': 'هزینه‌های عملیاتی',
  'admin.finance.kpi.expensesHint': 'حقوق، اجاره، بیمه، پیامک',
  'admin.finance.kpi.net': 'نتیجه خالص پیش از مالیات',
  'admin.finance.kpi.taxReserve': 'ذخیره مالیات:',
  /** PROVISIONAL */
  'admin.finance.kpi.taxAwaiting': 'در انتظار نرخ مالیات',
  'admin.finance.kpi.goldEquivalent': 'معادل طلایی نتیجه خالص',
  'admin.finance.kpi.goldEquivalentHint': 'اندازه‌گیری است، نه طلای واقعی',
  /** PROVISIONAL */
  'admin.finance.kpi.noMid': 'قیمتی منتشر نشده است',
  'admin.finance.kpi.goldAcquired': 'طلای واقعاً خریداری‌شده',
  'admin.finance.kpi.goldAcquiredHint': 'تحویل‌گرفته و ثبت‌شده در گاوصندوق',
  'admin.finance.kpi.companyGold': 'طلای متعلق به شرکت',
  /** PROVISIONAL */
  'admin.finance.kpi.companyGoldStart': 'شروع دوره:',
  /** PROVISIONAL */
  'admin.finance.kpi.ofIncome': 'درآمد',
  'admin.finance.sources': 'منابع درآمد',
  'admin.finance.source.spread': 'اسپرد معاملات مشتری',
  'admin.finance.source.commission': 'کارمزد معاملات',
  'admin.finance.source.improvement': 'بهبود قیمت در معامله با همکاران',
  'admin.finance.source.delivery': 'کارمزد تحویل فیزیکی',
  /** PROVISIONAL */
  /** PROVISIONAL */
  'admin.finance.source.counterpartyFees': 'کارمزد پرداختی به همکاران (جدا از نتیجه)',
  /** PROVISIONAL */
  'admin.finance.source.hedgesWithoutMid': 'معامله پوشش بدون قیمت مرجع',
  /** PROVISIONAL */
  'admin.finance.wac': 'میانگین موزون بهای موجودی',
  /** PROVISIONAL */
  'admin.finance.wac.position': 'موجودی شرکت',
  /** PROVISIONAL */
  'admin.finance.wac.basis': 'بهای تمام‌شده',
  /** PROVISIONAL */
  'admin.finance.wac.average.XAU750_MG': 'میانگین هر گرم',
  /** PROVISIONAL */
  'admin.finance.wac.average.EMAMI_PC': 'میانگین هر سکه',
  /** PROVISIONAL */
  'admin.finance.wac.realised': 'سود تحقق‌یافته در دوره',
  /** PROVISIONAL */
  'admin.finance.wac.unrealised': 'سود تحقق‌نیافته به قیمت پایان دوره',
  /** PROVISIONAL */
  'admin.finance.wac.unpriced': 'آورده سهامداران بدون قیمت منتشرشده (با بهای صفر)',
  /** PROVISIONAL */
  'admin.finance.wac.readOnly': 'فقط گزارش است و در دفتر کل ثبت نمی‌شود.',
  /** PROVISIONAL */
  'admin.finance.wac.unit.XAU750_MG': 'طلای ۱۸ عیار',
  /** PROVISIONAL */
  'admin.finance.wac.unit.EMAMI_PC': 'سکه امامی',
  'admin.finance.journals': 'آخرین اسناد',
  'admin.finance.ledger': 'دفتر کل',
  'admin.finance.col.number': 'سند',
  'admin.finance.col.time': 'زمان',
  'admin.finance.col.description': 'شرح',
  'admin.finance.col.amount': 'مبلغ',
  'admin.finance.col.actor': 'ثبت',
  'admin.finance.actor.system': 'سیستم',
  /** PROVISIONAL */
  'admin.finance.actor.customer': 'مشتری',
  /** PROVISIONAL */
  'admin.finance.older': 'اسناد قدیمی‌تر',
  /** PROVISIONAL */
  'admin.finance.noJournals': 'هنوز سندی ثبت نشده است.',
  /** PROVISIONAL */
  'admin.finance.reversal': 'برگشت:',
  /** PROVISIONAL */
  'admin.finance.journal.ORDER_BUY_COMPLETED': 'خرید مشتری',
  /** PROVISIONAL */
  'admin.finance.journal.ORDER_SELL_COMPLETED': 'فروش مشتری',
  /** PROVISIONAL */
  'admin.finance.journal.DEPOSIT': 'تأیید واریز',
  /** PROVISIONAL */
  'admin.finance.journal.WITHDRAWAL_PAID': 'پرداخت برداشت',
  /** PROVISIONAL */
  'admin.finance.journal.TREASURY_TRANSFER': 'انتقال بین حساب‌های شرکت',
  /** PROVISIONAL */
  'admin.finance.journal.EXPENSE': 'پرداخت هزینه',
  /** PROVISIONAL */
  'admin.finance.journal.CAPITAL_INJECTION': 'افزایش سرمایه',
  /** PROVISIONAL */
  'admin.finance.journal.CAPITAL_WITHDRAWAL': 'برداشت سرمایه',
  /** PROVISIONAL */
  'admin.finance.journal.CORRECTING_JOURNAL': 'سند اصلاحی',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_TRADE_OPEN': 'معامله پوشش',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_CASH_PAY': 'پرداخت به همکار',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_CASH_RECEIVE': 'دریافت از همکار',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_GOLD_RECEIVE': 'تحویل طلا از همکار',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_GOLD_DELIVER': 'تحویل طلا به همکار',
  /** PROVISIONAL */
  'admin.finance.journal.HEDGE_DISCREPANCY_SETTLE': 'تسویه اختلاف عیار',
  /** PROVISIONAL */
  'admin.finance.journal.INVENTORY_INTAKE': 'ورود به گاوصندوق',
  'admin.finance.journal.DELIVERY_BOOK': 'رزرو تحویل فیزیکی و کارمزد',
  'admin.finance.journal.DELIVERY_HANDOVER': 'تحویل فیزیکی در گالری',
  'admin.finance.profitToGold': 'تبدیل درآمد به طلا',
  'admin.finance.profitToGold.rule': 'قاعده',
  'admin.finance.profitToGold.ruleText': 'نتیجه خالص پس از ذخیره مالیات',
  'admin.finance.profitToGold.period': 'دوره',
  'admin.finance.profitToGold.monthly': 'ماهانه',
  'admin.finance.profitToGold.amount': 'مبلغ قابل تبدیل',
  /** PROVISIONAL */
  'admin.finance.profitToGold.amountAwaiting': 'پس از تعیین نرخ مالیات',
  'admin.finance.profitToGold.proposal': 'پیشنهاد',
  'admin.finance.profitToGold.note': 'گرم‌ها فقط وقتی به سرمایه اضافه می‌شوند که طلا تحویل، عیارسنجی و در گاوصندوق ثبت شود.',
  'admin.finance.profitToGold.create': 'ساخت پیشنهاد خرید',
  /** PROVISIONAL */
  'admin.finance.profitToGold.disabled': 'تا تعیین نرخ مالیات غیرفعال است.',
  'admin.finance.policies': 'سیاست‌های خزانه',
  'admin.finance.policies.edit': 'ویرایش',
  'admin.finance.policies.minGold': 'حداقل طلای شرکت',
  'admin.finance.policies.target': 'هدف و محدوده',
  'admin.finance.policies.freeLiquidity': 'حداقل نقدینگی آزاد',
  'admin.finance.policies.surplus': 'طلای مازاد',
  'admin.finance.policies.surplusRule': 'پیشنهاد فروش به تصمیم مدیر',
  /** PROVISIONAL */
  'admin.finance.policies.profitShare': 'سهم تبدیل درآمد به طلا',
  /** PROVISIONAL */
  'admin.finance.policies.pending': 'در انتظار تأیید دوم',
  /** PROVISIONAL */
  'admin.finance.policies.sent': 'تغییر برای تأیید دوم ارسال شد.',
  /** PROVISIONAL */
  'admin.finance.policies.submit': 'ارسال برای تأیید دوم',
  /** PROVISIONAL */
  'admin.finance.policies.editHint': 'هر تغییر پس از تأیید شخص دیگری اعمال می‌شود.',
  /** PROVISIONAL */
  'admin.finance.policies.field.minCompanyGoldMg': 'حداقل طلای شرکت (میلی‌گرم)',
  /** PROVISIONAL */
  'admin.finance.policies.field.freeLiquidityToman': 'حداقل نقدینگی آزاد (تومان)',
  /** PROVISIONAL */
  'admin.finance.policies.field.profitToGoldPpm': 'سهم تبدیل به طلا (ppm، ۱٬۰۰۰٬۰۰۰ = ۱۰۰٪)',
  /** PROVISIONAL */
  'admin.finance.policies.field.targetMg': 'هدف طلای شرکت (میلی‌گرم)',
  /** PROVISIONAL */
  'admin.finance.policies.field.bandMg': 'محدوده مجاز (میلی‌گرم)',
  'admin.finance.segregation': 'تفکیک وجوه',
  'admin.finance.segregation.customerFunds': 'حساب وجوه مشتریان',
  'admin.finance.segregation.liabilities': 'تعهد ریالی به مشتریان',
  'admin.finance.segregation.operating': 'حساب عملیاتی شرکت',
  'admin.finance.segregation.blocked': 'خرید طلای شرکت از حساب وجوه مشتریان مسدود است.',
  // AdminReports (Phase 5 slice 6a, P5-31)
  'admin.reports': 'گزارش‌ها',
  'admin.reports.intro': 'روند معاملات، مشتریان و تصمیم‌های میز؛ همراه با گزارش‌های آماده برای حسابدار و مدیریت.',
  'admin.reports.range': 'بازه گزارش',
  'admin.reports.range.d14': '۱۴ روز اخیر',
  'admin.reports.range.d30': '۳۰ روز اخیر',
  'admin.reports.range.ytd': 'از ابتدای سال',
  'admin.reports.volume': 'حجم معاملات طلا',
  'admin.reports.bucket': 'فیلتر',
  'admin.reports.bucket.day': 'روزانه',
  'admin.reports.bucket.week': 'هفتگی',
  'admin.reports.bucket.month': 'ماهانه',
  'admin.reports.customerBuy': 'خرید مشتریان',
  'admin.reports.customerSell': 'فروش مشتریان',
  'admin.reports.grams': 'گرم',
  'admin.reports.until': 'تا',
  /** PROVISIONAL */
  'admin.reports.volumeEmpty': 'در این بازه معامله طلایی تکمیل نشده است.',
  'admin.reports.rejections': 'نرخ رد میز به تفکیک دلیل و جهت',
  'admin.reports.rejectionsHint': 'اگر رد فقط وقتی رخ دهد که به نفع مشتری است، اینجا دیده می‌شود.',
  'admin.reports.col.reason': 'دلیل',
  'admin.reports.col.buy': 'خرید مشتری',
  'admin.reports.col.sell': 'فروش مشتری',
  'admin.reports.col.share': 'سهم',
  'admin.reports.reason.PRICE_MOVE': 'جابه‌جایی قیمت بیش از حد مجاز',
  'admin.reports.reason.CAPACITY_OR_LIQUIDITY': 'ظرفیت یا نقدینگی کافی نیست',
  'admin.reports.reason.ACCOUNT_RESTRICTION': 'محدودیت حساب یا مغایرت',
  'admin.reports.reason.SUSPECTED_FRAUD': 'مشکوک به تقلب',
  /** PROVISIONAL */
  'admin.reports.reason.OTHER': 'سایر',
  'admin.reports.reason.EXPIRED': 'منقضی (پایان مهلت)',
  'admin.reports.total': 'جمع',
  'admin.reports.ofOrders': 'سفارش‌ها',
  'admin.reports.topCustomers': 'مشتریان پرحجم این ماه',
  'admin.reports.topCustomersShort': 'مشتریان پرحجم',
  'admin.reports.topCustomersHint': 'برای گزارش‌دهی و پایش ضدپول‌شویی',
  'admin.reports.col.customer': 'مشتری',
  /** PROVISIONAL: whole Toman instead of the design's millions (P5-31) */
  'admin.reports.col.volume': 'حجم (تومان)',
  'admin.reports.col.trades': 'معاملات',
  /** PROVISIONAL */
  'admin.reports.unnamed': 'بدون نام',
  /** PROVISIONAL */
  'admin.reports.topEmpty': 'این ماه معامله‌ای تکمیل نشده است.',
  'admin.reports.growth': 'رشد مشتریان',
  'admin.reports.growthHint': 'تعداد کل حساب‌ها',
  'admin.reports.customers': 'مشتریان',
  // Ready reports (slice 6b, P5-32)
  'admin.reports.ready': 'گزارش‌های آماده',
  'admin.reports.download': 'دانلود',
  'admin.reports.made': 'گزارش ساخته شد',
  /** PROVISIONAL */
  'admin.reports.lastMade': 'آخرین فایل:',
  /** PROVISIONAL */
  'admin.reports.phase6': 'از فاز ۶',
  'admin.reports.file.DAILY_TRADES': 'گزارش روزانه معاملات',
  'admin.reports.file.FEES': 'کارمزد و مالیات بر ارزش افزوده',
  'admin.reports.file.INVENTORY_COVERAGE': 'موجودی و پوشش طلا',
  'admin.reports.file.DEPOSITS_WITHDRAWALS': 'واریز و برداشت',
  'admin.reports.file.PHYSICAL_DELIVERY': 'تحویل فیزیکی',
  'admin.reports.file.STAFF_ACTIVITY': 'فعالیت کارکنان',
  'admin.reports.schedule.DAILY_TRADES': 'هر شب ۲۳:۳۰ · اکسل',
  'admin.reports.schedule.FEES': 'ماهانه · برای حسابدار',
  'admin.reports.schedule.INVENTORY_COVERAGE': 'روزانه · پس از شمارش',
  'admin.reports.schedule.DEPOSITS_WITHDRAWALS': 'روزانه · با کد پیگیری بانک',
  'admin.reports.schedule.PHYSICAL_DELIVERY': 'ماهانه',
  'admin.reports.schedule.STAFF_ACTIVITY': 'هفتگی',
  // ---- Phase 6 slice d — AdminSupport.dc.html; settings content section is PROVISIONAL (P6-35)
  'admin.set.nav.support': 'پشتیبانی و محتوا',
  'admin.set.sup.caption': 'آنچه مشتری در صفحه پشتیبانی می‌بیند. خانه‌های خالی به مشتری نشان داده نمی‌شوند.',
  'admin.set.sup.phone': 'شماره تماس پشتیبانی',
  'admin.set.sup.phone.hint': 'کارت «تماس تلفنی» فقط وقتی شماره وارد شده باشد نمایش داده می‌شود.',
  'admin.set.sup.hours': 'ساعت پاسخ‌گویی، مثلاً شنبه تا پنجشنبه ۹ تا ۱۷',
  'admin.set.sup.tradingHours': 'ساعات رسمی معامله',
  'admin.set.sup.tradingHours.hint': 'پاسخ سؤال «ساعات معامله چیست؟»',
  'admin.set.sup.goldStorage': 'محل نگهداری طلای مشتریان',
  'admin.set.sup.goldStorage.hint': 'پاسخ رسمی سؤال «طلای خریداری‌شده کجا نگهداری می‌شود؟»',
  'admin.set.sup.terms': 'قوانین و مقررات',
  'admin.set.sup.terms.hint': 'متن کامل؛ در صفحه «قوانین و مقررات» نمایش داده می‌شود.',
  'admin.set.sup.privacy': 'حریم خصوصی',
  'admin.set.sup.privacy.hint': 'متن کامل؛ در صفحه «حریم خصوصی» نمایش داده می‌شود.',
  'admin.sup.subtitle': 'پیام‌های مشتریان از اپ. هر تیکت به سفارش، واریز یا برداشت مربوط وصل است تا پاسخ بدون جست‌وجو داده شود.',
  'admin.sup.canned': 'پاسخ‌های آماده',
  'admin.sup.kpi.open': 'تیکت باز',
  'admin.sup.kpi.overdue': '{n} مورد بیش از مهلت',
  /** PROVISIONAL */
  'admin.sup.kpi.inTime': 'همه در مهلت',
  'admin.sup.kpi.first': 'میانگین اولین پاسخ',
  'admin.sup.kpi.minutes': 'دقیقه',
  'admin.sup.kpi.target': 'هدف: {n} دقیقه',
  'admin.sup.kpi.closed': 'بسته‌شده امروز',
  /** PROVISIONAL — satisfaction is not collected yet (P6-39) */
  'admin.sup.kpi.closedHint': 'از ابتدای امروز',
  'admin.sup.list': 'تیکت‌ها',
  'admin.sup.filter': 'فیلتر',
  'admin.sup.tab.open': 'باز',
  'admin.sup.tab.mine': 'من',
  'admin.sup.tab.closed': 'بسته',
  /** PROVISIONAL */
  'admin.sup.search': 'جستجوی نام، عنوان یا شماره',
  'admin.sup.st.OPEN': 'باز',
  'admin.sup.st.OVERDUE': 'بیش از مهلت',
  'admin.sup.st.WAITING_CUSTOMER': 'منتظر مشتری',
  'admin.sup.st.CLOSED': 'بسته',
  'admin.sup.topic.TRADE': 'معامله',
  'admin.sup.topic.DEPOSIT': 'واریز',
  'admin.sup.topic.WITHDRAWAL': 'برداشت',
  'admin.sup.topic.KYC': 'احراز هویت',
  'admin.sup.topic.DELIVERY': 'تحویل',
  'admin.sup.topic.ACCOUNT': 'حساب',
  'admin.sup.topic.OTHER': 'سایر',
  'admin.sup.ago.minutes': '{n} دقیقه',
  'admin.sup.ago.hours': '{n} ساعت',
  'admin.sup.ago.hoursMinutes': '{h} ساعت {m} دقیقه',
  'admin.sup.ago.yesterday': 'دیروز',
  /** PROVISIONAL */
  'admin.sup.ago.now': 'همین حالا',
  'admin.sup.meta': '{name} · {level} · {topic} · مهلت پاسخ {hours} ساعت',
  'admin.sup.profile': 'پروفایل مشتری',
  'admin.sup.assign': 'واگذاری تیکت',
  'admin.sup.assignTo': 'واگذار به: {name}',
  /** PROVISIONAL */
  'admin.sup.unassigned': 'واگذار نشده',
  'admin.sup.me': 'من',
  /** PROVISIONAL */
  'admin.sup.assigned': 'تیکت واگذار شد',
  'admin.sup.replyLabel': 'پاسخ به مشتری',
  'admin.sup.replyTo': 'پاسخ به {name}…',
  'admin.sup.note': 'یادداشت داخلی',
  'admin.sup.noteToast': 'یادداشت داخلی؛ مشتری نمی‌بیند',
  'admin.sup.close': 'بستن تیکت',
  'admin.sup.send': 'ارسال پاسخ',
  'admin.sup.closed': 'تیکت بسته شد',
  'admin.sup.sent': 'پاسخ فرستاده شد؛ مشتری اعلان می‌گیرد',
  'admin.sup.cannedPut': 'پاسخ آماده در کادر قرار گرفت',
  /** PROVISIONAL */
  'admin.sup.empty': 'تیکتی در این فهرست نیست.',
  /** PROVISIONAL */
  'admin.sup.pick': 'یک تیکت را از فهرست انتخاب کنید.',
  /** PROVISIONAL */
  'admin.sup.closedNote': 'این تیکت بسته شده است؛ مشتری برای سؤال تازه تیکت جدید می‌فرستد.',
  /** PROVISIONAL */
  'admin.sup.forCustomer': 'فقط تیکت‌های یک مشتری',
  /** PROVISIONAL */
  'admin.sup.showAll': 'نمایش همه',
  'admin.sup.staffNote': '{name} · یادداشت داخلی',
  'admin.sup.link.order': 'سفارش',
  'admin.sup.link.deposit': 'واریز',
  'admin.sup.link.withdrawal': 'برداشت',
  'admin.sup.link.delivery': 'تحویل',
  /** PROVISIONAL — the ready-replies dialog */
  'admin.sup.cannedEmpty': 'هنوز پاسخ آماده‌ای ثبت نشده است.',
  'admin.sup.cannedAdd': 'افزودن پاسخ آماده',
  'admin.sup.cannedTitle': 'عنوان کوتاه',
  'admin.sup.cannedBody': 'متن پاسخ',
  'admin.sup.cannedActive': 'فعال',
  'admin.sup.cannedSave': 'ذخیره',
  'admin.sup.cannedSaved': 'پاسخ آماده ذخیره شد',
  'admin.sup.cannedHint': 'پاسخ‌های فعال زیر کادر پاسخ هر تیکت نمایش داده می‌شوند.',

  // ---- Phase 6 slice d, part 2 — AdminBroadcast.dc.html
  'admin.bc.subtitle': 'پیام به مشتریان از راه اعلان یا بنر خانه، همین حالا یا در زمان دلخواه.',
  'admin.bc.new': 'پیام جدید',
  'admin.bc.channel': 'کانال',
  'admin.bc.ch.IN_APP': 'اعلان درون‌برنامه',
  'admin.bc.ch.HOME_BANNER': 'بنر صفحه خانه',
  'admin.bc.ch.sms': 'پیامک (بعداً)',
  'admin.bc.ch.both': 'اعلان و پیامک (بعداً)',
  'admin.bc.chShort.IN_APP': 'اعلان',
  'admin.bc.chShort.HOME_BANNER': 'بنر خانه',
  'admin.bc.audience': 'گیرندگان',
  'admin.bc.aud.ALL': 'همه مشتریان',
  'admin.bc.aud.GOLD_HOLDERS': 'دارندگان طلا',
  'admin.bc.aud.LEVEL_3': 'سطح ۳',
  'admin.bc.aud.NO_RECENT_TRADE': 'بدون معامله در {n} روز',
  'admin.bc.audienceHint': 'مشتریان مسدود و کسانی که «اطلاعیه‌ها و اخبار» را خاموش کرده‌اند حساب نمی‌شوند.',
  'admin.bc.titleField': 'عنوان',
  'admin.bc.body': 'متن',
  'admin.bc.chars': '{n} نویسه از {max}',
  'admin.bc.when': 'زمان ارسال',
  'admin.bc.now': 'همین حالا',
  'admin.bc.later': 'زمان‌بندی…',
  'admin.bc.at': 'تاریخ و ساعت',
  'admin.bc.atBad': 'زمانی در آینده بنویسید؛ مانند ۱۴۰۵/۱۰/۰۱ ۱۸:۰۰',
  'admin.bc.recipients': '{n} گیرنده',
  'admin.bc.recipientsLater': '{n} گیرنده (اکنون؛ هنگام ارسال دوباره حساب می‌شود)',
  'admin.bc.send': 'ارسال پیام',
  'admin.bc.schedule': 'زمان‌بندی پیام',
  'admin.bc.confirmTitle': 'ارسال به {n} مشتری؟',
  'admin.bc.confirmText': 'پیام «{title}» همین حالا فرستاده می‌شود و برگشت‌پذیر نیست.',
  'admin.bc.sentToast': 'پیام فرستاده شد',
  'admin.bc.scheduledToast': 'پیام زمان‌بندی شد',
  'admin.bc.cancelledToast': 'پیام زمان‌بندی‌شده لغو شد',
  'admin.bc.list': 'ارسال‌شده‌ها',
  'admin.bc.listAria': 'پیام‌های ارسال‌شده',
  'admin.bc.opened': 'باز شده',
  'admin.bc.time': 'زمان',
  'admin.bc.scheduledFor': 'زمان‌بندی: {time}',
  'admin.bc.cancelled': 'لغو شد',
  'admin.bc.cancel': 'لغو ارسال',
  'admin.bc.empty': 'هنوز پیامی فرستاده نشده است.',
  'admin.bc.preview.IN_APP': 'پیش‌نمایش اعلان',
  'admin.bc.preview.HOME_BANNER': 'پیش‌نمایش بنر خانه',
  'admin.bc.previewTitle': 'عنوان پیام',
  'admin.bc.previewBody': 'متن پیام اینجا دیده می‌شود.',
  'admin.bc.bannerNote': 'تا {n} روز یا تا وقتی مشتری آن را ببندد، در خانه می‌ماند.',
  'admin.bc.auto': 'پیام‌های خودکار',
  'admin.bc.autoNote': 'فقط اعلان درون‌برنامه. از اینجا خاموش نمی‌شوند؛ هر مشتری در تنظیمات خودش انتخاب می‌کند.',
  'admin.bc.auto.order': 'سفارش تکمیل شد',
  'admin.bc.auto.orderHint': 'اعلان، همراه پیوند به سفارش',
  'admin.bc.auto.orderFailed': 'سفارش انجام نشد',
  'admin.bc.auto.orderFailedHint': 'وقتی سفارش رد یا منقضی شود',
  'admin.bc.auto.deposit': 'واریز تأیید یا رد شد',
  'admin.bc.auto.depositHint': 'اعلان، همراه پیوند به واریز',
  'admin.bc.auto.withdrawal': 'برداشت پرداخت شد',
  'admin.bc.auto.withdrawalHint': 'اعلان، همراه پیوند به برداشت',
  'admin.bc.auto.market': 'بازار بسته یا متوقف شد',
  'admin.bc.auto.marketHint': 'هنوز ساخته نشده است (بعداً)',
  'admin.bc.auto.price': 'هشدار قیمت مشتری',
  'admin.bc.auto.priceHint': 'وقتی قیمت به هدف مشتری رسید',
} as const;

export function t(key: MessageKey): string {
  return messages[key];
}

/** True when `key` names a message (for keys built from server codes, with a fallback). */
export function hasMessage(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(messages, key);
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
