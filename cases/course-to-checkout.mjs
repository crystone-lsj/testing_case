import { parentPaymentSpecialTest } from './test-accounts.mjs';
import { loadCheckoutFixture } from '../requirements/parent-payment/checkout-fixture.mjs';

export default {
  id: 'course-to-checkout',
  account: parentPaymentSpecialTest,
  title: '首页选课、查看选课单并进入结算',
  async run(app) {
    const homeCards = await loadCheckoutFixture('homeCards', { optional: true });
    const courseName = await app.courseSelection.addCourse(homeCards?.cards[0]);
    await app.courseSelection.openCartFromDetail();
    await app.courseSelection.verifyCourseAndCheckout(courseName);
  },
};
