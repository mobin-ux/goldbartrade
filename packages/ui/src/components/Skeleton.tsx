import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from '../utils.js';

export interface SkeletonProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  width?: number | string;
  height?: number | string;
  circle?: boolean;
}

/** Loading placeholder. Decorative — pair with an aria-busy region or a status message. */
export function Skeleton({
  width,
  height = 16,
  circle = false,
  className,
  style,
  ...rest
}: SkeletonProps) {
  const merged: CSSProperties = {
    inlineSize: circle ? (width ?? height) : (width ?? '100%'),
    blockSize: height,
    ...style,
  };
  return (
    <span
      aria-hidden="true"
      {...rest}
      className={cx('sg-skeleton', circle && 'sg-skeleton--circle', className)}
      style={merged}
    />
  );
}
Skeleton.displayName = 'Skeleton';
