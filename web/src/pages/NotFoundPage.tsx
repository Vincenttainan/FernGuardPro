import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="panel empty">
      找不到這個頁面。<Link to="/overview">回到總覽</Link>
    </div>
  );
}
