export default {
  id: 'open-orders',
  account: 'orders-test',
  title: '打开我的订单列表',
  async run(app) {
    await app.openOrders();
  },
};
