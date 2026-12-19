import { CONFIRM_TIMEOUT, confirmButton, icon, ICON_CLEAR, ICON_DELETE, iconButton, setPressed } from '../../../src/shared/icons.ts';

describe('icon', () => {
  it('builds a hidden, stroked SVG', () => {
    const svg = icon(ICON_CLEAR);
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('circle')).toBeTruthy();
  });
});

describe('iconButton', () => {
  it('names the button and makes toggles pressable', () => {
    const onClick = vi.fn();
    const button = iconButton(ICON_CLEAR, 'Clear', { className: 'x', pressed: false, text: 'Clear all', onClick });
    expect(button.className).toBe('otg-ib x');
    expect([button.type, button.getAttribute('aria-label'), button.title]).toEqual(['button', 'Clear', 'Clear']);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.textContent).toBe('Clear all');
    button.click();
    expect(onClick).toHaveBeenCalled();
    setPressed(button, true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    const plain = iconButton(ICON_CLEAR, 'Go', { type: 'submit' });
    expect([plain.className, plain.type, plain.hasAttribute('aria-pressed'), plain.textContent]).toEqual(['otg-ib', 'submit', false, '']);
  });
});

describe('confirmButton', () => {
  afterEach(() => vi.useRealTimers());

  it('asks for a second tap, then runs the action', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const button = confirmButton(ICON_DELETE, 'Delete folder', 'del', action, 'Delete folder');
    expect(button.classList.contains('otg-ib-danger')).toBe(true);
    expect(button.textContent).toBe('Delete folder');
    button.click();
    expect([button.textContent, button.getAttribute('aria-label')]).toEqual(['Tap again to delete folder', 'Tap again to delete folder']);
    expect(action).not.toHaveBeenCalled();
    button.click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Delete folder');
    button.click();
    vi.advanceTimersByTime(CONFIRM_TIMEOUT);
    expect([button.classList.contains('confirm'), button.getAttribute('aria-label')]).toEqual([false, 'Delete folder']);
    const bare = confirmButton(ICON_DELETE, 'Clear', 'c', action);
    bare.click();
    vi.advanceTimersByTime(CONFIRM_TIMEOUT);
    expect(bare.textContent).toBe('');
  });
});
