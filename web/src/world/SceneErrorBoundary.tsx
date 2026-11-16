import { Component, type ReactNode } from 'react';

interface Props {
  fallback: ReactNode;
  children: ReactNode;
}

/** 瀏覽器不支援 WebGL 或場景發生錯誤時，改顯示 fallback（不讓整頁空白）。 */
export class SceneErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('3D 場景載入失敗', error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
