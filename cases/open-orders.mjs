import { ordersTest } from './test-accounts.mjs';
export default {
  id: 'open-orders',
  account: ordersTest,
  title: '打开我的订单列表',
  async run(app) {
    await app.openOrders();
  },
};
