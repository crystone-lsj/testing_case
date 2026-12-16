import { dismissCaptureWarning, handleSystemPermission } from './pages/system-permissions.mjs';
import { createAfterClassHomework } from './pages/after-class-homework.mjs';
import { createCourseSelection } from './pages/course-selection.mjs';
import { createOrderConfirmation } from './pages/order-confirmation.mjs';
import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export function createApp({ now=Date.now, locator, firstStudent = false, request, mobile, nativeRequest, checkpoint = () => {}, phone, password, readScreenText, setStage, beginPage = () => {}, observePage = () => {} }) {
  const button = 'XCUIElementTypeButton';
  const page = () => request('GET', `/source`, null, 30_000);
  const hasLoginForm = tree => /(?:name|label)="(?:验证码登录|密码登录)"/.test(tree)
    && /(?:name|label|value)="(?:请输入手机号|请输入验证码|请输入密码|获取验证码)"/.test(tree);
  const hasOrders = tree => /(?:name|label)="我的订单"/.test(tree)
    && /(?:name|label)="已退费"/.test(tree);
  const hasStudentPicker = tree => /(?:name|label)="选择学员"/.test(tree);
  const hasVisibleMyTab = tree => /<XCUIElementType\w+\b(?=[^>]*(?:name|label)="我的")(?=[^>]*\bvisible="true")/.test(tree);
  const hasConsentPrompt = tree => /(?:name|label)="同意并打开"/.test(tree);
  const hasFirstLaunchPrivacy = tree => /(?:name|label)="感谢您选择学什么App"/.test(tree)
    && visibleNodes(tree, '同意并进入', button).length > 0;
  async function waitForPage(predicate, message, { allowPermissions = false } = {}) {
    const guard = allowPermissions ? null : checkpoint(message);
    for (let attempt = 0; attempt < 18; attempt++) {
      if (allowPermissions && (await readStartupAlert()).handled) continue;
      const tree = await page();
      if (allowPermissions && await dismissCaptureWarning(tree, request)) continue;
      if (predicate(tree)) { guard?.passed(); return tree; }
      if (attempt < 17) await guard?.stalled({ tree, progress: tree });
      await delay(500);
    }
    throw new Error(message);
  }
  async function find(label, type, optional = false, requireHittable = false) {
    const value = `visible == 1 AND ${requireHittable ? 'hittable == 1 AND ' : ''}${type ? `type == "${type}" AND ` : ''}(label == "${label}" OR name == "${label}" OR value == "${label}")`;
    for (let attempt = 0; attempt < (optional ? 1 : 12); attempt++) {
      const locate = predicate => request('POST', `/elements`, { using: '-ios predicate string', value: predicate });
      let elements = await locate(value);
      if (elements.length > 1) elements = await locate(`hittable == 1 AND (${value})`);
      if (elements.length === 1) return elements[0]['element-6066-11e4-a52e-4f735466cecf'];
      if (elements.length > 1) throw new Error(`Expected one ${label} control, found ${elements.length}`);
      if (!optional) await delay(500);
    }
    if (!optional) throw new Error(`Missing ${label} control`);
  }
  const command = (id, action, data = {}) => request('POST', `/element/${id}/${action}`, data);
  const tap = async (label, type, destination, pageOptions) => {
    const id = await find(label, type);
    if (destination) beginPage(destination, pageOptions);
    return command(id, 'click');
  };
  async function fill(id, value) {
    await command(id, 'click');
    await command(id, 'clear');
    await command(id, 'value', { text: value });
  }
  const hasSchoolEntry = tree => /学校(?:及|和)?班级信息|学校信息/.test(tree) && /请完善|去完善|完善信息/.test(tree);
  const isPastLogin = tree => hasStudentPicker(tree) || hasSchoolEntry(tree) || hasOrders(tree)
    || (!hasLoginForm(tree) && hasVisibleMyTab(tree));
  async function dismissSchoolEntry(tree) {
    if (!hasSchoolEntry(tree)) return false;
    const close = await find('关闭', button, true) ?? await find('×', button, true);
    if (!close) throw new Error('School information popup has no visible close button');
    console.log('点击「×」关闭学校信息弹窗');
    await command(close, 'click');
    await waitForPage(current => !hasSchoolEntry(current), 'School information popup stayed open after tapping ×');
    console.log('已确认学校信息弹窗消失');
    return true;
  }
  async function openMyTab(initialPage) {
    const guard = checkpoint('打开我的页');
    let tree = initialPage;
    let opened = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      tree ??= await page();
      if (await dismissSchoolEntry(tree)) {
        opened = false;
        tree = undefined;
        continue;
      }
      if ((opened || hasVisibleMyTab(tree)) && (visibleNodes(tree, '点击登录').length || visibleNodes(tree, '我的订单').length)) { guard?.passed(); return tree; }
      if (!opened) {
        const mine = await find('我的', undefined, true);
        if (mine) {
          beginPage('我的', { expected: '登录状态或我的订单入口' });
          await command(mine, 'click');
          opened = true;
        }
      }
      if (attempt < 11) await guard?.stalled({ tree, progress: tree });
      tree = undefined;
      await delay(500);
    }
    throw new Error('The My tab did not show 我的订单');
  }
  const tapOrders = async () => {
    console.log('点击「我的订单」右侧的「全部」');
    await tap('全部', button, '我的订单', { expected: '我的订单列表' });
    return waitForPage(tree => hasOrders(tree) || hasLoginForm(tree), 'The order entry did not open the order list or login form');
  };

  const gradeSheetTitle = '设置年级';
  const hasGradeSheet = tree => visibleNodes(tree, gradeSheetTitle).length > 0;

  async function closeGradeSheet(tree) {
    const close = await find('new_public_btn_close', button, true, true);
    if (close) {
      await command(close, 'click');
    } else {
      // The image-only button in this sheet sits on the same row as the title.
      const [title] = visibleNodes(tree, gradeSheetTitle, 'XCUIElementTypeStaticText');
      const app = tree.match(/<XCUIElementTypeApplication\b[^>]*>/)?.[0];
      const metric = (node, key) => Number(node?.match(new RegExp(`\\b${key}="(-?\\d+)"`))?.[1]);
      const right = metric(app, 'x') + metric(app, 'width');
      const midY = node => metric(node, 'y') + metric(node, 'height') / 2;
      const candidates = [...tree.matchAll(/<XCUIElementTypeButton\b[^>]*>/g)].map(([node]) => node).filter(node =>
        /\bvisible="true"/.test(node) && Math.abs(midY(node) - midY(title)) <= 8
          && Math.abs(right - metric(node, 'x') - metric(node, 'width') - 4) <= 8
          && Math.abs(metric(node, 'width') - 44) <= 4 && Math.abs(metric(node, 'height') - 44) <= 4
      );
      if (candidates.length !== 1) throw new Error('已显示「设置年级」，但未找到唯一的收起按钮。');
      const [target] = candidates;
      await mobile('tap', { x: metric(target, 'x') + metric(target, 'width') / 2, y: midY(target) }, 30_000);
    }
    await waitForPage(next => !hasGradeSheet(next), '点击收起后，「设置年级」仍然可见。');
    console.log('已收起「设置年级」，保留当前年级');
  }

  const readStartupAlert = () => handleSystemPermission({ request, mobile, setStage });

  async function waitForAppReady({ allowStudentPicker = false, initialTree } = {}) {
    setStage('Wait for the app to finish launching');
    const isAppReady = tree => hasLoginForm(tree) || hasVisibleMyTab(tree) || hasSchoolEntry(tree) || hasOrders(tree)
      || (allowStudentPicker && hasStudentPicker(tree));
    let initialPage;
    const guard = checkpoint('启动首页');
    let lastLaunchPage = '';
    let acceptedPrivacy = false;
    let readySamples = 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      const tree = (attempt === 0 && initialTree) || await page();
      lastLaunchPage = tree;
      if (await dismissCaptureWarning(tree, request)) {
        readySamples = 0;
        continue;
      }
      const { present: alert, handled } = await readStartupAlert();
      if (handled) {
        readySamples = 0;
        continue;
      }
      if (!alert && !acceptedPrivacy && hasFirstLaunchPrivacy(tree)) {
        setStage('Handle the first-launch privacy prompt');
        console.log('首次启动，点击「同意并进入」');
        await tap('同意并进入', button, '同意隐私政策后进入 App', { timeout: 90_000, expected: '首页或登录页' });
        acceptedPrivacy = true;
        readySamples = 0;
        setStage('Wait for the home tab after confirming privacy');
        continue;
      }

      let privacyBlocksApp = hasFirstLaunchPrivacy(tree);
      if (acceptedPrivacy && privacyBlocksApp && !alert && isAppReady(tree)) {
        const buttons = await request('POST', '/elements', {
          using: '-ios predicate string',
          value: 'type == "XCUIElementTypeButton" AND visible == 1 AND hittable == 1 AND (label == "同意并进入" OR name == "同意并进入")',
        });
        privacyBlocksApp = buttons.length > 0;
      }
      if (!privacyBlocksApp && !alert && hasGradeSheet(tree)) {
        setStage('收起默认年级弹窗');
        await closeGradeSheet(tree);
        readySamples = 0;
        continue;
      }
      readySamples = !privacyBlocksApp && !alert && isAppReady(tree) ? readySamples + 1 : 0;
      if (readySamples >= 2) {
        guard?.passed();
        initialPage = tree;
        break;
      }
      if (!privacyBlocksApp && !alert && !readySamples && attempt < 23) await guard?.stalled({ tree, progress: tree });
      await delay(600);
    }
    if (!initialPage) {
      const knownLabels = ['感谢您选择学什么App', '同意并进入', '选课', '我的', '验证码登录', '密码登录', '不允许', '允许一次', '使用 App 时允许', '跳过', '进入首页', '选择地区', '设置年级', '三年级', '选择学员', '允许', '确定'];
      const labels = knownLabels.filter(label => lastLaunchPage.includes(`name="${label}"`) || lastLaunchPage.includes(`label="${label}"`));
      const topApp = await mobile('activeAppInfo').catch(() => ({}));
      throw new Error(`The app did not reach the home tab or login form. Foreground: ${topApp.bundleId ?? 'unknown'}. Visible markers: ${labels.join('、') || 'none'}`);
    }
    return initialPage;
  }

  async function selectStudent() {
    setStage(firstStudent ? '选择第一位学员' : '随机选择测试学员');
    if (await find('确认绑定', button, true)) throw new Error('The app requires an order binding before opening the order list');
    const labels = await request('POST', `/elements`, {
      using: 'xpath',
      value: '//XCUIElementTypeCell[.//XCUIElementTypeStaticText[@name="选择学员"]]//XCUIElementTypeStaticText[@visible="true" and not(@name="选择学员")]',
    });
    const cards = [];
    for (const label of labels) {
      const id = label['element-6066-11e4-a52e-4f735466cecf'];
      const rect = await request('GET', `/element/${id}/rect`);
      cards.push({ id, width: rect.width, x: rect.x, y: rect.y });
    }
    if (!cards.length) throw new Error('The student selection page has no visible student cards');
    // The student name spans the card. The code and grade each occupy half of it.
    const fullWidth = Math.max(...cards.map(card => card.width));
    const studentCards = cards.filter(card => card.width === fullWidth);
    studentCards.sort((a, b) => a.y - b.y || a.x - b.x);
    const choice = firstStudent ? 0 : randomInt(studentCards.length);
    console.log(`${firstStudent ? '固定' : '随机'}选择第 ${choice + 1} 张可见学员卡片，共 ${studentCards.length} 张`);
    beginPage('选定学员后的首页', { expected: '已进入所选学员的首页' });
    await command(studentCards[choice].id, 'click');
    await waitForPage(tree => !hasStudentPicker(tree) && (hasSchoolEntry(tree) || hasOrders(tree) || hasVisibleMyTab(tree) || hasGradeSheet(tree)), 'Selecting the test student did not return to the app', { allowPermissions: true });
  }

  async function loginWithPassword() {
    if (!phone || !password) throw new Error('未登录，请先配置用例对应的测试账号和密码。');
    setStage('Enter the test account in the password login form');
    console.log('进入登录页，使用测试账号进行密码登录');
    await readStartupAlert();
    let passwordField = await find('请输入密码', 'XCUIElementTypeSecureTextField', true);
    if (!passwordField) {
      await readStartupAlert();
      await tap('密码登录', button);
      passwordField = await find('请输入密码', 'XCUIElementTypeSecureTextField');
    }
    const phoneField = await find('请输入手机号', 'XCUIElementTypeTextField', true)
      ?? await find('请输入手机号');
    await fill(phoneField, phone);
    await fill(passwordField, password);
    await tap('登录', button, '处理登录结果', { timeout: 90_000, expected: '学员列表或已登录首页' });

    setStage('Wait for password login to finish');
    let afterLogin = await waitForPage(tree => hasConsentPrompt(tree) || isPastLogin(tree) || hasGradeSheet(tree), 'Password login did not reach the student picker or main app', { allowPermissions: true });
    if (hasConsentPrompt(afterLogin)) {
      await tap('同意并打开', button);
      afterLogin = await waitForPage(tree => !hasConsentPrompt(tree) && (isPastLogin(tree) || hasGradeSheet(tree)), 'Password login did not reach the student picker or main app', { allowPermissions: true });
    }
    return afterLogin;
  }

  async function prepareForBusinessTests({ initialTree } = {}) {
    let tree = await waitForAppReady({ allowStudentPicker: true, initialTree });
    if (!hasLoginForm(tree) && !hasStudentPicker(tree)) {
      setStage('检查「我的」页登录状态');
      tree = await openMyTab(tree);
      if (firstStudent && !visibleNodes(tree, '点击登录').length) {
        if (!phone || !password) throw new Error('未配置作业账号，不能重新登录选择学员。');
        const settings = await find('mine home set', button, true) ?? await find('mine_home_set', button, true) ?? await find('设置', button, true);
        if (!settings) throw new Error('未找到设置入口，无法重新选择学员。');
        beginPage('重新选择作业学员', { timeout: 90_000, expected: '测试账号登录页' });
        await command(settings, 'click');
        await tap('退出登录', button);
        await waitForPage(current => current.includes('确定退出登录吗'), '未出现退出登录确认框');
        const signedOut = current => hasLoginForm(current) || visibleNodes(current, '点击登录').length;
        try {
          await tap('确定', button);
          tree = await waitForPage(signedOut, '退出后未进入登录页面', { allowPermissions: true });
        } catch (error) {
          if (!nativeRequest || !['TimeoutError','AbortError'].includes(error.name)) throw error;
          // The sign-out already happened in some WDA timeouts. Confirm both UI and session before resuming.
          const current = await nativeRequest('/source').catch(() => '');
          if (!signedOut(current) || current.includes('确定退出登录吗')) throw error;
          await locator?.confirmSession?.();
          tree = current;
          locator?.note?.('退出登录响应超时，已复核登录页，继续选择第一位学员');
        }
      }
      const guest = hasLoginForm(tree) ? null : await find('点击登录', undefined, true);
      if (!guest && !hasLoginForm(tree)) {
        if (visibleNodes(tree, '点击登录').length) throw new Error('「点击登录」仍然可见，但无法定位。');
        console.log('已登录，继续运行用例');
        return;
      }
      if (guest) {
        setStage('打开登录页');
        // The profile label is inside a view that handles taps with a gesture recognizer.
        beginPage('登录页', { expected: '验证码或密码登录表单' });
        await command(guest, 'click');
        tree = await waitForPage(hasLoginForm, '点击「点击登录」后未进入登录页。', { allowPermissions: true });
      }
    }
    if (hasLoginForm(tree)) tree = await loginWithPassword();
    if (hasStudentPicker(tree)) await selectStudent();
    await waitForAppReady();
    setStage('核对登录结果');
    await openMyTab();
    if (await find('点击登录', undefined, true)) throw new Error('登录后「我的」页仍显示「点击登录」。');
    console.log('已确认登录，继续运行用例');
  }

  async function openOrders() {
    if (hasOrders(await page())) return;
    setStage('Open the order entry from the My tab');
    await openMyTab();
    const destination = await tapOrders();
    if (!hasOrders(destination)) throw new Error('未进入「我的订单」列表，请检查登录状态。');
  }

  async function checkTransferGuideDismissal() {
    const close = '我知道了';
    const title = '转班、调课入口搬到这里啦～';
    const subtitle = '不找人、不用等，随时转调，1分钟轻松搞定';
    const visible = (tree, label, type) => visibleNodes(tree, label, type).length > 0;

    // The launcher's login preparation already opens 我的 and requests the display state.
    setStage('TRG-01 核对转班调课引导');
    await waitForPage(tree => visible(tree, close, button) && visible(tree, title) && visible(tree, subtitle),
      '未看到转班调课引导完整文案，请检查测试账号展示状态和目标构建的无障碍树。');

    setStage('TRG-02 关闭转班调课引导并核对「我的」页');
    await tap(close, button);
    await waitForPage(tree => !visible(tree, close) && !visible(tree, title) && !visible(tree, subtitle)
      && visible(tree, '转班调课') && visible(tree, '我的订单'), '关闭后未恢复「我的」页的转班调课入口。');
  }

  function visibleNodes(tree, label, type = 'XCUIElementType\\w+') {
    return [...tree.matchAll(new RegExp(`<${type}\\b[^>]*>`, 'g'))].map(([node]) => node).filter(node =>
      /\bvisible="true"/.test(node) && (node.includes(`name="${label}"`) || node.includes(`label="${label}"`))
    );
  }

  async function showPendingOrders() {
    setStage('Find the pending payment tab');
    const before = await page();
    const tabs = visibleNodes(before, '待付款', 'XCUIElementTypeStaticText');
    if (!hasOrders(before) || tabs.length !== 1) throw new Error('没有找到唯一可见的「待付款」标签。');
    const position = key => Number(tabs[0].match(new RegExp(`\\b${key}="(-?\\d+)"`))?.[1]);
    const x = Math.round(position('x') + position('width') / 2);
    const y = Math.round(position('y') + position('height') / 2);
    if (!Number.isFinite(x) || !Number.isFinite(y) || position('width') <= 0 || position('height') <= 0) {
      throw new Error('无法确定「待付款」标签的点击位置。');
    }

    beginPage('待付款订单', { timeout: 90_000, expected: '待付款空状态或支付入口' });
    setStage('切换待付款标签');
    await request('POST', '/actions', {
      actions: [{
        id: 'order-tab',
        type: 'pointer',
        parameters: { pointerType: 'touch' },
        actions: [
          { type: 'pointerMove', origin: 'viewport', duration: 0, x, y },
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: 75 },
          { type: 'pointerUp', button: 0 },
        ],
      }],
    }, 40_000);

    setStage('Verify pending payment results');
    const emptyMessage = '您还没有待付款订单';
    const guard = checkpoint('核对待付款列表');
    const hadPayButton = visibleNodes(before, '立即支付').length > 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tree = await page();
      if (hasOrders(tree)) {
        if (visibleNodes(tree, emptyMessage).length > 0) {
          console.log(`待付款页已显示「${emptyMessage}」`);
          guard?.passed();
          return;
        }
        if (!hadPayButton && visibleNodes(tree, '立即支付').length > 0) {
          console.log('待付款页已显示「立即支付」');
          guard?.passed();
          return;
        }
        // Some visible order content is marked hidden in the accessibility snapshot.
        if (attempt === 2 || attempt === 5) {
          const text = await readScreenText();
          if (text.replace(/\s+/g, '').includes(emptyMessage)) {
            console.log(`已从真机画面确认待付款页显示「${emptyMessage}」`);
            guard?.passed();
            return;
          }
        }
      }
      if (attempt < 5) await guard?.stalled({ tree, progress: tree });
      await delay(650);
    }
    throw new Error('点击「待付款」后，未看到该标签对应的空状态或新出现的支付入口。');
  }

  async function openCartFromMy() {
    setStage('从「我的」打开选课单');
    await openMyTab();
    await tap('选课单', undefined, '选课单', { expected: '新版选课单' });
  }

  async function openListFromEmptyPendingOrders() {
    setStage('从「我的」打开空待付款页');
    await openMyTab();
    await tap('待付款', undefined, '待付款订单', { timeout: 90_000, expected: '待付款空状态' });
    const empty = '您还没有待付款订单';
    let reachedEmpty = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const tree = await page();
      if (hasOrders(tree) && visibleNodes(tree, '去选课', button).length) {
        reachedEmpty = visibleNodes(tree, empty).length > 0;
        if (!reachedEmpty && (attempt === 3 || attempt === 7)) {
          reachedEmpty = (await readScreenText()).replace(/\s+/g, '').includes(empty);
        }
        if (reachedEmpty) break;
      }
      await delay(500);
    }
    if (!reachedEmpty) throw new Error('待付款页未显示空状态，请确认测试学员无待付款订单。');
    await tap('去选课', button, '选课列表', { expected: '可报名课程' });
    await courseSelection.waitForList();
  }

  const courseSelection = createCourseSelection({ now, request, mobile, checkpoint, setStage, beginPage });
  const orderConfirmation = createOrderConfirmation({ now, request, mobile, checkpoint, setStage, beginPage, observePage });
  const afterClassHomework = createAfterClassHomework({ now, locator, request, mobile, nativeRequest, checkpoint, setStage, beginPage, observePage });
  return { prepareForBusinessTests, openOrders, showPendingOrders, checkTransferGuideDismissal,
    openCartFromMy, openListFromEmptyPendingOrders, courseSelection, orderConfirmation, afterClassHomework };
}
