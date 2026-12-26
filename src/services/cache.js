'use strict';

const config = require('../config');

const PREFIX = 'mercado:';
const MAX_MEMORY_ENTRIES = 10000;

class MemoryStore {
  constructor() {
    this.entries = new Map();
    this.timer = setInterval(() => this.sweep(), 60000);
    this.timer.unref();
  }

  sweep() {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }

  read(key) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  write(key, value, ttlMs) {
    if (this.entries.size >= MAX_MEMORY_ENTRIES && !this.entries.has(key)) {
      this.sweep();
      if (this.entries.size >= MAX_MEMORY_ENTRIES) {
        this.entries.delete(this.entries.keys().next().value);
      }
    }
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  async get(key) {
    const entry = this.read(key);
    return entry ? entry.value : null;
  }

  async set(key, value, ttlSeconds) {
    this.write(key, value, ttlSeconds * 1000);
  }

  async setIfAbsent(key, value, ttlSeconds) {
    if (this.read(key)) return false;
    this.write(key, value, ttlSeconds * 1000);
    return true;
  }

  async del(key) {
    this.entries.delete(key);
  }

  async delByPrefix(prefix) {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }

  async increment(key, windowSeconds) {
    const entry = this.read(key);
    if (!entry) {
      this.write(key, 1, windowSeconds * 1000);
      return { count: 1, resetMs: windowSeconds * 1000 };
    }
    entry.value += 1;
    return { count: entry.value, resetMs: entry.expiresAt - Date.now() };
  }

  async close() {
    clearInterval(this.timer);
    this.entries.clear();
  }
}

class RedisStore {
  constructor(options) {
    const Redis = require('ioredis');
    this.client = new Redis({
      host: options.host,
      port: options.port,
      password: options.password,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (attempt) => Math.min(attempt * 500, 10000),
    });
    this.client.on('ready', () => console.log('[cache] Conectado a Redis.'));
    // Sin este manejador, ioredis registraría cada intento de reconexión.
    this.client.on('error', () => {});
  }

  get(key) {
    return this.client.get(key);
  }

  set(key, value, ttlSeconds) {
    return this.client.set(key, value, 'EX', ttlSeconds);
  }

  async setIfAbsent(key, value, ttlSeconds) {
    return (await this.client.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
  }

  del(key) {
    return this.client.del(key);
  }

  async delByPrefix(prefix) {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) await this.client.del(...keys);
    } while (cursor !== '0');
  }

  async increment(key, windowSeconds) {
    // Contador y caducidad se aplican de forma atómica.
    const script = `
      local count = redis.call('INCR', KEYS[1])
      if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
      return {count, redis.call('PTTL', KEYS[1])}`;
    const [count, resetMs] = await this.client.eval(script, 1, key, windowSeconds * 1000);
    return { count, resetMs: Math.max(resetMs, 0) };
  }

  async close() {
    this.client.disconnect();
  }
}

// Usa Redis si está configurado y la memoria del proceso si no lo está o falla.
// La memoria no se comparte entre procesos: la base de datos debe seguir
// garantizando por sí misma la unicidad de los pedidos.
function createCache(redisOptions) {
  const memory = new MemoryStore();
  const redis = redisOptions.enabled ? new RedisStore(redisOptions) : null;
  let degraded = false;

  async function run(method, key, ...args) {
    const fullKey = PREFIX + key;
    if (redis) {
      try {
        const result = await redis[method](fullKey, ...args);
        degraded = false;
        return result;
      } catch (err) {
        if (!degraded) console.warn('[cache] Redis no responde; se usa la memoria:', err.message);
        degraded = true;
      }
    }
    return memory[method](fullKey, ...args);
  }

  return {
    async getJson(key) {
      const raw = await run('get', key);
      return raw === null ? null : JSON.parse(raw);
    },
    setJson: (key, value, ttlSeconds) => run('set', key, JSON.stringify(value), ttlSeconds),
    // Devuelve true solo a la primera solicitud que reserva la clave.
    reserveJson: (key, value, ttlSeconds) =>
      run('setIfAbsent', key, JSON.stringify(value), ttlSeconds),
    del: (key) => run('del', key),
    delByPrefix: (prefix) => run('delByPrefix', prefix),
    increment: (key, windowSeconds) => run('increment', key, windowSeconds),
    driver: () => (redis && !degraded ? 'redis' : 'memory'),
    async close() {
      await memory.close();
      if (redis) await redis.close();
    },
  };
}

module.exports = createCache(config.redis);
module.exports.createCache = createCache;