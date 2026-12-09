const page = 'src/recorder/offscreen.html';
let tasks = Promise.resolve();

export function useOffscreen(reason, justification, task) {
  const operation = tasks.then(async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(page)]
    });
    if (!contexts.length) {
      await chrome.offscreen.createDocument({ url: page, reasons: [reason], justification });
    }
    try {
      return await task();
    } finally {
      await chrome.offscreen.closeDocument().catch(() => {});
    }
  });
  tasks = operation.catch(() => {});
  return operation;
}

export async function recorder(type, data = {}) {
  const reply = await chrome.runtime.sendMessage({ destination: 'recorder', type, ...data });
  if (!reply || reply.error) throw new Error(reply?.error || 'Trang xử lý nền của Megaku không phản hồi.');
  return reply.value;
}
