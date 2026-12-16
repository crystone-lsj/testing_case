import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const elementKey = 'element-6066-11e4-a52e-4f735466cecf';
const visible = '@visible="true"';
export const xpathText = value => value.includes('"')
  ? `concat(${value.split('"').map(part => `"${part}"`).join(`, '"', `)})`
  : `"${value}"`;
const label = value => `(@label=${xpathText(value)} or @name=${xpathText(value)})`;
const control = (type, value) => `//XCUIElementType${type}[${visible} and ${label(value)}]`;
const cartPage = `${control('Other', '选课单')}//XCUIElementTypeOther[${label('主要')}]`;
const listCards = `//XCUIElementTypeWebView//XCUIElementTypeOther[${visible} and contains(@name,"文章")][.//XCUIElementTypeStaticText[${label('热报中')} or starts-with(@name,"剩余")]]`;
const cartHeadings = `${cartPage}/XCUIElementTypeOther[${label('节标题')}]/XCUIElementTypeStaticText[1]`;
const detailHeading = `${control('Other', '班级详情')}//XCUIElementTypeOther[${label('主要')}]/XCUIElementTypeOther[XCUIElementTypeStaticText][1]/XCUIElementTypeStaticText[1]`;
const normalizeCourse = name => name.replace(/春季|暑期|暑假|秋季|寒假|\s+/g, '');

