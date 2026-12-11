import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export function createApp({ request, mobile, phone, password, readScreenText, setStage }) {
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
    && /(?:name|label)="同意并进入"/.test(tree);
  async function waitForPage(predicate, message) {
    for (let attempt = 0; attempt < 18; attempt++) {
      const tree = await page();
      if (predicate(tree)) return tree;
      await delay(500);
    }
    throw new Error(message);
  }
  async function find(label, type, optional = false) {
    const value = `visible == 1 AND ${type ? `type == "${type}" AND ` : ''}(label == "${label}" OR name == "${label}" OR value == "${label}")`;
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
  const tap = async (label, type) => command(await find(label, type), 'click');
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
  async function openMyTab() {
    let opened = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const tree = await page();
      if (await dismissSchoolEntry(tree)) {
        opened = false;
        continue;
      }
      if (opened && /(?:name|label)="我的订单"/.test(tree)) return;
      if (!opened) {
        const mine = await find('我的', undefined, true);
        if (mine) {
          await command(mine, 'click');
          opened = true;
        }
      }
      await delay(500);
    }
    throw new Error('The My tab did not show 我的订单');
  }
  const tapOrders = async () => {
    console.log('点击「我的订单」右侧的「全部」');
    await tap('全部', button);
    return waitForPage(tree => hasOrders(tree) || hasLoginForm(tree), 'The order entry did not open the order list or login form');
  };

  async function waitForAppReady() {
    setStage('Wait for the app to finish launching');
    const isAppReady = tree => hasLoginForm(tree) || hasVisibleMyTab(tree) || hasSchoolEntry(tree) || hasOrders(tree);
    const optionalPermission = /位置|定位|发送通知|本地网络|跨.*跟踪|location|send.*notifications|local network|track.*activity/i;
    const appConsent = /感谢您选择学什么App|同意并进入/;
    let initialPage;
    let lastLaunchPage = '';
    let acceptedPrivacy = false;
    for (let attempt = 0; attempt < 24; attempt++) {
      const tree = await page();
      lastLaunchPage = tree;
      if (!acceptedPrivacy && hasFirstLaunchPrivacy(tree)) {
        setStage('Handle the first-launch privacy prompt');
        console.log('首次启动，点击「同意并进入」');
        await tap('同意并进入', button);
        acceptedPrivacy = true;
        setStage('Wait for the home tab after confirming privacy');
        continue;
      }

      const alert = await request('GET', `/alert/text`, null, 5000).catch(() => '');
      if (typeof alert === 'string' && alert.includes('学什么') && optionalPermission.test(alert) && !appConsent.test(alert)) {
        const choices = await mobile('alert', {action: 'getButtons'});
        const decline = choices.find(choice => /^(不允许|不跟踪|要求 App 不跟踪|Don[’']t Allow|Ask App Not to Track)$/i.test(choice));
        if (decline) {
          console.log(`首次启动，关闭可选的系统权限提示（${decline}）`);
          await mobile('alert', {action: 'dismiss', buttonLabel: decline});
          continue;
        }
      }
      if (!hasFirstLaunchPrivacy(tree) && !alert && isAppReady(tree)) {
        initialPage = tree;
        break;
      }
      await delay(600);
    }
    if (!initialPage) {
      const knownLabels = ['感谢您选择学什么App', '同意并进入', '选课', '我的', '验证码登录', '密码登录', '不允许', '允许一次', '使用 App 时允许', '跳过', '进入首页', '选择地区', '选择学员', '允许', '确定'];
      const labels = knownLabels.filter(label => lastLaunchPage.includes(`name="${label}"`) || lastLaunchPage.includes(`label="${label}"`));
      const topApp = await mobile('activeAppInfo').catch(() => ({}));
      throw new Error(`The app did not reach the home tab or login form. Foreground: ${topApp.bundleId ?? 'unknown'}. Visible markers: ${labels.join('、') || 'none'}`);
    }
    return initialPage;
  }

  async function openOrders() {
    let destination = await waitForAppReady();
    if (hasOrders(destination)) return;
    const initialPage = destination;
    if (!hasLoginForm(initialPage)) {
      setStage('Open the order entry from the My tab');
      await openMyTab();
      destination = await tapOrders();
    }
    if (hasLoginForm(destination)) {
      if (!phone || !password) throw new Error('请先提供测试账号和密码，才能验证订单列表。');
      setStage('Enter the test account in the password login form');
      console.log('进入登录页，使用测试账号进行密码登录');
      let passwordField = await find('请输入密码', 'XCUIElementTypeSecureTextField', true);
      if (!passwordField) {
        await tap('密码登录', button);
        passwordField = await find('请输入密码', 'XCUIElementTypeSecureTextField');
      }
      const phoneField = await find('请输入手机号', 'XCUIElementTypeTextField', true)
        ?? await find('请输入手机号');
      await fill(phoneField, phone);
      await fill(passwordField, password);
      await tap('登录', button);

      setStage('Wait for password login to finish');
      let afterLogin = await waitForPage(tree => hasConsentPrompt(tree) || isPastLogin(tree), 'Password login did not reach the student picker or main app');
      if (hasConsentPrompt(afterLogin)) {
        await tap('同意并打开', button);
        afterLogin = await waitForPage(tree => !hasConsentPrompt(tree) && isPastLogin(tree), 'Password login did not reach the student picker or main app');
      }
      if (hasStudentPicker(afterLogin)) {
        setStage('Select a random test student');
        if (await find('确认绑定', button, true)) throw new Error('The app requires an order binding before opening the order list');
        const labels = await request('POST', `/elements`, {
          using: 'xpath',
          value: '//XCUIElementTypeCell[.//XCUIElementTypeStaticText[@name="选择学员"]]//XCUIElementTypeStaticText[@visible="true" and not(@name="选择学员")]',
        });
        const cards = [];
        for (const label of labels) {
          const id = label['element-6066-11e4-a52e-4f735466cecf'];
          const rect = await request('GET', `/element/${id}/rect`);
          cards.push({ id, width: rect.width });
        }
        if (!cards.length) throw new Error('The student selection page has no visible student cards');
        // The student name spans the card. The code and grade each occupy half of it.
        const fullWidth = Math.max(...cards.map(card => card.width));
        const studentCards = cards.filter(card => card.width === fullWidth);
        const choice = randomInt(studentCards.length);
        console.log(`随机选择第 ${choice + 1} 张可见学员卡片，共 ${studentCards.length} 张`);
        await command(studentCards[choice].id, 'click');
        afterLogin = await waitForPage(tree => !hasStudentPicker(tree) && (hasSchoolEntry(tree) || hasOrders(tree) || hasVisibleMyTab(tree)), 'Selecting the test student did not return to the app');
      }
      if (hasOrders(afterLogin)) {
        destination = afterLogin;
      } else {
        setStage('Reopen the order entry after password login');
        await openMyTab();
        destination = await tapOrders();
      }
    }
    if (!hasOrders(destination)) throw new Error('未进入「我的订单」列表');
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

    setStage('Tap the pending payment tab');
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
    const hadPayButton = visibleNodes(before, '立即支付').length > 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tree = await page();
      if (hasOrders(tree)) {
        if (visibleNodes(tree, emptyMessage).length > 0) {
          console.log(`待付款页已显示「${emptyMessage}」`);
          return;
        }
        if (!hadPayButton && visibleNodes(tree, '立即支付').length > 0) {
          console.log('待付款页已显示「立即支付」');
          return;
        }
        // Some visible order content is marked hidden in the accessibility snapshot.
        if (attempt === 2 || attempt === 5) {
          const text = await readScreenText();
          if (text.replace(/\s+/g, '').includes(emptyMessage)) {
            console.log(`已从真机画面确认待付款页显示「${emptyMessage}」`);
            return;
          }
        }
      }
      await delay(650);
    }
    throw new Error('点击「待付款」后，未看到该标签对应的空状态或新出现的支付入口。');
  }

  return { openOrders, showPendingOrders };
}
