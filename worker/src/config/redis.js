import IORedis from 'ioredis';

export const redisConnection = new IORedis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
  keepAlive: 10000,
  connectTimeout: 20000,
  commandTimeout: 15000,
  retryStrategy(times) {
    // exponential backoff with a max delay of 3 seconds
    return Math.min(times * 200, 3000);
  },
  reconnectOnError(err) {
    return err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET';
  },
});

redisConnection.on('connect', () => console.log('✅ Redis connected'));
redisConnection.on('error', (err) => console.error('❌ Redis error:', err.message));
