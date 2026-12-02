export type MenuItem = {
  key: string;
  label: string;
  icon?: string;
  danger?: boolean;
  shortcut?: string;
  separator?: boolean;
  groupHeading?: string;
  checked?: boolean;
  role?: 'menuitemcheckbox' | 'menuitemradio';
  disabled?: boolean;
  children?: Omit<MenuItem, 'children'>[];
};
