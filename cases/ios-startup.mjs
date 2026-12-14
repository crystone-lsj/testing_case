import { ordersTest } from './test-accounts.mjs';

export default {
  id: 'ios-startup',
  account: ordersTest,
  title: 'iOS 启动、隐私授权和登录检查',
  async run(app, { initialTree } = {}) {
    await app.prepareForBusinessTests({ initialTree });
  },
};
