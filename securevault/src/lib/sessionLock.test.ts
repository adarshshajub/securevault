import { describe, expect, it } from "vitest";
import { SessionLock } from "./sessionLock";

const IDLE = 60_000;

describe("SessionLock", () => {
  it("extends the session while the user is active", () => {
    const s = new SessionLock(0);
    expect(s.activity(50_000, IDLE)).toBe(false);
    expect(s.expired(100_000, IDLE)).toBe(false);
    expect(s.expired(110_000, IDLE)).toBe(true);
  });

  it("locks instead of extending when activity comes after the deadline", () => {
    const s = new SessionLock(0);
    expect(s.activity(3_600_000, IDLE)).toBe(true);
    expect(s.expired(3_600_001, IDLE)).toBe(true);
  });

  it("locks at once when hidden", () => {
    expect(new SessionLock(0).hidden(1_000)).toBe(true);
  });

  it("allows a short absence for a file picker, but not a long one", () => {
    const s = new SessionLock(0);
    s.pauseHidden(0, 10_000);
    expect(s.hidden(1_000)).toBe(false);
    expect(s.expired(9_000, IDLE)).toBe(false);
    expect(s.expired(10_001, IDLE)).toBe(true);
    expect(s.activity(10_001, IDLE)).toBe(true);
  });

  it("carries on when the user returns in time", () => {
    const s = new SessionLock(0);
    s.pauseHidden(0, 10_000);
    s.hidden(1_000);
    expect(s.activity(5_000, IDLE)).toBe(false);
    expect(s.expired(20_000, IDLE)).toBe(false);
  });

  it("ends the pause early when the picker is cancelled", () => {
    const s = new SessionLock(0);
    s.pauseHidden(0, 120_000);
    s.pauseHidden(1_000, 0);
    expect(s.hidden(1_001)).toBe(true);
  });

  it("stays unlocked after coming back and unlocking again", () => {
    const lock = new SessionLock(0);
    expect(lock.hidden(1_000)).toBe(true);
    lock.activity(60_000, IDLE); // back in the app, still locked
    lock.start(70_000);
    expect(lock.expired(75_000, IDLE)).toBe(false);
    expect(lock.activity(76_000, IDLE)).toBe(false);
  });
});
