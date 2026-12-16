import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { xpathText } from './course-selection.mjs';

const elementKey = 'element-6066-11e4-a52e-4f735466cecf';
const order = 'main.order-confirm-page';
const pay = `${order} .order-confirm-page__pay`;
const agreement = `${order} .order-confirm-page__agreement`;
const address = `${order} :is(.order-confirm-page__address-card, .order-confirm-page__add-address)`;
const coupon = '//main[contains(@class,"order-confirm-page")]//button[contains(@class,"order-summary__action")][./span[normalize-space(.)="优惠券"]]';
const appBundle = 'com.student.learnwhat';
const nativeCouponCells = '//XCUIElementTypeCell[@visible="true"][not(ancestor::XCUIElementTypeWebView)]';
const checkIcon = (state) => `(@name="icon_checkbox_${state}" or @label="icon_checkbox_${state}"`
  + ` or @name="icon_checkbox_${state}.png" or @label="icon_checkbox_${state}.png")`;
const checkedCoupon = `//XCUIElementTypeButton[@visible="true" and (${checkIcon('already')}`
  + ` or (${checkIcon('un')} and @selected="true"))]`;
const uncheckedCoupon = `//XCUIElementTypeButton[@visible="true" and ${checkIcon('un')} and not(@selected="true")]`;


// Inspect the rendered H5 UI through WebDriver. Native coupon selection stays in NATIVE_APP.
function readCheckout() {
  const root = document.querySelector('main.order-confirm-page');
  const text = node => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const displayed = node => node?.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  const button = root?.querySelector('.order-confirm-page__pay');
  const couponRow = [...(root?.querySelectorAll('button.order-summary__action') ?? [])]
    .find(node => displayed(node) && text(node.firstElementChild) === '优惠券');
  return {
    title: document.title, url: location.href,
    loaded: Boolean(displayed(button)),
    payEnabled: Boolean(button && displayed(button) && !button.matches(':disabled,[aria-disabled="true"]')),
    paymentText: text(button),
    method: text(root?.querySelector('.order-pay-method--active strong')),
    paymentMethods: [...(root?.querySelectorAll('.order-pay-method strong') ?? [])].filter(displayed).map(text),
    courseNames: [...(root?.querySelectorAll('.order-course-card__title-row strong') ?? [])].map(text),
    couponText: text(couponRow),
    agreed: root?.querySelector('.order-confirm-page__agreement-input')?.checked ?? null,
    addressText: text(root?.querySelector('.order-confirm-page__address-card strong')),
    needsAddress: Boolean(root?.querySelector('.order-confirm-page__add-address')),
    successAmount: text(document.querySelector('.payment-success-page__header b')),
    addressForm: Boolean(document.querySelector('main.address-form-page')),
    addressSaveDisabled: document.querySelector('.address-form-page__save')?.disabled === true,
    addressList: Boolean(document.querySelector('main.address-page')),
  };
}

