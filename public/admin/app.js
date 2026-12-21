import { h, svg, api, guard } from './lib.js';
import { setupView, loginView } from './views/auth.js';
import { screensView } from './views/screens.js';
import { channelsView, channelView } from './views/channels.js';
import { libraryView } from './views/library.js';
import { cleanupView } from './views/cleanup.js';
import { uploadView } from './views/uploadPage.js';
import { overrideView } from './views/override.js';
import { usersView } from './views/users.js';
import { rolesView } from './views/roles.js';
import { settingsView } from './views/settings.js';
import { liveView } from './views/live.js';
import { createViewSlot } from './view-slot.js';
import { installUpdateDialog } from './views/updateInstall.js';

const root = document.getElementById('app');
const ICONS = {
  screens: 'M3 5h18v11H3zM8 20h8M12 16v4',
  channels: 'M4 6h16M4 12h16M4 18h10',
  library: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01',
  override: 'M4 10v4h3l6 4V6L7 10H4zM17 9a4 4 0 0 1 0 6',
  more: 'M5 12h.5M12 12h.5M19 12h.5',
  live: 'M3 7h13v10H3zM16 11l5-3v8l-5-3',
  users: 'M16 20v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};

const ctx = { me: null, branding: null, view: null, can: (key) => !!ctx.me?.permissions.includes(key) };
const showView = createViewSlot(ctx);
let socket = null;
const usesChannels = () => ['channels.add', 'channels.edit', 'channels.manage'].some(ctx.can);

// Grouped: everyday work, the rare all-TVs action, then admin. On phones only the first
// group shows as tabs, and the rest sit behind More.
function navGroups() {
  return [
    [
      ['#/', 'Screens', ICONS.screens],
      usesChannels() && ['#/channels', 'Channels', ICONS.channels],
      ['#/library', 'Library', ICONS.library],
      ctx.can('live.manage') && ['#/live', 'Live feeds', ICONS.live, true],
    ].filter(Boolean),
    [ctx.can('overrides.push') && ['#/override', 'Override', ICONS.override, true]].filter(Boolean),
    [
      ctx.can('users.manage') && ['#/users', 'Users', ICONS.users, true],
      ['#/settings', 'Settings', ICONS.settings, true],
    ].filter(Boolean),
  ].filter((g) => g.length);
}

export const moreItems = () => navGroups().flat().filter((item) => item[3]);

function isActive(hash, current) {
  if (hash === '#/') return current === '#/' || current === '';
  return current.startsWith(hash)
    || (hash === '#/library' && current.startsWith('#/upload'))
    || (hash === '#/users' && current.startsWith('#/roles'))
    || (hash === '#/more' && moreItems().some(([href]) => current.startsWith(href)));
}

function route() {
  const hash = location.hash || '#/';
  const [path] = hash.slice(1).split('?');
  const parts = path.split('/').filter(Boolean);
  switch (parts[0]) {
    case undefined: return screensView;
    case 'channels':
      if (!usesChannels()) return screensView;
      return parts[1] ? (c, x) => channelView(c, x, Number(parts[1])) : channelsView;
    case 'library':
      if (parts[1] !== 'cleanup') return libraryView;
      return ctx.can('library.edit') || ctx.can('library.own') ? cleanupView : libraryView;
    case 'upload': return ctx.can('library.upload') ? uploadView : screensView;
    case 'override': return ctx.can('overrides.push') ? overrideView : screensView;
    case 'users': return ctx.can('users.manage') ? usersView : screensView;
    case 'roles': return ctx.can('users.manage') ? rolesView : screensView;
    case 'live': return ctx.can('live.manage') ? liveView : screensView;
    case 'settings': return settingsView;
    case 'more': return moreView;
    default: return screensView;
  }
}

async function renderBanner() {
  const slot = document.getElementById('banner');
  if (!slot) return;
  const active = await guard(() => api.get('/api/overrides'));
  if (!active) return;
  slot.replaceChildren(...active.map((o) => {
    const what = o.mediaName ?? o.title ?? 'Announcement';
    const where = o.allChannels ? 'all channels' : `${o.channelIds.length} channel${o.channelIds.length === 1 ? '' : 's'}`;
    const until = o.endsAt ? `until ${new Date(o.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'until cleared';
    return h('div', { class: 'banner', role: 'alert' },
      h('div', {}, `Override active: ${what} `, h('span', { class: 'sub' }, `on ${where}, ${until}`)),
      ctx.can('overrides.push') && h('button', {
        onclick: () => guard(async () => {
          await api.del(`/api/overrides/${o.id}`);
          renderBanner();
          ctx.view?.refresh?.(['overrides']);
        }),
      }, 'Clear'),
    );
  }));
}

let noticesSeq = 0;

async function renderNotices() {
  const seq = ++noticesSeq;
  const notices = await api.get('/api/notices').catch(() => null);
  const slot = document.getElementById('notices');
  if (!notices || !slot || seq !== noticesSeq) return;
  slot.replaceChildren(...notices.filter((n) => n.kind !== 'screens').map((n) => {
    const external = n.link?.href.startsWith('https://');
    return h('div', { class: `notice ${n.severity}`, role: 'status' },
      h('div', { class: 'notice-text' }, n.text),
      n.canInstall && h('button', { class: 'primary', onclick: () => installUpdateDialog(n) }, 'Install now'),
      n.link && h('a', { class: 'notice-link', href: n.link.href, target: external ? '_blank' : undefined, rel: external ? 'noopener noreferrer' : undefined }, n.link.label),
      n.dismissible && h('button', {
        class: 'ghost',
        onclick: () => api.post(`/api/notices/${encodeURIComponent(n.id)}/dismiss`).catch(() => {}).then(renderNotices),
      }, 'Dismiss'),
    );
  }));
  const count = notices.find((n) => n.kind === 'screens')?.count ?? 0;
  const badge = document.getElementById('screens-badge');
  if (badge) {
    badge.hidden = !count;
    badge.textContent = count;
    badge.title = `${count} offline for more than 5 minutes`;
  }
}

function moreView(main) {
  main.replaceChildren(
    h('div', { class: 'page-head' }, h('h1', {}, 'More')),
    h('div', { class: 'list' }, moreItems().map(([href, label, icon]) => h('a', { class: 'tile more-row', href }, svg(icon), h('span', { class: 'grow title' }, label), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')))),
  );
  return null;
}

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function renderShell() {
  const current = location.hash || '#/';
  const { logo, orgName } = ctx.branding;
  const link = ([href, label, icon, phoneHide]) => h('a', {
    href,
    class: [isActive(href, current) ? 'active' : '', phoneHide ? 'phone-hide' : ''].join(' ').trim(),
    'aria-current': isActive(href, current) ? 'page' : undefined,
  }, svg(icon), h('span', {}, label),
    href === '#/' && h('span', { class: 'nav-badge', id: 'screens-badge', hidden: true }));
  const groups = navGroups();
  const more = moreItems();
  root.replaceChildren(
    h('div', { class: 'shell' },
      h('nav', { class: 'nav', 'aria-label': 'Main' },
        h('div', { class: 'brand' }, logo ? h('img', { src: logo, alt: '' }) : h('span', { class: 'mono-mark', 'aria-hidden': 'true' }, initials(orgName)), h('span', {}, orgName)),
        groups.map((g, i) => [i > 0 && h('div', { class: 'nav-gap', 'aria-hidden': 'true' }), g.map(link)]),
        more.length > 0 && h('a', {
          href: '#/more',
          class: `more-tab${isActive('#/more', current) ? ' active' : ''}`,
          'aria-current': isActive('#/more', current) ? 'page' : undefined,
        }, svg(ICONS.more), h('span', {}, 'More')),
        h('div', { class: 'nav-foot' }, h('span', {}, ctx.me.name), h('a', { href: '#/settings' }, 'Account')),
      ),
      h('div', { style: 'flex:1;min-width:0' },
        h('div', { id: 'banner' }),
        h('div', { class: 'notices', id: 'notices' }),
        h('main', { class: 'main', id: 'main' }),
      ),
    ),
  );
  document.title = orgName;
}

async function showPage() {
  renderShell();
  renderBanner();
  renderNotices();
  const main = document.getElementById('main');
  await showView(() => route()(main, ctx));
}

function connectSocket() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  socket = new WebSocket(`${proto}${location.host}/ws/admin`);
  socket.onmessage = async (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type !== 'refresh') return;
    // Someone may have just changed this person's role, so the menus need to follow.
    if (msg.scopes.includes('users')) {
      const me = await api.get('/api/me').catch(() => null);
      if (me && JSON.stringify(me) !== JSON.stringify(ctx.me)) {
        ctx.me = me;
        showPage();
        return;
      }
    }
    if (msg.scopes.includes('overrides')) renderBanner();
    if (msg.scopes.includes('notices')) renderNotices();
    if (msg.scopes.includes('branding')) {
      ctx.branding = await api.get('/api/branding');
      applyAccent();
    }
    ctx.view?.refresh?.(msg.scopes);
  };
  socket.onclose = () => setTimeout(connectSocket, 2000);
}

// The organization's colors are for the TVs. The admin keeps its own accent, so its text
// and focus rings always pass contrast whatever colors an organization picks.
function applyAccent() {
  document.documentElement.style.setProperty('--brand-accent', ctx.branding.accentColor);
}

async function refreshBranding() {
  ctx.branding = await api.get('/api/branding');
  applyAccent();
}

ctx.refreshBranding = async () => {
  await refreshBranding();
  renderShell();
  renderBanner();
  renderNotices();
};
ctx.signedOut = () => location.reload();

async function start() {
  await refreshBranding();
  const { needsSetup } = await api.get('/api/setup/status');
  if (needsSetup) return setupView(root, () => location.reload());
  try {
    ctx.me = await api.get('/api/me');
  } catch {
    return loginView(root, ctx.branding, () => location.reload());
  }
  window.addEventListener('hashchange', showPage);
  connectSocket();
  showPage();
}

start().catch((err) => {
  root.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'card' }, h('h1', {}, 'Cannot reach the server'), h('p', { class: 'muted' }, err.message))));
});
