import { icon } from './icons.js?v=b9720c10bca0d181';
import { particleFeedback, swipe } from './motion.js?v=b9720c10bca0d181';

export function element(tag, value = null, css = '') {
  const node = document.createElement(tag);
  if (value !== null) node.textContent = value;
  if (css) node.className = css;
  return node;
}

export function button(text, onClick, css = 'secondary', glyph = null) {
  const node = element('button', null, css);
  node.type = 'button';
  if (glyph) node.append(icon(glyph));
  node.append(element('span', text));
  node.addEventListener('click', onClick);
  return node;
}

const navigation = new Set(['menu', 'back']);
const days = {
  fa: ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'],
  en: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
};
const shortDays = {
  en: ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
};
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', hourCycle: 'h23', hour: 'numeric',
  minute: 'numeric', timeZone: 'Asia/Tehran' });
function clock() {
  const date = Object.fromEntries(weekday.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return { day: days.en.indexOf(date.weekday), minute: Number(date.hour) * 60 + Number(date.minute) };
}
function nextMeeting(meetings) {
  const { day, minute } = clock();
  const distance = item => (item.day - day + 7) % 7 + (item.day === day && item.start < minute ? 7 : 0);
  return [...meetings].sort((a, b) => distance(a) - distance(b) || a.start - b.start)[0];
}
function clean(value) {
  return String(value ?? '').replace(/^(?:[\p{Extended_Pictographic}\uFE0F\u200D]\s*)+/u, '').trim();
}

export function avatar(node, user) {
  const name = user?.name ?? '';
  node.replaceChildren(document.createTextNode([...name.trim()][0]?.toLocaleUpperCase() ?? 'C'));
  const photo = user?.photoUrl;
  if (typeof photo !== 'string' || photo.length > 90000) return;
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
    try {
      const target = new URL(photo);
      if (target.protocol !== 'https:' || target.username || target.password
        || !['t.me', 'telegram.org', 'cdn.telegram.org'].includes(target.hostname)) return;
    } catch { return; }
  }
  const image = element('img');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => image.remove(), { once: true });
  image.src = photo;
  node.append(image);
}

function actionsOf(message) {
  return (message?.buttons ?? []).flat().map((choice, index) => ({ choice, index, messageId: message.id }))
    .filter(({ choice }) => !navigation.has(choice.intent));
}

export function newestAction(state, intent) {
  for (const message of [...(state?.messages ?? [])].reverse()) {
    const action = actionsOf(message).find(({ choice }) => choice.intent === intent);
    if (action) return action;
  }
  return null;
}

function iconBox(glyph) {
  const node = element('span', null, 'icon-box');
  node.append(icon(glyph));
  return node;
}
function statusRow(title, detail, glyph) {
  const content = element('span', null, 'list-content');
  const words = element('span', null, 'list-copy');
  words.append(element('strong', title));
  if (detail) words.append(element('small', detail));
  content.append(iconBox(glyph), words);
  return content;
}

