import { STATUS_ICON, type StatusIconName } from '../../lib/icons';

/** 狀態圖示。旁邊一定有文字標籤，因此對輔助科技隱藏（不重複朗讀）。 */
export function StatusIcon({ name, className }: { name: StatusIconName; className?: string }) {
  const Glyph = STATUS_ICON[name];
  return <Glyph className={className} aria-hidden weight="bold" size="1.1em" />;
}
