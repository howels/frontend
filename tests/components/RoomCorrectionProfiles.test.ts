import RcProfileList from "@/components/room-correction/RcProfileList.vue";
import RcAppHandover from "@/components/room-correction/RcAppHandover.vue";
import RcPhoneProgress from "@/components/room-correction/RcPhoneProgress.vue";
import RoomCorrectionProfiles from "@/components/room-correction/RoomCorrectionProfiles.vue";
import type {
  RoomCorrectionProfile,
  RoomCorrectionSession,
} from "@/composables/room-correction/types";
import { confirmDiscard } from "@/composables/room-correction/useRunningSession";
import { eventbus } from "@/plugins/eventbus";
import { i18n } from "@/plugins/i18n";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const profiles = ref<Partial<RoomCorrectionProfile>[]>([]);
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
  vi.clearAllMocks();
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

  it("says that kept recordings go with the last correction of their measurement", () => {
    const confirmations = vi.fn();
    eventbus.on("deleteConfirmationDialog", confirmations);
    const correction = (profile_id: string) => ({
      profile_id,
      name: profile_id,
      session_id: "session-1",
      recordings_kept: true,
    });
    profiles.value = [correction("sofa"), correction("desk")];
    const list = mountPage().findComponent(RcProfileList);

    list.vm.$emit("delete", profiles.value[0]);
    expect(confirmations.mock.lastCall![0].message).toBe(
      "This can't be undone.",
    );

    profiles.value = [correction("sofa")];
    list.vm.$emit("delete", profiles.value[0]);
    expect(confirmations.mock.lastCall![0].message).toContain(
      "recordings of its measurement are deleted too",
    );
    eventbus.off("deleteConfirmationDialog", confirmations);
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

  it.each([
    { measuresHere: true, profileId: null, text: "is not saved yet" },
    {
      measuresHere: false,
      profileId: "profile-1",
      text: "A saved correction was being adjusted. Continue, or discard the adjustment.",
    },
  ])(
    "offers to continue or discard what is not saved (adjusting: $profileId, can measure here: $measuresHere)",
    async ({ measuresHere, profileId, text }) => {
      canMeasure.value = measuresHere;
      running.value = {
        session_id: "session-1",
        state: "result",
        profile_id: profileId,
        started_at: 0,
      };
      const wrapper = mountPage();

      expect(wrapper.text()).toContain(text);
      expect(wrapper.findComponent(RcPhoneProgress).exists()).toBe(false);
      const resume = wrapper
        .findAll("button")
        .find((button) => button.text() === "Continue")!;
      await resume.trigger("click");

      expect(wrapper.emitted("continue")).toEqual([["session-1", profileId]]);
    },
  );

  it("asks before adjusting another correction drops the changes left open", () => {
    profiles.value = [{ profile_id: "profile-1", name: "Sofa" }];
    running.value = {
      session_id: "session-1",
      state: "result",
      profile_id: "profile-2",
      started_at: 0,
    };
    const wrapper = mountPage();

    wrapper
      .findComponent({ name: "RcProfileList" })
      .vm.$emit("adjust", profiles.value[0]);

    expect(confirmDiscard).toHaveBeenCalledOnce();
    expect(wrapper.emitted("adjust")).toBeUndefined();
  });

  it.each([true, false])(
    "shows a measurement that runs on another device (can measure here: %s)",
    (measuresHere) => {
      canMeasure.value = measuresHere;
      running.value = {
        session_id: "session-1",
        state: "measuring",
        profile_id: null,
      };
      const wrapper = mountPage();
      const card = wrapper.getComponent(RcPhoneProgress);

      expect(card.props("canOpen")).toBe(measuresHere);
      card.vm.$emit("open", "session-1");

      expect(wrapper.emitted("join")).toEqual([["session-1"]]);
    },
  );
});
