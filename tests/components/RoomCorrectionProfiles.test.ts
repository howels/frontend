import RcAppHandover from "@/components/room-correction/RcAppHandover.vue";
import RoomCorrectionProfiles from "@/components/room-correction/RoomCorrectionProfiles.vue";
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
const canMeasure = ref(true);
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
      },
    },
  });
}

const measureTitle = () =>
  mountPage().findAll('[data-slot="card-title"]').at(-1)?.text();

beforeEach(() => {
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
});
