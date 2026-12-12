import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `src/lib/posthog.ts` with the PostHog chunk replaced by a stand-in, and
 * `whenIdle` running at once. Each test loads the module afresh, as a page
 * load would.
 */
const client = {
  init: vi.fn(),
  capture: vi.fn(),
  stopSessionRecording: vi.fn(),
};

vi.mock("../src/lib/posthog-client", () => ({ client, extensions: {} }));
vi.mock("../src/lib/idle", () => ({ whenIdle: (task: () => void) => task() }));

type Event = { event: string; properties: Record<string, unknown> };
type BeforeSend = (event: Event | null) => Event | null;

const location = { pathname: "/menu" };

async function load() {
  return import("../src/lib/posthog");
}

/** Lets the dynamic import of the stand-in chunk settle. */
async function loaded() {
  await vi.dynamicImportSettled();
}

function beforeSend(): BeforeSend {
  return client.init.mock.calls[0][1].before_send;
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_POSTHOG_KEY", "phc_test");
  vi.stubGlobal("window", { location });
  location.pathname = "/menu";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("startPostHog", () => {
  it("starts on a public page, and redacts what it sends", async () => {
    const { startPostHog } = await load();
    startPostHog();
    await loaded();
    expect(client.init).toHaveBeenCalledWith("phc_test", expect.anything());
    const sent = beforeSend()({
      event: "$pageview",
      properties: { $current_url: "https://lossabios.com.ar/reserva/cancelar/abc123" },
    });
    expect(sent?.properties.$current_url).toBe("https://lossabios.com.ar/reserva/cancelar/[token]");
  });

  it("redacts the addresses a replay keeps, and leaves request bodies out", async () => {
    const { startPostHog } = await load();
    startPostHog();
    await loaded();
    const replay = client.init.mock.calls[0][1].session_recording;
    // The page's own address: PostHog passes only `name`.
    expect(
      replay.maskCapturedNetworkRequestFn({
        name: "https://lossabios.com.ar/navidad/pedido/abc123",
      }),
    ).toEqual({ name: "https://lossabios.com.ar/navidad/pedido/[token]" });
    // A request: the rest of it is kept.
    expect(
      replay.maskCapturedNetworkRequestFn({
        name: "https://lossabios.com.ar/reserva/cancelar/abc123?_data=1",
        entryType: "resource",
        duration: 12,
      }),
    ).toEqual({
      name: "https://lossabios.com.ar/reserva/cancelar/[token]?_data=1",
      entryType: "resource",
      duration: 12,
    });
    expect(replay.recordHeaders).toBe(false);
    expect(replay.recordBody).toBe(false);
  });

  it("doesn't start on /admin, nor without a key", async () => {
    location.pathname = "/admin/navidad";
    (await load()).startPostHog();
    await loaded();
    expect(client.init).not.toHaveBeenCalled();

    vi.resetModules();
    location.pathname = "/menu";
    vi.stubEnv("VITE_POSTHOG_KEY", "");
    (await load()).startPostHog();
    await loaded();
    expect(client.init).not.toHaveBeenCalled();
  });
});

describe("stopPostHog", () => {
  it("stops the replay and drops everything after, back on a public page too", async () => {
    const { startPostHog, stopPostHog, track } = await load();
    startPostHog();
    await loaded();
    const send = beforeSend();
    const snapshot = { event: "$snapshot", properties: {} };
    expect(send(snapshot)).not.toBeNull();

    stopPostHog();
    expect(client.stopSessionRecording).toHaveBeenCalledTimes(1);
    // What the replay recorded on /admin is sent once the staff are back.
    location.pathname = "/menu";
    expect(send(snapshot)).toBeNull();
    track("reservation_confirmed");
    expect(client.capture).not.toHaveBeenCalled();
  });

  it("stops by itself if something is sent from /admin", async () => {
    const { startPostHog } = await load();
    startPostHog();
    await loaded();
    const send = beforeSend();
    location.pathname = "/admin";
    expect(send({ event: "$pageview", properties: {} })).toBeNull();
    expect(client.stopSessionRecording).toHaveBeenCalledTimes(1);
    location.pathname = "/menu";
    expect(send({ event: "$snapshot", properties: {} })).toBeNull();
  });

  it("keeps PostHog from starting when called before it loaded", async () => {
    vi.doMock("../src/lib/idle", () => ({ whenIdle: () => {} }));
    const { startPostHog, stopPostHog } = await load();
    startPostHog();
    stopPostHog();
    await loaded();
    expect(client.init).not.toHaveBeenCalled();
    vi.doMock("../src/lib/idle", () => ({ whenIdle: (task: () => void) => task() }));
  });
});

describe("track", () => {
  it("keeps a step taken before PostHog loaded, and sends it once it has", async () => {
    let idle = () => {};
    vi.doMock("../src/lib/idle", () => ({ whenIdle: (task: () => void) => (idle = task) }));
    const { startPostHog, track } = await load();
    startPostHog();
    track("reservation_confirmed", { people: 4 });
    expect(client.capture).not.toHaveBeenCalled();
    idle();
    await loaded();
    expect(client.capture).toHaveBeenCalledWith(
      "reservation_confirmed",
      { people: 4 },
      { send_instantly: true },
    );
    vi.doMock("../src/lib/idle", () => ({ whenIdle: (task: () => void) => task() }));
  });
});
