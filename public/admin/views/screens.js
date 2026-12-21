import { h, api, guard, field, toast, ago, openDialog, frame, status, askConfirm, askName } from '../lib.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Home: every TV as a picture of what it is showing right now, then the channels they play.
export async function screensView(main, ctx) {
  const canManage = ctx.can('screens.manage');
  const info = await guard(() => api.get('/api/info'));
  const base = info?.urls[0] ?? location.origin;
  const subEl = h('div', { class: 'sub' });
  const wallEl = h('div', { class: 'tv-wall' });
  const chanHead = h('div', { class: 'section-head' }, h('h2', {}, 'Channels'), h('a', { href: '#/channels' }, 'All channels'));
  const chanEl = h('div', { class: 'chan-row' });
  let channels = [];

  function pairDialog(prefill = '') {
    openDialog('Add a TV', (close) => {
      const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 4, placeholder: '1234', required: true, value: prefill });
      const name = h('input', { type: 'text', placeholder: 'Gym lobby TV' });
      const channel = h('select', { required: true },
        channels.filter((c) => c.canAccess).map((c) => h('option', { value: c.id }, c.name)));
      return h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          guard(async () => {
            await api.post('/api/pair', { code: code.value.trim(), channelId: Number(channel.value), name: name.value });
            close();
            toast('TV set up. It starts playing in a moment.');
          });
        },
      },
        !prefill && h('p', { class: 'muted' }, 'On the TV, open ', h('strong', { class: 'code' }, `${base}/tv`), '. It shows a 4-digit code.'),
        field('Code on the TV', code),
        field('Channel to play', channel),
        field('Name (optional)', name),
        h('div', { class: 'dialog-foot' },
          h('button', { type: 'button', onclick: close }, 'Cancel'),
          h('button', { type: 'submit', class: 'primary' }, 'Set up TV')),
      );
    });
    // The code is the thing most people type, unless it was filled in for them.
    setTimeout(() => document.querySelector('dialog input')?.focus(), 0);
  }

  function tvCard(s, mediaById) {
    const canChange = canManage && (!s.channelId || channels.some((c) => c.id === s.channelId && c.canAccess));
    if (s.online && s.pairCode) {
      return h('article', { class: 'tv-card' },
        h('div', { class: 'frame frame-code' }, h('div', {}, h('div', { class: 'cap' }, 'Code on this TV'), h('div', { class: 'big-code' }, s.pairCode))),
        h('div', { class: 'tv-meta' },
          h('div', { class: 'grow' }, h('div', { class: 'tv-name' }, 'New TV'), h('div', { class: 'muted' }, 'Not showing anything yet')),
          canManage && h('button', { class: 'primary', onclick: () => pairDialog(s.pairCode) }, 'Set up')),
      );
    }
    const media = s.currentMediaId ? mediaById.get(s.currentMediaId) : null;
    const pic = s.online
      ? frame(media ?? (s.currentItem ? { type: 'text', name: s.currentItem } : null), { label: s.currentItem ? `Now: ${s.currentItem}` : undefined, empty: s.channelId ? 'Nothing to show right now' : 'No channel chosen' })
      : frame(null, { empty: `Offline · last seen ${ago(s.lastSeen)}` });
    if (!s.online) pic.classList.add('off');
    const st = !s.online
      ? status(s.needsAttention ? 'warn' : 'off', s.needsAttention ? 'Offline, check it' : 'Offline')
      : s.currentItem ? status('ok', 'Playing') : status('off', 'Idle');

    return h('article', { class: 'tv-card' },
      pic,
      h('div', { class: 'tv-meta' },
        h('div', { class: 'grow' },
          h('div', { class: 'tv-name' }, s.name),
          h('div', { class: 'muted' }, s.channelName ? `${s.channelName} channel` : 'No channel'),
          s.storageFull && h('div', { class: 'small warn-text' }, 'Storage full on this TV. It streams instead, so it may stop during a network drop.'),
        ),
        st,
      ),
      canChange && h('div', { class: 'tv-actions' },
        h('select', {
          'aria-label': `Channel for ${s.name}`,
          onchange: (e) => guard(async () => {
            await api.patch(`/api/screens/${s.id}`, { channelId: e.target.value || null });
            e.target.blur();
          }),
        },
          h('option', { value: '', selected: !s.channelId }, 'No channel'),
          channels.filter((c) => c.canAccess).map((c) => h('option', { value: c.id, selected: c.id === s.channelId }, c.name)),
        ),
        h('button', {
          class: 'ghost',
          onclick: () => guard(async () => {
            const next = await askName('Name this TV', s.name);
            if (next) await api.patch(`/api/screens/${s.id}`, { name: next });
          }),
        }, 'Rename'),
        h('button', {
          class: 'ghost danger-text',
          onclick: () => guard(async () => {
            if (await askConfirm(`Remove ${s.name}? If that TV is on, it goes back to showing a pairing code.`)) await api.del(`/api/screens/${s.id}`);
          }),
        }, 'Remove'),
      ),
    );
  }

  function chanTile(c, mediaById) {
    const media = c.coverMediaId ? mediaById.get(c.coverMediaId) : null;
    return h('a', { class: 'chan-tile', href: `#/channels/${c.id}` },
      frame(media, { empty: 'Empty' }),
      h('div', { class: 'grow' }, h('div', { class: 'title' }, c.name),
        h('div', { class: 'muted small' }, `${plural(c.itemCount, 'item')} · ${c.screenCount ? plural(c.screenCount, 'TV') : 'No TVs'}`)),
    );
  }

  async function refresh() {
    const [screens, chans, media] = await Promise.all([api.get('/api/screens'), api.get('/api/channels'), api.get('/api/media')]);
    channels = chans;
    const mediaById = new Map(media.map((m) => [m.id, m]));
    const waiting = screens.filter((s) => s.online && s.pairCode).length;
    const playing = screens.filter((s) => s.online && !s.pairCode && s.currentItem).length;
    const offline = screens.filter((s) => !s.online).length;
    subEl.textContent = screens.length
      ? [plural(screens.length - waiting, 'TV'), `${playing} playing`, offline && `${offline} offline`, waiting && `${waiting} waiting to be set up`].filter(Boolean).join(' · ')
      : '';

    if (!(document.activeElement?.tagName === 'SELECT' && document.activeElement.closest('.tv-card'))) {
      wallEl.replaceChildren(...(screens.length ? screens.map((s) => tvCard(s, mediaById)) : [
        h('div', { class: 'empty-state' },
          h('h2', {}, 'No TVs yet'),
          h('p', { class: 'muted' }, 'On a TV, open ', h('strong', { class: 'code' }, `${base}/tv`), '. It shows a code you enter here.'),
          canManage && h('button', { class: 'primary', onclick: () => pairDialog() }, 'Add a TV')),
      ]));
    }
    const visible = channels.filter((c) => c.canAdd || c.canEdit || c.canManage);
    chanHead.hidden = !visible.length;
    chanEl.replaceChildren(...visible.map((c) => chanTile(c, mediaById)));
  }

  main.replaceChildren(
    h('div', { class: 'page-head one' },
      h('div', {}, h('h1', {}, 'Screens'), subEl),
      canManage && h('button', { class: 'primary', onclick: () => pairDialog() }, 'Add a TV')),
    wallEl,
    chanHead,
    chanEl,
  );
  await refresh();

  return { refresh: (scopes) => (scopes.includes('screens') || scopes.includes('channels') || scopes.includes('media')) && guard(refresh) };
}
