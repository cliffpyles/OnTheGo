/** The detail page of a WebSocket or EventSource connection: its messages, and controls while it is open. */
import { h, span } from '../../shared/dom.ts';
import { ICON_STOP, iconButton } from '../../shared/icons.ts';
import type { NetworkEntry, SocketInfo, SocketMessage } from '../../types.ts';
import { clockTime, formatBytes } from './format.ts';

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

export interface SocketDetail {
  id: number;
  root: HTMLElement;
  /** Redraws the general section and the messages, keeping the message being typed. */
  update(entry: NetworkEntry): void;
}

export interface SocketDetailOptions {
  /** The general section, as for other requests. */
  general(entry: NetworkEntry): HTMLElement;
  /** The element that scrolls, to stay at the newest message. */
  scroller: HTMLElement;
}

/** Whether a message's text is long enough to clamp until tapped. */
const expanded = new WeakSet<SocketMessage>();

function messageRow(message: SocketMessage): HTMLElement {
  const content = message.text !== null
    ? h('pre', { class: 'net-msg-text' }, message.text === '' ? '(empty)' : message.text + (message.truncated ? '…' : ''))
    : span('net-msg-binary', (message.note ?? 'Binary data') + (message.size != null ? ' · ' + formatBytes(message.size) : ''));
  const row = h('div', {
    class: 'net-msg ' + message.dir + (expanded.has(message) ? ' expanded' : ''), role: 'button', tabindex: '0',
    'aria-label': (message.dir === 'sent' ? 'Sent' : 'Received') + ' at ' + clockTime(message.time)
  }, [
    span('net-msg-dir', message.dir === 'sent' ? '↑' : '↓'),
    h('div', { class: 'net-msg-body' }, [
      h('div', { class: 'net-msg-meta' }, [
        span('net-msg-time', clockTime(message.time)),
        message.event ? span('net-msg-event', message.event) : null,
        message.lastEventId ? span('net-msg-id', 'id ' + message.lastEventId) : null,
        message.text !== null && message.size != null ? span('net-msg-size', formatBytes(message.size)) : null
      ]),
      content
    ])
  ]);
  row.addEventListener('click', () => {
    if (expanded.has(message)) expanded.delete(message);
    else expanded.add(message);
    row.classList.toggle('expanded');
  });
  return row;
}

export function createSocketDetail(entry: NetworkEntry, options: SocketDetailOptions): SocketDetail {
  const generalHolder = h('div', { class: 'net-general' });
  const list = h('div', { class: 'net-msgs' });
  const summary = h('div', { class: 'net-section-title' });
  const messages = h('div', { class: 'net-section net-messages' }, [summary, list]);

  const input = h('input', {
    class: 'net-input net-msg-input', type: 'text', placeholder: 'Message to send', 'aria-label': 'Message to send', enterkeyhint: 'send', ...PLAIN_INPUT
  }) as HTMLInputElement;
  const send = h('button', { class: 'net-btn net-primary net-msg-send', type: 'submit' }, 'Send') as HTMLButtonElement;
  const form = h('form', { class: 'net-msg-form' }, [input, send]);
  const close = iconButton(ICON_STOP, 'Close the connection', { className: 'net-socket-close otg-ib-danger', text: 'Close connection' });
  const controls = h('div', { class: 'net-actions net-socket-controls' });
  let current = entry;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const sendFn = current.socket?.controls?.send;
    if (!sendFn || !input.value) return;
    try {
      sendFn(input.value);
      input.value = '';
    } catch (err) {
      input.setCustomValidity(err instanceof Error ? err.message : String(err));
      input.reportValidity();
      input.setCustomValidity('');
    }
  });
  close.addEventListener('click', () => current.socket?.controls?.close());
  if (entry.kind === 'websocket') controls.appendChild(form);
  controls.appendChild(close);

  function update(next: NetworkEntry): void {
    current = next;
    const socket = next.socket as SocketInfo;
    const scroller = options.scroller;
    const pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
    generalHolder.replaceChildren(options.general(next));
    const open = !!socket.controls;
    controls.hidden = !open;
    input.disabled = !open;
    send.disabled = !open;
    close.disabled = !open;
    const kept = socket.messages.length;
    summary.textContent = socket.total === kept
      ? `Messages (${kept})`
      : `Messages (the last ${kept} of ${socket.total})`;
    list.replaceChildren(...(kept ? socket.messages.map(messageRow) : [h('div', { class: 'net-note' }, 'No messages yet.')]));
    if (pinned) scroller.scrollTop = scroller.scrollHeight;
  }

  const root = h('div', { class: 'net-socket' }, [generalHolder, controls, messages]);
  update(entry);
  return { id: entry.id, root, update };
}
