import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

// A cache entry cleared before this process is connected (its first cache call, or while Redis restarts) must still be
// cleared, or a saved setting keeps its old value until the entry runs out.

/** Just enough of a Redis server: INFO, GET, SCAN and DEL on a map. */
function fakeRedis(store: Map<string, string>): Promise<{ server: Server; sockets: Set<Socket>; port: number }> {
  const sockets = new Set<Socket>();
  const bulk = (s: string | undefined) => (s === undefined ? "$-1\r\n" : `$${Buffer.byteLength(s)}\r\n${s}\r\n`);
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => {
      const words = chunk.toString().split("\r\n");
      let i = 0;
      while (i < words.length) {
        if (!words[i]!.startsWith("*")) {
          i += 1;
          continue;
        }
        const count = Number(words[i]!.slice(1));
        const parts = Array.from({ length: count }, (_, k) => words[i + 2 + k * 2]!);
        i += 1 + count * 2;
        const name = parts[0]!.toLowerCase();
        if (name === "info") socket.write(bulk("redis_version:7.0.0\r\nloading:0"));
        else if (name === "get") socket.write(bulk(store.get(parts[1]!)));
        else if (name === "scan") {
          const prefix = parts[3]!.replace(/\*$/, "");
          const keys = [...store.keys()].filter((k) => k.startsWith(prefix));
          socket.write(`*2\r\n${bulk("0")}*${keys.length}\r\n${keys.map(bulk).join("")}`);
        } else if (name === "del") socket.write(`:${parts.slice(1).filter((k) => store.delete(k)).length}\r\n`);
        else socket.write("+OK\r\n");
      }
    });
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done({ server, sockets, port: (server.address() as AddressInfo).port }));
  });
}

const before = process.env.REDIS_URL;
let stop: () => void = () => undefined;
afterEach(() => {
  stop();
  process.env.REDIS_URL = before;
  vi.resetModules();
});

async function start(store: Map<string, string>) {
  const fake = await fakeRedis(store);
  process.env.REDIS_URL = `redis://127.0.0.1:${fake.port}/0`;
  vi.resetModules();
  const cache = await import("./redis.js");
  const { namespace } = await import("./installation.js");
  stop = () => {
    cache.redis.disconnect();
    for (const s of fake.sockets) s.destroy();
    fake.server.close();
  };
  return { cache, key: namespace.cache("settings:singleton"), fake };
}

describe("clearing the cache before Redis is connected", () => {
  it("the very first cache call still clears", async () => {
    const store = new Map<string, string>();
    const { cache, key } = await start(store);
    store.set(key, JSON.stringify("old"));
    await cache.cacheDel("settings:singleton");
    await vi.waitFor(() => expect(store.has(key)).toBe(false), { timeout: 2000 });
    expect(await cache.cacheGet("settings:singleton")).toBeNull();
  });

  it("a clear by prefix too, leaving other entries alone", async () => {
    const store = new Map<string, string>();
    const { cache, key } = await start(store);
    const product = key.replace("settings:singleton", "products:list:1");
    store.set(product, JSON.stringify("old"));
    store.set(key, JSON.stringify("kept"));
    await cache.cacheDelByPrefix("products:");
    await vi.waitFor(() => expect(store.has(product)).toBe(false), { timeout: 2000 });
    expect(store.has(key)).toBe(true);
  });

  it("so does one made while the connection is down", async () => {
    const store = new Map<string, string>();
    const { cache, key, fake } = await start(store);
    await cache.redis.connect();
    store.set(key, JSON.stringify("old"));
    for (const s of fake.sockets) s.destroy();
    await vi.waitFor(() => expect(cache.redis.status).not.toBe("ready"));
    await cache.cacheDel("settings:singleton");
    await vi.waitFor(() => expect(store.has(key)).toBe(false), { timeout: 4000 });
  });
});
