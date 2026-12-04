import { apiOrigin } from './site-config.js';
import { copy, englishPlugins, localizeBotText } from './locale.js';

const $ = id => document.getElementById(id);
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg?.initData);
const icons = { home: '⌂', planner: '◇', notes: '▤', profile: '◉', ratings: '☆',
  support: '↗', help: '?', groups: '◎', classroom: '▱', developer: '⚙', manager: '▦' };
const maxUpload = 6 * 1024 * 1024;
const states = { active: 'running', inactive: 'inactive', failed: 'failed', activating: 'pending', deactivating: 'pending' };
const supported = ['planner', 'notes', 'profile', 'ratings', 'groups', 'classroom', 'manager', 'developer', 'support', 'help'];
let token = null, state = null, route = 'home', pending = false, pairing = null, runtime = null;
let logTimer = null, logPaused = false, botLink = '', logFeed = [], logBusy = false;
let backgroundTimer = null;

function stored(key) { try { return localStorage.getItem('civilbot.' + key); } catch { return null; } }
function store(key, value) { try { localStorage.setItem('civilbot.' + key, value); } catch {} }
let language = stored('language') === 'en' ? 'en' : 'fa';
let theme = stored('theme') || (inTelegram ? tg.colorScheme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const t = key => copy[language][key] ?? key;
const menuLabel = key => t(key === 'home' ? 'homepage' : key);
const local = text => localizeBotText(text, language);
const number = value => new Intl.NumberFormat(language === 'fa' ? 'fa-IR' : 'en', { useGrouping: false }).format(value);

function element(tag, value = null, css = '') {
  const node = document.createElement(tag);
  if (value !== null) node.textContent = value;
  if (css) node.className = css;
  return node;
}

function button(text, onClick, css = 'secondary') {
  const node = element('button', text, css);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function bindLink(node, url, useTelegram = false) {
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  if (useTelegram && inTelegram && new URL(url).hostname === 't.me' && tg.openTelegramLink) {
    node.addEventListener('click', event => { event.preventDefault(); tg.openTelegramLink(url); });
  }
}

async function api(path, body) {
  if (!apiOrigin) throw new Error('unavailable');
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const options = { cache: 'no-store', credentials: 'omit', headers, signal: AbortSignal.timeout(90_000) };
  if (body !== undefined) {
    options.method = 'POST';
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(apiOrigin + path, options);
  const result = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(result.error), { code: result.code, status: response.status, blockers: result.blockers });
  }
  return result;
}

function explain(error) {
  if (error?.code === 'telegram_invalid' || error?.code === 'sign_in') return t('loginAgain');
  if (!error?.status || error.message === 'unavailable') return t('unavailable');
  return language === 'fa' ? error.message || t('requestFailed') : local(error.message) === error.message ? t('requestFailed') : local(error.message);
}

function settings() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll('[data-aria]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.aria)); });
  document.querySelectorAll('[data-placeholder]').forEach(node => { node.placeholder = t(node.dataset.placeholder); });
  $('language').textContent = language === 'fa' ? 'EN' : 'فا';
  $('language').setAttribute('aria-label', language === 'fa' ? 'English' : 'فارسی');
  $('theme').setAttribute('aria-label', t(theme === 'dark' ? 'light' : 'dark'));
  $('theme').textContent = theme === 'dark' ? '☼' : '◐';
  if (inTelegram) {
    try { tg.setHeaderColor(theme === 'dark' ? '#1b2621' : '#ffffff'); tg.setBackgroundColor(theme === 'dark' ? '#111916' : '#f3f5f4'); } catch {}
  }
  if (state) render();
}

function logout(message = '') {
  token = null;
  state = null;
  route = 'home';
  clearInterval(pairing);
  clearInterval(logTimer);
  clearTimeout(backgroundTimer);
  $('login').hidden = false;
  $('workspace').hidden = true;
  $('logout').hidden = true;
  $('pairing').hidden = true;
  $('sign-in').hidden = false;
  $('login-status').textContent = message;
  tg?.BackButton?.hide();
}

async function signedIn(session) {
  clearInterval(pairing);
  token = session.token;
  try { state = await api('/api/state'); }
  catch (error) { logout(explain(error)); return; }
  route = 'home';
  $('login').hidden = true;
  $('workspace').hidden = false;
  $('logout').hidden = false;
  render();
}

function showNotice(message = '') { $('notice').textContent = message; }
function icon(key) { const result = element('span', icons[key] ?? '•', 'nav-icon'); result.setAttribute('aria-hidden', 'true'); return result; }

function renderNav() {
  const menu = ['home', ...supported.filter(key => state.menu.includes(key) || key === 'developer' && state.user.developer)];
  $('nav').replaceChildren(...menu.map(key => {
    const item = button('', () => go(key), 'nav-item');
    item.append(icon(key), element('span', menuLabel(key)));
    if (route === key || route === 'developerMenu' && key === 'developer') item.setAttribute('aria-current', 'page');
    return item;
  }));
}

function renderHome() {
  const profile = state.user.profile;
  const stats = [[t('account'), t('connected')]];
  if (profile?.entranceYear) stats.push([t('enrollment'), number(profile.entranceYear)]);
  if (profile?.currentTerm) stats.push([t('term'), number(profile.currentTerm)]);
  $('profile-summary').replaceChildren(...stats.map(([label, value]) => {
    const item = element('div', null, 'stat');
    item.append(element('span', label), element('strong', value));
    return item;
  }));
  $('tiles').replaceChildren(...supported.filter(key => state.menu.includes(key) || key === 'developer' && state.user.developer).map(key => {
    const tile = button('', () => go(key), 'tile');
    tile.append(icon(key), element('strong', menuLabel(key)), element('span', t(key + 'Hint')));
    return tile;
  }));
}

function download(file) {
  const url = apiOrigin + '/api/file/' + encodeURIComponent(file.id);
  if (inTelegram && tg.downloadFile && tg.isVersionAtLeast?.('8.0')) {
    try { tg.downloadFile({ url, file_name: file.name }); return; } catch {}
  }
  const anchor = element('a');
  anchor.href = url; anchor.download = file.name; anchor.rel = 'noopener noreferrer'; anchor.target = '_blank';
  document.body.append(anchor); anchor.click(); anchor.remove();
}

function renderWorkflow() {
  $('section-title').textContent = route === 'developerMenu' ? t('developerMenu')
    : route === 'home' ? t('overview') : menuLabel(route);
  $('cards').replaceChildren(...state.messages.filter(message => message.text || message.file || message.buttons.length).map(message => {
    const card = element('article', null, 'card');
    const [head, ...body] = local(message.text).split('\n');
    if (head) card.append(element('h2', head));
    if (body.length) card.append(element('p', body.join('\n'), 'card-body'));
    if (message.file) card.append(button(t('download') + ' · ' + message.file.name, () => download(message.file), 'secondary download'));
    const rows = element('div', null, 'action-rows');
    let index = 0;
    for (const row of message.buttons) {
      const dom = element('div', null, 'action-row');
      for (const choice of row) {
        const selected = index++;
        const style = choice.style === 'success' || choice.style === 'primary' ? 'primary' : choice.style === 'danger' ? 'secondary danger' : 'secondary';
        const url = httpsUrl(choice.url ?? (choice.telegram ? botLink : ''));
        if (url) {
          const link = element('a', choice.telegram ? t('telegramOnly') : local(choice.text), style);
          bindLink(link, url, true); dom.append(link);
        } else if (choice.action) {
          const item = button(local(choice.text), () => sendAction({ messageId: message.id, button: selected }), style);
          item.disabled = pending;
          dom.append(item);
        }
      }
      if (dom.childElementCount) rows.append(dom);
    }
    if (rows.childElementCount) card.append(rows);
    return card;
  }));
  $('composer').hidden = !state.menu.length;
  $('send').disabled = pending;
  $('progress').hidden = !state.draft && !pending;
  $('progress').textContent = state.draft ? local(state.draft) : pending ? t('processing') : '';
}

function renderRuntime() {
  if (!runtime) return;
  for (const [kind, items, target] of [['service', runtime.services, 'services'], ['plugin', runtime.plugins, 'plugins']]) {
    $(target).replaceChildren(...items.map(item => {
      const row = element('div', null, 'runtime-row');
      const name = kind === 'service' ? language === 'en' ? item.englishName : item.name
        : language === 'en' ? englishPlugins[item.id] ?? item.name : item.name;
      const enabled = kind === 'plugin' ? item.enabled : !['inactive', 'failed', 'unknown'].includes(item.state);
      const status = !item.available ? 'missing' : kind === 'service' ? states[item.state] ?? 'pending'
        : item.active ? 'running' : item.enabled ? 'waitingDependencies' : 'inactive';
      const info = element('div', name);
      info.append(element('small', t(status)));
      const actions = element('div', null, 'runtime-actions');
      for (const action of ['start', 'stop', 'restart']) {
        const control = button(t(action), () => changeRuntime({ kind, id: item.id, action }, name));
        control.disabled = !item.available || pending || (action === 'start' ? enabled : !enabled);
        actions.append(control);
      }
      row.append(info, actions);
      return row;
    }));
  }
  const previous = $('log-service').value;
  $('log-service').replaceChildren(...runtime.services.map(service => {
    const option = element('option', language === 'en' ? service.englishName : service.name);
    option.value = service.id;
    return option;
  }));
  if (previous) $('log-service').value = previous;
  $('log-pause').textContent = t(logPaused ? 'resume' : 'pause');
}

function render() {
  $('name').textContent = state.user.name;
  $('username').textContent = state.user.username ? '@' + state.user.username : t('account');
  $('avatar').textContent = [...state.user.name][0]?.toLocaleUpperCase() ?? 'C';
  const isHome = route === 'home' && state.menu.length > 0;
  $('home').hidden = !isHome;
  $('developer').hidden = route !== 'developer';
  $('workflow').hidden = isHome || route === 'developer';
  renderNav();
  if (isHome) renderHome();
  else if (route !== 'developer') renderWorkflow();
  else {
    const ops = httpsUrl(state.user.operationsUrl);
    $('operations-link').hidden = !ops;
    if (ops) $('operations-link').href = ops;
    renderRuntime();
    showLogs();
  }
  if (inTelegram) {
    if (route === 'home') tg.BackButton?.hide();
    else tg.BackButton?.show();
  }
  clearTimeout(backgroundTimer);
  if (state.background && !pending) backgroundTimer = setTimeout(async () => {
    try { state = await api('/api/state'); }
    catch (error) { handleError(error); }
    if (state) render();
  }, 3500);
}

function showLogs() {
  const box = $('logs');
  const end = box.scrollHeight - box.clientHeight - box.scrollTop < 50;
  const format = new Intl.DateTimeFormat(language === 'fa' ? 'fa-IR' : 'en', { timeZone: 'Asia/Tehran', timeStyle: 'medium' });
  box.textContent = logFeed.length ? logFeed.map(row => (row.time ? format.format(new Date(row.time)) + '  ' : '') + row.message).join('\n') : t('noLogs');
  if (end) box.scrollTop = box.scrollHeight;
}

async function loadLogs() {
  if (route !== 'developer' || logPaused || logBusy || !runtime) return;
  const id = $('log-service').value;
  logBusy = true;
  try {
    const { rows } = await api('/api/developer/logs?service=' + encodeURIComponent(id));
    if ($('log-service').value === id) { logFeed = rows; showLogs(); }
  } catch (error) { handleError(error); }
  finally { logBusy = false; }
}

async function loadRuntime() {
  runtime = await api('/api/developer/runtime');
  renderRuntime();
  await loadLogs();
}

function handleError(error) {
  if (error.status === 401) logout(t('loginAgain'));
  else showNotice(explain(error));
}

async function changeRuntime(command, name) {
  if (pending) return;
  const reload = command.kind === 'plugin' && command.action === 'restart';
  if (command.action !== 'start' && !confirm(reload ? t('confirmRestart') : t(command.action) + ' · ' + name + '؟')) return;
  pending = true; renderRuntime(); showNotice(t('runtimePending'));
  try {
    try { runtime = await api('/api/developer/runtime', { ...command, confirm: reload }); }
    catch (error) {
      if (!error.blockers?.length || error.status !== 409) throw error;
      if (!confirm(t('confirmDependencies'))) { showNotice(); return; }
      runtime = await api('/api/developer/runtime', { ...command, confirm: true });
    }
    showNotice(t('runtimeDone'));
    await loadLogs();
  } catch (error) { handleError(error); }
  finally { pending = false; renderRuntime(); }
}

async function sendAction(action, destination = null) {
  if (pending || !state) return;
  pending = true;
  showNotice();
  render();
  const poll = setInterval(async () => {
    try {
      const progress = await api('/api/state');
      if (pending && progress.draft) $('progress').textContent = local(progress.draft);
    } catch {}
  }, 3000);
  try {
    state = await api('/api/action', { ...action, revision: state.revision });
    if (destination) route = destination;
    else if (state.menu.length && state.messages.at(-1)?.buttons.flat().some(choice => choice.text.includes('انتخاب واحد هوشمند'))) route = 'home';
  } catch (error) {
    handleError(error);
    if (state && error.status === 400) state = await api('/api/state').catch(() => state);
  } finally { clearInterval(poll); pending = false; if (state) render(); }
}

async function go(key) {
  if (pending || !state) return;
  clearInterval(logTimer);
  showNotice();
  if (key === 'developer' && state.user.developer) {
    route = key;
    render();
    await loadRuntime().catch(handleError);
    logTimer = setInterval(loadLogs, 7000);
  } else await sendAction({ menu: key === 'developerMenu' ? 'developer' : key }, key);
}

async function begin() {
  const start = $('sign-in');
  start.disabled = true;
  $('login-status').textContent = t('connecting');
  try {
    if (inTelegram) {
      try { await signedIn(await api('/api/auth/telegram', { initData: tg.initData })); if (state) return; }
      catch (error) { if (error.code !== 'telegram_invalid') throw error; }
    }
    const data = await api('/api/auth/begin', {});
    $('pair-code').textContent = data.code;
    const deeplink = httpsUrl(data.url);
    if (!deeplink || new URL(deeplink).hostname !== 't.me') throw new Error('Invalid Telegram link');
    bindLink($('open-telegram'), deeplink, true);
    $('pairing').hidden = false;
    start.hidden = true;
    $('login-status').textContent = t('waiting');
    const deadline = Date.now() + data.expiresSeconds * 1000;
    let checking = false;
    clearInterval(pairing);
    pairing = setInterval(async () => {
      if (Date.now() >= deadline) { logout(t('expired')); return; }
      if (checking) return;
      checking = true;
      try {
        const result = await api('/api/auth/finish', { browserToken: data.browserToken });
        if (result.token) await signedIn(result);
      } catch (error) { logout(explain(error)); }
      finally { checking = false; }
    }, 1900);
  } catch (error) { logout(explain(error)); }
  finally { start.disabled = false; }
}

$('language').addEventListener('click', () => { language = language === 'fa' ? 'en' : 'fa'; store('language', language); settings(); });
$('theme').addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; store('theme', theme); settings(); });
$('brand').addEventListener('click', () => go('home'));
$('sign-in').addEventListener('click', begin);
$('logout').addEventListener('click', () => api('/api/logout', {}).catch(() => {}).then(() => logout()));
$('upload').addEventListener('change', () => { $('file-name').textContent = $('upload').files[0]?.name ?? ''; });
$('composer').addEventListener('submit', async event => {
  event.preventDefault();
  if (pending) return;
  const input = $('message'), upload = $('upload'), file = upload.files[0];
  if (!input.value.trim() && !file) return;
  if (file?.size > maxUpload) { showNotice(t('fileTooLarge')); return; }
  try {
    const payload = { text: input.value };
    if (file) payload.file = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await sendAction(payload);
    input.value = ''; upload.value = ''; $('file-name').textContent = '';
  } catch (error) { handleError(error); }
});
$('developer-menu').addEventListener('click', () => go('developerMenu'));
$('reload').addEventListener('click', () => loadRuntime().catch(handleError));
$('log-service').addEventListener('change', loadLogs);
$('log-pause').addEventListener('click', () => {
  logPaused = !logPaused;
  $('log-pause').textContent = t(logPaused ? 'resume' : 'pause');
  if (!logPaused) void loadLogs();
});
settings();
if (inTelegram) { tg.ready(); tg.expand?.(); tg.BackButton?.onClick(() => go('home')); }
api('/api/health').then(({ botUsername }) => {
  if (/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) botLink = 'https://t.me/' + botUsername;
}).catch(() => {});
if (inTelegram) void begin();
