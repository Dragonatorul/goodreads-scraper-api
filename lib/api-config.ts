import { env } from "next-runtime-env";
import { rateLimit } from "./rate-limit";
import sqliteCache from "./sqlite-cache";

export const API_CONFIG = {
  userAgent: env("NEXT_PUBLIC_USER_AGENT") || 
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36",
  baseURL: "https://www.goodreads.com",
  rateLimit: rateLimit({
    interval: 24 * 60 * 60 * 1000, // 1 minute
    uniqueTokenPerInterval: 500 // Max 500 users per minute
  })
};

export type FetchWithCacheResult = {
  ok: boolean;
  text: () => Promise<string>;
  cacheStatus?: 'HIT' | 'MISS' | 'NONE';
};

export const fetchWithConfig = async (url: string): Promise<FetchWithCacheResult> => {
  // Only cache GET requests; key by full URL
  try {
    const cached = sqliteCache.get(url);
    if (cached) {
      return {
        ok: true,
        cacheStatus: 'HIT',
        text: async () => cached.toString('utf-8'),
      } as FetchWithCacheResult;
    }
  } catch (e) {
    // best-effort: if cache fails, continue to fetch
  }

  const res = await fetch(url, {
    method: "GET",
    headers: new Headers({
      "User-Agent": API_CONFIG.userAgent
    })
  });

  try {
    if (res.ok) {
      const body = await res.text();
      // Store into cache. TTL can be configured via SQLITE_CACHE_TTL (seconds)
      try { sqliteCache.set(url, body); } catch (e) { /* ignore */ }
      return {
        ok: true,
        cacheStatus: 'MISS',
        text: async () => body,
      } as FetchWithCacheResult;
    }
  } catch (e) {
    // ignore cache/store errors
  }

  return {
    ok: res.ok,
    cacheStatus: 'NONE',
    text: async () => res.text(),
  } as FetchWithCacheResult;
};