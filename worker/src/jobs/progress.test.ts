import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  reads: [] as Array<{ data: unknown; error: unknown }>,
  read: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../supabase.js", () => ({
  OWNER: "owner-1",
  sb: {
    from: (table: string) => {
      if (table !== "jobs") throw new Error(`tabela inesperada: ${table}`);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => {
                mocks.read();
                return mocks.reads.shift() ?? { data: null, error: null };
              },
            }),
          }),
        }),
        update: (value: unknown) => {
          mocks.update(value);
          return { eq: () => ({ eq: async () => ({ error: null }) }) };
        },
      };
    },
  },
}));

import { setProgress, settleProgressPollTick } from "../jobs.js";

describe("setProgress read-before-write", () => {
  beforeEach(() => {
    mocks.reads.length = 0;
    mocks.read.mockClear();
    mocks.update.mockClear();
    vi.useFakeTimers();
  });

  it("retries a transient SELECT and preserves the previous progress", async () => {
    mocks.reads.push(
      { data: null, error: { message: "fetch failed" } },
      { data: { progresso: { reconciliacao: { alvo: 3 }, fase: "ANTIGA" } }, error: null },
    );

    const pending = setProgress("job-1", { fase: "NOVA" });
    await vi.runAllTimersAsync();
    await pending;

    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      progresso: expect.objectContaining({ reconciliacao: { alvo: 3 }, fase: "NOVA" }),
    }));
  });

  it("never writes empty progress when the SELECT exhausts retries", async () => {
    mocks.reads.push(
      { data: null, error: { message: "fetch failed" } },
      { data: null, error: { message: "fetch failed" } },
      { data: null, error: { message: "fetch failed" } },
    );

    const pending = setProgress("job-2", { fase: "NOVA" });
    const rejection = expect(pending).rejects.toMatchObject({
      name: "InfrastructureRetryError",
      dependency: "supabase-progress-read",
    });
    await vi.runAllTimersAsync();
    await rejection;

    expect(mocks.read).toHaveBeenCalledTimes(3);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("progress poller rejection boundary", () => {
  it("captures a rejected tick instead of leaving an unhandled rejection", async () => {
    const failure = new Error("progress SELECT exhausted retries");

    await expect(settleProgressPollTick(async () => { throw failure; })).resolves.toBe(failure);
    await expect(settleProgressPollTick(async () => {})).resolves.toBeNull();
  });
});
