import { ordersTest } from './test-accounts.mjs';
export default {
  id: 'pending-orders',
  account: ordersTest,
  title: '切换到待付款订单',
  async run(app) {
    await app.openOrders();
    await app.showPendingOrders();
  },
};
