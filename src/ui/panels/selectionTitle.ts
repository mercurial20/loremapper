import { t } from '../../i18n';

/** (`border`: the path selected is a border, not a river or a road) */
export function selectionTitle(kind: string | undefined, count: number, border = false): string {
  if (count > 1) return t('{n} selected', { n: count });
  switch (kind) {
    case 'object':
      return t('Selected object');
    case 'path':
      return border ? t('Selected border') : t('Selected river / road');
    case 'territory':
      return t('Selected territory');
    case 'label':
      return t('Selected label');
    case 'peak':
      return t('Selected peak');
    default:
      return t('Selected item');
  }
}
