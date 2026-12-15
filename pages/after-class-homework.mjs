import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const elementKey = 'element-6066-11e4-a52e-4f735466cecf';
const exercises = ['温故知新', '课堂落实', '自我巩固'];
const confirmTitle = '确认已拍完全部题目？';
const learningRenderTimeoutMs = 5000;
const learningDataTimeoutMs = 25_000;
const learningSearchTimeoutMs = 30_000;
const requiredPageTimeoutMs = 45_000;
const requiredPath = /\/afterClass\/required(?:[/?#]|$)/i;
const blocked = message => Object.assign(new Error(message), { code: 'IOS_TEST_BLOCKED' });

function learningScrollContainer() {
  let scroll = [...document.querySelectorAll('.learning-tasks, .lesson-detail .session-container-native')]
    .find(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  while (scroll && (scroll.scrollHeight <= scroll.clientHeight ||
      !/auto|scroll/.test(getComputedStyle(scroll).overflowY))) {
    scroll = scroll.parentElement;
  }
  return scroll || document.scrollingElement;
}

// These selectors are shared by the phone and pad homework routes in the H5 source.
function readHomework(getLearningScrollContainer) {
  const nodes = selector => [...document.querySelectorAll(selector)];
  const text = element => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const shown = element => element && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const enabled = element => shown(element) && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  const actions = [];
  const action = element => {
    if (!enabled(element)) return null;
    actions.push(element);
    return actions.length - 1;
  };
  const courses = nodes('.lesson-card, .course-info-card, .course-card').map(card => ({
    name: text(card.querySelector('.lesson-card__class-name, .course-title')),
    lesson: text(card.querySelector('.lesson-card__lesson')),
    open: action(card.querySelector('.lesson-card__head, .course-title')),
  }));
  const inViewport = element => {
    if (!shown(element)) return false;
    const { top, bottom } = element.getBoundingClientRect();
    const panel = element.closest('.session-container-native')?.getBoundingClientRect();
    return bottom > Math.max(0, panel?.top ?? 0) && top < Math.min(window.innerHeight, panel?.bottom ?? window.innerHeight);
  };
  const lessons = nodes('.lesson-item .course-header-button[aria-expanded="false"]').filter(inViewport)
    .map(element => ({ open: action(element) }));
  const groups = nodes('.accessory-group').filter(shown).map(group => {
    const card = group.closest('.lesson-card');
    return {
      title: text(group.querySelector('.accessory-group__title')),
      course: text(card?.querySelector('.lesson-card__class-name') ?? document.querySelector('.course-info-card .course-title')),
      lesson: text(card?.querySelector('.lesson-card__lesson') ?? group.closest('.lesson-card, .lesson-item')?.querySelector('.course-title, .lesson-title')),
      rows: [...group.querySelectorAll('.accessory-group__row')].filter(shown).map(row => ({
        name: text(row.querySelector('.accessory-group__label')),
        label: text(row.querySelector('.accessory-group__button')),
        open: action(row.querySelector('.accessory-group__button') ?? row),
      })),
    };
  });
  const required = nodes('.homework-phone .accessory-card, .pad-required .pad-block').filter(shown).map(card => ({
    name: text(card.querySelector('.pad-block__name') ?? card.querySelector('.accessory-title')?.firstChild),
    submitted: /^(?:已提交|批改中|判题中|已批改|已完成|待订正)/.test(text(card.querySelector('.submitted-label, .pad-block__status'))),
  }));
  const requiredRoute = /\/afterClass\/required(?:[/?#]|$)/.test(`${location.pathname}${location.hash}`);
  const captureButtons = nodes('.submit-footer .submit-button, .pad-submit-bar__button');
  const visibleCaptureButtons = captureButtons.filter(shown);
  const capture = visibleCaptureButtons.find(enabled) ?? (requiredRoute ? nodes('button, [role="button"]').find(element =>
    enabled(element) && /^(?:拍照提交|去提交(?:温故知新|课堂落实|自我巩固))(?=\s|\+|$)/.test(text(element))) : undefined);
  const optional = nodes('.optional-card, .pad-optional-card').filter(shown).map(card => ({
    key: card.id || text(card.querySelector('.pad-optional-card__index')),
    title: text(card.querySelector('.optional-card-content header > span, .pad-optional-card__index')),
    video: action(card.querySelector('.optional-video__cover, .pad-video-card')),
    camera: action(card.querySelector('.capture-button, .pad-capture-card')),
    result: Boolean(card.querySelector('.answer-content, .pad-optional-card__result')),
    wrong: Boolean(card.querySelector('.answer-status.wrong:not(.correct)'))
      && /待订正|作答错误/.test(text(card.querySelector('.answer-status')))
      || /judge-circle/.test(card.querySelector('.pad-optional-card__judge')?.getAttribute('src') ?? '')
      || /待订正|作答错误/.test(text(card.querySelector('.pad-optional-card__status'))),
  }));
  const params = new URLSearchParams(location.search || location.hash.split('?')[1] || '');
  const path = `${location.pathname}${location.hash.split('?')[0]}`;
  const stat = nodes('.pad-stat').find(node => shown(node) && text(node.querySelector('.pad-stat__title')) === '答对题数');
  const score = text(stat?.querySelector('.pad-stat__value') ?? document.querySelector('.score-row strong'));
  const active = document.querySelector('.pad-required__tab.is-active, .result-tabs .active, nav button.active .accessory-name');
  const exerciseName = node => text(node).match(/温故知新|课堂落实|自我巩固/)?.[0] ?? '';
  const unsubmitted = (document.body?.innerText ?? '').replace(/\s+/g, '').match(/(温故知新|课堂落实|自我巩固)(?:还未|尚未|未)提交/)?.[1];
  const tabs = nodes('.pad-required__tab, nav button:has(.accessory-name), .result-tabs [role="tab"]').filter(shown)
    .map(tab => ({ name: exerciseName(tab), open: action(tab) }));
  const learning = Boolean(document.querySelector('.learning-tasks, .lesson-detail, .course-card')) || groups.length > 0
    || /(?:^|\/)learningIndex\/?$/i.test(path) || /^learningIndex$/i.test(document.title.trim());
  const scroll = learning ? getLearningScrollContainer() : undefined;
  return {
    learning,
    learningScrollTop: scroll?.scrollTop,
    learningBottom: scroll ? scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 2 : true,
    courseDetail: Boolean(document.querySelector('.lesson-detail')) || /(?:^|\/)lessonDetail(?:Temp)?\/?$/i.test(path),
    learningInitialLoading: nodes('.tasks-skeleton, .lesson-detail .loading-content').some(shown),
    learningLoading: nodes('.accessory-skeleton, .accessory-loading').some(inViewport),
    learningPaging: nodes('.learning-tasks .van-list__loading').some(shown),
    learningEmpty: nodes('.learning-tasks .empty-tasks').some(shown),
    learningFinished: nodes('.learning-tasks .van-list__finished-text').some(element => shown(element) && /没有更多|到底/.test(text(element))),
    lessonListReady: nodes('.lesson-detail .lesson-list').some(shown),
    homework: /\/afterClass\/(required|optional)(?:\/|$)/.test(path),
    requiredRoute, optionalRoute: /\/afterClass\/optional(?:[/?#]|$)/i.test(path), title: document.title, url: location.href,
    visibleCaptureButtons: visibleCaptureButtons.length,
    classId: params.get('classId'), lessonId: params.get('lessonId'),
    lessonTitle: text(document.querySelector('.lesson-hero h2, .pad-page__lesson, .pad-nav__title')),
    courses, lessons, groups, required, optional, tabs,
    capture: action(capture), captureLabel: text(capture?.querySelector('span') ?? capture),
    score: /^\d+$/.test(score) ? Number(score) : null,
    active: exerciseName(active), unsubmitted,
    grading: /\/grading\/?$/.test(path),
    actions,
  };
}

const buttonType = 'XCUIElementTypeButton';
const labelType = 'XCUIElementTypeStaticText';
const playerClose = /^(返回|关闭|pc.back.icon(?:\.png)?|icon.white.back(?:\.png)?)$/i;
const cameraClose = /^(backBtn(?:\.png)?|back btn|返回|关闭)$/i;
const playerPhoto = /^(去拍照|拍照|after.class.take.photo.button(?:\.png)?)$/i;

function nativeNodes(tree) {
  const decode = value => value?.replace(/&quot;/g, '"').replace(/&amp;/g, '&') ?? '';
  return [...tree.matchAll(/<(XCUIElementType\w+)\b([^>]+)>/g)].map(([, type, body]) => {
    const attr = key => body.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
    return { type, name: decode(attr('name')), label: decode(attr('label')), visible: attr('visible') === 'true',
      enabled: attr('enabled') !== 'false', x: Number(attr('x')), y: Number(attr('y')),
      width: Number(attr('width')), height: Number(attr('height')) };
  }).filter(node => node.visible);
}

export function isLessonList(nodes, course, lesson) {
  const normalize = value => (value || '').replace(/\s+/g, '');
  const labels = nodes.flatMap(n => [n.name, n.label]).map(normalize);
  if (labels.includes('课后练习') || !labels.includes('课程详情')) return false;
  if (course && !labels.some(text => text.includes(normalize(course)))) return false;
  const number = normalize(lesson).match(/第(\d+)讲/)?.[1];
  return labels.some(text => number ? text.includes(`第${number}讲`) : /第\d+讲/.test(text));
}

export function findPracticeBack(nodes) {
  const app = nodes.find(node => node.type === 'XCUIElementTypeApplication');
  const titles = nodes.filter(n => n.name === '课后练习' || n.label === '课后练习');
  if (!app || !titles.length) return;
  const top = titles.filter(n => n.width < app.width * 0.6 && n.y < app.height * .25);
  const candidates = nodes.filter(n => n.enabled && n.width > 0 && n.height > 0 && n.x >= 0 &&
    n.x + n.width <= app.width * .2 && n.y < app.height * .25 &&
    /Button|Image|Link/.test(n.type) && top.some(t => Math.abs(t.y + t.height/2 - n.y - n.height/2) < 25));
  const namedBack = candidates.filter(n => /^(返回|back|导航返回|返回上一级|图标返回|.*back.*)$/i.test(n.name || n.label));
  if (namedBack.length === 1) return namedBack[0];
  if (candidates.length === 1 && !candidates[0].name && !candidates[0].label) return candidates[0];
  // The H5 chevron may have no AX node. The centered title container leaves a back-button gutter on its left.
  const bars = nodes.filter(n => n.type === 'XCUIElementTypeOther' && n.x >= 24 && n.x <= 64 &&
    Math.abs(n.width + 2*n.x - app.width) <= 3 && n.height >= 20 && n.height <= 64 &&
    top.some(t => Math.abs(t.y + t.height/2 - n.y - n.height/2) < 4));
  if (!candidates.length && bars.length === 1) {
    const bar = bars[0];
    return { x:app.x, y:bar.y, width:bar.x, height:bar.height, enabled:true };
  }
}

export function locateLessonVideo(tree, lesson) {
  const number = lesson?.match(/第\s*(\d+)\s*讲/)?.[1];
  if (!number) return;
  const nodes = nativeNodes(tree);
  const label = node => (node.label || node.name).replace(/\s+/g, '');
  if (!nodes.some(node => label(node) === `第${number}讲专属探索`) ||
      nodes.some(node => /Alert|Sheet/.test(node.type))) return;
  const questions = nodes.filter(node => node.type === labelType && /^第\d+题$/.test(label(node)));
  const first = questions.filter(node => label(node) === '第1题');
  if (first.length !== 1) return;
  const bottom = Math.min(...questions.filter(node => node.y > first[0].y).map(node => node.y));
  const buttons = nodes.filter(node => node.type === buttonType && node.enabled && label(node) === '播放视频讲解' &&
    node.y > first[0].y && node.y + node.height <= bottom && node.width > 0 && node.height > 0 && Number.isFinite(node.x));
  if (buttons.length === 1) return buttons[0];
}

function timerValue(text) {
  return text.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function createAfterClassHomework({ request, mobile, nativeRequest, checkpoint = () => {}, setStage, beginPage = () => {}, observePage = () => {} }) {
  let webview;
  let directPlayback = false;
  const nativeScreen = async () => nativeNodes(await nativeRequest('/source'));
  const directTap = node => nativeRequest('/wda/tap', { x: Math.round(node.x + node.width / 2), y: Math.round(node.y + node.height / 2) });
  async function switchContext(name, timeout = 12_000) {
    await request('POST', '/context', { name }, timeout);
    webview = name === 'NATIVE_APP' ? undefined : name;
  }
  const native = () => switchContext('NATIVE_APP');
  const screen = async () => nativeNodes(await request('GET', '/source', null, 30_000));
  const named = (nodes, pattern, type = buttonType) => nodes.filter(node => node.type === type &&
    [node.name, node.label].some(value => typeof pattern === 'string' ? value === pattern : pattern.test(value)));
  const tappable = node => node?.enabled && Number.isFinite(node.x) && Number.isFinite(node.y) && node.width > 0 && node.height > 0;
  const tap = node => {
    assert.ok(tappable(node), '控件没有可点击的位置。');
    return mobile('tap', { x: Math.round(node.x + node.width / 2), y: Math.round(node.y + node.height / 2) });
  };
  async function waitFor(check, message, timeout = 20_000) {
    const deadline = Date.now() + timeout;
    const guard = /支付|付款码|判题|批改|提交|已拍|照片|拍照|相机|视频|倒计时|取消|地址|协议|优惠|回传|金额/.test(message) ? null : checkpoint(message);
    do {
      const value = await check();
      if (value) { guard?.passed(); return value; }
      await guard?.stalled({ deadline });
      await delay(300);
    } while (Date.now() < deadline);
    throw new Error(message);
  }
  const waitButton = (pattern, message) => waitFor(async () => {
    const buttons = named(await screen(), pattern).filter(tappable);
    if (buttons.length > 1) throw new Error(`找到多个匹配按钮，无法唯一定位 ${pattern}。`);
    return buttons[0];
  }, message);
  const exec = (script, args = [], timeout = 20_000) => request('POST', '/execute/sync', { script, args }, timeout);
  const readPage = `(${readHomework.toString()})(${learningScrollContainer.toString()})`;
  const read = async timeout => {
    const state = await exec(`const { actions, ...state } = ${readPage}; return state;`, [], timeout);
    if (state) observePage({ title: state.title || state.lessonTitle, url: state.url,
      state: state.requiredRoute ? `巩固练习卡片 ${state.required.map(card => card.name).join('、') || '未找到'}，底部提交控件 ${state.visibleCaptureButtons ?? 0} 个` : undefined });
    return state;
  };
  async function web(check, message, timeout = 20_000, prefer = /afterClass/i, targetContext) {
    const start = Date.now();
    const remaining = limit => Math.max(1, Math.min(limit, start + timeout - Date.now()));
    const seen = new Map();
    const guard = /未打开学习页|未打开课程|等待巩固练习 WebView|未打开专属探索/.test(message)
      ? checkpoint(message, { goal: 'webview' }) : null;
    let readPage = false;
    let lastError;
    const readCandidate = async () => {
      try {
        const state = await read(remaining(20_000));
        readPage = true;
        if (check(state)) { guard?.passed(); return state; }
        return undefined;
      } catch (error) {
        if (error.webdriverError === 'invalid session id') throw error;
        lastError = error;
      }
    };
    while (Date.now() - start < timeout) {
      let checked;
      if (webview && !targetContext) {
        checked = webview;
        const state = await readCandidate();
        if (state) return state;
      }
      let contexts;
      try {
        contexts = await mobile('getContexts', { waitForWebviewMs: 0 }, remaining(12_000));
      } catch (error) {
        if (error.webdriverError === 'invalid session id') throw error;
        lastError = error;
        if (/timeout|aborted/i.test(`${error.name} ${error.message}`)) break;
        await delay(600);
        continue;
      }
      const candidates = contexts.filter(item => item.id?.startsWith('WEBVIEW'));
      const preferred = context => +prefer.test(`${context.title ?? ''} ${context.url ?? ''}`);
      candidates.sort((left, right) => preferred(right) - preferred(left));
      for (const context of candidates) {
        const url = (context.url ?? '').replace(/\?[^#]*/g, '').replace(/#.*$/, '');
        seen.set(context.id, [context.title, url].filter(Boolean).join(' ') || context.id);
        if (Date.now() - start >= timeout) break;
        if (context.id === checked || (targetContext && !targetContext(context))) continue;
        try {
          setStage('切换 WebView', message);
          await switchContext(context.id, remaining(12_000));
        } catch (error) {
          if (error.webdriverError === 'invalid session id') throw error;
          lastError = error;
          continue;
        }
        if (targetContext) {
          observePage({ title: context.title, url: context.url, state: '已切换到目标 WebView，等待读取页面' });
        }
        setStage('读取 WebView 页面', message);
        const state = await readCandidate();
        if (state) {
          console.log(`已连接 WebView ${seen.get(context.id)}（${((Date.now() - start) / 1000).toFixed(1)} 秒）`);
          return state;
        }
      }
      // Never dismiss a prompt in a background WebView while looking for the target.
      const current = candidates.find(context => context.id === webview);
      if (readPage && current && (targetContext ? targetContext(current) : preferred(current))) {
        await guard?.stalled({ deadline: start + timeout, progress: [...seen.values()].join() });
      }
      await delay(600);
    }
    const status = seen.size === 0 ? 'Appium 未发现可用 WebView'
      : `${readPage ? '已读取 WebView，但页面内容未匹配' : '已发现 WebView，但无法读取页面'}（${[...seen.values()].join('、')}）`;
    const error = lastError ? `。最近错误 ${lastError.name}${lastError.webdriverError ? ` / ${lastError.webdriverError}` : ''}` : '';
    throw new Error(`${message}。${status}，耗时 ${((Date.now() - start) / 1000).toFixed(1)} 秒${error}`);
  }
  async function clickAction(index, deadline = Infinity, navigate) {
    assert.ok(Number.isInteger(index), '未找到可点击的作业控件。');
    const timeout = limit => Math.max(1, Math.min(limit, deadline - Date.now()));
    const id = await exec(`return ${readPage}.actions[arguments[0]] || null;`, [index], timeout(20_000));
    assert.ok(id?.[elementKey], '作业控件已改变，请核对当前页面。');
    if (Date.now() < deadline) {
      navigate?.();
      await request('POST', `/element/${id[elementKey]}/click`, {}, timeout(15_000));
    }
  }

  async function readLearningUntil(state, ready, deadline, guard) {
    try {
      while (!ready(state) && Date.now() < deadline) {
        await guard?.stalled({ deadline, progress: learningProgress(state) });
        await delay(Math.min(250, Math.max(0, deadline - Date.now())));
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        state = await read(remaining);
      }
    } catch (error) {
      if (!['TimeoutError', 'AbortError'].includes(error.name) || Date.now() < deadline - 1) throw error;
    }
    return state;
  }

  function learningProgress(page) {
    return JSON.stringify([page.learningInitialLoading, page.learningLoading, page.learningPaging, page.learningFinished,
      page.courses.length, page.lessons.length, page.groups.length, page.learningScrollTop]);
  }

  async function waitForLearningList(state, courseDetail = false) {
    const ready = page => !page.learningInitialLoading && (courseDetail
      ? page.lessonListReady || page.lessons.length > 0 || page.groups.length > 0
      : page.learningEmpty || page.courses.some(card => card.name) || page.groups.length > 0);
    const guard = checkpoint(courseDetail ? '课程详情首屏' : '学习首屏', { goal: 'list-loading' });
    state = await readLearningUntil(state, ready, Date.now() + learningDataTimeoutMs, guard);
    if (ready(state)) guard?.passed();
    if (!ready(state)) {
      const list = courseDetail ? '课程讲次' : '学习任务';
      throw blocked(`${list}列表在 25 秒内未完成首屏加载${state.learningInitialLoading ? '，仍显示骨架或加载提示' : ''}。`);
    }
    return state;
  }

  async function scrollLearningPage(fromTop, deadline) {
    return exec(`
      const scroll = (${learningScrollContainer.toString()})();
      if (!scroll) return;
      const maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
      const before = scroll.scrollTop;
      const distance = Math.max(1, Math.round((scroll.clientHeight || window.innerHeight) * 0.8));
      scroll.scrollTop = arguments[0] ? 0 : Math.min(maxTop, Math.max(0, before) + distance);
    `, [fromTop], Math.max(1, deadline - Date.now()));
  }

  async function searchLearningList(state, find, { courseDetail = false } = {}) {
    if (find(state) || state.learningEmpty) return state;
    const guard = checkpoint(courseDetail ? '查找作业入口' : '查找学习课程', { scroll: true, goal: 'find-list-item' });
    const deadline = Date.now() + learningSearchTimeoutMs;
    const renderDeadline = () => Math.min(deadline, Date.now() + learningRenderTimeoutMs);
    const scroll = async fromTop => {
      await scrollLearningPage(fromTop, deadline);
      // Let scroll-driven lazy loading and pagination start before reading the new viewport.
      await delay(Math.min(250, Math.max(0, deadline - Date.now())));
    };
    let hasUnloadedCards = false;
    const finishSearch = () => {
      if (hasUnloadedCards) throw blocked('已查到列表末尾，但有作业卡片超过 5 秒仍在加载。');
      return state;
    };
    try {
      await scroll(true);
      while (Date.now() < deadline) {
        state = await read(Math.max(1, deadline - Date.now()));
        state = await readLearningUntil(state, page => find(page) || !page.learningLoading, renderDeadline());
        if (find(state)) { guard?.passed(); return state; }
        if (state.learningEmpty) return state;
        if (await guard?.stalled({ deadline, progress: learningProgress(state) })) continue;
        hasUnloadedCards ||= Boolean(state.learningLoading);
        if (Date.now() >= deadline) break;

        const collapsed = courseDetail && !state.learningLoading && state.lessons.find(lesson => lesson.open !== null);
        if (collapsed) {
          await clickAction(collapsed.open, deadline);
          await delay(Math.min(250, Math.max(0, deadline - Date.now())));
          continue;
        }

        if (state.learningBottom) {
          if (courseDetail || state.learningFinished) return finishSearch();
          const courseCount = state.courses.length;
          state = await readLearningUntil(state, page => find(page) || page.learningFinished ||
            page.courses.length > courseCount, renderDeadline());
          if (find(state) || state.learningEmpty) return state;
          if (state.learningFinished && state.learningBottom && state.courses.length === courseCount) return finishSearch();
          if (state.courses.length <= courseCount) {
            throw blocked(`已滑到学习列表底部，${state.learningPaging ? '下一页仍在加载' : '尚未确认列表已加载完'}。`);
          }
        }
        if (Date.now() < deadline) await scroll(false);
      }
    } catch (error) {
      if (!['TimeoutError', 'AbortError'].includes(error.name) || Date.now() < deadline - 1) throw error;
    }
    throw blocked('滚动查找达到 30 秒，尚未检查完整个列表。');
  }

  async function openLearning() {
    setStage('从「学习」打开课后作业');
    await native();
    const started = Date.now();
    const learning = await waitFor(async () => {
      const controls = await request('POST', '/elements', {
        using: '-ios predicate string',
        value: 'type == "XCUIElementTypeButton" AND visible == 1 AND (name == "学习" OR label == "学习")',
      });
      if (controls.length > 1) throw new Error('找到多个「学习」按钮。');
      return controls[0]?.[elementKey];
    }, '没有找到底部「学习」按钮。');
    beginPage('学习', { timeout: 80_000, expected: '学习任务列表' });
    await request('POST', `/element/${learning}/click`, {});
    console.log(`已点击「学习」（定位和点击共 ${((Date.now() - started) / 1000).toFixed(1)} 秒）`);
    return web(candidate => candidate.learning && !candidate.courseDetail, '未打开学习页', 20_000, /learningIndex|学习/i);
  }

  async function openHomework(kind, courseName, requiredExercise = '', mode) {
    let state = await openLearning();
    setStage('等待学习任务列表');
    state = await waitForLearningList(state);
    if (state.learningEmpty) throw blocked('学习页显示「暂无学习任务」。');
    setStage('滚动查找课后作业入口');
    const groupTitle = kind === 'required' ? '巩固练习' : '进阶挑战';
    const actionNames = kind === 'required' ? /^(?:去提交|拍照提交|去完成)/ : /^(?:去挑战|继续挑战|去提交|去完成|去查看|查看详情|已完成)/;
    const allowed = kind === 'required' ? (requiredExercise ? [requiredExercise] : exercises) : ['专属探索'];
    const entryName = requiredExercise ? `「${requiredExercise}」` : groupTitle;
    const entries = page => page.groups.filter(group => group.title.includes(groupTitle)).flatMap(group =>
      group.rows.filter(row => allowed.includes(row.name) && row.open !== null && actionNames.test(row.label))
        .map(row => ({ ...row, course: group.course, lesson: group.lesson })));
    const configuredEntry = page => entries(page).find(entry => entry.course === courseName);
    const configuredCourse = page => page.courses.find(card => card.name === courseName && card.open !== null);
    state = await searchLearningList(state, page => courseName
      ? configuredEntry(page) || configuredCourse(page)
      : entries(page)[0]);
    if (courseName && !configuredEntry(state)) {
      const course = configuredCourse(state);
      if (course) {
        await clickAction(course.open, Infinity, () => beginPage('课程详情', { timeout: 80_000, expected: '讲次列表' }));
        state = await web(page => page.courseDetail || (page.learning &&
          (page.lessons.length || page.groups.some(group => group.course === courseName))),
          `已找到「${courseName}」，但未打开课程的讲次列表`, 20_000, /learning|lessonDetail|课程/i);
        setStage('等待课程讲次列表');
        state = await waitForLearningList(state, true);
        setStage('滚动查找讲次的课后作业入口');
        state = await searchLearningList(state, configuredEntry, { courseDetail: true });
        if (!configuredEntry(state)) {
          throw blocked(`已查到讲次列表末尾，课程「${courseName}」没有可执行的${entryName}入口。`);
        }
      } else {
        console.log(`已查到学习列表末尾，未找到配置课程「${courseName}」，从${groupTitle}选择入口。`);
      }
    }
    const picked = (courseName && configuredEntry(state)) || entries(state)[0];
    if (!picked) throw blocked(`已查到列表末尾，未找到可执行的${entryName}入口。`);
    return enterHomework(kind, picked, mode);
  }

  async function enterHomework(kind, picked, mode) {
    console.log(`作业入口 ${picked.course || '未显示课程名'} ${picked.lesson || ''} ${picked.name}`);
    const required = kind === 'required';
    const destination = required ? '巩固练习' : '专属探索题目页';
    await clickAction(picked.open, Infinity, () => beginPage(destination, {
      timeout: required ? requiredPageTimeoutMs : 45_000,
      expected: required ? '/afterClass/required WebView' : `${picked.name}题目列表`,
    }));
    if (required) {
      const target = context => requiredPath.test(context.url ?? '') ||
        (!context.url && /巩固练习/.test(context.title ?? ''));
      return { picked, state: await web(page => page.requiredRoute, '等待巩固练习 WebView', requiredPageTimeoutMs,
        /巩固练习/i, target) };
    }
    const canRecover = mode === 'full' && nativeRequest;
    const deadline = Date.now() + 42_000;
    const video = canRecover && checkpoint('专属探索原生播放入口', {
      goal: 'play-lesson-video', videoProbe: () => videoProbe(picked.lesson),
    });
    const target = context => /\/afterClass\/optional(?:[/?#]|$)/i.test(context.url ?? '') ||
      (!context.url && /进阶挑战|专属探索/.test(context.title ?? ''));
    let arrived;
    try {
      arrived = await web(page => page.optionalRoute, '确认专属探索 WebView', canRecover ? 6200 : 16000,
        /进阶挑战|专属探索/i, target);
    } catch (error) {
      if (!canRecover || error.webdriverError === 'invalid session id') throw error;
      console.log(`专属探索 WebView 读取未完成，独立核对 iPad 上的播放入口。${error.message}`);
    }
    setStage('核对专属探索题卡及入口', '对应讲次的题号和可用入口');
    const start = Date.now();
    let state = arrived;
    while (Date.now() < deadline) {
      if (state?.optionalRoute && state.optional.some(topic => topic.key &&
          (mode === 'full' ? Number.isInteger(topic.video) : Number.isInteger(topic.camera) && (mode !== 'early' || Number.isInteger(topic.video))))) {
        return { picked, state };
      }
      if (video && await video.stalled({ deadline })) {
        directPlayback = true;
        return { picked, recovered: true, video };
      }
      if (!arrived && (!video || Date.now() - start > 15_000)) break;
      await delay(350);
      if (arrived) {
        try { state = await read(3200); }
        catch (error) {
          if (!canRecover || error.webdriverError === 'invalid session id') throw error;
          arrived = undefined;
        }
      }
    }
    throw new Error(`专属探索入口未就绪：${state?.optionalRoute ? `已连接题目页，读取到 ${state.optional.length} 张题卡` : '未能读取目标 WebView'}，未确认可用的${mode === 'direct' ? '拍照' : '视频'}入口。`);
  }

  async function videoProbe(lesson) {
    const tree = await nativeRequest('/source');
    const found = locateLessonVideo(tree, lesson);
    const signature = found ? [found.x, found.y, found.width, found.height].join(',') : '';
    observePage({ title: '专属探索题目页', state: found ? '已从真机确认原讲次第 1 题「播放视频讲解」' : '未确认目标讲次第 1 题的播放按钮' });
    return { surface: 'native', kind: 'lesson-video', signature, actions: found ? ['open-lesson-video'] : [],
      async execute(action) {
        if (action !== 'open-lesson-video' || !found) return false;
        const fresh = locateLessonVideo(await nativeRequest('/source'), lesson);
        if (!fresh || [fresh.x, fresh.y, fresh.width, fresh.height].join(',') !== signature) return false;
        await directTap(fresh);
        return true;
      } };
  }

  function sameLesson(before, after) {
    return Boolean(before.classId && before.lessonId && before.classId === after.classId && before.lessonId === after.lessonId);
  }

  async function openRequiredCamera(courseName, requiredExercise = '') {
    const { picked, state: arrived } = await openHomework('required', courseName, requiredExercise);
    return openRequiredCapture(picked, arrived, requiredExercise || picked.name);
  }

  async function openRequiredCapture(picked, arrived, exercise) {
    setStage('核对巩固练习页的讲次和卡片', `${picked.lesson || '当前讲次'} · ${exercise}卡片`);
    const state = await waitFor(async () => {
      const page = await read();
      if (!page.requiredRoute || !page.classId || !page.lessonId || !page.required.some(item => item.name === exercise)) return;
      const expectedLesson = picked.lesson?.match(/第\s*(\d+)\s*讲/)?.[1];
      const actualLesson = page.lessonTitle?.match(/第\s*(\d+)\s*讲/)?.[1];
      if (expectedLesson && !actualLesson) return;
      if (expectedLesson) assert.equal(actualLesson, expectedLesson, '打开的巩固练习讲次与学习页所选讲次不一致。');
      if (arrived.classId && arrived.lessonId) assert.ok(sameLesson(arrived, page), '巩固练习页的班级或讲次发生变化。');
      return page;
    }, `未找到当前讲次的「${exercise}」卡片。`, requiredPageTimeoutMs);
    assert.ok(!state.required.find(item => item.name === exercise)?.submitted, '指定的巩固练习已提交。');
    setStage('等待底部「拍照提交」可见且可点击', '可点击的「拍照提交」按钮');
    const captureGuard = checkpoint('巩固练习拍照入口', { goal: 'capture-entry' });
    const ready = await waitFor(async () => {
      const page = await read();
      if (sameLesson(state, page) && Number.isInteger(page.capture)) { captureGuard?.passed(); return page; }
      if (sameLesson(state, page)) await captureGuard?.stalled({ progress: page.visibleCaptureButtons });
    }, '未找到可点击的「拍照提交」按钮。', requiredPageTimeoutMs);
    const activeExercise = exercises.find(name => ready.captureLabel.includes(name)) ?? ready.required.find(item => !item.submitted)?.name;
    if (activeExercise !== exercise) {
      throw blocked(`提交页当前对应「${activeExercise}」，请准备可直接提交「${exercise}」的讲次。`);
    }
    await clickAction(ready.capture, Infinity, () => beginPage('巩固练习相机', { timeout: 240_000, expected: '拍照界面和快门' }));
    await native();
    await waitCamera();
    return { state: { ...state, originCourse: picked.course, originLesson: picked.lesson }, exercise };
  }

  async function optionalTopic(courseName, mode, videoTimeoutSeconds = 180) {
    directPlayback = false;
    const { state, recovered, video } = await openHomework('optional', courseName, '', mode);
    if (recovered) {
      beginPage('专属探索视频', { timeout: (videoTimeoutSeconds + 25) * 1000, expected: '播放器时间控件' });
      await waitFor(async () => playback(await nativeScreen()), '点击播放后未确认播放器时间控件。');
      video.passed();
      return;
    }
    const found = state.optional.find(topic => topic.key &&
      (mode === 'full' ? topic.video !== null : topic.camera !== null && (mode !== 'early' || topic.video !== null)));
    if (!found) throw blocked('专属探索中没有符合本用例的题目。');
    assert.ok(state.classId && state.lessonId, '作业页缺少班级或讲次标识，无法核对提交结果。');
    console.log(`专属探索 ${found.title}`);
    await clickAction(mode === 'direct' ? found.camera : found.video, Infinity, () => beginPage(
      mode === 'direct' ? '专属探索相机' : '专属探索视频',
      { timeout: mode === 'direct' ? 75_000 : (mode === 'early' ? 50_000 : (videoTimeoutSeconds + 25) * 1000),
        expected: mode === 'direct' ? '拍照界面和快门' : '视频播放器时间控件' }));
    await native();
    if (mode === 'direct') await waitCamera();
    return { state, topic: found };
  }

  function shutter(nodes) {
    const app = nodes.find(node => node.type === 'XCUIElementTypeApplication' && node.width > 0);
    const direct = named(nodes, /^(快门|拍照|提交照片)$/).filter(tappable);
    if (direct.length === 1 && named(nodes, '示例').length) return direct[0];
    if (!app || !named(nodes, '示例').length) return undefined;
    // GSTakePhotoViewController uses an unnamed 66-point button centered in the bottom bar.
    const matches = nodes.filter(node => node.type === buttonType && tappable(node) &&
      Math.abs(node.width - 66) < 4 && Math.abs(node.height - 66) < 4 &&
      Math.abs(node.x + node.width / 2 - app.x - app.width / 2) < 8 &&
      node.y > app.y + app.height * 0.65);
    return matches.length === 1 ? matches[0] : undefined;
  }

  async function cameraPermission() {
    let message;
    try {
      message = await request('GET', '/alert/text', null, 5000);
    } catch (error) {
      if (error.webdriverError === 'no such alert' || /no (?:such )?alert/i.test(error.message)) return;
      throw error;
    }
    if (typeof message !== 'string' || !/学什么/.test(message) || !/相机|摄像头|camera/i.test(message)) return;
    const labels = await mobile('alert', { action: 'getButtons' });
    const allow = labels.find(label => /^(允许|Allow|好|OK)$/i.test(label));
    assert.ok(allow, '未找到允许相机权限的按钮。');
    await mobile('alert', { action: 'accept', buttonLabel: allow });
  }

  async function waitCamera() {
    setStage('等待拍照界面');
    return waitFor(async () => {
      const nodes = await screen();
      const guide = named(nodes, /^(exampleViewCloseBtn(?:\.png)?|example view close btn)$/i).filter(tappable);
      if (guide.length === 1) {
        await tap(guide[0]);
        return;
      }
      const button = shutter(nodes);
      if (button) return button;
      await cameraPermission();
    }, '未找到拍照界面和快门，需在目标 IPA 上核对相机授权及控件。');
  }

  function badgeCount(nodes, button) {
    const badges = nodes.filter(node => node.type === labelType && /^\d+$/.test(node.label || node.name) &&
      node.x < button.x && node.y >= button.y - 15 && node.y <= button.y + button.height / 2 &&
      Math.abs(node.width - 18) <= 4 && Math.abs(node.height - 18) <= 4);
    return badges.length === 1 ? Number(badges[0].label || badges[0].name) : 0;
  }

  async function takePhoto(count) {
    const button = await waitCamera();
    setStage(`拍摄第 ${count} 张测试照片`);
    await tap(button);
    await waitFor(async () => badgeCount(await screen(), button) === count,
      `拍照后未显示 ${count} 张已拍照片。`);
  }

  async function openRequiredConfirmation() {
    setStage('校验巩固练习提交二次确认');
    await tap(await waitButton(/^(去提交|提交)$/, '未找到拍照页提交按钮。'));
    await waitFor(async () => named(await screen(), confirmTitle, labelType).length, '巩固练习提交时没有二次确认。');
  }

  async function confirmRequiredSubmission() {
    const submit = await waitButton('已拍全，直接提交', '二次确认未显示直接提交按钮。');
    beginPage('巩固练习提交结果', { timeout: 185_000, expected: '返回原讲次，随拍未含题目时显示未提交' });
    await tap(submit);
  }

  async function submitRequired({ continueShooting = false } = {}) {
    await openRequiredConfirmation();
    if (continueShooting) {
      await tap(await waitButton('继续拍', '二次确认未显示「继续拍」。'));
      const button = await waitCamera();
      assert.equal(badgeCount(await screen(), button), 1, '继续拍后应保留拍摄的第一张照片。');
      await takePhoto(2);
      await openRequiredConfirmation();
    }
    await confirmRequiredSubmission();
  }

  async function checkRequiredReturn(before) {
    setStage('确认拍照界面已关闭');
    await native();
    await waitFor(async () => {
      const nodes = await screen();
      return !shutter(nodes) && !named(nodes, confirmTitle, labelType).length;
    }, '点击提交后仍停留在相机或二次确认页。', 30_000);
    setStage('确认返回原讲次');
    return web(page => page.requiredRoute && sameLesson(before, page), '提交后未返回原讲次的巩固练习页。', 15_000,
      /课后练习|批改中|巩固练习/, context => requiredPath.test(context.url ?? ''));
  }

  async function waitUnrecognized(exercise) {
    setStage(`核对「${exercise}」随拍未识别`, '课后练习显示原练习还未提交');
    const nodes = await waitFor(async () => {
      const current = nativeRequest ? await nativeScreen() : await screen();
      const labels = current.flatMap(node => [node.label, node.name]).map(value => value.replace(/\s+/g, ''));
      if (labels.some(v => /上传失败|提交失败|网络异常|网络错误|加载失败|服务器异常/.test(v))) {
        throw new Error('提交后出现上传或网络错误，不能按随拍未识别处理。');
      }
      if (!labels.includes('课后练习') || !labels.some(v => v.includes(`${exercise}还未提交`) || v.includes(`${exercise}尚未提交`))) return;
      if (current.some(node => /Alert|Sheet/.test(node.type))) return;
      return current;
    }, `提交后未看到课后练习页的「${exercise}还未提交」。`, 30_000);
    observePage({title:'课后练习',state:`随拍未含题目，${exercise}还未提交，符合预期`});
    console.log(`已确认「${exercise}还未提交」，符合随拍预期。`);
    return nodes;
  }

  async function backFromUnrecognized(before, exercise) {
    const nodes = await waitUnrecognized(exercise);
    const button = findPracticeBack(nodes);
    assert.ok(button, '已确认随拍未提交，但未能唯一定位课后练习页左上角返回按钮。');
    beginPage('返回讲次列表', { timeout: 25_000, expected: '关闭课后练习，回到原课程讲次列表' });
    if (nativeRequest) await directTap(button);
    else { await native(); await tap(button); }
    await waitFor(async () => {
      const current = nativeRequest ? await nativeScreen() : await screen();
      return isLessonList(current, before.originCourse, before.originLesson);
    }, '已点击返回，但未确认回到原课程的讲次列表。', 18_000);
    observePage({title:'课程详情',state:'已回到原课程的讲次列表'});
    console.log('已点击左上角返回，确认回到原课程讲次列表。');
  }

  async function checkRequiredResult(before, exercise) {
    await checkRequiredReturn(before);
    await backFromUnrecognized(before, exercise);
  }

  function createRequiredPilot({ course, requiredExercise }) {
    let phase = 'learning';
    let state;
    let picked;
    let capture;
    let fallback = false;
    let searchedFromTop = false;
    let lastPage = '';
    let searchDeadline;
    const action = (id, label, run) => ({ id, label, run });
    const transition = (id, label, next, run) => action(id, label, async () => {
      await run();
      phase = next;
    });
    const wanted = page => page.groups.filter(group => group.title.includes('巩固练习')).flatMap(group =>
      group.rows.filter(row => (requiredExercise ? row.name === requiredExercise : exercises.includes(row.name)) &&
        Number.isInteger(row.open) && /^(?:去提交|拍照提交|去完成)/.test(row.label))
        .map(row => ({ ...row, course: group.course, lesson: group.lesson })));
    const matchesCourse = entry => !course || fallback || entry.course === course;
    const eligibleActions = page => {
      const entry = wanted(page).find(matchesCourse);
      const courseCard = !page.courseDetail && !fallback && course && page.courses.find(card => card.name === course && Number.isInteger(card.open));
      return { entry, courseCard };
    };
    const move = async fromTop => {
      await scrollLearningPage(fromTop, Date.now() + learningRenderTimeoutMs);
      await delay(250);
    };
    const waitLearning = async () => {
      const previous = state;
      await readLearningUntil(previous, page => eligibleActions(page).entry || eligibleActions(page).courseCard ||
        page.learningEmpty || (!page.learningLoading && !page.learningInitialLoading && !page.learningPaging &&
          (!previous.learningBottom || page.learningFinished || page.courses.length !== previous.courses.length)),
        Date.now() + learningRenderTimeoutMs);
    };

    async function search() {
      state = await read();
      if (!state.learning) throw new Error('当前 WebView 已离开学习或课程详情。');
      if (state.learningEmpty) throw blocked('学习页显示「暂无学习任务」。');
      const page = state.courseDetail ? '课程详情' : '学习';
      if (lastPage !== page) {
        lastPage = page;
        searchDeadline = Date.now() + 65_000;
      }
      if (Date.now() >= searchDeadline) throw blocked(`「${page}」查找作业入口超时。`);
      if (state.learningInitialLoading || state.learningLoading) {
        return { page, status: '卡片仍在渲染', actions: [action('wait-learning', '最多等待 5 秒，检查学习列表是否加载', waitLearning)] };
      }
      const { entry, courseCard } = eligibleActions(state);
      if (entry) return { page, status: `${entry.lesson || '当前讲次'} · ${entry.name} 可用`,
        actions: [transition('enter-exercise', `打开${entry.name}`, 'capture', async () => {
          const latest = eligibleActions(await read()).entry;
          if (!latest || latest.name !== entry.name || latest.lesson !== entry.lesson || latest.course !== entry.course) throw new Error('作业入口已变化。');
          ({ state, picked } = await enterHomework('required', latest));
        })] };
      if (courseCard) return { page, status: '找到配置课程', actions: [action('enter-course', '打开配置课程的讲次列表', async () => {
        const latest = eligibleActions(await read()).courseCard;
        if (!latest) throw new Error('课程卡片已变化。');
        await clickAction(latest.open, Infinity, () => beginPage('课程详情', { timeout: 80_000, expected: '讲次列表' }));
        state = await web(candidate => candidate.courseDetail, '未打开课程详情', 20_000, /lessonDetail|课程/i);
        state = await waitForLearningList(state, true);
        searchedFromTop = false;
      })] };
      const collapsed = state.courseDetail && state.lessons.some(lesson => Number.isInteger(lesson.open));
      if (collapsed) return { page, status: '当前屏幕有未展开讲次', actions: [action('expand-lesson', '展开当前屏幕的第一个未展开讲次', async () => {
        const latest = (await read()).lessons.find(lesson => Number.isInteger(lesson.open));
        if (!latest) throw new Error('当前屏幕的讲次控件已变化。');
        await clickAction(latest.open);
      })] };
      if (!searchedFromTop && state.learningBottom) return { page, status: '尚未从列表顶部查找',
        actions: [action('scroll-top', '返回列表顶部，再向下逐页查找', async () => { await move(true); searchedFromTop = true; })] };
      if (!state.learningBottom) return { page, status: '当前可见范围未找到入口，列表可继续向下',
        actions: [action('scroll-down', '向下滑动一屏，继续查找', () => move(false))] };
      if (!state.courseDetail && !state.learningFinished) return { page, status: '已滑到当前列表底部，等待分页完成',
        actions: [action('wait-learning', '最多等待 5 秒，检查下一页或列表结束标记', waitLearning)] };
      if (course && !fallback && !state.courseDetail) return { page, status: '完整列表中没有配置课程',
        actions: [action('use-fallback-course', '按用例要求返回顶部，查找其他可执行巩固练习', async () => {
          await move(true);
          fallback = true;
        })] };
      throw blocked(`已查到列表末尾，未找到可执行的「${requiredExercise || '巩固练习'}」入口。`);
    }

    return {
      done: () => phase === 'done',
      async observe() {
        if (phase === 'search') return search();
        const steps = {
          learning: ['我的', '启动与登录检查通过', 'open-learning', '点击底部「学习」，连接学习页 WebView', 'search', async () => {
            state = await openLearning();
          }],
          capture: ['巩固练习', '已连接巩固练习 WebView', 'open-camera', '核对讲次与练习卡片，再点击「拍照提交」', 'photo', async () => {
            capture = await openRequiredCapture(picked, state, requiredExercise || picked.name);
          }],
          photo: ['巩固练习相机', '相机快门已找到', 'take-one-photo', '拍一张测试照片，核对计数为 1', 'confirm', () => takePhoto(1)],
          confirm: ['巩固练习相机', '已保留一张测试照片', 'open-confirmation', '点击提交，核对二次确认弹窗', 'submit', openRequiredConfirmation],
          submit: ['提交确认', '已显示「确认已拍完全部题目？」', 'submit-once', '点击一次「已拍全，直接提交」', 'return', confirmRequiredSubmission],
          return: ['巩固练习提交结果', '提交按钮已点击', 'check-return', '核对相机关闭并回到原班级原讲次', 'submitted', () => checkRequiredReturn(capture.state)],
          submitted: ['巩固练习提交结果', '已返回原讲次', 'check-submitted', '确认随拍未识别时原练习仍显示未提交', 'grading', () => waitUnrecognized(capture.exercise)],
          grading: ['课后练习', '随拍未识别', 'check-grading', '点击左上角返回并确认回到讲次列表', 'done', () => backFromUnrecognized(capture.state, capture.exercise)],
        };
        if (phase === 'done') return { page: '巩固练习提交结果', status: '三项结果断言均已通过', done: true };
        const [page, status, id, label, next, run] = steps[phase];
        return { page, status, actions: [transition(id, label, next, run)] };
      },
    };
  }

  async function submitOptional(before, topic) {
    const button = await waitCamera();
    setStage('提交专属探索单张照片并核对判题');
    const nodes = await screen();
    assert.equal(badgeCount(nodes, button), 1, '专属探索提交前应保留一张照片。');
    assert.equal(named(nodes, '重拍').length, 1, '单张模式未显示「重拍」。');
    // In retake mode the same native shutter button becomes the submit checkmark.
    beginPage('专属探索提交结果', { timeout: 185_000, expected: '同一讲次同一道题的判题结果' });
    await tap(button);
    await waitFor(async () => {
      const current = await screen();
      assert.equal(named(current, confirmTitle, labelType).length, 0, '专属探索提交不应出现二次确认。');
      return !shutter(current);
    }, '提交单张照片后一直停留在拍照界面。', 60_000);
    const result = await web(page => page.homework && sameLesson(before, page) && !page.grading &&
      page.optional.some(item => item.key === topic.key && item.result),
    '没有回到同一讲次的原专属探索题，或本次判题结果尚未加载。', 120_000);
    assert.equal(result.optional.find(item => item.key === topic.key).wrong, true, '随拍照片的题目应判错。');
  }

  async function cancelCamera({ empty = false } = {}) {
    const close = await waitButton(cameraClose, '拍照页未找到返回按钮。');
    await tap(close);
    if (!empty) {
      const discard = await waitButton('确定', '未出现放弃已拍照片的提示。');
      const message = await request('GET', '/alert/text', null, 5000);
      assert.match(message, /已拍照片将会丢失/, '当前提示不是拍照取消确认。');
      beginPage('取消拍摄并返回', { expected: '关闭拍照界面' });
      await tap(discard);
    } else {
      beginPage('取消拍摄并返回', { expected: '关闭拍照界面' });
    }
    await waitFor(async () => !shutter(await screen()), '确认取消后拍照界面没有关闭。');
  }

  async function assertRequiredUnsubmitted(before, exercise) {
    await web(page => page.homework && sameLesson(before, page) &&
      page.required.some(item => item.name === exercise && !item.submitted), '取消后没有回到同一讲次的未提交练习。');
  }

  async function assertOptionalUnsubmitted(before, topic) {
    await web(page => page.homework && sameLesson(before, page) &&
      page.optional.some(item => item.key === topic.key && item.camera !== null && !item.result),
    '取消后没有回到原专属探索题的未提交状态。');
  }

  function playback(nodes) {
    const speed = named(nodes, '播放速度');
    const clocks = nodes.filter(node => node.type === labelType && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(node.label || node.name));
    if (!speed.length || clocks.length < 2) return undefined;
    const ordered = clocks.sort((left, right) => left.x - right.x);
    const current = timerValue(ordered[0].label || ordered[0].name);
    const duration = timerValue(ordered.at(-1).label || ordered.at(-1).name);
    if (duration > 0 && current <= duration) return { current, duration };
  }

  async function revealPlayer(nodes) {
    const app = nodes.find(node => node.type === 'XCUIElementTypeApplication');
    assert.ok(app && app.width > 0 && app.height > 0, '播放器没有可用的屏幕尺寸。');
    if (directPlayback) await directTap(app);
    else await tap(app);
  }

  async function playVideo({ early = false, timeoutSeconds }) {
    const playerScreen = directPlayback ? nativeScreen : screen;
    setStage(early ? '播放中点击「去拍照」' : '验证视频自然播完并停留在视频页');
    const first = await waitFor(async () => playback(await playerScreen()), '没有读到原生讲解播放器的时间控件。');
    let progressed = false;
    let previous = first.current;
    await waitFor(async () => {
      const nodes = await playerScreen();
      const state = playback(nodes);
      if (!state) {
        assert.equal(named(nodes, /^(拍照上传|去看讲解)$/).length, 0, '视频未保持在原播放器页面。');
        await revealPlayer(nodes);
        return;
      }
      progressed ||= state.current > previous;
      previous = state.current;
      if (early && progressed && state.current < state.duration) {
        const photo = named(nodes, playerPhoto).filter(tappable);
        if (photo.length === 1) {
          beginPage('视频内拍照', { timeout: 75_000, expected: '拍照界面和快门' });
          await tap(photo[0]);
          return true;
        }
      }
      if (!early && progressed && state.current === state.duration) {
        await delay(1200);
        const after = playback(await playerScreen());
        assert.deepEqual(after, state, '视频到片尾后没有停留在原视频页。');
        return true;
      }
    }, early ? '没有在播放过程中找到可点击的「去拍照」。' : '未观察到视频自然到达片尾。',
    early ? 20_000 : timeoutSeconds * 1000);
    if (early) await waitCamera();
  }

  async function reopenRequiredCamera() {
    const state = await read();
    await clickAction(state.capture, Infinity, () => beginPage('重新打开巩固练习相机', { timeout: 75_000, expected: '拍照界面' }));
    await native();
    await waitCamera();
  }

  async function leaveVideo() {
    const button = await waitFor(async () => {
      const nodes = await screen();
      const controls = named(nodes, '播放速度');
      if (!controls.length) {
        await revealPlayer(nodes);
        return;
      }
      const app = nodes.find(node => node.type === 'XCUIElementTypeApplication');
      const back = named(nodes, playerClose).filter(node => tappable(node) && app &&
        node.x < app.x + app.width / 3 && node.y < app.y + app.height / 3);
      return back.length === 1 ? back[0] : undefined;
    }, '播放器没有可用的返回按钮。');
    beginPage('返回专属探索题目页', { expected: '原专属探索题' });
    await tap(button);
  }

  async function openOptionalCameraFromCurrentQuestion(before, topic) {
    const state = await web(page => page.homework && sameLesson(before, page) &&
      page.optional.some(item => item.key === topic.key && item.camera !== null && !item.result),
    '未回到有拍照入口的同一道专属探索题。');
    const original = state.optional.find(item => item.key === topic.key);
    await clickAction(original.camera, Infinity, () => beginPage('专属探索相机', { timeout: 75_000, expected: '拍照界面' }));
    await native();
    await waitCamera();
    return { state, topic: original };
  }

  async function verifyPhotoLimit(limit) {
    for (let count = 1; count <= limit; count++) await takePhoto(count);
    if (limit === 1) {
      // The center button now submits. Retake is the only way to capture another photo.
      await tap(await waitButton('重拍', '达到单张上限后未提供「重拍」。'));
      const button = await waitCamera();
      await waitFor(async () => badgeCount(await screen(), button) === 0, '重拍前应移除原照片。');
      await takePhoto(1);
    } else {
      const button = await waitCamera();
      setStage('验证第 21 张照片无法添加');
      await tap(button);
      const alert = await waitButton('我知道了', '第 21 次拍摄未出现数量上限提示。');
      assert.match(await request('GET', '/alert/text', null, 5000), /最多只能拍摄\s*20\s*张/);
      await tap(alert);
      assert.equal(badgeCount(await screen(), button), 20);
    }
  }

  return { createRequiredPilot, openRequiredCamera, optionalTopic, takePhoto, submitRequired, checkRequiredResult, submitOptional,
    cancelCamera, assertRequiredUnsubmitted, assertOptionalUnsubmitted, playVideo, verifyPhotoLimit,
    reopenRequiredCamera, leaveVideo, openOptionalCameraFromCurrentQuestion };
}
