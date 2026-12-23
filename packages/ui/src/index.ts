/**
 * @sharghi/ui — Sharghi Gold design-system components.
 *
 * Styles are shipped separately (import once at the app root, after tokens):
 *   @import "@sharghi/design-tokens";
 *   @import "@sharghi/ui/fonts.css";
 *   @import "@sharghi/ui/styles.css";
 */
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  HomeIcon,
  ListIcon,
  PlusIcon,
  TradeIcon,
  UserIcon,
  WalletIcon,
} from './icons.js';

export * from './icons.js';
export { useChangeFlash } from './motion.js';
/** Namespace-style access: `<Icons.Home />`. */
export const Icons = {
  Home: HomeIcon,
  Wallet: WalletIcon,
  Trade: TradeIcon,
  List: ListIcon,
  User: UserIcon,
  Bell: BellIcon,
  Chevron: ChevronIcon,
  Check: CheckIcon,
  Close: CloseIcon,
  Plus: PlusIcon,
  ArrowUp: ArrowUpIcon,
  ArrowDown: ArrowDownIcon,
} as const;

export { cx, toLatinDigits } from './utils.js';

export * from './components/Button.js';
export * from './components/TextField.js';
export * from './components/AmountInput.js';
export * from './components/OtpInput.js';
export * from './components/SegmentedControl.js';
export * from './components/Chip.js';
export * from './components/Checkbox.js';
export * from './components/Switch.js';
export * from './components/ChoiceCard.js';
export * from './components/StatusBadge.js';
export * from './components/PriceChange.js';
export * from './components/Alert.js';
export * from './components/Rows.js';
export * from './components/PortfolioCard.js';
export * from './components/HomeBlocks.js';
export * from './components/Activity.js';
export * from './components/Trade.js';
export * from './components/Money.js';
export * from './components/HomeActionButton.js';
export * from './components/IconCircle.js';
export * from './components/Skeleton.js';
export * from './components/Navigation.js';
export * from './components/Overlays.js';
export * from './components/Toast.js';
