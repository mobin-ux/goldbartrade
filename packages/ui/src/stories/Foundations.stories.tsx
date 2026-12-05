import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import {
  Alert,
  AmountInput,
  AppBar,
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  BottomNav,
  BottomSheet,
  Button,
  type ButtonVariant,
  Checkbox,
  ChoiceCard,
  ChoiceCardGroup,
  Chip,
  Dialog,
  HomeActionButton,
  HomeIcon,
  CoinIcon,
  GoldIcon,
  IconButton,
  IconCircle,
  Icons,
  ListIcon,
  ListRow,
  OtpInput,
  PlusIcon,
  PortfolioCard,
  PriceChange,
  PriceRow,
  RowList,
  SegmentedControl,
  Skeleton,
  StatusBadge,
  SummaryRow,
  Switch,
  TextField,
  ToastProvider,
  TradeIcon,
  TransactionRow,
  UserIcon,
  WalletIcon,
  useToast,
} from '../index.js';

const meta = {
  title: 'Foundations/Overview',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBlockEnd: 32 }}>
      <h2 className="sg-t-title" style={{ margin: 0 }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;

/* ───────── Buttons ───────── */

const VARIANTS: ButtonVariant[] = [
  'primary',
  'buy',
  'secondary',
  'tonal',
  'danger',
  'danger-soft',
  'ghost',
];

export const Buttons: Story = {
  render: () => (
    <>
      <Section title="دکمه‌ها — Variants">
        <div style={row}>
          {VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant === 'buy' ? 'خرید طلا' : variant}
            </Button>
          ))}
          <Button isDisabled>غیرفعال</Button>
          <Button loading>در حال ارسال</Button>
        </div>
      </Section>
      <Section title="اندازه‌ها — Sizes">
        <div style={row}>
          <Button size="sm">کوچک</Button>
          <Button size="md">متوسط</Button>
          <Button size="lg">بزرگ</Button>
        </div>
        <Button size="lg" variant="buy" fullWidth iconEnd={<Icons.Chevron direction="end" />}>
          ادامه و خرید
        </Button>
      </Section>
      <Section title="آیکن‌ها — Icons (24 grid, stroke 1.75)">
        <div style={row}>
          {Object.entries(Icons).map(([name, Icon]) => (
            <span key={name} title={name} style={{ display: 'inline-flex' }}>
              <Icon />
            </span>
          ))}
        </div>
        <div style={row}>
          <Icons.Chevron direction="start" />
          <Icons.Chevron direction="end" />
          <Icons.Chevron direction="up" />
          <Icons.Chevron direction="down" />
        </div>
      </Section>
      <Section title="اقدام‌های خانه — HomeActionButton">
        <div style={{ display: 'flex' }}>
          <HomeActionButton tone="buy" icon={<PlusIcon />} label="خرید" />
          <HomeActionButton icon={<ArrowDownIcon />} label="فروش" />
          <HomeActionButton icon={<WalletIcon />} label="واریز" />
          <HomeActionButton icon={<ArrowUpIcon />} label="برداشت" />
        </div>
      </Section>
    </>
  ),
};

/* ───────── Forms ───────── */

function FormsDemo() {
  const [amount, setAmount] = useState('');
  const [otp, setOtp] = useState('');
  const [segment, setSegment] = useState('buy');
  const [chip, setChip] = useState(true);
  const [terms, setTerms] = useState(false);
  const [notify, setNotify] = useState(true);
  const [method, setMethod] = useState('wallet');

  return (
    <>
      <Section title="TextField">
        <TextField
          label="شماره موبایل"
          description="کد تأیید به این شماره ارسال می‌شود"
          placeholder="۰۹۱۲۳۴۵۶۷۸۹"
          inputDir="ltr"
          inputMode="tel"
          type="tel"
        />
        <TextField
          label="نام و نام خانوادگی"
          isInvalid
          errorMessage="این فیلد الزامی است"
          defaultValue="علی"
        />
      </Section>
      <Section title="AmountInput">
        <AmountInput
          label="مبلغ خرید"
          unit="تومان"
          value={amount}
          onChange={setAmount}
          hint="حداقل مبلغ خرید ۱۰۰٬۰۰۰ تومان"
        />
        <AmountInput
          label="مقدار طلا"
          unit="گرم"
          value="0.5"
          onChange={() => undefined}
          maxDecimals={3}
          errorMessage="موجودی کافی نیست"
        />
      </Section>
      <Section title="OtpInput">
        <OtpInput value={otp} onChange={setOtp} aria-label="کد تأیید ۶ رقمی" />
      </Section>
      <Section title="SegmentedControl & Chip">
        <SegmentedControl
          aria-label="نوع معامله"
          value={segment}
          onChange={setSegment}
          options={[
            { id: 'buy', label: 'خرید' },
            { id: 'sell', label: 'فروش' },
          ]}
        />
        <div style={row}>
          <Chip selected={chip} onSelectedChange={setChip}>
            همه
          </Chip>
          <Chip>خرید</Chip>
          <Chip>فروش</Chip>
          <Chip isDisabled>واریز</Chip>
        </div>
      </Section>
      <Section title="Checkbox & Switch">
        <Checkbox isSelected={terms} onChange={setTerms}>
          قوانین و مقررات را می‌پذیرم
        </Checkbox>
        <Checkbox isIndeterminate>انتخاب چند مورد</Checkbox>
        <Switch isSelected={notify} onChange={setNotify}>
          اعلان تغییر قیمت
        </Switch>
      </Section>
      <Section title="ChoiceCard">
        <ChoiceCardGroup aria-label="روش پرداخت" value={method} onChange={setMethod}>
          <ChoiceCard
            value="wallet"
            title="کیف پول"
            description="پرداخت از موجودی ریالی"
            icon={
              <IconCircle tone="gold">
                <WalletIcon />
              </IconCircle>
            }
          />
          <ChoiceCard
            value="gateway"
            title="درگاه بانکی"
            description="پرداخت آنلاین با کارت"
            icon={
              <IconCircle>
                <TradeIcon />
              </IconCircle>
            }
          />
        </ChoiceCardGroup>
      </Section>
    </>
  );
}