export function createCourseSelection({ request, mobile, now=Date.now, checkpoint = () => {}, setStage, beginPage = () => {} }) {
  const elements = value => request('POST', '/elements', { using: 'xpath', value }, 30_000);
  const click = (element, destination, expected) => {
    if (destination) beginPage(destination, { expected });
    return request('POST', `/element/${element[elementKey]}/click`, {});
  };
  const text = element => request('GET', `/element/${element[elementKey]}/attribute/label`);
  async function waitFor(check, message, timeout = 18_000) {
    const deadline = now() + timeout;
    const guard = /支付|付款码|判题|批改|提交|已拍|照片|拍照|相机|视频|倒计时|取消|地址|协议|优惠|回传|金额/.test(message) ? null : checkpoint(message);
    do {
      const value = await check();
      if (value) { guard?.passed(); return value; }
      await guard?.stalled({ deadline });
      await delay(350);
    } while (now() < deadline);
    throw new Error(message);
  }
  async function one(selector) {
    const matches = await elements(selector);
    if (matches.length > 1) throw new Error(`页面上有 ${matches.length} 个相同控件，无法唯一定位。`);
    return matches[0];
  }
  const tap = async (selector, message, destination, expected) => click(await waitFor(() => one(selector), message), destination, expected);

  async function waitForList() {
    await waitFor(async () => (await elements(listCards))[0], '未到达有可报名课程的选课列表。');
  }

  async function openHome() {
    await tap(control('Button', '选课'), '未找到底部「选课」。', '选课首页', '学科或短期班入口');
  }

  async function waitForCart() {
    await waitFor(() => one(cartPage), '未进入新版选课单。');
  }

  async function openCartFromHome() {
    setStage('从「选课」首页打开购物车');
    await openHome();
    await tap(['购物车', '选课单', 'home_shop_icon', 'home shop icon'].map(name => control('Button', name)).join(' | '),
      '未找到首页购物车按钮，请核对当前首页和购物车的无障碍名称。', '选课单', '新版选课单');
    await waitForCart();
  }

  async function showAllShortCourses(viewAll) {
    const visibleEntry = control('Button', '查看全部');
    if (!await one(visibleEntry)) {
      await mobile('scrollToElement', { elementId: viewAll[elementKey] }, 15_000);
    }
    await tap(visibleEntry, '滚动后未找到短期班的「查看全部」。', '短期班课程列表', '可报名课程');
  }

  async function openShortCourseList() {
    setStage('从首页短期班打开全部课程');
    await openHome();
    await tap(control('Button', '短期班'), '首页未展示短期班。');
    const viewAll = await waitFor(() => one(`//XCUIElementTypeButton[${label('查看全部')}]`),
      '短期班未展示「查看全部」。');
    await showAllShortCourses(viewAll);
    await waitForList();
  }

  async function openShortCourseDetail() {
    setStage('从首页短期班卡片打开课程详情');
    await openHome();
    await tap(control('Button', '短期班'), '首页未展示短期班。');
    const card = await waitFor(async () => (await elements(
      `//XCUIElementTypeCell[${visible}][.//XCUIElementTypeStaticText[${visible} and ${label('去查看')}]]`
    ))[0], '短期班未展示可直接查看的课程卡片。');
    await click(card, '班级详情', '班级详情标题');
    await waitFor(() => one(control('StaticText', '班级详情')), '点击短期班卡片后未进入班级详情。');
    await waitFor(() => one(detailHeading), '短期班班级详情未显示课程标题。');
  }

  async function openList(homeCard) {
    setStage('从底部「选课」进入课程列表');
    await openHome();
    if (homeCard) {
      await tap(`${control('StaticText', homeCard)}[ancestor::XCUIElementTypeCell]`,
        '未找到指定首页课程卡片，请核对卡片文案和所在学期。', '选课列表', '可报名课程');
      await waitForList();
      return;
    }
    const subjects = ['演说家', '思维', '美育'];
    const subjectNames = subjects.map(label).join(' or ');
    const icons = `//*[@visible="true" and (${subjectNames}) and not(ancestor::XCUIElementTypeCell)`
      + ' and (self::XCUIElementTypeStaticText or self::XCUIElementTypeButton)]';
    const entry = await waitFor(async () => {
      const [icon] = await elements(icons);
      if (icon) return { icon };
      if (await one(control('Button', '短期班'))) {
        const viewAll = await one(`//XCUIElementTypeButton[${label('查看全部')}]`);
        if (viewAll) return { viewAll };
      }
    }, '「选课」页没有找到学科入口或短期班的「查看全部」，请核对测试学员年级及首页内容。');
    if (entry.icon) await click(entry.icon, '选课列表', '可报名课程');
    else await showAllShortCourses(entry.viewAll);
  }

  async function returnToHome() {
    await tap(control('Button', '返回'), '未找到课程列表的「返回」。', '返回选课首页', '底部选课导航');
    await waitFor(() => one(control('Button', '选课')), '返回后未看到选课首页。');
  }

  async function openListFromEmptyCart() {
    await waitForCart();
    setStage('点击空选课单的「去选课」');
    await tap(`${cartPage}//XCUIElementTypeButton[${visible} and ${label('去选课')}]`,
      '选课单未显示「去选课」，请使用空选课单测试学员。', '选课列表', '可报名课程');
    await waitForList();
  }

  async function addCourseFromList({ requireNew = false } = {}) {
    setStage('选择课程并加入选课单');
    const firstCard = await waitFor(async () => (await elements(listCards))[0], '课程列表未显示可报名的课程。');
    await click(firstCard, '班级详情', '班级详情标题');
    const titleNode = await waitFor(() => one(detailHeading), '点击课程后没有读到班级详情标题。');
    const name = await text(titleNode);
    assert.ok(name?.trim(), '班级详情标题为空。');
    const add = `${control('Button', '添加选课单')}[@enabled="true"]`;
    const added = control('Button', '已添加选课单');
    const action = await waitFor(async () => {
      const button = await one(add);
      if (button) return { button };
      if (await one(added)) return { alreadyAdded: true };
    }, '班级详情没有可用的「添加选课单」按钮。');
    if (action.alreadyAdded) {
      assert.ok(!requireNew, '当前班级已在选课单中，请用未加购的课程验证新增。');
      console.log('该课程已在选课单中，继续核对后续流程');
    } else {
      await click(action.button);
      await waitFor(async () => {
        if (await one(added)) return true;
        if (await one(control('StaticText', '选择购课类型'))) {
          const remaining = `${control('Button', '购买剩余课次')} | //XCUIElementTypeButton[${visible} and starts-with(@name,"购买剩余课次")]`;
          await tap(remaining, '购课类型弹窗没有「购买剩余课次」。');
          await tap(control('Button', '确认'), '购课类型弹窗没有「确认」。');
          return waitFor(() => one(added), '确认购课类型后，班级未显示「已添加选课单」。');
        }
      }, '点击「添加选课单」后，未看到加购成功状态。');
      console.log('班级详情已显示「已添加选课单」');
    }
    return name;
  }

  async function addCourse(homeCard) {
    await openList(homeCard);
    return addCourseFromList({ requireNew: Boolean(homeCard) });
  }

  async function openCartFromDetail() {
    setStage('从班级详情打开选课单');
    await tap(control('Button', '选课单'), '班级详情没有「选课单」购物车入口。', '选课单', '新版选课单');
    await waitForCart();
  }

  async function verifyCourseAndCheckout(courseName) {
    setStage('核对刚选的课程及初始勾选状态');
    const expected = normalizeCourse(courseName);
    const matches = await waitFor(async () => {
      const titles = await Promise.all((await elements(cartHeadings)).map(text));
      return titles.some(name => normalizeCourse(name ?? '') === expected);
    }, '选课单中未找到班级详情对应的课程。');
    assert.ok(matches);
    const unchecked = `${cartPage}//XCUIElementTypeSwitch[@enabled="true" and @value="0"]`;
    assert.equal((await elements(unchecked)).length, 0, '选课单中有可结算课段未默认选中。');
    console.log('已在选课单核对课程和默认勾选状态');

    return checkoutCart();
  }

  async function checkoutCart() {
    await waitForCart();
    setStage('从选课单进入结算');
    const checkout = `${cartPage}//XCUIElementTypeButton[${visible} and @enabled="true" and ${label('去结算')}]`;
    await tap(checkout, '选课单没有可用的「去结算」。', '确认订单', '确认订单标题');
    await waitFor(() => one(control('StaticText', '确认订单')), '点击「去结算」后未进入「确认订单」。', 25_000);
    console.log('已进入「确认订单」');
    return '确认订单';
  }

  return { openCartFromHome, openShortCourseList, openShortCourseDetail, openList, waitForList, returnToHome, openListFromEmptyCart,
    addCourse, addCourseFromList, openCartFromDetail, waitForCart, verifyCourseAndCheckout, checkoutCart };
}
