import RcResultFlow from "@/components/room-correction/RcResultFlow.vue";
import RcSaveStep from "@/components/room-correction/RcSaveStep.vue";
import type { RoomCorrectionVariant } from "@/composables/room-correction/types";
import { flushPromises, shallowMount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import {
  roomCorrectionResult,
  roomCorrectionSession,
} from "../fixtures/roomCorrection";

const shown = ref<RoomCorrectionVariant>("parametric");
const ResultStep = defineComponent({
  name: "RcResultStep",
  emits: ["save"],
  setup(_, { expose }) {
    expose({ variant: shown });
    return () => h("div");
  },
});

describe("RcResultFlow", () => {
  it("saves the version shown when the name is confirmed, also after another device switched", async () => {
    const save = vi.fn(async () => {});
    const wrapper = shallowMount(RcResultFlow, {
      props: {
        session: {
          ...roomCorrectionSession({ state: "result" }),
          result: roomCorrectionResult(),
        },
        playerName: "Living room",
        run: vi.fn(),
        save,
        busy: false,
      },
      attachTo: document.body,
      global: {
        stubs: { RcResultStep: ResultStep },
        mocks: { $t: (key: string) => key },
        renderStubDefaultSlot: true,
      },
    });

    wrapper.findComponent(ResultStep).vm.$emit("save");
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.element);
    shown.value = "detailed";
    wrapper.findComponent(RcSaveStep).vm.$emit("save", "Evening");
    await flushPromises();

    expect(save).toHaveBeenCalledWith("detailed", "Evening");
    wrapper.unmount();
  });

  it("takes no taps on the comparison while an adjusted correction saves", async () => {
    let finish!: () => void;
    const save = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const wrapper = shallowMount(RcResultFlow, {
      props: {
        session: {
          ...roomCorrectionSession({
            state: "result",
            profile_id: "profile-1",
          }),
          result: roomCorrectionResult(),
        },
        playerName: "Living room",
        run: vi.fn(),
        save,
        busy: false,
      },
      global: {
        stubs: { RcResultStep: ResultStep },
        mocks: { $t: (key: string) => key },
      },
    });
    const step = () => wrapper.findComponent(ResultStep).element as HTMLElement;

    wrapper.findComponent(ResultStep).vm.$emit("save");
    await nextTick();
    expect(step().inert).toBe(true);

    finish();
    await flushPromises();
    expect(step().inert).toBe(false);
  });
});