export const Forms: Story = { render: () => <FormsDemo /> };

/* ───────── Feedback ───────── */

function ToastButtons() {
  const toast = useToast();
  return (
    <div style={row}>
      <Button
        variant="secondary"
        onPress={() => toast.show({ tone: 'success', title: 'خرید انجام شد', description: 'طلای شما به کیف پول اضافه شد' })}
      >
        Toast موفق
      </Button>
      <Button
        variant="danger-soft"
        onPress={() => toast.show({ tone: 'danger', title: 'خطا در پرداخت' })}
      >
        Toast خطا
      </Button>
    </div>
  );
}

function OverlaysDemo() {
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  return (
    <>
      <div style={row}>
        <Button variant="tonal" onPress={() => setSheet(true)}>
          BottomSheet
        </Button>
        <Button variant="tonal" onPress={() => setDialog(true)}>
          Dialog
        </Button>
      </div>
      <BottomSheet
        isOpen={sheet}
        onOpenChange={setSheet}
        title="تأیید خرید"
        closeLabel="بستن"
        footer={
          <>
            <Button variant="buy" size="lg" fullWidth onPress={() => setSheet(false)}>
              تأیید و پرداخت
            </Button>
            <Button variant="ghost" fullWidth onPress={() => setSheet(false)}>
              انصراف
            </Button>
          </>
        }
      >
        <SummaryRow label="مقدار" value="۲٫۵ گرم" divider />
        <SummaryRow label="کارمزد" value="۱۲٬۰۰۰ تومان" divider />
        <SummaryRow label="مبلغ نهایی" value="۱۲٬۴۵۰٬۰۰۰ تومان" strong />
      </BottomSheet>
      <Dialog
        isOpen={dialog}
        onOpenChange={setDialog}
        role="alertdialog"
        title="خروج از حساب؟"
        description="برای ادامه باید دوباره وارد شوید."
        footerRow
        footer={
          <>
            <Button variant="tonal" onPress={() => setDialog(false)}>
              انصراف
            </Button>
            <Button variant="danger" onPress={() => setDialog(false)}>
              خروج
            </Button>
          </>
        }
      />
    </>
  );
}

export const Feedback: Story = {
  render: () => (
    <ToastProvider dismissLabel="بستن">
      <Section title="StatusBadge">
        <div style={row}>
          <StatusBadge tone="success">موفق</StatusBadge>
          <StatusBadge tone="warning">در انتظار</StatusBadge>
          <StatusBadge tone="danger">ناموفق</StatusBadge>
          <StatusBadge tone="info">در حال بررسی</StatusBadge>
          <StatusBadge tone="gold">طلا</StatusBadge>
          <StatusBadge tone="cash">ریالی</StatusBadge>
          <StatusBadge>پیش‌نویس</StatusBadge>
        </div>
      </Section>
      <Section title="PriceChange">
        <div style={row}>
          <PriceChange direction="up" value="۲٫۳٪" srLabel="افزایش" />
          <PriceChange direction="down" value="۱٫۱٪" srLabel="کاهش" pill />
          <PriceChange direction="flat" value="۰٪" />
        </div>
      </Section>
      <Section title="Alert">
        <Alert tone="info" title="قیمت لحظه‌ای">
          قیمت‌ها هر چند ثانیه به‌روزرسانی می‌شوند.
        </Alert>
        <Alert tone="success" title="واریز موفق">
          مبلغ به کیف پول شما اضافه شد.
        </Alert>
        <Alert tone="warning" title="قیمت تغییر کرد" actions={<Button size="sm">قیمت جدید</Button>}>
          قیمت از زمان آخرین مشاهده تغییر کرده است.
        </Alert>
        <Alert tone="danger" title="خطا" onDismiss={() => undefined} dismissLabel="بستن">
          عملیات انجام نشد. دوباره تلاش کنید.
        </Alert>
      </Section>
      <Section title="Skeleton">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Skeleton circle width={44} height={44} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Skeleton width="60%" height={14} />
            <Skeleton width="35%" height={12} />
          </div>
        </div>
      </Section>
      <Section title="Toast / BottomSheet / Dialog">
        <ToastButtons />
        <OverlaysDemo />
      </Section>
    </ToastProvider>
  ),
};

