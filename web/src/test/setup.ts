import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// 未啟用 vitest globals，需手動在每個測試後清除 DOM
afterEach(() => cleanup());
