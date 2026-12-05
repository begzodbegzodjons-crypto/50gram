import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  children: ReactNode;
  active?: boolean;
  danger?: boolean;
  small?: boolean;
  tooltip?: boolean;
}

export function IconButton({
  label,
  children,
  active,
  danger,
  small,
  tooltip = true,
  className = '',
  ...rest
}: IconButtonProps) {
  const classes = [
    'icon-btn',
    active ? 'active' : '',
    danger ? 'danger' : '',
    small ? 'sm' : '',
    tooltip ? 'tooltip' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type="button" className={classes} aria-label={label} data-tip={tooltip ? label : undefined} {...rest}>
      {children}
    </button>
  );
}