/* ───────── Navigation & data rows ───────── */

function NavigationDemo() {
  const [tab, setTab] = useState('home');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <AppBar
        title="خرید طلا"
        onBack={() => undefined}
        backLabel="بازگشت"
        end={<IconButton aria-label="اعلان‌ها" icon={<BellIcon />} dot />}
      />

      <PortfolioCard
        title="ارزش کل دارایی"
        total="۶۹۵٬۰۲۰٬۰۰۰"
        unit="تومان"
        approximate
        onToggleHidden={() => undefined}
        toggleLabels={['پنهان کردن موجودی', 'نمایش موجودی']}
        hiddenLabel="مبلغ پنهان است"
        rows={[
          { id: 'cash', tone: 'cash', icon: <WalletIcon size={18} />, label: 'کیف پول تومانی', value: '۲۸۶٬۴۰۵٬۸۰۰', unit: 'تومان' },
          { id: 'gold', tone: 'gold', icon: <GoldIcon size={18} />, label: 'طلای آب‌شده', value: '۶٫۲۰۰', unit: 'گرم' },
          { id: 'coin', tone: 'gold', icon: <CoinIcon size={18} />, label: 'سکه امامی', value: '۱', unit: 'عدد' },
        ]}
      />

      <RowList>
        <PriceRow
          title="طلای ۱۸ عیار"
          subtitle="هر گرم"
          price="۴٬۸۲۰٬۰۰۰"
          unit="تومان"
          change={{ direction: 'up', value: '۰٫۸٪', srLabel: 'افزایش' }}
          leading={
            <IconCircle tone="gold">
              <ListIcon />
            </IconCircle>
          }
          onPress={() => undefined}
        />
        <PriceRow
          title="سکه امامی"
          price="۴۹٬۲۰۰٬۰۰۰"
          unit="تومان"
          change={{ direction: 'down', value: '۰٫۳٪', srLabel: 'کاهش' }}
          leading={
            <IconCircle tone="gold">
              <ListIcon />
            </IconCircle>
          }
        />
      </RowList>

      <RowList>
        <TransactionRow
          kind="buy"
          icon={<PlusIcon />}
          title="خرید طلای ۱۸ عیار"
          subtitle="۱۴۰۵/۰۹/۰۱ — ۱۰:۳۰"
          amount="+۲٫۵ گرم"
          status={{ tone: 'success', label: 'موفق' }}
          onPress={() => undefined}
        />
        <TransactionRow
          kind="withdraw"
          icon={<ArrowUpIcon />}
          title="برداشت به حساب بانکی"
          subtitle="۱۴۰۵/۰۸/۲۹ — ۱۶:۱۰"
          amount="−۵٬۰۰۰٬۰۰۰"
          status={{ tone: 'warning', label: 'در انتظار' }}
        />
      </RowList>

      <RowList>
        <ListRow
          title="اطلاعات کاربری"
          subtitle="نام، شماره موبایل"
          leading={
            <IconCircle>
              <UserIcon />
            </IconCircle>
          }
          onPress={() => undefined}
        />
        <ListRow
          title="حساب‌های بانکی"
          leading={
            <IconCircle>
              <WalletIcon />
            </IconCircle>
          }
          trailing={<StatusBadge tone="success">تأیید شده</StatusBadge>}
          onPress={() => undefined}
        />
      </RowList>

      <BottomNav
        aria-label="ناوبری اصلی"
        selectedId={tab}
        onSelect={setTab}
        items={[
          { id: 'home', label: 'خانه', icon: <HomeIcon /> },
          { id: 'wallet', label: 'کیف پول', icon: <WalletIcon /> },
          { id: 'trade', label: 'معامله', icon: <TradeIcon /> },
          { id: 'history', label: 'تراکنش‌ها', icon: <ListIcon />, badge: 3 },
          { id: 'profile', label: 'پروفایل', icon: <UserIcon /> },
        ]}
      />
    </div>
  );
}

export const Navigation: Story = { render: () => <NavigationDemo /> };
