import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActuatorPanel } from './ActuatorPanel/ActuatorPanel';
import { ModeSwitch } from './ModeSwitch/ModeSwitch';
import { ThresholdForm } from './ThresholdForm/ThresholdForm';

const SETTINGS = {
  light_on: 500,
  light_off: 600,
  fan_on: 30,
  fan_off: 28,
  soil_dry: 500,
  pump_duration: 2,
  pump_cooldown: 60,
  pump_max_cycles: 3,
};

function panel(overrides: Partial<Parameters<typeof ActuatorPanel>[0]> = {}) {
  const props = {
    actuators: ['led', 'fan', 'pump'] as const,
    command: { led: false, fan: true },
    reported: { led: false, fan: true, pump: false },
    manual: true,
    fresh: true,
    pending: false,
    pumpWaiting: false,
    pumpDuration: 2,
    onToggle: vi.fn(),
    onPump: vi.fn(),
    ...overrides,
  };
  render(<ActuatorPanel {...props} actuators={[...props.actuators]} />);
  return props;
}

describe('ActuatorPanel', () => {
  it('MANUAL 且資料新鮮時可操作', async () => {
    const props = panel();
    await userEvent.click(screen.getByRole('button', { name: /指令：OFF/ }));
    expect(props.onToggle).toHaveBeenCalledWith('led', true);
    await userEvent.click(screen.getByRole('button', { name: /觸發水泵/ }));
    expect(props.onPump).toHaveBeenCalled();
  });

  it('非 MANUAL 時按鈕停用', () => {
    panel({ manual: false });
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });

  it('指令送出中停用', () => {
    panel({ pending: true });
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });

  it('水泵送出後顯示等待狀態且不能連按', () => {
    panel({ pumpWaiting: true });
    const pump = screen.getByRole('button', { name: /等待裝置執行/ });
    expect(pump).toBeDisabled();
  });

  it('資料過期時顯示「資料過期」而不是舊狀態', () => {
    panel({ fresh: false });
    expect(screen.getAllByText(/資料過期/).length).toBe(3);
  });
});

describe('ModeSwitch', () => {
  it('資料過期時不能切到 MANUAL', () => {
    render(
      <ModeSwitch
        mode="AUTO"
        reportedMode="AUTO"
        fresh={false}
        pending={false}
        canManual
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('radio', { name: /MANUAL/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /AUTO/ })).toBeEnabled();
  });

  it('指令模式與實際模式不同時顯示同步中', async () => {
    const onSelect = vi.fn();
    render(
      <ModeSwitch mode="MANUAL" reportedMode="AUTO" fresh pending={false} canManual onSelect={onSelect} />,
    );
    expect(screen.getByText(/等待裝置同步/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /AUTO/ }));
    expect(onSelect).toHaveBeenCalledWith('AUTO');
  });
});

describe('ThresholdForm', () => {
  it('開啟門檻大於關閉門檻時顯示錯誤且不送出', async () => {
    const onSubmit = vi.fn();
    render(<ThresholdForm initial={SETTINGS} saving={false} onSubmit={onSubmit} />);
    const input = screen.getByLabelText(/補光燈開啟門檻/);
    await userEvent.clear(input);
    await userEvent.type(input, '700');
    await userEvent.click(screen.getByRole('button', { name: '儲存設定' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('開啟門檻必須小於關閉門檻')).toBeInTheDocument();
  });

  it('超出硬限制時不送出', async () => {
    const onSubmit = vi.fn();
    render(<ThresholdForm initial={SETTINGS} saving={false} onSubmit={onSubmit} />);
    const input = screen.getByLabelText(/單次水泵運轉時間/);
    await userEvent.clear(input);
    await userEvent.type(input, '5');
    await userEvent.click(screen.getByRole('button', { name: '儲存設定' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('必須在 1～2 之間')).toBeInTheDocument();
  });

  it('合法時送出數字', async () => {
    const onSubmit = vi.fn();
    render(<ThresholdForm initial={SETTINGS} saving={false} onSubmit={onSubmit} />);
    const input = screen.getByLabelText(/風扇啟動溫度/);
    await userEvent.clear(input);
    await userEvent.type(input, '31.5');
    await userEvent.click(screen.getByRole('button', { name: '儲存設定' }));
    expect(onSubmit).toHaveBeenCalledWith({ ...SETTINGS, fan_on: 31.5 });
  });

  it('未修改時不能儲存', () => {
    render(<ThresholdForm initial={SETTINGS} saving={false} onSubmit={vi.fn()} />);
    expect(screen.getByRole('button', { name: '儲存設定' })).toBeDisabled();
  });
});
