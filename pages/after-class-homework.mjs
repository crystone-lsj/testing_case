import { optionalResultGuard } from './optional-result.mjs';
import { nativeHomework, nativePracticeCapture } from './homework-native.mjs';
import { dismissCaptureWarning, handleSystemPermission } from './system-permissions.mjs';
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
  let scroll = [...document.querySelectorAll('.learning-tasks, .lesson-detail .session-container-native, .total-session .course-list-container')]
    .find(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  while (scroll && (scroll.scrollHeight <= scroll.clientHeight ||
      !/auto|scroll/.test(getComputedStyle(scroll).overflowY))) {
    scroll = scroll.parentElement;
  }
  return scroll || document.scrollingElement;
}

// These selectors are shared by the phone and pad homework routes in the H5 source.
function readHomework(getLearningScrollContainer, resolve) {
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
  const allCourses = Boolean(document.querySelector('.total-session .course-list-container')) || /(?:^|\/)totalSession\/?$/i.test(location.pathname);
  const header = nodes('.learning-header__entry, .learning-header button, .learning-header [role="button"]').filter(enabled);
  const headerMatch = resolve(header.map(el => ({ label: text(el) || el.getAttribute('aria-label'),
    identifier: el.dataset.action, scope: 'learning-header' })), {
    identifier: 'all-course', text: '全部课程', aliases: ['所有课程','查看全部课程'], scope: 'learning-header', fuzzy: true,
  });
  const courses = nodes('.lesson-card, .course-info-card, .course-card').filter(shown).map(card => ({
    name: text(card.querySelector('.lesson-card__class-name, .course-title')),
    lesson: text(card.querySelector('.lesson-card__lesson')),
    open: action(card.matches('.course-card') ? card : card.querySelector('.lesson-card__head, .course-title')),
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
  const learning = allCourses || Boolean(document.querySelector('.learning-tasks, .lesson-detail, .course-card')) || groups.length > 0
    || /(?:^|\/)learningIndex\/?$/i.test(path) || /^learningIndex$/i.test(document.title.trim());
  const scroll = learning ? getLearningScrollContainer() : undefined;
  return {
    blockingGuide: nodes('[role="dialog"],dialog[open],.van-dialog,.van-popup,.guide-modal,.guide-popup,.guide-mask').some(el =>
      inViewport(el) && getComputedStyle(el).opacity !== '0' && /新手|导览|指引|引导|功能介绍|使用说明|功能上线|功能升级|更新说明|新功能|欢迎体验|小贴士|体验提示|温馨提示|操作提示/.test(text(el))),
    learning, allCourses, allCoursesButton: action(header[headerMatch.index]), allCoursesMethod: headerMatch.method,
    learningScrollTop: scroll?.scrollTop,
    learningBottom: scroll ? scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 2 : true,
    courseDetail: Boolean(document.querySelector('.lesson-detail')) || /(?:^|\/)lessonDetail(?:Temp)?\/?$/i.test(path),
    learningInitialLoading: nodes('.tasks-skeleton, .lesson-detail .loading-content').some(shown),
    learningLoading: nodes('.accessory-skeleton, .accessory-loading').some(inViewport),
    learningPaging: nodes('.learning-tasks .van-list__loading, .total-session .van-list__loading').some(shown),
    learningEmpty: nodes('.learning-tasks .empty-tasks, .total-session .empty-courses').some(shown),
    learningFinished: nodes('.learning-tasks .van-list__finished-text, .total-session .van-list__finished-text').some(element => shown(element) && /没有更多|到底/.test(text(element))),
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
      selected: attr('selected') === 'true' || /\bSelected\b/.test(attr('traits') ?? ''),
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

export function locateLessonVideo(tree, lesson, resolve) {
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
  const buttons = nodes.filter(node => node.type === buttonType && node.enabled &&
    node.y > first[0].y && node.y + node.height <= bottom && node.width > 0 && node.height > 0 && Number.isFinite(node.x));
  const hit = resolve ? resolve(buttons, { text: '播放视频讲解', aliases: ['视频讲解', '去看讲解', '观看讲解'], fuzzy: true }) : null;
  if (hit) return buttons[hit.index];
  const exact = buttons.filter(node => label(node) === '播放视频讲解');
  if (exact.length === 1) return exact[0];
}

function timerValue(text) {
  return text.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function createAfterClassHomework({ locator = {}, request, mobile, nativeRequest, now=Date.now, checkpoint = () => {}, setStage, beginPage = () => {}, observePage = () => {} }) {
  let webview;
  let directPlayback = false;
  let openingClock;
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
    const deadline = now() + timeout;
    const guard = /支付|付款码|判题|批改|提交|已拍|照片|拍照|相机|视频|倒计时|取消|地址|协议|优惠|回传|金额/.test(message) ? null : checkpoint(message);
    do {
      const value = await check();
      if (value) { guard?.passed(); return value; }
      await guard?.stalled({ deadline });
      await delay(300);
    } while (now() < deadline);
    throw new Error(message);
  }
  const waitButton = (pattern, message) => waitFor(async () => {
    const buttons = named(await screen(), pattern).filter(tappable);
    if (buttons.length > 1) throw new Error(`找到多个匹配按钮，无法唯一定位 ${pattern}。`);
    return buttons[0];
  }, message);
  const exec = (script, args = [], timeout = 20_000) => request('POST', '/execute/sync', { script, args }, timeout);
  // Older launchers can still execute the cases without installing the hybrid locator.
  const exact = (nodes, spec) => {
    const found = nodes.filter(node => (node.label || node.name)?.replace(/\s/g, '') === spec.text);
    return { index: found.length === 1 ? nodes.indexOf(found[0]) : -1 };
  };
  const resolve = locator.resolve ?? exact;
  const readPage = `(${readHomework.toString()})(${learningScrollContainer.toString()},${resolve.toString()})`;
  const read = async timeout => {
    const state = await exec(`const { actions, ...state } = ${readPage}; return state;`, [], timeout);
    if (state) observePage({ title: state.title || state.lessonTitle, url: state.url,
      state: state.requiredRoute ? `巩固练习卡片 ${state.required.map(card => card.name).join('、') || '未找到'}，底部提交控件 ${state.visibleCaptureButtons ?? 0} 个` : undefined });
    return state;
  };
  async function web(check, message, timeout = 20_000, prefer = /afterClass/i, targetContext, inspectResult) {
    const start = now();
    const remaining = limit => Math.max(1, Math.min(limit, start + timeout - now()));
    const seen = new Map();
    const guard = !inspectResult && !/支付|付款|提交|判题|批改|相机|拍照|播放器|验证码|登录/.test(message)
      ? checkpoint(message, { goal: 'webview' }) : null;
    let readPage = false;
    let lastError;
    const readCandidate = async () => {
      try {
        const state = await read(remaining(20_000));
        readPage = true;
        if ((!guard || !state.blockingGuide) && check(state)) { guard?.passed(); return state; }
        return undefined;
      } catch (error) {
        if (error.webdriverError === 'invalid session id') throw error;
        lastError = error;
      }
    };
    while (now() - start < timeout) {
      await inspectResult?.();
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
        if (now() - start >= timeout) break;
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
          console.log(`已连接 WebView ${seen.get(context.id)}（${((now() - start) / 1000).toFixed(1)} 秒）`);
          return state;
        }
      }
      // Never dismiss a prompt in a background WebView while looking for the target.
      const current = candidates.find(context => context.id === webview);
      if (readPage && current && (targetContext ? targetContext(current) : preferred(current))) {
        await guard?.stalled({ deadline: start + timeout, progress: [...seen.values()].join(),
          check:async()=>{const fresh=await read(remaining(4000));return !fresh.blockingGuide && check(fresh);} });
      }
      await delay(600);
    }
    if (guard && lastError && /TimeoutError|AbortError/.test(lastError.name)) await guard.stalled({deadline:start+timeout});
    await inspectResult?.();
    const status = seen.size === 0 ? 'Appium 未发现可用 WebView'
      : `${readPage ? '已读取 WebView，但页面内容未匹配' : '已发现 WebView，但无法读取页面'}（${[...seen.values()].join('、')}）`;
    const error = lastError ? `。最近错误 ${lastError.name}${lastError.webdriverError ? ` / ${lastError.webdriverError}` : ''}` : '';
    const failure = new Error(`${message}。${status}，耗时 ${((now() - start) / 1000).toFixed(1)} 秒${error}`);
    if (!seen.size || !readPage) failure.code = 'WEBVIEW_UNAVAILABLE';
    throw failure;
  }
  async function clickAction(index, deadline = Infinity, navigate, semantic = null) {
    assert.ok(Number.isInteger(index), '未找到可点击的作业控件。');
    const timeout = limit => Math.max(1, Math.min(limit, deadline - now()));
    const locate = (original = null) => exec(`
      const page = ${readPage};
      const [index, semantic, expected] = arguments;
      const identityOf = target => {
        const card = target.closest('.course-card,.lesson-card,.lesson-item,.optional-card,.pad-optional-card');
        return JSON.stringify([location.pathname, page.classId, page.lessonId, card?.id,
          card?.querySelector('.course-title,.lesson-title,.pad-optional-card__index,.lesson-card__class-name')?.textContent,
          card?.querySelector('.lesson-card__lesson')?.textContent,
          target.closest('.accessory-group__row')?.querySelector('.accessory-group__label')?.textContent,
          target.tagName, target.getAttribute('aria-label'), target.textContent.trim().slice(0,128)]);
      };
      let target;
      if (semantic === 'all-courses') target = page.actions[page.allCoursesButton];
      else if (semantic?.course) {
        const cards=page.courses.filter(card=>card.name===semantic.course && Number.isInteger(card.open));
        if (cards.length===1) target=page.actions[cards[0].open];
      } else if (expected) {
        const matches=page.actions.filter(item=>identityOf(item)===expected);
        if(matches.length===1) target=matches[0];
      } else target=page.actions[index];
      if (!target) return null;
      const rect=target.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2);
      const cover=hit?.closest('[role="dialog"],[aria-modal="true"],dialog[open],.van-dialog,.van-popup,.guide-modal,.guide-popup,.guide-mask,.school-popup');
      const blocked=page.blockingGuide || Boolean(cover && !cover.contains(target));
      return { blocked, identity: identityOf(target), element: blocked ? null : target };
    `, [index,semantic,original], timeout(20000));
    let found = await locate();
    if (found?.blocked) {
      const original = found.identity;
      const end = Math.min(deadline, now()+40000);
      const guard=checkpoint('导航入口被引导层遮挡', {goal:'clear-overlay'});
      while(found?.blocked && now()<end) {
        await guard?.stalled({deadline:end,check:async()=>{
          const current=await locate(original);
          return current && !current.blocked && current.identity===original;
        }});
        await delay(300);
        found=await locate(original);
      }
      assert.ok(found && !found.blocked && found.identity===original,'引导层未消失或原操作目标已变化，停止点击。');
      guard?.passed();
    }
    // Only a semantic navigation target can be re-located before the first click.
    if (!found?.element?.[elementKey] && semantic && locator.exception) {
      const error=new Error('导航控件已改变，请核对当前页面。');
      const check=async()=>{
        found=await locate();
        return Boolean(found?.element?.[elementKey] && !found.blocked);
      };
      if (!await locator.exception(error,{kind:'navigation-target',check})) throw error;
    }
    const id = found?.element;
    assert.ok(id?.[elementKey], '作业控件已改变，请核对当前页面。');
    if (now() < deadline) {
      navigate?.();
      await request('POST', `/element/${id[elementKey]}/click`, {}, timeout(15_000));
    }
  }

  async function readLearningUntil(state, ready, deadline, guard) {
    try {
      while (!ready(state) && now() < deadline) {
        await guard?.stalled({ deadline, progress: learningProgress(state) });
        await delay(Math.min(250, Math.max(0, deadline - now())));
        const remaining = deadline - now();
        if (remaining <= 0) break;
        state = await read(remaining);
      }
    } catch (error) {
      if (!['TimeoutError', 'AbortError'].includes(error.name) || now() < deadline - 1) throw error;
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
    state = await readLearningUntil(state, ready, now() + learningDataTimeoutMs, guard);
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
    `, [fromTop], Math.max(1, deadline - now()));
  }

  async function searchLearningList(state, find, { courseDetail = false } = {}) {
    if (find(state) || state.learningEmpty) return state;
    const guard = checkpoint(courseDetail ? '查找作业入口' : '查找学习课程', { scroll: true, goal: 'find-list-item' });
    const deadline = now() + learningSearchTimeoutMs;
    const renderDeadline = () => Math.min(deadline, now() + learningRenderTimeoutMs);
    const scroll = async fromTop => {
      await scrollLearningPage(fromTop, deadline);
      // Let scroll-driven lazy loading and pagination start before reading the new viewport.
      await delay(Math.min(250, Math.max(0, deadline - now())));
    };
    let hasUnloadedCards = false;
    const finishSearch = () => {
      if (hasUnloadedCards) throw blocked('已查到列表末尾，但有作业卡片超过 5 秒仍在加载。');
      return state;
    };
    try {
      await scroll(true);
      while (now() < deadline) {
        state = await read(Math.max(1, deadline - now()));
        state = await readLearningUntil(state, page => find(page) || !page.learningLoading, renderDeadline());
        if (find(state)) { guard?.passed(); return state; }
        if (state.learningEmpty) return state;
        if (await guard?.stalled({ deadline, progress: learningProgress(state) })) continue;
        hasUnloadedCards ||= Boolean(state.learningLoading);
        if (now() >= deadline) break;

        const collapsed = courseDetail && !state.learningLoading && state.lessons.find(lesson => lesson.open !== null);
        if (collapsed) {
          await clickAction(collapsed.open, deadline);
          await delay(Math.min(250, Math.max(0, deadline - now())));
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
        if (now() < deadline) await scroll(false);
      }
    } catch (error) {
      if (!['TimeoutError', 'AbortError'].includes(error.name) || now() < deadline - 1) throw error;
    }
    throw blocked('滚动查找达到 30 秒，尚未检查完整个列表。');
  }

  const accessible = nativeHomework({ locator, read: nativeScreen, tap: directTap, wait: waitFor, beginPage,
    swipe: async () => { await nativeRequest('/wda/swipe', { direction: 'up' }); await delay(400); } });
  let useNativeList = false;
  async function openLearning() {
    setStage('从「学习」打开课后作业');
    await native();
    const started = now();
    const learning = await waitFor(async () => {
      const controls = await request('POST', '/elements', {
        using: '-ios predicate string',
        value: 'type == "XCUIElementTypeButton" AND visible == 1 AND (name == "学习" OR label == "学习")',
      });
      if (!controls.length) {
        const tree = await request('GET', '/source', null, 15000);
        if (await dismissCaptureWarning(tree, request)) return;
        const nodes = nativeNodes(tree);
        const app = nodes.find(n => n.type === 'XCUIElementTypeApplication');
        if (!app || nodes.some(n => /Alert|Sheet/.test(n.type)) || !named(nodes, '我的').length) return;
        const tabs = nodes.filter(n => n.type === buttonType && tappable(n) && n.y >= app.height * .8);
        const hit = resolve(tabs, { text: '学习', aliases: ['学习中心','我的学习'] });
        if (hit.index >= 0 && tabs[hit.index]) {
          locator.note?.(`学习页签 · 原生 ${hit.method}`);
          return tabs[hit.index];
        }
        return;
      }
      if (controls.length > 1) throw new Error('找到多个「学习」按钮。');
      return controls[0]?.[elementKey];
    }, '没有找到底部「学习」按钮。');
    beginPage('学习', { timeout: 80_000, expected: '学习任务列表' });
    if (typeof learning === 'string') await request('POST', `/element/${learning}/click`, {});
    else await tap(learning);
    console.log(`已点击「学习」（定位和点击共 ${((now() - started) / 1000).toFixed(1)} 秒）`);
    if (!useNativeList) {
      try {
        return await web(candidate => Number.isInteger(candidate.allCoursesButton) && !candidate.allCourses, '未打开学习页', 20000, /learningIndex|学习/i);
      } catch (error) {
        if (!nativeRequest || error.code !== 'WEBVIEW_UNAVAILABLE') throw error;
        locator.note?.('学习 WebView 不可用，改用原生控件核对课程');
        useNativeList = true;
      }
    }
    return accessible.learning();
  }

  async function openAllCourses(learning) {
    setStage('从学习页打开「全部课程」');
    if (learning.native) return accessible.allCourses();
    if (learning.allCoursesMethod && learning.allCoursesMethod !== 'text') locator.note?.(`全部课程 · H5 ${learning.allCoursesMethod}`);
    await clickAction(learning.allCoursesButton, Infinity, () => beginPage('全部课程', { timeout: 80_000, expected: '全部课程列表' }), 'all-courses');
    const state = await web(page => page.allCourses, '未打开全部课程', 25_000, /totalSession|全部课程/i);
    return waitForLearningList(state);
  }

  async function openCourse(list, courseName) {
    if (!courseName || !list.allCourses) throw blocked('请在全部课程页指定课程名称。');
    setStage(`全部课程中查找「${courseName}」`);
    if (list.native) return accessible.course(courseName);
    const matching = page => page.courses.filter(card => card.name === courseName && Number.isInteger(card.open));
    await searchLearningList(list, page => matching(page).length > 0);
    const current = await read();
    const cards = matching(current);
    if (!cards.length) {
      const alternatives = current.courses.filter(card => card.name.includes('面授多作业_配置')).map(card => card.name);
      console.log(`全部课程共加载 ${current.courses.length} 张卡片，${current.learningFinished ? '已到列表末尾' : '未确认末尾'}，同系列课程 ${alternatives.join('、') || '无'}`);
    }
    if (!current.allCourses || cards.length !== 1) throw blocked(`全部课程中找到 ${cards.length} 个「${courseName}」，需要唯一匹配，请核对当前学员。`);
    console.log(`全部课程 → ${courseName}`);
    await clickAction(cards[0].open, Infinity, () => beginPage('课程详情', { timeout: 80_000, expected: '讲次列表' }), {course:courseName});
    let detail;
    try {
      detail = await web(page => page.courseDetail && page.courses.some(card => card.name === courseName),
        `未打开课程「${courseName}」的讲次列表`, 25_000, /lessonDetail|课程详情/i,
        context => /lessonDetail|课程详情/i.test(`${context.url ?? ''} ${context.title ?? ''}`));
    } catch(error) {
      if (!nativeRequest || error.webdriverError==='invalid session id') throw error;
      const nodes=await nativeScreen();
      if (!isLessonList(nodes,courseName) || !nodes.some(n=>n.type===labelType && [n.name,n.label].includes(courseName))) throw error;
      locator.note?.('WDA 已核对指定课程标题及讲次列表，沿用原生控件');
      return {native:true,courseDetail:true};
    }
    return waitForLearningList(detail, true);
  }

  async function openHomework(kind, courseName, requiredExercise = '', mode) {
    const list = await openAllCourses(await openLearning());
    const detail = await openCourse(list, courseName);
    const { picked } = await findHomework(detail, kind, courseName, requiredExercise);
    return enterHomework(kind, picked, mode);
  }

  async function findHomework(state, kind, courseName, requiredExercise = '') {
    setStage('滚动查找讲次的课后作业入口');
    if (state.native) return accessible.find(kind, courseName, requiredExercise);
    const groupTitle = kind === 'required' ? '巩固练习' : '进阶挑战';
    const actionNames = kind === 'required' ? /^(?:去提交|拍照提交|去完成)/ : /^(?:去挑战|继续挑战|去提交|去完成|去查看|查看详情|已完成)/;
    const allowed = kind === 'required' ? (requiredExercise ? [requiredExercise] : exercises) : ['专属探索'];
    const entryName = requiredExercise ? `「${requiredExercise}」` : groupTitle;
    const entries = page => page.groups.filter(group => group.title.includes(groupTitle)).flatMap(group =>
      group.rows.filter(row => allowed.includes(row.name) && row.open !== null && actionNames.test(row.label))
        .map(row => ({ ...row, course: group.course, lesson: group.lesson })));
    const configuredEntry = page => entries(page).find(entry => entry.course === courseName);
    state = await searchLearningList(state, configuredEntry, { courseDetail: true });
    const picked = configuredEntry(state);
    if (!picked) throw blocked(`已查到讲次列表末尾，课程「${courseName}」没有可执行的${entryName}入口。`);
    return { picked };
  }

  async function enterHomework(kind, picked, mode) {
    console.log(`作业入口 ${picked.course || '未显示课程名'} ${picked.lesson || ''} ${picked.name}`);
    const required = kind === 'required';
    const destination = required ? '巩固练习' : '专属探索题目页';
    if (picked.native) {
      beginPage(destination, { timeout: 45000, expected: `${picked.lesson} ${picked.name}` });
      await accessible.enter(kind, picked);
      if (required) {
        const state = { native: true, originCourse: picked.course, originLesson: picked.lesson, exercise: picked.name };
        await nativePracticeReady(state);
        return { picked, state };
      }
      if (!required && ['entry', 'native-entry'].includes(mode)) {
        await waitFor(async () => (await videoProbe(picked.lesson)).actions.length, '未确认专属探索原讲次第一题的视频入口');
        return { picked, route: 'native' };
      }
    } else await clickAction(picked.open, Infinity, () => beginPage(destination, {
      timeout: required ? requiredPageTimeoutMs : 45_000,
      expected: required ? '/afterClass/required WebView' : `${picked.name}题目列表`,
    }));
    if (required) {
      const target = context => requiredPath.test(context.url ?? '') ||
        (!context.url && /巩固练习/.test(context.title ?? ''));
      return { picked, state: await web(page => page.requiredRoute, '等待巩固练习 WebView', requiredPageTimeoutMs,
        /巩固练习/i, target) };
    }
    const entryOnly = mode === 'entry' || mode === 'native-entry';
    const canRecover = (mode === 'full' || entryOnly) && nativeRequest;
    if (mode === 'native-entry' && nativeRequest) {
      const until = now() + 6500;
      do {
        if ((await videoProbe(picked.lesson)).actions.length) return { picked, route: 'native' };
        await delay(350);
      } while (now() < until);
      locator.note?.('历史原生播放入口未就绪，切换 H5 核对第一题');
    }
    const deadline = now() + 42_000;
    const video = !entryOnly && canRecover && checkpoint('专属探索原生播放入口', {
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
    const start = now();
    let state = arrived;
    while (now() < deadline) {
      if (entryOnly) {
        const first = state?.optional?.[0];
        if (state?.optionalRoute && first?.key && Number.isInteger(first.video)) {
          const number = text => text?.match(/第\s*(\d+)\s*讲/)?.[1];
          if (number(picked.lesson) && number(state.lessonTitle)) assert.equal(number(state.lessonTitle), number(picked.lesson), '专属探索讲次不匹配');
          assert.ok(state.classId && state.lessonId, '题目页缺少班级或讲次标识');
          if (/第\s*\d+\s*题/.test(first.title)) assert.match(first.title, /第\s*1\s*题/);
          return { picked, state, route: 'web' };
        }
        if (nativeRequest && (!arrived || now() - start > 2000) && (await videoProbe(picked.lesson)).actions.length) return { picked, route: 'native' };
        if (!arrived && now() - start > 12_000) break;
        await delay(350);
        if (arrived) state = await read(3200);
        continue;
      }
      if (state?.optionalRoute && state.optional.some(topic => topic.key &&
          (mode === 'full' ? Number.isInteger(topic.video) : Number.isInteger(topic.camera) && (mode !== 'early' || Number.isInteger(topic.video))))) {
        return { picked, state };
      }
      if (video && await video.stalled({ deadline })) {
        directPlayback = true;
        return { picked, recovered: true, video };
      }
      if (!arrived && (!video || now() - start > 15_000)) break;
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

  async function openExploration(picked, route) {
    directPlayback = false;
    return enterHomework('optional', picked, route === 'native' ? 'native-entry' : 'entry');
  }

  async function startExplanation(question, seconds) {
    const begin = () => beginPage('专属探索视频', { timeout: (seconds + 25) * 1000, expected: '播放器时间控件' });
    if (question.route === 'native') {
      const probe = await videoProbe(question.picked.lesson);
      begin();
      assert.ok(await probe.execute('open-lesson-video'), '原讲次第 1 题视频按钮已变化');
      directPlayback = true;
    } else {
      const fresh = await read();
      assert.ok(sameLesson(question.state, fresh) && fresh.optional[0]?.key === question.state.optional[0].key, '题目已变化');
      await clickAction(fresh.optional[0].video, Infinity, begin);
      await native();
    }
    openingClock = await waitFor(async () => playback(await (directPlayback ? nativeScreen() : screen())), '未进入原生播放器');
  }

  async function videoProbe(lesson) {
    const tree = await nativeRequest('/source');
    const found = locateLessonVideo(tree, lesson, resolve);
    const signature = found ? [found.x, found.y, found.width, found.height].join(',') : '';
    observePage({ title: '专属探索题目页', state: found ? '已从真机确认原讲次第 1 题「播放视频讲解」' : '未确认目标讲次第 1 题的播放按钮' });
    return { surface: 'native', kind: 'lesson-video', signature, actions: found ? ['open-lesson-video'] : [],
      async execute(action) {
        if (action !== 'open-lesson-video' || !found) return false;
        const fresh = locateLessonVideo(await nativeRequest('/source'), lesson, resolve);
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

  async function nativePracticeReady(state) {
    return waitFor(async () => nativePracticeCapture(await nativeScreen(), state.originLesson, state.exercise),
      `未确认${state.originLesson}「${state.exercise}」未提交状态及唯一拍照入口`);
  }

  async function openNativeCamera(state, title) {
    const capture = await nativePracticeReady(state);
    beginPage(title, { timeout: 240000, expected: '拍照界面和快门' });
    await directTap(capture);
    await waitCamera();
  }

  async function openRequiredCapture(picked, arrived, exercise) {
    if (arrived.native) {
      assert.equal(exercise, arrived.exercise, '当前练习与指定练习不一致');
      await openNativeCamera(arrived, '巩固练习相机');
      return { state: arrived, exercise };
    }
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
    openingClock = undefined;
    const { state, recovered, video, picked } = await openHomework('optional', courseName, '', mode);
    if (recovered) {
      beginPage('专属探索视频', { timeout: (videoTimeoutSeconds + 25) * 1000, expected: '播放器时间控件' });
      openingClock = await waitFor(async () => playback(await nativeScreen()), '点击播放后未确认播放器时间控件。');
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
    return { state: { ...state, lessonTitle: state.lessonTitle || picked.lesson }, topic: found };
  }

  function shutter(nodes) {
    const app = nodes.find(node => node.type === 'XCUIElementTypeApplication' && node.width > 0);
    const direct = named(nodes, /^(快门|拍照|提交照片)$/).filter(tappable);
    if (direct.length === 1 && named(nodes, '示例').length) return direct[0];
    if (!app || !named(nodes, '示例').length) return undefined;
    // GSTakePhotoViewController uses an unnamed 66-point button centered in the bottom bar.
    const matches = nodes.filter(node => node.type === buttonType && tappable(node) && !node.name && !node.label &&
      Math.abs(node.width - 66) < 4 && Math.abs(node.height - 66) < 4 &&
      Math.abs(node.x + node.width / 2 - app.x - app.width / 2) < 8 &&
      node.y > app.y + app.height * 0.65);
    return matches.length === 1 ? matches[0] : undefined;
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
      await handleSystemPermission({ request, mobile, setStage });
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
    let button = findPracticeBack(nodes);
    if (!button && locator.recognize && nativeRequest && !nodes.some(n => /Alert|Sheet/.test(n.type))) {
      const app = nodes.find(n => n.type === 'XCUIElementTypeApplication');
      const [box] = await locator.recognize('back');
      if (app && box) {
        const y = app.y + app.height * (box.y + box.height / 2);
        const fresh = await nativeScreen();
        if (fresh.some(n => (n.label || n.name) === '课后练习' && Math.abs(n.y + n.height / 2 - y) < 22) &&
            !fresh.some(n => /Alert|Sheet/.test(n.type))) {
          button = { x: app.x + app.width * box.x, y: app.y + app.height * box.y, width: app.width * box.width, height: app.height * box.height };
          locator.note?.('课后练习返回 · 导航标题与本地图片模板');
        }
      }
    }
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
    const matchesCourse = entry => entry.course === course;
    const eligibleActions = page => {
      const entry = wanted(page).find(matchesCourse);
      const courseCard = page.allCourses && course && page.courses.find(card => card.name === course && Number.isInteger(card.open));
      return { entry, courseCard };
    };
    const move = async fromTop => {
      await scrollLearningPage(fromTop, now() + learningRenderTimeoutMs);
      await delay(250);
    };
    const waitLearning = async () => {
      const previous = state;
      await readLearningUntil(previous, page => eligibleActions(page).entry || eligibleActions(page).courseCard ||
        page.learningEmpty || (!page.learningLoading && !page.learningInitialLoading && !page.learningPaging &&
          (!previous.learningBottom || page.learningFinished || page.courses.length !== previous.courses.length)),
        now() + learningRenderTimeoutMs);
    };

    async function search() {
      state = await read();
      if (!state.learning) throw new Error('当前 WebView 已离开学习或课程详情。');
      if (state.learningEmpty) throw blocked('学习页显示「暂无学习任务」。');
      const page = state.courseDetail ? '课程详情' : '学习';
      if (lastPage !== page) {
        lastPage = page;
        searchDeadline = now() + 65_000;
      }
      if (now() >= searchDeadline) throw blocked(`「${page}」查找作业入口超时。`);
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
        state = await openCourse(await read(), course);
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
      throw blocked(`已查到列表末尾，未找到可执行的「${requiredExercise || '巩固练习'}」入口。`);
    }

    return {
      done: () => phase === 'done',
      async observe() {
        if (phase === 'search') return search();
        const steps = {
          learning: ['我的', '启动与登录检查通过', 'open-learning', '点击底部「学习」，连接学习页 WebView', 'search', async () => {
            state = await openAllCourses(await openLearning());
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
    const inspectResult = optionalResultGuard({ before, topic, read: nativeRequest ? nativeScreen : screen,
      tap: nativeRequest ? directTap : tap, locator });
    const result = await web(page => page.homework && sameLesson(before, page) && !page.grading &&
      page.optional.some(item => item.key === topic.key && item.result),
    '没有回到同一讲次的原专属探索题，或本次判题结果尚未加载。', 120_000, /afterClass\/optional/i,
      context => /\/afterClass\/optional(?:[/?#]|$)/i.test(context.url ?? '') || (!context.url && /进阶挑战|专属探索|批改中/.test(context.title ?? '')), inspectResult);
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
    if (before.native) {
      assert.equal(before.exercise, exercise);
      await nativePracticeReady(before);
      return;
    }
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
    if (!(duration > 0 && current <= duration)) return;
    const state={ current, duration };
    // iOS truncates the last clock update. At completion it selects the play button
    // but may leave the current-time label one second behind the duration.
    if (duration-current===1 && current>0 && clocks.length===2) {
      const [left,right]=ordered;
      const pause=named(nodes,/^after[ ._]class[ ._]pause[ ._]button(?:\.png)?$/i);
      const thumbs=nodes.filter(n=>n.type===buttonType && !n.enabled && !n.name && !n.label && n.width>0 && n.height>0 &&
        Math.abs(n.y+n.height/2-(right.y+right.height/2))<=n.height/2 &&
        Math.abs(n.x+n.width/2-right.x)<=Math.max(2,n.width*0.2));
      if (pause.length===1 && pause[0].selected && pause[0].x<left.x && thumbs.length===1 &&
          !nodes.some(n=>/播放失败|加载失败/.test(n.label || n.name) || /ActivityIndicator|Alert|Sheet/.test(n.type))) state.atTrackEnd=true;
    }
    return state;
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
    const first = (!early && openingClock) || await waitFor(async () => playback(await playerScreen()), '没有读到原生讲解播放器的时间控件。');
    openingClock=undefined;
    if (!early) console.log('允许手动拖动进度条，松手后等待视频播完。');
    let progressed = false;
    let previous = first.current;
    let previousTime = now();
    const atEnd = state => state && (state.current===state.duration || state.atTrackEnd===true);
    let hiddenSince;
    let lastReveal = -Infinity;
    await waitFor(async () => {
      const nodes = await playerScreen();
      const state = playback(nodes);
      if (!state) {
        assert.equal(named(nodes, /^(拍照上传|去看讲解)$/).length, 0, '视频未保持在原播放器页面。');
        // Allow a gesture or a transient control-bar animation to finish before tapping.
        if (!early) {
          hiddenSince ??= now();
          if (now()-hiddenSince<550 || now()-lastReveal<3000 || nodes.some(n=>/Button|Cell|Alert|Sheet|Keyboard|TextField|WebView/.test(n.type))) return;
          lastReveal=now();
        }
        await revealPlayer(nodes);
        return;
      }
      hiddenSince=undefined;
      if (!early && state.current-previous > (now()-previousTime)/1000*2+3) {
        locator.note?.(`检测到视频进度跳变 ${previous} → ${state.current} 秒，继续核对片尾`);
      }
      progressed ||= state.current > previous;
      previous = state.current;
      previousTime=now();
      if (early && progressed && state.current < state.duration) {
        const photo = named(nodes, playerPhoto).filter(tappable);
        if (photo.length === 1) {
          beginPage('视频内拍照', { timeout: 75_000, expected: '拍照界面和快门' });
          await tap(photo[0]);
          return true;
        }
      }
      if (!early && progressed && atEnd(state)) {
        const sameEnd = next => next?.duration===state.duration && atEnd(next);

        await delay(1200);
        let after = playback(await playerScreen());
        if (!after && locator.exception) {
          const error=new assert.AssertionError({message:'视频到片尾后没有停留在原视频页。',actual:after,expected:state,operator:'deepStrictEqual'});
          const check=async()=>{
            after=playback(await playerScreen());
            return Boolean(sameEnd(after));
          };
          const reveal=async()=>{
            // The same player was just seen at its end. Never tap on a different screen or a dialog.
            const fresh=await playerScreen();
            if (playback(fresh)) return 'visible';
            const app=fresh.find(n=>n.type==='XCUIElementTypeApplication');
            const previousApp=nodes.find(n=>n.type==='XCUIElementTypeApplication');
            if (!app || !previousApp || !(app.width>app.height && app.height>0) || app.width!==previousApp.width ||
                app.height!==previousApp.height || app.name!==previousApp.name || fresh.some(n=>/Button|Cell|Alert|Sheet|Keyboard|TextField|WebView/.test(n.type))) return false;
            await revealPlayer(fresh);
            await delay(350);
            return 'revealed';
          };
          if (!await locator.exception(error,{kind:'video-end',check,reveal})) throw error;
        }
        if (after?.duration===state.duration && state.atTrackEnd && !sameEnd(after)) return;
        assert.ok(sameEnd(after), '视频到片尾后没有停留在原视频页。');
        locator.note?.(`已复核片尾 ${after.current}/${after.duration} 秒${after.atTrackEnd?'，播放按钮已切换、滑块已到末端':''}，仍停留在原播放器`);
        return true;
      }
    }, early ? '没有在播放过程中找到可点击的「去拍照」。' : '未观察到视频自然到达片尾。',
    early ? 20_000 : timeoutSeconds * 1000);
    if (early) await waitCamera();
  }

  async function reopenRequiredCamera(before) {
    if (before?.native) return openNativeCamera(before, '重新打开巩固练习相机');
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

  return { openLearning, openAllCourses, openCourse, findHomework, enterHomework, openExploration, startExplanation, openRequiredCapture,
    openRequiredConfirmation, confirmRequiredSubmission, createRequiredPilot, openRequiredCamera, optionalTopic, takePhoto, submitRequired, checkRequiredResult, submitOptional,
    cancelCamera, assertRequiredUnsubmitted, assertOptionalUnsubmitted, playVideo, verifyPhotoLimit,
    reopenRequiredCamera, leaveVideo, openOptionalCameraFromCurrentQuestion };
}
