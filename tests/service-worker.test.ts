import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The service worker runs in the browser, so these tests give it stand-ins for the browser's
// cache storage and network, then call its fetch handler as the browser would.
type Handler = (event: FakeEvent) => void;
interface FakeEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
  waitUntil(promise: Promise<unknown>): void;
}

const ORIGIN = "https://phasebound.test";

function loadWorker(network: (request: Request) => Promise<Response>): {
  cached: Map<string, Response>;
  fetchEvent: (path: string) => Promise<Response>;
} {
  const cached = new Map<string, Response>();
  const keyOf = (key: Request | string): string => (typeof key === "string" ? key : key.url);
  const cache = {
    put: async (key: Request | string, response: Response): Promise<void> => {
      cached.set(keyOf(key), response);
    },
    match: async (key: Request | string): Promise<Response | undefined> => cached.get(keyOf(key))?.clone(),
    addAll: async (): Promise<void> => undefined,
  };
  const handlers = new Map<string, Handler>();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler): void => {
      handlers.set(type, handler);
    },
  };
  const caches = { open: async (): Promise<typeof cache> => cache, keys: async (): Promise<string[]> => [] };
  const source = new TextDecoder().decode(readFileSync("public/sw.js"));
  new Function("self", "caches", "fetch", "Response", source)(self, caches, network, Response);
  const fetchEvent = async (path: string): Promise<Response> => {
    let answer: Promise<Response> | null = null;
    handlers.get("fetch")?.({
      request: new Request(ORIGIN + path),
      respondWith: (response) => (answer = response),
      waitUntil: () => undefined,
    });
    if (!answer) throw new Error(`The worker didn't answer ${path}`);
    return answer;
  };
  return { cached, fetchEvent };
}

describe("service worker", () => {
  it("serves a freshly built navigation mesh, not the copy cached by an older version", async () => {
    const { cached, fetchEvent } = loadWorker(async () => new Response("new mesh"));
    cached.set(`${ORIGIN}/assets/navmesh/verge.bin`, new Response("old mesh"));
    const response = await fetchEvent("/assets/navmesh/verge.bin");
    expect(await response.text()).toBe("new mesh");
    // And keeps the new one for offline play.
    expect(await cached.get(`${ORIGIN}/assets/navmesh/verge.bin`)?.clone().text()).toBe("new mesh");
  });

  it("falls back to the cached navigation mesh offline", async () => {
    const { cached, fetchEvent } = loadWorker(async () => {
      throw new TypeError("offline");
    });
    cached.set(`${ORIGIN}/assets/navmesh/verge.bin`, new Response("saved mesh"));
    const response = await fetchEvent("/assets/navmesh/verge.bin");
    expect(await response.text()).toBe("saved mesh");
  });
});
