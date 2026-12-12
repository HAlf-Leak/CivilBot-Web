import { apiOrigin } from './site-config.js?v=b9720c10bca0d181';
import { copy, englishPlugins, launchGuide, localizeBotText, workspaceCopy } from './locale.js?v=b9720c10bca0d181';
import { avatar, button, createViews, element, newestAction } from './views.js?v=b9720c10bca0d181';
import { icon } from './icons.js?v=b9720c10bca0d181';
import { confirmHold, swipe } from './motion.js?v=b9720c10bca0d181';

const $ = id => document.getElementById(id);
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg?.initData);
const maxUpload = 6 * 1024 * 1024;
const states = { active: 'running', inactive: 'inactive', failed: 'failed', activating: 'pending', deactivating: 'pending' };
let token = null, state = null, route = 'home', pending = false, pairing = null, runtime = null;
let logTimer = null, logPaused = false, botLink = '', logFeed = [], logBusy = false;
let developerView = 'services';
let backgroundTimer = null, selectedNote = null, guideIndex = 0, guideSeen = false, guideAnchor = null;

function stored(key) { try { return localStorage.getItem('civilbot.' + key); } catch { return null; } }
function store(key, value) { try { localStorage.setItem('civilbot.' + key, value); } catch {} }
let language = stored('language') === 'en' ? 'en' : 'fa';
let theme = stored('theme') || (inTelegram ? tg.colorScheme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const t = key => workspaceCopy[language][key] ?? copy[language][key] ?? key;
const local = text => localizeBotText(text, language);
const numberFormats = Object.fromEntries(['fa-IR', 'en'].map(locale => [locale, new Intl.NumberFormat(locale, { useGrouping: false })]));
const number = value => numberFormats[language === 'fa' ? 'fa-IR' : 'en'].format(value);
const logFormats = Object.fromEntries(['fa-IR', 'en'].map(locale => [locale,
  new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Tehran', timeStyle: 'medium' })]));

const views = createViews({
  t, local, number, language: () => language, go, download,
  choose: async ({ messageId, index, choice }) => {
    const revision = state?.revision;
    if (choice?.intent === 'nl:hide' && !(await confirmHold({
      title: t('hideNote'), hold: t('holdConfirm'), cancel: t('cancel')
    }))) return;
    if (state?.revision === revision) return sendAction({ messageId, button: index });
  },
  sendNote: note => sendAction({ note }, 'note'), openGuide, signOut, safeUrl: httpsUrl, botLink: () => botLink
});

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

function setControl(id, text, glyph) {
  $(id).replaceChildren(icon(glyph), element('span', text));
  $(id).setAttribute('aria-label', text);
}

function settings() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll('[data-aria]').forEach(node => node.setAttribute('aria-label', t(node.dataset.aria)));
  $('language').textContent = language === 'fa' ? 'EN' : 'فا';
  $('language').setAttribute('aria-label', language === 'fa' ? 'English' : 'فارسی');
  setControl('theme', t('themeDim'), 'moon');
  $('theme').setAttribute('aria-pressed', String(theme === 'dark'));
  setControl('guide-open', t('guide'), 'help');
  for (const id of ['section-back', 'developer-back']) setControl(id, t('back'), 'arrow-back');
  if (inTelegram) {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
    try { tg.setHeaderColor?.(color); tg.setBackgroundColor?.(color); tg.setBottomBarColor?.(color); } catch {}
  }
  if ($('guide').open) renderGuide();
  if (state) render();
}

function logout(message = '') {
  token = null;
  state = null;
  route = 'home';
  runtime = null;
  developerView = 'services';
  selectedNote = null;
  guideSeen = false;
  logFeed = [];
  logPaused = false;
  $('log-pause').setAttribute('aria-pressed', 'false');
  for (const id of ['service-count', 'plugin-count', 'services', 'plugins', 'logs', 'log-service']) $(id).replaceChildren();
  $('operations-link').removeAttribute('href');
  clearInterval(pairing);
  clearInterval(logTimer);
  clearTimeout(backgroundTimer);
  if ($('guide').open) $('guide').close();
  $('login').hidden = false;
  $('workspace').hidden = true;
  $('guide-open').hidden = true;
  $('profile-shortcut').hidden = true;
  $('pairing').hidden = true;
  $('sign-in').hidden = false;
  $('login-status').textContent = message;
  tg?.BackButton?.hide();
}

async function signOut() {
  await api('/api/logout', {}).catch(() => {});
  logout();
}

async function signedIn(session) {
  clearInterval(pairing);
  token = session.token;
  try { state = await api('/api/state'); }
  catch (error) { logout(explain(error)); return; }
  route = 'home';
  guideSeen = state.user.guideDone !== false;
  $('login').hidden = true;
  $('workspace').hidden = false;
  $('guide-open').hidden = false;
  $('profile-shortcut').hidden = false;
  render();
  if (inTelegram && state.menu.length && !guideSeen) openGuide();
}

function showNotice(message = '') { $('notice').textContent = message; }

function openGuide() {
  if ($('guide').open) return;
  guideAnchor = document.activeElement;
  guideIndex = 0;
  renderGuide();
  $('guide').showModal();
  $('guide-next').focus();
}

function renderGuide() {
  const tips = launchGuide[language];
  const [glyph, title, example, detail] = tips[guideIndex];
  $('guide-count').textContent = [t('guide'), number(guideIndex + 1), t('guideOf'), number(tips.length)].join(' ');
  $('guide-example').replaceChildren(icon(glyph), element('span', example));
  $('guide-title').textContent = title;
  $('guide-text').textContent = detail;
  $('guide-track').replaceChildren(...tips.map((_, index) => {
    const mark = element('span');
    if (index <= guideIndex) mark.dataset.done = '';
    return mark;
  }));
  $('guide-prev').disabled = guideIndex === 0;
  $('guide-next').textContent = t(guideIndex === tips.length - 1 ? 'guideFinish' : 'next');
}

function closeGuide() {
  $('guide').close();
  if (guideAnchor?.isConnected) guideAnchor.focus({ preventScroll: true });
  if (guideSeen || !state) return;
  guideSeen = true;
  const accountToken = token;
  api('/api/tutorial', {}).catch(() => {
    if (token === accountToken) guideSeen = false;
  });
}

function setupTelegram() {
  if (!inTelegram) return;
  const synchronizeInsets = () => {
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const safe = Number(tg.safeAreaInset?.[side] ?? 0);
      const content = Number(tg.contentSafeAreaInset?.[side] ?? 0);
      document.documentElement.style.setProperty('--mini-' + side, Math.min(140, Math.max(0, safe + content || 0)) + 'px');
    }
  };
  const expand = () => { if (!tg.isFullscreen) tg.expand?.(); };
  tg.ready?.();
  tg.onEvent?.('safeAreaChanged', synchronizeInsets);
  tg.onEvent?.('contentSafeAreaChanged', synchronizeInsets);
  tg.onEvent?.('fullscreenFailed', expand);
  synchronizeInsets();
  if (!tg.isFullscreen && tg.isVersionAtLeast?.('8.0') && tg.requestFullscreen) {
    try { tg.requestFullscreen(); } catch { expand(); }
  } else expand();
  tg.BackButton?.onClick(goBack);
}

let navUnmount = null, navGeneration = 0, navKey = '';
let glisseAdapter;
function renderNav() {
  const active = { note: 'notes', myRatings: 'home', schedule: 'home' }[route] ?? route;
  const items = [['home','semesterTab'], ['planner','planner'], ['notes','libraryTab'], ['profile','profileTab']]
    .filter(([key]) => key === 'home' || state.menu.includes(key));
  const key = [language, active, Boolean(state.menu.length), ...items.map(([name]) => name)].join(':');
  if (navKey === key) return;
  navKey = key;
  const generation = ++navGeneration;
  navUnmount?.();
  navUnmount = null;
  $('nav').hidden = !state.menu.length;
  $('nav').replaceChildren(...items.map(([key, label]) => {
      const control = button(t(label), () => go(key), 'nav-item', key);
      if (active === key) control.setAttribute('aria-current', 'page');
      return control;
    }));
  if (!state.menu.length) return;
  glisseAdapter ??= import('./glisse/bundle.js?v=b9720c10bca0d181').catch(() => null);
  glisseAdapter.then(adapter => {
    if (!adapter || generation !== navGeneration || !document.getElementById('glisse-styles')?.sheet) return;
    const nav = $('nav');
    const native = [...nav.children];
    const host = document.createElement('div');
    host.className = 'civilbot-glisse-nav';
    nav.append(host);
    try {
      navUnmount = adapter.mountTabBar(host, items.map(([key, label]) => ({ key, label: t(label), icon: icon(key).outerHTML })), active, go);
      native.forEach(control => { control.hidden = true; });
    } catch { host.remove(); }
  });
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
  const planner = route === 'planner';
  const display = state.messages.at(-1)?.view;
  const heads = { timing: 'chooseTiming', review: display?.forecast ? 'coursesOnly' : 'courseGroups',
    groups: 'chooseGroups', paper: 'finalPaper' };
  const routeLabels = { notes: state.step === 'home' ? 'library' : 'notes', schedule: 'weekly',
    note: 'noteDetail', myRatings: 'myInstructors', developerMenu: 'developerMenu', home: 'overview' };
  const title = planner
    ? heads[display?.kind] ?? (state.step === 'choose_standing' ? 'academicStatus' : 'planner')
    : routeLabels[route] ?? route;
  $('section-title').textContent = t(title);
  $('section-back').hidden = route === 'home';
  $('planner-track').hidden = !planner || !state.step;
  if (planner && state.step) views.plannerTracker($('planner-track'), state);
  views.workflow($('cards'), route, state, selectedNote, pending);
  const input = ['schedule','note','home'].includes(route) ? null : state.input;
  const hasTextField = Boolean(input?.text);
  const hasAttachment = Boolean(input?.file);
  $('composer').hidden = !hasTextField && !hasAttachment && !input?.telegram;
  $('message').hidden = !hasTextField || Boolean(input?.multiline);
  $('long-message').hidden = !hasTextField || !input?.multiline;
  $('message-label').hidden = !hasTextField;
  $('message-label').htmlFor = input?.multiline ? 'long-message' : 'message';
  $('message-label').textContent = input?.label ? t(input.label) : '';
  $('message').type = input?.search ? 'search' : 'text';
  $('attach').hidden = !hasAttachment;
  $('attach').disabled = pending;
  $('upload').disabled = !hasAttachment || pending;
  $('upload').accept = input?.label === 'workbook' ? '.xlsx,.csv' : '';
  $('send').hidden = !hasTextField && !hasAttachment;
  $('send').disabled = pending;
  $('send').textContent = t(input?.search ? 'findNotes' : 'send');
  $('composer-telegram')?.remove();
  if (input?.telegram && botLink) {
    const link = element('a', t('coursePhotosInTelegram'), 'secondary');
    link.id = 'composer-telegram';
    bindLink(link, botLink, true);
    $('composer').append(link);
  }
  const working = pending || Boolean(state.background);
  $('progress').hidden = !state.draft && !working;
  $('busy-progress').hidden = !working;
  $('progress-text').textContent = state.draft ? local(state.draft) : working ? t('processing') : '';
}

function renderRuntime() {
  if (!runtime) return;
  for (const [kind, items, target] of [['service', runtime.services, 'services'], ['plugin', runtime.plugins, 'plugins']]) {
    const activeCount = items.filter(item => item.available && (kind === 'service' ? item.state === 'active' : item.active)).length;
    $(kind + '-count').textContent = items.length
      ? t('runtimeCount').replace('{active}', number(activeCount)).replace('{total}', number(items.length))
      : t('runtimeEmpty');
    $(target).replaceChildren(...items.map(item => {
      const row = element('div', null, 'runtime-row');
      const name = kind === 'service' ? language === 'en' ? item.englishName : item.name
        : language === 'en' ? englishPlugins[item.id] ?? item.name : item.name;
      const enabled = kind === 'plugin' ? item.enabled : !['inactive', 'failed', 'unknown'].includes(item.state);
      const status = !item.available ? 'missing' : kind === 'service' ? states[item.state] ?? 'pending'
        : item.active ? 'running' : item.enabled ? 'waitingDependencies' : 'inactive';
      const info = element('div', name);
      const badge = element('small', t(status), 'runtime-status');
      badge.dataset.status = status;
      info.append(badge);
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
}

function renderDeveloperView() {
  for (const control of $('developer-tabs').querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control.dataset.runtimeView === developerView));
  }
  for (const panel of $('developer').querySelectorAll('[data-runtime-panel]')) {
    panel.hidden = panel.dataset.runtimePanel !== developerView;
  }
}

function syncLogTimer() {
  clearInterval(logTimer);
  if (route === 'developer' && developerView === 'logs') logTimer = setInterval(loadLogs, 7000);
}

function render() {
  avatar($('avatar'), state.user);
  const isHome = route === 'home' && state.menu.length > 0;
  $('home').hidden = !isHome;
  $('developer').hidden = route !== 'developer';
  $('workflow').hidden = isHome || route === 'developer';
  $('workspace').setAttribute('aria-busy', String(pending));
  if (route === 'profile') $('profile-shortcut').setAttribute('aria-current', 'page');
  else $('profile-shortcut').removeAttribute('aria-current');
  renderNav();
  if (isHome) views.home($('home'), state);
  else if (route !== 'developer') renderWorkflow();
  else {
    const ops = httpsUrl(state.user.operationsUrl);
    $('operations-link').hidden = !ops;
    if (ops) $('operations-link').href = ops;
    renderDeveloperView();
    renderRuntime();
    if (developerView === 'logs') showLogs();
  }
  if (inTelegram) {
    if (route === 'home') tg.BackButton?.hide();
    else tg.BackButton?.show();
  }
  clearTimeout(backgroundTimer);
  if (state.background && !pending) backgroundTimer = setTimeout(async () => {
    const previous = token;
    try {
      const result = await api('/api/state');
      if (token !== previous || pending) return;
      state = result;
    } catch (error) { handleError(error); }
    if (state) render();
  }, 2700);
}

function showLogs() {
  const box = $('logs');
  const end = box.scrollHeight - box.clientHeight - box.scrollTop < 50;
  const format = logFormats[language === 'fa' ? 'fa-IR' : 'en'];
  box.textContent = logFeed.length ? logFeed.map(row => (row.time ? format.format(new Date(row.time)) + '  ' : '') + row.message).join('\n') : t('noLogs');
  if (end) box.scrollTop = box.scrollHeight;
}

async function loadLogs() {
  if (route !== 'developer' || developerView !== 'logs' || logPaused || logBusy || !runtime) return;
  const id = $('log-service').value;
  if (!id) return;
  const session = token;
  logBusy = true;
  try {
    const { rows } = await api('/api/developer/logs?service=' + encodeURIComponent(id));
    if (token === session && $('log-service').value === id) { logFeed = rows; showLogs(); }
  } catch (error) { handleError(error); }
  finally { logBusy = false; }
}

async function loadRuntime() {
  const session = token;
  const panels = [...$('developer').querySelectorAll('.runtime-panel')];
  for (const panel of panels) panel.setAttribute('aria-busy', 'true');
  try {
    const snapshot = await api('/api/developer/runtime');
    if (token !== session) return;
    runtime = snapshot;
    renderRuntime();
    await loadLogs();
  } finally { for (const panel of panels) panel.removeAttribute('aria-busy'); }
}

function handleError(error) {
  if (error.status === 401) logout(t('loginAgain'));
  else showNotice(explain(error));
}

async function changeRuntime(command, name) {
  if (pending) return;
  const reload = command.kind === 'plugin' && command.action === 'restart';
  const question = reload ? t('confirmRestart') : t(command.action) + ' · ' + name + '؟';
  if (command.action === 'stop') {
    if (!(await confirmHold({ title: question, hold: t('holdConfirm'), cancel: t('cancel') }))) return;
  } else if (command.action !== 'start' && !confirm(question)) return;
  if (pending || route !== 'developer') return;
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
  if (pending || !state) return false;
  pending = true;
  showNotice();
  render();
  const previous = token;
  const poll = setInterval(async () => {
    try {
      const progress = await api('/api/state');
      if (token === previous && pending && progress.draft) $('progress-text').textContent = local(progress.draft);
    } catch {}
  }, 3000);
  try {
    const result = await api('/api/action', { ...action, revision: state.revision });
    if (token !== previous) return false;
    state = result;
    if (destination) route = destination;
    else if (action.back && state.section === 'home') route = 'home';
    return true;
  } catch (error) {
    handleError(error);
    if (state && error.status === 400) state = await api('/api/state').catch(() => state);
    return false;
  } finally { clearInterval(poll); pending = false; if (state) render(); }
}

function clearComposer() {
  $('message').value = '';
  $('long-message').value = '';
  $('upload').value = '';
  $('file-name').textContent = '';
  composerFeedback();
}

function composerFeedback(message = '', field = null) {
  for (const id of ['message', 'long-message', 'attach']) $(id).removeAttribute('aria-invalid');
  if (field) field.setAttribute('aria-invalid', 'true');
  $('composer-feedback').textContent = message;
}

async function go(key, item = null) {
  if (pending || !state) return;
  clearInterval(logTimer);
  showNotice();
  clearComposer();
  if (key === 'note' && item) {
    selectedNote = item;
    route = key;
    render();
  } else if (key === 'schedule') {
    route = key;
    render();
  } else if (key === 'developer' && state.user.developer) {
    route = key;
    render();
    await loadRuntime().catch(handleError);
    syncLogTimer();
  } else if (key === 'myRatings') {
    if (await sendAction({ menu: 'ratings' }, key)) {
      const action = newestAction(state, 'rt:mine');
      if (action) await sendAction({ messageId: action.messageId, button: action.index }, key);
    }
  } else {
    await sendAction({ menu: key === 'developerMenu' ? 'developer' : key }, key);
  }
}

async function goBack() {
  if (pending || !state || route === 'home') return;
  if (route === 'note') return go('notes');
  if (route === 'developerMenu') return go('developer');
  if ((route === 'notes' && ['home', null].includes(state.step))
    || (['ratings', 'myRatings'].includes(route) && state.step === 'categories')) return go('home');
  if (['schedule', 'profile', 'developer'].includes(route) && (route !== 'profile' || !state.step)) return go('home');
  clearComposer();
  return sendAction({ back: true });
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

$('brand-mark').append(icon('brand'));
$('login-mark').append(icon('brand'));
$('language').addEventListener('click', () => { language = language === 'fa' ? 'en' : 'fa'; store('language', language); settings(); });
$('theme').addEventListener('click', () => {
  const apply = () => { theme = theme === 'dark' ? 'light' : 'dark'; store('theme', theme); settings(); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
  else apply();
});
$('brand').addEventListener('click', () => go('home'));
$('profile-shortcut').addEventListener('click', () => go('profile'));
$('guide-open').addEventListener('click', openGuide);
$('guide-skip').addEventListener('click', closeGuide);
$('guide').addEventListener('cancel', event => { event.preventDefault(); closeGuide(); });
$('guide-prev').addEventListener('click', () => { guideIndex -= 1; renderGuide(); if (!guideIndex) $('guide-next').focus(); });
$('guide-next').addEventListener('click', () => {
  if (guideIndex + 1 === launchGuide[language].length) closeGuide();
  else { guideIndex += 1; renderGuide(); }
});
swipe($('guide-example'), direction => {
  const forward = language === 'fa' ? direction > 0 : direction < 0;
  if (forward && guideIndex + 1 < launchGuide[language].length) $('guide-next').click();
  else if (!forward && guideIndex > 0) $('guide-prev').click();
  else return false;
});
$('section-back').addEventListener('click', goBack);
$('developer-back').addEventListener('click', goBack);
$('sign-in').addEventListener('click', begin);
$('attach').addEventListener('click', () => $('upload').click());
$('upload').addEventListener('change', () => { $('file-name').textContent = $('upload').files[0]?.name ?? ''; });
$('composer').addEventListener('input', () => composerFeedback());
$('composer').addEventListener('submit', async event => {
  event.preventDefault();
  if (pending || !state?.input || $('composer').hidden) return;
  const message = $(state.input.multiline ? 'long-message' : 'message');
  const file = state.input.file ? $('upload').files[0] : null;
  const text = state.input.text ? message.value.trim() : '';
  if (!text && !file) {
    const field = state.input.text ? message : $('attach');
    composerFeedback(t(state.input.text ? 'enterResponse' : 'chooseAttachment'), field);
    field.focus();
    return;
  }
  if (file?.size > maxUpload) { composerFeedback(t('fileTooLarge'), $('attach')); $('attach').focus(); return; }
  try {
    const payload = { text };
    if (file) payload.file = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    if (await sendAction(payload)) clearComposer();
  } catch (error) { handleError(error); }
});
$('developer-menu').addEventListener('click', () => go('developerMenu'));
$('developer-tabs').addEventListener('click', event => {
  const view = event.target.closest('button[data-runtime-view]')?.dataset.runtimeView;
  if (!view || developerView === view) return;
  developerView = view;
  renderDeveloperView();
  syncLogTimer();
  if (view === 'logs') { showLogs(); void loadLogs(); }
});
$('reload').addEventListener('click', () => loadRuntime().catch(handleError));
$('log-service').addEventListener('change', loadLogs);
$('log-pause').addEventListener('click', () => {
  logPaused = !logPaused;
  $('log-pause').setAttribute('aria-pressed', String(logPaused));
  if (!logPaused) void loadLogs();
});
settings();
setupTelegram();
api('/api/health').then(({ botUsername, version }) => {
  if (/^\d+\.\d+\.\d+$/.test(version)) {
    $('developer-version').textContent = 'v' + version;
    $('developer-version').hidden = false;
  }
  if (/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) {
    botLink = 'https://t.me/' + botUsername;
    if (state && !pending) render();
  }
}).catch(() => {});
if (inTelegram) void begin();
