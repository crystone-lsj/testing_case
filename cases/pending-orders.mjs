export default {
  id: 'pending-orders',
  account: 'orders-test',
  title: '切换到待付款订单',
  async run(app) {
    await app.openOrders();
    await app.showPendingOrders();
  },
};
