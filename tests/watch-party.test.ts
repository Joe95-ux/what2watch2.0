import { advanceHostControls, hostControlsFromRoom, liveHostControlsFromRoom } from "@/lib/watch-party/host-controls";
import { buildWatchPartyInvitePath } from "@/lib/watch-party/invite-path";
import { nextScheduleOccurrence } from "@/lib/watch-party/map-schedule";

const syncedAt = new Date("2026-12-31T20:00:00.000Z");
const base = {
  progressPercent: 25,
  elapsedMinutes: 30,
  runtimeMinutes: 120,
  paused: false,
  updatedAt: syncedAt.toISOString(),
};

describe("host playback sync", () => {
  it("moves the position forward while the host keeps watching", () => {
    const later = advanceHostControls(base, syncedAt.getTime() + 10 * 60000 + 5000);
    expect(later.elapsedMinutes).toBe(40);
    expect(later.progressPercent).toBe(33);
  });

  it("holds the position while paused and never runs past the runtime", () => {
    expect(advanceHostControls({ ...base, paused: true }, syncedAt.getTime() + 600000)).toMatchObject({
      elapsedMinutes: 30,
    });
    expect(advanceHostControls(base, syncedAt.getTime() + 500 * 60000)).toMatchObject({
      elapsedMinutes: 120,
      progressPercent: 100,
    });
  });

  it("returns the stored room position and keeps the host sync time", () => {
    const controls = hostControlsFromRoom({
      hostSyncProgressPercent: 25,
      hostSyncElapsedMinutes: 30,
      hostSyncRuntimeMinutes: 120,
      hostSyncPaused: false,
      hostSyncUpdatedAt: syncedAt,
    });
    expect(controls?.elapsedMinutes).toBe(30);
    expect(controls?.updatedAt).toBe(syncedAt.toISOString());
  });

  it("keeps the original sync time after advancing", () => {
    const later = advanceHostControls(base, syncedAt.getTime() + 10 * 60000);
    expect(later.elapsedMinutes).toBe(40);
    expect(later.updatedAt).toBe(base.updatedAt);
  });

  it("advances a live room position from the stored sync", () => {
    const live = liveHostControlsFromRoom(
      {
        hostSyncProgressPercent: 25,
        hostSyncElapsedMinutes: 30,
        hostSyncRuntimeMinutes: 120,
        hostSyncPaused: false,
        hostSyncUpdatedAt: syncedAt,
      },
      syncedAt.getTime() + 5 * 60000
    );
    expect(live?.elapsedMinutes).toBe(35);
    expect(live?.updatedAt).toBe(syncedAt.toISOString());
  });
});

describe("watch party invites", () => {
  it("points at the dashboard watching page", () => {
    expect(buildWatchPartyInvitePath("aaaaaaaaaaaaaaaaaaaaaaaa", "movie:1")).toBe(
      "/dashboard/watching?party=aaaaaaaaaaaaaaaaaaaaaaaa&room=movie%3A1"
    );
  });
});

describe("weekly schedules", () => {
  const now = new Date("2026-12-31T12:00:00.000Z");

  it("rolls a past weekly session forward to its next occurrence", () => {
    const first = new Date("2026-12-10T19:00:00.000Z");
    expect(nextScheduleOccurrence(first, "WEEKLY", now).toISOString()).toBe("2026-12-31T19:00:00.000Z");
  });

  it("keeps a session that started within the grace window", () => {
    const recent = new Date("2026-12-31T11:30:00.000Z");
    expect(nextScheduleOccurrence(recent, "WEEKLY", now)).toEqual(recent);
  });

  it("leaves one-off sessions unchanged", () => {
    const past = new Date("2026-12-01T19:00:00.000Z");
    expect(nextScheduleOccurrence(past, "NONE", now)).toEqual(past);
  });
});
