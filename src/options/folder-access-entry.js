import { setupFolderAccess } from './folder-access.js';

async function request(type) {
  const reply = await chrome.runtime.sendMessage({ destination: 'background', type });
  if (!reply || reply.error) throw new Error(reply?.error || 'Megaku background did not respond.');
  return reply.value;
}

try {
  setupFolderAccess(request);
} catch (error) {
  document.getElementById('folderSetup').hidden = false;
  document.getElementById('folderSetupStatus').textContent = `${error.name}: ${error.message}`;
  console.error('Megaku: Folder setup', error);
}
