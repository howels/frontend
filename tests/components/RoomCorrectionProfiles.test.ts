import RcAppHandover from "@/components/room-correction/RcAppHandover.vue";
import RcPhoneProgress from "@/components/room-correction/RcPhoneProgress.vue";
import RoomCorrectionProfiles from "@/components/room-correction/RoomCorrectionProfiles.vue";
import type { RoomCorrectionSession } from "@/composables/room-correction/types";
import { i18n } from "@/plugins/i18n";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const profiles = ref<{ profile_id: string; name: string }[]>([]);
vi.mock("@/composables/room-correction/useRoomCorrectionProfiles", () => ({
  useRoomCorrectionProfiles: () => ({
    profiles,
    setting: ref(null),
    loaded: ref(true),
    failed: ref(false),
    activeProfile: ref(undefined),
  }),
}));
const running = ref<Partial<RoomCorrectionSession> | null>(null);
const canMeasure = ref(true);
vi.mock("@/composables/room-correction/useRunningSession", () => ({
  useRunningSession: () => running,
  confirmDiscard: vi.fn(),
}));
vi.mock("@/composables/room-correction/useCanMeasure", () => ({
  useCanMeasure: () => canMeasure,
}));
vi.mock("@/composables/useDSPApplying", () => ({
  useDSPApplying: () => ({ applying: ref(false) }),
}));

function mountPage() {
  return mount(RoomCorrectionProfiles, {
    props: { playerId: "player-1", playerName: "Living room" },
    global: {
      plugins: [i18n],
      stubs: {
        RcAppHandover: true,
        RcProfileList: true,
        RcPhoneProgress: true,
      },
    },
  });
}

const measureTitle = () =>
  mountPage().findAll('[data-slot="card-title"]').at(-1)?.text();

beforeEach(() => {
  running.value = null;
  canMeasure.value = true;
});

describe("RoomCorrectionProfiles", () => {
  it("asks to measure the room while nothing is saved", () => {
    profiles.value = [];

    expect(measureTitle()).toBe("Measure your room");
  });

  it("asks to measure again once a correction is saved", () => {
    profiles.value = [{ profile_id: "profile-1", name: "Sofa" }];

    expect(measureTitle()).toBe("Measure again");
  });

  it("offers measuring only where this client records itself", () => {
    profiles.value = [];
    const measureButton = (wrapper: ReturnType<typeof mountPage>) =>
      wrapper.findAll("button").find((b) => b.text() === "Measure your room");

    expect(measureButton(mountPage())).toBeDefined();

    canMeasure.value = false;
    const wrapper = mountPage();
    expect(measureButton(wrapper)).toBeUndefined();
    expect(wrapper.findComponent(RcAppHandover).exists()).toBe(true);
  });

  it.each([true, false])(
    "offers to continue or discard an unsaved result (can measure here: %s)",
    async (measuresHere) => {
      canMeasure.value = measuresHere;
      running.value = {
        session_id: "session-1",
        state: "result",
        started_at: 0,
      };
      const wrapper = mountPage();

      expect(wrapper.text()).toContain("is not saved yet");
      expect(wrapper.findComponent(RcPhoneProgress).exists()).toBe(false);
      const resume = wrapper
        .findAll("button")
        .find((button) => button.text() === "Continue")!;
      await resume.trigger("click");

      expect(wrapper.emitted("continue")).toEqual([["session-1"]]);
    },
  );

  it.each([true, false])(
    "shows a measurement that runs on another device (can measure here: %s)",
    (measuresHere) => {
      canMeasure.value = measuresHere;
      running.value = {
        session_id: "session-1",
        state: "measuring",
      };
      const wrapper = mountPage();
      const card = wrapper.getComponent(RcPhoneProgress);

      expect(card.props("canOpen")).toBe(measuresHere);
      card.vm.$emit("open", "session-1");

      expect(wrapper.emitted("join")).toEqual([["session-1"]]);
    },
  );
});
