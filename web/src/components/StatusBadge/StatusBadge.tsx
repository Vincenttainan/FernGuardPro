import type { StatusDisplay } from '../../lib/status';
import { StatusIcon } from '../StatusIcon/StatusIcon';
import styles from './StatusBadge.module.css';

interface Props {
  status: StatusDisplay;
  size?: 'sm' | 'md';
  title?: string;
}

/** 狀態標籤：顏色＋圖示＋文字，不單靠顏色傳達。 */
export function StatusBadge({ status, size = 'md', title }: Props) {
  return (
    <span className={`${styles.badge} ${styles[status.tone]} ${styles[size]}`} title={title}>
      <StatusIcon name={status.icon} className={styles.icon} />
      {status.label}
    </span>
  );
}
