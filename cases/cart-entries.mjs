import { parentPaymentSpecialTest } from './test-accounts.mjs';

const account = parentPaymentSpecialTest;

export const cartFromHome = {
  id: 'cart-from-home',
  account,
  title: '选课首页购物车进入选课单',
  async run(app) {
    await app.courseSelection.openCartFromHome();
  },
};

export const shortCourseListFromHome = {
  id: 'short-course-list-from-home',
  account,
  title: '短期班「查看全部」进入选课列表',
  async run(app) {
    await app.courseSelection.openShortCourseList();
  },
};

export const shortCourseDetailFromHome = {
  id: 'short-course-detail-from-home',
  account,
  title: '短期班首页课程卡片进入班级详情',
  async run(app) {
    await app.courseSelection.openShortCourseDetail();
  },
};

async function addFromListAndCheckout(app) {
  const courseName = await app.courseSelection.addCourseFromList({ requireNew: true });
  await app.courseSelection.openCartFromDetail();
  await app.courseSelection.verifyCourseAndCheckout(courseName);
}

export const emptyCartToCheckout = {
  id: 'empty-cart-to-checkout',
  account,
  title: '我的选课单空态去选课、加购并结算',
  async run(app) {
    await app.openCartFromMy();
    await app.courseSelection.openListFromEmptyCart();
    await addFromListAndCheckout(app);
  },
};

export const emptyPendingToCheckout = {
  id: 'empty-pending-to-checkout',
  account,
  title: '我的待付款空态去选课、加购并结算',
  async run(app) {
    await app.openListFromEmptyPendingOrders();
    await addFromListAndCheckout(app);
  },
};