function amount(text) {
  const match = text.match(/[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/);
  return match ? Math.round(Number(match[1].replaceAll(',', '')) * 100) : null;
}

export function createOrderConfirmation({ request, mobile, now=Date.now, checkpoint = () => {}, setStage, beginPage = () => {}, observePage = () => {} }) {
  const switchContext = name => request('POST', '/context', { name }, 25_000);
  const read = async () => {
    const state = await request('POST', '/execute/sync', { script: `return (${readCheckout.toString()})();`, args: [] }, 20_000);
    if (state) observePage({ title: state.title, url: state.url, state: state.loaded ? '已找到确认订单底部支付入口' : undefined });
    return state;
  };
  async function waitFor(check, message, timeout = 15_000) {
    const deadline = now() + timeout;
    const guard = /支付|付款码|判题|批改|提交|已拍|照片|拍照|相机|视频|倒计时|取消|地址|协议|优惠|回传|金额/.test(message) ? null : checkpoint(message);
    do {
      const result = await check();
      if (result) { guard?.passed(); return result; }
      await guard?.stalled({ deadline });
      await delay(450);
    } while (now() < deadline);
    throw new Error(message);
  }
  const waitForCheckout = (check, message) => waitFor(async () => {
    const state = await read();
    return state.loaded && check(state) && state;
  }, message);

  async function webContext(showing, message, readPage = read) {
    await waitFor(async () => {
      const contexts = await request('GET', '/contexts', null, 20_000);
      for (const context of contexts.filter(name => name.startsWith('WEBVIEW'))) {
        try {
          await switchContext(context);
          if (showing(await readPage())) return true;
        } catch (error) {
          console.log(`暂未连上确认订单 WebView（${error.name}）`);
        }
        await switchContext('NATIVE_APP');
      }
    }, message, 25_000);
  }

  async function click(using, value, message, { native = false, destination, pageOptions } = {}) {
    const id = await waitFor(async () => {
      const candidates = await request('POST', '/elements', { using, value });
      const ids = [];
      for (const candidate of candidates) {
        const id = candidate[elementKey];
        if (id && (native || await request('GET', `/element/${id}/displayed`))) ids.push(id);
      }
      assert.ok(ids.length <= 1, `${message}，发现 ${ids.length} 个匹配项。`);
      return ids[0];
    }, message);
    if (destination) beginPage(destination, pageOptions);
    await request('POST', `/element/${id}/click`, {});
  }
  const css = (selector, description, options) => click('css selector', selector, description, options);
  const xpath = (selector, description, options) => click('xpath', selector, description, options);
  const nativeClick = (selector, description, options) => click('xpath', selector, description, { ...options, native: true });
  async function nativeText(text, { outsideWebView = false } = {}) {
    const match = `[@visible="true" and (@name=${xpathText(text)} or @label=${xpathText(text)})]`;
    const selector = `//*${match}${outsideWebView ? '[not(ancestor::XCUIElementTypeWebView)]' : ''}`;
    return (await request('POST', '/elements', { using: 'xpath', value: selector })).length > 0;
  }
  const orderWebView = () => webContext(state => state.loaded, '未找到可检查的确认订单 WEBVIEW。');
  async function withOrder(expectedCourses, run) {
    setStage('核对确认订单课程');
    let failed = false;
    try {
      await orderWebView();
      const state = await read();
      if (expectedCourses) {
        assert.deepEqual([...state.courseNames].sort(), [...expectedCourses].sort(), '确认订单课程与固定数据不一致。');
      }
      return await run();
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      try {
        await switchContext('NATIVE_APP');
      } catch (error) {
        if (!failed) throw error;
        console.log('恢复原生上下文失败。');
      }
    }
  }

  async function chooseOnlyCoupon({ minimumCents, defaultDiscountsCents, keepDiscountCents }) {
    setStage('核对默认勾选并仅保留一张优惠券');
    await xpath(coupon, '未看到结算明细的「优惠券」入口', { destination: '我的优惠券', pageOptions: { expected: '可用优惠券' } });
    await switchContext('NATIVE_APP');
    await waitFor(() => nativeText('我的优惠券', { outsideWebView: true }), '未进入原生「我的优惠券」页。');
    const moneyText = '//XCUIElementTypeStaticText[@visible="true" and contains(@label,"满")]';
    const locate = value => request('POST', '/elements', { using: 'xpath', value });
    const cellsByDiscount = await waitFor(async () => {
      const labels = await Promise.all((await locate(`${nativeCouponCells}${moneyText}`)).map(element =>
        request('GET', `/element/${element[elementKey]}/attribute/label`)));
      const found = new Map();
      for (const original of labels) {
        const value = (original ?? '').replace(/\s+/g, ' ').trim();
        const threshold = value.match(/满\s*[¥￥]?\s*([\d,]+(?:\.\d{1,2})?)\s*元?\s*可用/);
        const discount = amount(value);
        if (!defaultDiscountsCents.includes(discount) || !threshold
            || amount(`¥${threshold[1]}`) !== minimumCents) continue;
        assert.ok(!found.has(discount), `有多张面额为 ${discount / 100} 元且门槛相同的优惠券。`);
        found.set(discount, `${nativeCouponCells}[.//XCUIElementTypeStaticText[normalize-space(@label)=${xpathText(value)}]]`);
      }
      return found.size === defaultDiscountsCents.length && found;
    }, '未找到配置的两张满额优惠券。');
    await waitFor(async () => {
      const matches = await Promise.all([...cellsByDiscount.values()].map(cell => locate(`${cell}${checkedCoupon}`)));
      return matches.every(elements => elements.length === 1);
    }, '进入优惠券页面时，两张测试优惠券应默认勾选。');
    for (const [discount, cell] of cellsByDiscount) {
      if (discount === keepDiscountCents) continue;
      await nativeClick(`${cell}${checkedCoupon}`, `未找到 ${discount / 100} 元券的勾选框`);
      await waitFor(async () => (await locate(`${cell}${uncheckedCoupon}`)).length === 1,
        `${discount / 100} 元券没有取消勾选。`);
    }
    const selected = await locate(`${nativeCouponCells}${checkedCoupon}`);
    const retained = await locate(`${cellsByDiscount.get(keepDiscountCents)}${checkedCoupon}`);
    assert.equal(selected.length, 1, '应用优惠券前应只勾选一张券。');
    assert.equal(retained.length, 1, `唯一勾选的应是 ${keepDiscountCents / 100} 元券。`);
    await nativeClick('//XCUIElementTypeButton[@visible="true" and @enabled="true" and (@label="使用" or @name="使用")][not(ancestor::XCUIElementTypeWebView)]',
      '未看到原生优惠券的「使用」按钮', { destination: '返回确认订单', pageOptions: { expected: '优惠券抵扣金额' } });
    await waitFor(async () => !await nativeText('我的优惠券', { outsideWebView: true }), '选择后原生优惠券页仍未关闭。');
    await orderWebView();
    await waitForCheckout(state => amount(state.couponText) === keepDiscountCents, '确认订单未显示所选单张券的抵扣金额。');
  }

  async function selectCoupon({ name, discountCents }) {
    setStage('选择原生优惠券并核对确认订单');
    assert.notEqual(amount((await read()).couponText), discountCents,
      '请准备与订单初始抵扣额不同的优惠券，以验证回填。');
    await xpath(coupon, '未看到结算明细的「优惠券」入口', { destination: '我的优惠券', pageOptions: { expected: '可用优惠券' } });
    await switchContext('NATIVE_APP');
    await waitFor(() => nativeText('我的优惠券', { outsideWebView: true }), '未进入原生「我的优惠券」页。');
    const nameMatch = `(@label=${xpathText(name)} or @name=${xpathText(name)})`;
    const nameInCell = `.//XCUIElementTypeStaticText[${nameMatch}]`;
    const checkbox = '(@name="icon_checkbox_un" or @label="icon_checkbox_un" or @name="icon_checkbox_un.png" or @label="icon_checkbox_un.png")';
    await nativeClick(`//XCUIElementTypeCell[@visible="true" and ${nameInCell}][not(ancestor::XCUIElementTypeWebView)]//XCUIElementTypeButton[@visible="true" and @enabled="true" and ${checkbox}]`,
      '未找到指定优惠券上未选中的勾选框，请核对真机无障碍名称');
    await nativeClick('//XCUIElementTypeButton[@visible="true" and @enabled="true" and (@label="使用" or @name="使用")][not(ancestor::XCUIElementTypeWebView)]',
      '未看到原生优惠券的「使用」按钮', { destination: '返回确认订单', pageOptions: { expected: '优惠券抵扣金额' } });
    await waitFor(async () => !await nativeText('我的优惠券', { outsideWebView: true }), '选择后原生优惠券页仍未关闭。');
    await orderWebView();
    await waitForCheckout(state => amount(state.couponText) === discountCents, '确认订单未显示预期的优惠券抵扣额。');
  }

  async function selectAddress({ before, choice }) {
    setStage('选择已有收货地址并核对回填');
    await waitForCheckout(state => state.addressText.endsWith(before), '确认订单的初始收货地址与测试数据不一致。');
    await css(address, '未找到收货地址入口', { destination: '地址管理', pageOptions: { expected: '收货地址列表' } });
    await waitFor(async () => (await read()).addressList, '未进入地址管理。');
    await xpath(`//article[contains(@class,"address-card")][.//span[@class="address-card_desc" and normalize-space(.)=${xpathText(choice)}]]`,
      '未找到夹具指定的收货地址', { destination: '返回确认订单', pageOptions: { expected: '已回填的收货地址' } });
    await waitForCheckout(state => state.addressText.endsWith(choice), '确认订单未回填本次选择的地址。');
  }

  async function checkMissingAddress() {
    setStage('检查缺少地址及新增地址的必填校验');
    await waitForCheckout(state => state.needsAddress, '夹具需要寄送且学员没有收货地址。');
    await css(address, '未找到「现在填写」地址入口', { destination: '地址管理', pageOptions: { expected: '新增地址入口' } });
    await waitFor(async () => (await read()).addressList, '未进入地址管理。');
    await css('main.address-page .address-page__add', '未找到新增地址入口', { destination: '新增地址', pageOptions: { expected: '新增地址表单' } });
    await waitFor(async () => (await read()).addressForm, '未进入地址表单。');
    assert.equal((await read()).addressSaveDisabled, true, '地址必填信息为空时，保存地址应禁用。');
  }

  async function setAgreement(agreed) {
    const state = await waitForCheckout(item => item.agreed !== null, '订单未展示服务协议勾选框。');
    if (state.agreed !== agreed) await css(`${agreement} .order-confirm-page__agreement-text > span`, '未找到服务协议勾选框');
    await waitForCheckout(item => item.agreed === agreed, '服务协议勾选状态未更新。');
  }

  async function checkAgreement(agreementPageTitle) {
    setStage('打开服务协议并验证勾选切换');
    await css(`${agreement} a:first-of-type`, '未找到服务协议链接', { destination: '服务协议', pageOptions: { expected: agreementPageTitle } });
    await switchContext('NATIVE_APP');
    await waitFor(() => nativeText(agreementPageTitle), '协议页未出现夹具指定的标题。');
    await nativeClick('//XCUIElementTypeButton[@visible="true" and (@label="返回" or @name="返回")]', '未找到协议页的返回按钮', { destination: '返回确认订单', pageOptions: { expected: '服务协议勾选框' } });
    await orderWebView();
    await setAgreement(false);
    await setAgreement(true);
  }

  async function selectPaymentCourses(expectedCourses) {
    setStage('在选课单勾选本支付渠道的测试班级');
    const selector = 'main.shopping-cart-page .lesson-row__check';
    const readChoices = () => request('POST', '/execute/sync', {
      script: `return [...document.querySelectorAll(arguments[0])].map(node => ({
        course: node.closest('.subject-card')?.querySelector('.subject-card__title-tags__name')?.textContent.trim(),
        selected: node.getAttribute('aria-checked') === 'true', enabled: !node.disabled
      }));`, args: [selector],
    }, 20_000);
    try {
      await webContext(choices => choices.length > 0, '未找到可检查的选课单 WEBVIEW。', readChoices);
      const initial = await readChoices();
      const expected = new Set(expectedCourses);
      assert.ok(expectedCourses.every(course => initial.some(choice => choice.course === course && choice.enabled)),
        '选课单中缺少该支付渠道配置的可结算班级。');
      const select = async (index, selected) => {
        const current = await readChoices();
        assert.deepEqual(current.map(choice => choice.course), initial.map(choice => choice.course), '选课单班级或顺序发生变化。');
        if (current[index].selected === selected) return;
        assert.ok(current[index].enabled, '当前课段不可调整勾选状态。');
        const controls = await request('POST', '/elements', { using: 'css selector', value: selector });
        assert.equal(controls.length, initial.length, '无法定位选课单课段。');
        await request('POST', `/element/${controls[index][elementKey]}/click`, {});
        await waitFor(async () => (await readChoices())[index]?.selected === selected, '选课单勾选状态未更新。');
      };
      for (let index = initial.length - 1; index >= 0; index--) {
        if (!expected.has(initial[index].course)) await select(index, false);
      }
      for (let index = 0; index < initial.length; index++) {
        if (expected.has(initial[index].course) && initial[index].enabled) await select(index, true);
      }
      const selectedCourses = new Set((await readChoices()).filter(choice => choice.selected).map(choice => choice.course));
      assert.deepEqual(selectedCourses, expected, '勾选课程和本支付渠道的测试订单不一致。');
    } finally {
      await switchContext('NATIVE_APP');
    }
  }

  async function selectPaymentMethod(method) {
    setStage(`在确认订单选择${method}`);
    await waitForCheckout(state => ['微信支付', '支付宝支付'].every(label => state.paymentMethods.includes(label)),
      '确认订单未同时显示微信和支付宝支付方式。');
    await xpath(`//button[contains(@class,"order-pay-method")][./strong[normalize-space(.)=${xpathText(method)}]]`,
      `确认订单未开放${method}`);
    await waitForCheckout(state => state.method === method, `确认订单未选中${method}。`);
  }

  async function launchPayment({ method, bundleId, payableCents, timeoutSeconds, launchOnly = false }) {
    await selectPaymentMethod(method);
    setStage('检查支付入口和服务协议');
    const state = await read();
    if (state.agreed !== null) await setAgreement(true);
    await waitForCheckout(item => item.payEnabled && item.method === method
      && (launchOnly || amount(item.paymentText) === payableCents),
      launchOnly ? '选中支付方式后，确认支付按钮仍不可用。' : '支付方式或应付金额与配置不一致。');
    setStage('点击确认支付并等待支付 App');
    await css(pay, '未找到确认支付入口', { destination: method, pageOptions: {
      timeout: launchOnly ? 45_000 : (timeoutSeconds + 35) * 1000, expected: '对应的支付 App 进入前台',
    } });
    await switchContext('NATIVE_APP');
    await waitFor(async () => (await mobile('activeAppInfo'))?.bundleId === bundleId,
      '未跳转到预期的支付 App。', 30_000);
    if (launchOnly) {
      console.log(`已确认${method}成功打开对应的支付 App。`);
      return;
    }
    console.log('已进入支付 App，请在测试设备完成付款并返回学什么。');
    setStage('验证支付成功回传及实付金额');
    await waitFor(async () => (await mobile('activeAppInfo'))?.bundleId === appBundle,
      '支付后未回到学什么，请按测试流程返回。', timeoutSeconds * 1000);
    beginPage('支付结果', { expected: '支付成功页和实际金额' });
    const successfulAmount = await waitFor(async () => {
      const paidTitle = await nativeText('付款成功', { outsideWebView: true });
      const paidLabel = paidTitle && await nativeText('支付成功', { outsideWebView: true });
      if (paidLabel) {
        const yuan = (payableCents / 100).toFixed(2);
        assert.ok(await nativeText(`￥${yuan}`, { outsideWebView: true }), '原生支付成功页未显示预期实付金额。');
        return payableCents;
      }
      const contexts = await request('GET', '/contexts', null, 20_000);
      for (const context of contexts.filter(name => name.startsWith('WEBVIEW'))) {
        try {
          await switchContext(context);
          const displayedAmount = amount((await read()).successAmount);
          if (displayedAmount !== null) return displayedAmount;
        } catch (error) {
          console.log(`暂未读取到支付结果 WebView（${error.name}）`);
        } finally {
          await switchContext('NATIVE_APP');
        }
      }
    }, '返回后未显示已加载的支付成功页。', 30_000);
    assert.equal(successfulAmount, payableCents, '支付成功金额与发起支付金额不一致。');
  }

  return { withOrder, chooseOnlyCoupon, selectCoupon, selectAddress, checkMissingAddress, checkAgreement, selectPaymentCourses, selectPaymentMethod, launchPayment };
}
