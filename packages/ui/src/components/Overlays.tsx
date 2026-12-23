import { useRef, type ReactNode } from 'react';
import {
  Button as AriaButton,
  Dialog as AriaDialog,
  Heading,
  Modal,
  ModalOverlay,
} from 'react-aria-components';
import { CloseIcon } from '../icons.js';
import { useSheetDrag } from '../motion.js';
import { cx } from '../utils.js';

interface OverlayBaseProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: ReactNode;
  children?: ReactNode;
  /** Footer slot, typically Buttons. */
  footer?: ReactNode;
  /** Allow dismissal by clicking the backdrop. Default true. */
  isDismissable?: boolean;
  closeLabel?: string;
  className?: string;
}

/* ───────── BottomSheet ───────── */

export interface BottomSheetProps extends OverlayBaseProps {
  /** Hides the close icon in the header. */
  hideClose?: boolean;
}

export function BottomSheet({
  isOpen,
  onOpenChange,
  title,
  children,
  footer,
  isDismissable = true,
  closeLabel = 'Close',
  hideClose = false,
  className,
}: BottomSheetProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useSheetDrag(sheet, () => onOpenChange?.(false), isDismissable);
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
      isKeyboardDismissDisabled={!isDismissable}
      className="sg-overlay sg-overlay--sheet"
    >
      <Modal ref={sheet} className="sg-sheet">
        <div className="sg-sheet__drag" aria-hidden="true" {...drag}>
          <div className="sg-sheet__handle" />
        </div>
        <AriaDialog className={cx('sg-dialog', className)}>
          {({ close }) => (
            <>
              <div className="sg-dialog__header">
                <Heading slot="title" className="sg-dialog__title sg-t-title-lg">
                  {title}
                </Heading>
                {hideClose ? null : (
                  <AriaButton
                    className="sg-icon-button sg-focusable"
                    aria-label={closeLabel}
                    isDisabled={!isDismissable}
                    onPress={close}
                  >
                    <CloseIcon />
                  </AriaButton>
                )}
              </div>
              {children ? <div className="sg-dialog__content">{children}</div> : null}
              {footer ? <div className="sg-dialog__footer">{footer}</div> : null}
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
BottomSheet.displayName = 'BottomSheet';

/* ───────── Dialog ───────── */

export interface DialogProps extends Omit<OverlayBaseProps, 'closeLabel'> {
  description?: ReactNode;
  /** Use `alertdialog` for destructive/blocking confirmations. */
  role?: 'dialog' | 'alertdialog';
  /** Lay footer buttons out side by side. */
  footerRow?: boolean;
}

export function Dialog({
  isOpen,
  onOpenChange,
  title,
  description,
  children,
  footer,
  role = 'dialog',
  footerRow = false,
  isDismissable,
  className,
}: DialogProps) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable ?? role !== 'alertdialog'}
      className="sg-overlay sg-overlay--dialog"
    >
      <Modal className="sg-dialog-modal">
        <AriaDialog role={role} className={cx('sg-dialog', 'sg-dialog--center', className)}>
          <Heading slot="title" className="sg-dialog__title sg-t-title-lg">
            {title}
          </Heading>
          {description ? <p className="sg-dialog__desc sg-t-body">{description}</p> : null}
          {children ? <div className="sg-dialog__content">{children}</div> : null}
          {footer ? (
            <div className={cx('sg-dialog__footer', footerRow && 'sg-dialog__footer--row')}>
              {footer}
            </div>
          ) : null}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
Dialog.displayName = 'Dialog';
