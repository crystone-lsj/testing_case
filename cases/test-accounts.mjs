async function loadAccount(name) {
  const accountFile = new URL('./test-accounts.local.mjs', import.meta.url);
  try {
    const accounts = await import(accountFile);
    return accounts[name];
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url === accountFile.href) {
      throw new Error('请在用例仓库的 cases/ 中将 test-accounts.example.mjs 复制为 test-accounts.local.mjs，并填写测试账号和密码。');
    }
    throw error;
  }
}

export const ordersTest = () => loadAccount('ordersTest');
export const parentPaymentTest = () => loadAccount('parentPaymentTest');
export const parentPaymentSpecialTest = () => loadAccount('parentPaymentSpecialTest');

export const homeworkTest = async () => {
  const account = await loadAccount('homeworkTest');
  if (!account) throw new Error('请在 cases/test-accounts.local.mjs 中添加 homeworkTest 测试账号。');
  return account;
};