export function createViews({ t, number, language, local, go, choose, sendNote, download, openGuide, signOut, safeUrl, botLink }) {
  const selectedNotes = new Set();
  let libraryOwner, selectingNotes = false;
  let timeChoice = null, timeMessage = null;
  let scheduleDay = null;
  const words = text => clean(local(text));
  const arrow = () => icon('arrow-next');
  const pick = action => () => choose(action);
  const currentDay = meeting => days[language()][meeting.day];
  const time = minutes => number(Math.floor(minutes / 60)) + ':' + number(minutes % 60).padStart(2, language() === 'fa' ? '۰' : '0');
  const groupName = value => language() === 'en' ? String(value ?? '').replace(/^گروه\s*/u, 'Section ').replace(/[۰-۹]/g,
    digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))) : value;
  const meetingLine = (entry, withDay = true) => [withDay ? currentDay(entry) : '', time(entry.start) + '–' + time(entry.end),
    entry.room ? t('room') + ' ' + entry.room : '',
    entry.week === 'odd' ? (language() === 'fa' ? 'هفتهٔ فرد' : 'odd weeks')
      : entry.week === 'even' ? (language() === 'fa' ? 'هفتهٔ زوج' : 'even weeks') : ''].filter(Boolean).join(' · ');
  const showActions = (key, state) => state.menu.includes(key) || key === 'developer' && state.user.developer;

  function clickableRow(title, detail, glyph, action, trailing = arrow()) {
    const row = button('', action, 'list-row');
    row.replaceChildren(statusRow(title, detail, glyph), trailing);
    return row;
  }

  function noteRow(note) {
    const detail = [note.course && note.course !== note.title ? note.course : '', note.professor].filter(Boolean).join(' · ');
    return clickableRow(note.title, detail, 'file', () => go('note', note));
  }

  function home(container, state) {
    const academic = state.academic ?? {};
    const plan = academic.plan;
    const hero = element('section', null, 'hero');
    const period = plan?.semester ?? { year: academic.year, term: academic.semester };
    if (period.year) hero.append(element('small', t(period.term === 2 ? 'spring' : 'fall') + ' ' + number(period.year), 'hero-period'));
    hero.append(element('h1', t('semesterPlan')));
    if (plan?.units != null) hero.append(element('p', number(plan.units) + ' ' + t('units') + ' · ' + t('planned')));
    if (showActions('planner', state)) hero.append(button(t(plan ? 'openPlanner' : 'buildPlan'), () => go('planner'), 'hero-action', 'arrow-next'));
    const shortcuts = element('div', null, 'home-shortcuts');
    for (const [key, label, detail] of [['notes', 'library', 'libraryHint'], ['ratings', 'myInstructors', 'myInstructorHint']]) {
      if (!showActions(key, state)) continue;
      const control = button('', () => go(key === 'ratings' ? 'myRatings' : key), 'shortcut');
      control.replaceChildren(iconBox(key), element('strong', t(label)), element('small', t(detail)));
      shortcuts.append(control);
    }
    const upcoming = element('section', null, 'panel upcoming');
    const heading = element('div', null, 'panel-heading');
    heading.append(element('h2', t('upcomingClass')), button(t('weekly'), () => go('schedule'), 'unadorned', 'arrow-next'));
    upcoming.append(heading);
    const upcomingClass = nextMeeting(plan?.meetings ?? []);
    if (upcomingClass) upcoming.append(clickableRow(upcomingClass.title, meetingLine(upcomingClass), 'clock', () => go('schedule')));
    else upcoming.append(element('p', t('noPlan'), 'muted'));
    container.replaceChildren(hero, shortcuts, upcoming);
  }

  function schedule(container, state) {
    const meetings = state.academic?.plan?.meetings ?? [];
    if (!meetings.length) {
      container.append(element('p', t('noPlan'), 'panel muted'),
        button(t('buildPlan'), () => go('planner'), 'primary', 'planner'));
      return;
    }
    if (scheduleDay === null) scheduleDay = nextMeeting(meetings)?.day ?? clock().day;
    const week = element('div', null, 'days');
    const dayPanel = element('div', null, 'panel');
    const activeDays = new Set(meetings.map(item => item.day));
    const count = activeDays.has(6) ? 7 : activeDays.has(5) ? 6 : 5;
    swipe(week, direction => {
      const following = scheduleDay + direction * (language() === 'fa' ? 1 : -1);
      if (following < 0 || following >= count) return false;
      scheduleDay = following;
      selectDay();
      return true;
    });
    function selectDay() {
      week.replaceChildren(...(language() === 'fa' ? days.fa : shortDays.en).slice(0, count).map((text, index) => {
        const control = button(text, () => { scheduleDay = index; selectDay(); }, 'day');
        control.setAttribute('aria-pressed', String(index === scheduleDay));
        return control;
      }));
      const daily = meetings.filter(item => item.day === scheduleDay);
      dayPanel.replaceChildren(element('h2', days[language()][scheduleDay]),
        ...daily.map(item => {
          const row = element('div', null, 'list-row');
          row.append(statusRow(item.title, [meetingLine(item, false), groupName(item.group)].filter(Boolean).join(' · '), 'clock'));
          return row;
        }));
      if (!daily.length) dayPanel.append(element('p', t('noMeeting'), 'muted empty-state'));
    }
    selectDay();
    container.append(week, dayPanel);
  }

  function library(container, state) {
    const criteria = element('section', null, 'panel library-search');
    const heading = element('div', null, 'search-heading');
    heading.append(iconBox('search'), element('h2', t('libraryQuestion')));
    criteria.append(heading);
    const last = state.messages.findLast(message => actionsOf(message).some(({ choice }) => choice.intent === 'nl:find'));
    const options = actionsOf(last);
    const choices = options.filter(({ choice }) => choice.intent === 'nl:find');
    const selectors = element('div', null, 'split-actions');
    for (const option of choices) {
      const instructor = /استاد/u.test(option.choice.text);
      selectors.append(button(t(instructor ? 'byInstructor' : 'byCourse'), pick(option),
        'secondary', instructor ? 'ratings' : 'notes'));
    }
    if (selectors.childElementCount) criteria.append(selectors);
    const recent = element('section', null, 'panel');
    const recentHeading = element('div', null, 'panel-heading');
    recentHeading.append(element('h2', t('latestNotes')));
    recent.append(recentHeading);
    if (state.library?.length) {
      if (libraryOwner !== state.user.id) {
        libraryOwner = state.user.id;
        selectedNotes.clear();
        selectingNotes = false;
      }
      const notes = state.library;
      const toolbar = element('section', null, 'selection-toolbar');
      toolbar.setAttribute('role', 'group');
      toolbar.setAttribute('aria-label', t('selectNotes'));
      const stack = element('div', null, 'note-stack');
      const tally = element('span', null, 'selection-count');
      tally.setAttribute('role', 'status');
      const toggle = button(t('selectNotes'), () => {
        selectingNotes = !selectingNotes;
        if (!selectingNotes) selectedNotes.clear();
        updateSelection();
      }, 'unadorned');
      recentHeading.append(toggle);
      const rows = notes.map(note => {
        const row = element('div', null, 'selectable-note');
        const checkbox = element('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('aria-label', note.title);
        const select = checked => {
          if (checked) selectedNotes.add(note.token);
          else selectedNotes.delete(note.token);
          updateSelection();
          if (checked) particleFeedback(stack);
        };
        checkbox.addEventListener('change', () => select(checkbox.checked));
        row.append(checkbox, noteRow(note));
        swipe(row, () => {
          selectingNotes = true;
          select(!selectedNotes.has(note.token));
        });
        recent.append(row);
        return { row, checkbox, note };
      });
      function updateSelection() {
        const selected = notes.filter(note => selectedNotes.has(note.token));
        toggle.querySelector('span').textContent = t(selectingNotes ? 'doneSelecting' : 'selectNotes');
        toggle.setAttribute('aria-pressed', String(selectingNotes));
        for (const { row, checkbox, note } of rows) {
          checkbox.hidden = !selectingNotes;
          checkbox.checked = selectedNotes.has(note.token);
          row.toggleAttribute('data-selected', checkbox.checked);
        }
        stack.replaceChildren(...selected.slice(0, 3).map(note => {
          const cover = button('', () => go('note', note), 'stack-cover', 'file');
          cover.setAttribute('aria-label', note.title);
          cover.title = note.title;
          return cover;
        }));
        tally.textContent = t('selectedNotes').replace('{count}', number(selected.length));
        toolbar.hidden = !selected.length;
      }
      toolbar.append(stack, tally);
      recent.append(toolbar);
      updateSelection();
    } else recent.append(element('p', t('noNotes'), 'muted empty-state'));
    container.append(criteria, recent);
    const tools = options.filter(({ choice }) => choice.intent !== 'nl:find');
    if (tools.length) container.append(actionGroup(tools));
  }

  function note(container, selected, state, pending) {
    if (!selected) return;
    const panel = element('section', null, 'panel');
    panel.append(statusRow(selected.title, [selected.course, selected.professor].filter(Boolean).join(' · '), 'file'));
    const deliver = button(t('sendToTelegram'), () => sendNote(selected.token), 'primary', 'download');
    deliver.disabled = pending;
    container.append(panel, deliver);
    if (state.step !== 'home' && state.section === 'notes') {
      const recent = state.messages.findLast(message => message.text && !message.buttons.flat().some(choice => choice.intent === 'menu'));
      if (recent) container.append(element('p', words(recent.text), 'panel muted'));
    }
  }

  function plannerTracker(node, state) {
    const view = state.messages.at(-1)?.view;
    const current = view?.kind === 'paper' ? 3 : ['review', 'groups'].includes(view?.kind) || state.step === 'review' ? 2
      : state.step === 'choose_time' ? 1 : 0;
    const keys = view?.forecast ? ['chooseTerm', 'coursesOnly', 'finalPaper']
      : ['chooseTerm', 'chooseTiming', 'courseGroups', 'finalPaper'];
    const stage = view?.forecast ? (view.kind === 'paper' ? 2 : 1) : current;
    const progress = element('ol', null, 'planner-track');
    for (const [index, key] of keys.entries()) {
      const item = element('li');
      if (index === stage) item.setAttribute('aria-current', 'step');
      if (index < stage) item.dataset.done = '';
      const mark = element('span', null, 'step-mark');
      if (index < stage) mark.append(icon('check'));
      else mark.textContent = number(index + 1);
      item.append(mark, element('span', t(key)));
      progress.append(item);
    }
    node.replaceChildren(progress);
  }

  function actionGroup(options) {
    const group = element('div', null, 'action-row');
    for (const action of options) {
      const { choice } = action;
      const css = choice.style === 'success' || choice.style === 'primary' ? 'primary' : choice.style === 'danger' ? 'secondary danger' : 'secondary';
      const routeLabels = { 'cp:av': 'addCourse', 'cp:rv': 'removeCourse', 'cp:paper': 'reviewPaper',
        'cp:done': 'finishPdf', 'cp:lastpdf': 'downloadPdf', 'cp:next': 'coursesOnly',
        'cp:mode': /^.*سابقه/u.test(choice.text) ? 'yourHistory' : 'yourPreferences' };
      const key = routeLabels[choice.intent];
      const label = key && t(key) !== key ? t(key) : words(choice.text);
      const url = safeUrl(choice.url ?? (choice.telegram ? botLink() : ''));
      if (url) {
        const link = element('a', choice.telegram ? t('telegramOnly') : label, css);
        link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        group.append(link);
      } else if (choice.action) {
        const item = button(label, pick(action), css);
        group.append(item);
      }
    }
    return group;
  }

  function renderTime(container, message, view) {
    if (message.id !== timeMessage) {
      timeMessage = message.id;
      timeChoice = view.timePreference;
    }
    const options = actionsOf(message);
    const form = element('section', null, 'time-options');
    const submit = button(t('seeGroups'), () => {
      const action = options.find(({ choice }) => choice.item === timeChoice);
      if (action) choose(action);
    }, 'primary', 'arrow-next');
    for (const { choice } of options) {
      const key = choice.item;
      const control = button('', () => {
        timeChoice = key;
        for (const row of form.querySelectorAll('button')) row.setAttribute('aria-pressed', String(row.dataset.timing === key));
      }, 'choice');
      control.dataset.timing = key;
      control.setAttribute('aria-pressed', String(key === timeChoice));
      control.replaceChildren(statusRow(t(key), t(key + 'Hint'), key === 'morning' ? 'sun' : key === 'afternoon' ? 'moon' : 'clock'), icon('check'));
      form.append(control);
    }
    container.append(element('p', t('timeQuestion'), 'muted'), form, submit);
  }

  function plannerReview(container, message, view) {
    const options = actionsOf(message);
    const panel = element('section', null, 'panel');
    const heading = element('div', null, 'panel-heading');
    heading.append(element('h2', view.forecast ? t('coursesOnly') : t('semesterPlan')),
      element('span', number(view.units) + ' / ' + number(view.limit) + ' ' + t('units'), 'chip'));
    panel.append(heading);
    if (view.morningException) panel.append(element('p', t('morningException'), 'warning'));
    if (view.conflict) panel.append(element('p', local(view.conflict), 'warning'));
    for (const course of view.courses) {
      const group = options.find(({ choice }) => choice.intent === 'cp:groups' && choice.item === course.id);
      const row = element('div', null, 'course-row');
      const summary = element('div', null, 'course-summary');
      const heading = element('strong', course.title);
      const label = [course.professor, groupName(course.group), number(course.units) + ' ' + t('units')].filter(Boolean).join(' · ');
      summary.append(heading, element('span', label, 'muted'));
      for (const meeting of course.meetings) summary.append(element('small', meetingLine(meeting)));
      if (course.offeringMissing) summary.append(element('small', t('offeringNotSet')));
      row.append(summary);
      if (group) row.append(button(t('selectGroup'), pick(group), 'secondary compact'));
      panel.append(row);
    }
    if (!view.courses.length) panel.append(element('p', words(message.text), 'muted'));
    const controls = options.filter(({ choice }) => choice.intent !== 'cp:groups');
    const modes = controls.filter(({ choice }) => choice.intent === 'cp:mode');
    if (modes.length) container.append(actionGroup(modes));
    container.append(panel);
    if (view.kind === 'paper') container.append(element('p', t('notOfficial'), 'muted'));
    container.append(actionGroup(controls.filter(({ choice }) => choice.intent !== 'cp:mode')));
  }

  function groups(container, message, view) {
    const options = actionsOf(message);
    const list = element('section', null, 'panel');
    list.append(element('h2', view.title));
    if (view.morningException) list.append(element('p', t('onlyMorning'), 'warning'));
    if (view.error) list.append(element('p', local(view.error), 'warning'));
    for (const [index, group] of view.groups.entries()) {
      const action = options.filter(({ choice }) => choice.intent === 'cp:pick')[index];
      if (!action) continue;
      const row = clickableRow(groupName(group.group), [group.professor, ...group.meetings.map(item => meetingLine(item))].filter(Boolean).join(' · '),
        group.morning ? 'sun' : 'clock', pick(action), group.selected ? icon('check') : arrow());
      row.setAttribute('aria-pressed', String(group.selected));
      list.append(row);
    }
    container.append(list, actionGroup(options.filter(({ choice }) => choice.intent !== 'cp:pick')));
  }

  function currentMessages(state) {
    const messages = state.messages.filter(message => !message.buttons.flat().some(choice => choice.intent === 'menu'
      && /انتخاب واحد هوشمند/u.test(choice.text)));
    const active = messages.findLastIndex(message => actionsOf(message).length);
    return messages.slice(Math.max(active, messages.length - 2, 0));
  }

  function generic(container, state, isPlanner = false) {
    const files = state.messages.filter(message => message.file).map(message => message.file);
    if (files.length) {
      const panel = element('article', null, 'panel download-panel');
      panel.append(iconBox('file'), element('h2', t(isPlanner ? 'readyPdf' : 'download')));
      for (const file of files) panel.append(button(t('download') + ' · ' + file.name, () => download(file), 'primary', 'download'));
      container.append(panel);
      return;
    }
    for (const message of currentMessages(state)) {
      const card = element('section', null, 'panel');
      const [headline, ...body] = local(message.text).split('\n');
      if (clean(headline)) card.append(element('h2', clean(headline)));
      if (body.some(line => line.trim())) card.append(element('p', body.join('\n').trim(), 'card-body'));
      const rows = actionGroup(actionsOf(message));
      if (rows.childElementCount) card.append(rows);
      if (card.childElementCount) container.append(card);
    }
  }

  function profile(container, state) {
    const panel = element('section', null, 'panel profile-header');
    const photo = element('span', null, 'avatar');
    avatar(photo, state.user);
    panel.append(photo, element('h2', state.user.name));
    if (state.user.username) panel.append(element('small', '@' + state.user.username, 'muted'));
    const tags = element('div', null, 'profile-tags');
    const values = [state.user.profile?.major, state.user.profile?.entranceYear
      ? t('enrollment') + ' ' + number(state.user.profile.entranceYear) : '',
    state.user.profile?.currentTerm ? t('term') + ' ' + number(state.user.profile.currentTerm) : ''];
    for (const value of values.filter(Boolean)) tags.append(element('span', value, 'chip'));
    if (tags.childElementCount) panel.append(tags);
    container.append(panel);
    generic(container, state);
    const tools = element('section', null, 'panel');
    tools.append(element('h2', t('accountTools')));
    for (const key of ['groups', 'classroom', 'manager', 'developer', 'support', 'help']) {
      if (showActions(key, state)) tools.append(clickableRow(t(key), null, key, () => go(key)));
    }
    tools.append(clickableRow(t('guide'), null, 'help', openGuide),
      clickableRow(t('signOut'), null, 'logout', signOut));
    container.append(tools);
  }

  function workflow(container, route, state, selected, pending) {
    container.replaceChildren();
    if (route === 'schedule') return schedule(container, state);
    if (route === 'note') return note(container, selected, state, pending);
    if (route === 'profile') return profile(container, state);
    if (route === 'notes' && state.step === 'home' && state.library !== null) return library(container, state);
    const message = state.messages.at(-1);
    const view = message?.view;
    if (route === 'planner' && view) {
      if (view.kind === 'timing') return renderTime(container, message, view);
      if (view.kind === 'review' || view.kind === 'paper') return plannerReview(container, message, view);
      if (view.kind === 'groups') return groups(container, message, view);
    }
    return generic(container, state, route === 'planner');
  }

  return { home, workflow, plannerTracker };
}
