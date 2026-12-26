import { onSessionExpired } from './core/api.js';
import { endSession } from './core/session.js';
import { toast } from './core/feedback.js';
import { navigate, requireLogin, showCurrentPage } from './core/router.js';

let closing = false;

document.addEventListener('click', async (event) => {
  const link = event.target.closest('[data-action="logout"]');
  if (!link) return;
  event.preventDefault();
  if (closing) return;
  closing = true;
  try {
    await endSession();
    navigate('login', {}, { state: { success: true, message: 'Has cerrado la sesión.' } });
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    closing = false;
  }
});

document.getElementById('skip_link').addEventListener('click', () => {
  document.querySelector('#app main')?.focus();
});

onSessionExpired(requireLogin);
window.addEventListener('hashchange', () => showCurrentPage());
showCurrentPage();