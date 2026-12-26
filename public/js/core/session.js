import { api } from './api.js';

// Devuelve la cuenta actual, o null si no hay sesión.
export async function loadSession(signal) {
  try {
    return (await api('/auth/me', { signal })).account;
  } catch (err) {
    if (err.status === 401) return null;
    throw err;
  }
}

export async function endSession() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch (err) {
    if (err.status !== 401) throw err;
  }
}