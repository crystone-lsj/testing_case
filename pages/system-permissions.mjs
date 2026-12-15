// Also used by older runners without the continuous WDA alert monitor.
const permission = /无线数据|蜂窝|位置|定位|通知|相机|摄像头|照片|相册|录音|麦克风|通讯录|联系(?:人|方式)|日历|提醒事项|语音识别|蓝牙|本地网络|跟踪|运动与健身|健康数据|媒体资料库|粘贴|面容|无线局域网|wireless data|cellular|location|notifications|camera|photos|microphone|contacts|calendar|reminders|speech recognition|bluetooth|local network|track|motion|health|media library|paste|face id/i;
const choices = [
  /^(?:无线局域网与蜂窝(?:网络|数据)|Wi-Fi & (?:Cellular|Mobile Data))$/i,
  /^(?:使用\s*(?:App|应用)\s*(?:期间|时)允许|仅在使用\s*(?:App|应用)\s*时允许|Allow While Using (?:the )?App|While Using the App)$/i,
  /^(?:允许完全访问|允许访问所有照片|允许访问所有联系人|完全访问|全部允许|允许全部|Allow Full Access|Allow Access to All Photos|Allow Access to All Contacts)$/i,
  /^(?:允许跟踪|允许粘贴|允许|Allow Tracking|Allow Paste|Allow)$/i,
  /^(?:始终允许|更改为始终允许|总是允许|Always Allow|Change to Always Allow)$/i,
  /^(?:允许一次|Allow Once|仅限无线局域网|Wi-Fi Only)$/i,
  /^(?:好|确定|OK)$/i,
];
export async function handleSystemPermission({ request, mobile, setStage }) {
  let detected = false;
  try {
    const text = await request('GET', '/alert/text', null, 5000);
    if (!text?.trim()) return { present: false, handled: false };
    if (!text.includes('学什么') || !permission.test(text) || /同意并进入|同意并打开|隐私政策|提交|付款|支付|退出登录|丢失|删除|购买|取消拍摄/.test(text)) {
      return { present: true, handled: false };
    }
    detected = true;
    const labels = await mobile('alert', { action: 'getButtons' });
    for (const pattern of choices) {
      const buttonLabel = labels.find(label => pattern.test(label.trim()));
      if (!buttonLabel) continue;
      setStage('允许 iOS 系统权限请求');
      await mobile('alert', { action: 'accept', buttonLabel });
      console.log(`已允许 iOS 系统权限（${buttonLabel}）`);
      return { present: true, handled: true };
    }
    return { present: true, handled: false };
  } catch (error) {
    // The device monitor may already have handled this permission between the two requests.
    if (error.webdriverError === 'no such alert' || /no (?:such )?alert|no alert is open/i.test(error.message)) {
      return { present: false, handled: detected };
    }
    throw error;
  }
}

const captureWarning = '您当前的网络可能存在安全隐患，请谨慎使用或切换网络环境';
const elementKey = 'element-6066-11e4-a52e-4f735466cecf';

// This is an app overlay, not a SpringBoard permission. Never allow a generic 确定 globally.
export async function dismissCaptureWarning(tree, request) {
  const visible = [...tree.matchAll(/<XCUIElementTypeStaticText\b[^>]*>/g)].some(([tag]) =>
    tag.includes('visible="true"') && [ 'label', 'name' ].some(attr => {
      const text = tag.match(new RegExp(`\\b${attr}="([^"]*)"`))?.[1];
      return text?.replace(/&#10;|&#xA;|\s/g, '') === captureWarning;
    }));
  if (!visible) return false;
  const matches = await request('POST', '/elements', {
    using: '-ios predicate string',
    value: 'type == "XCUIElementTypeButton" AND visible == 1 AND hittable == 1 AND (label == "确定" OR name == "确定")',
  });
  if (matches.length !== 1 || !matches[0]?.[elementKey]) throw Error('抓包网络提示没有唯一可点击的「确定」按钮。');
  await request('POST', `/element/${matches[0][elementKey]}/click`, {});
  console.log('已确认抓包环境的网络安全提示');
  return true;
}
