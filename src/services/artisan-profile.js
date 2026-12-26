'use strict';

const db = require('../db');
const { invalidateCatalog } = require('./catalog');
const { saveImages, removeImages, imageUrl } = require('./images');
const { forbidden } = require('../errors');

async function findByAccount(accountId) {
  const [row] = await db.query('SELECT * FROM artisan_profiles WHERE account_id = ?', [accountId]);
  if (!row) throw forbidden('Tu cuenta no tiene un perfil de artesano.');
  return row;
}

async function get(accountId) {
  const row = await findByAccount(accountId);
  return {
    id: row.id,
    displayName: row.display_name,
    bio: row.bio,
    location: row.location,
    avatarUrl: imageUrl(row.avatar_path),
    coverUrl: imageUrl(row.cover_path),
    createdAt: row.created_at,
  };
}

async function update(accountId, { values, avatar, cover, removeAvatar, removeCover }) {
  const changes = { ...values };
  const saved = [];
  const replaced = [];
  try {
    if (avatar) {
      [changes.avatar_path] = await saveImages([avatar], 'avatars', 'avatar');
      saved.push(changes.avatar_path);
    } else if (removeAvatar) changes.avatar_path = null;
    if (cover) {
      [changes.cover_path] = await saveImages([cover], 'covers', 'cover');
      saved.push(changes.cover_path);
    } else if (removeCover) changes.cover_path = null;

    if (Object.keys(changes).length) {
      await db.withTransaction(async (connection) => {
        const [[current]] = await connection.query(
          'SELECT avatar_path, cover_path FROM artisan_profiles WHERE account_id = ? FOR UPDATE',
          [accountId]
        );
        if (!current) throw forbidden('Tu cuenta no tiene un perfil de artesano.');
        for (const column of ['avatar_path', 'cover_path']) {
          if (changes[column] !== undefined) replaced.push(current[column]);
        }
        await connection.query('UPDATE artisan_profiles SET ? WHERE account_id = ?', [changes, accountId]);
      });
    }
  } catch (err) {
    await removeImages(saved);
    throw err;
  }
  await invalidateCatalog();
  await removeImages(replaced);
  return get(accountId);
}

module.exports = { findByAccount, get, update };