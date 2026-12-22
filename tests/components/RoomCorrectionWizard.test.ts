import RcLevelStep from "@/components/room-correction/RcLevelStep.vue";
import RcMeasureStep from "@/components/room-correction/RcMeasureStep.vue";
import RcMicStep from "@/components/room-correction/RcMicStep.vue";
import RcPhoneCheckStep from "@/components/room-correction/RcPhoneCheckStep.vue";
import RcResultFlow from "@/components/room-correction/RcResultFlow.vue";
import RcScreenHeader from "@/components/room-correction/RcScreenHeader.vue";
import RcSetupStep from "@/components/room-correction/RcSetupStep.vue";
import RcStatusPanel from "@/components/room-correction/RcStatusPanel.vue";
import { Alert } from "@/components/ui/alert";
import RcStoppedStep from "@/components/room-correction/RcStoppedStep.vue";
import RoomCorrectionWizard from "@/components/room-correction/RoomCorrectionWizard.vue";
import type {
  RoomCorrectionSession,
  RoomCorrectionState,
} from "@/composables/room-correction/types";
import {
  enableAutoUnmount,
  flushPromises,
  shallowMount,
} from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, type Ref } from "vue";
import {
  minimizedSession,
  minimizeSession,
  restoreSession,
} from "@/composables/room-correction/useMinimizedSession";
import { eventbus } from "@/plugins/eventbus";
import { store } from "@/plugins/store";
import { $t } from "@/plugins/i18n";
import {
  roomCorrectionResult,
  roomCorrectionSession,
} from "../fixtures/roomCorrection";

enableAutoUnmount(afterEach);
afterEach(() => localStorage.clear());

const confirmations = vi.fn();
eventbus.on("deleteConfirmationDialog", confirmations);

const { state, client, companion } = vi.hoisted(() => ({
  state: {
    session: null as RoomCorrectionSession | null,
    live: null as unknown as Ref<RoomCorrectionSession | null>,
    refusal: null as string | null,
    cancelFails: false,
    resumeFails: false,
    start: vi.fn(),
    resume: vi.fn(),
    join: vi.fn(),
    edit: vi.fn(),
    discard: vi.fn<() => void>(),
    cancel: vi.fn<() => void>(),
    saves: false,
  },
  client: {
    get: vi.fn(),
    list: vi.fn(),
    finish: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    listCalibrations: vi.fn(),
    setCalibration: vi.fn(),
  },
  companion: {
    listCompanionAudioInputs: vi.fn(),
    startCompanionCapture: vi.fn(),
    stopCompanionCapture: vi.fn(),
  },
}));

vi.mock("@/composables/room-correction/serverClient", () => ({
  serverClient: client,
}));
vi.mock(import("@/plugins/companion"), async (importOriginal) => ({
  ...(await importOriginal()),
  ...companion,
}));

vi.mock(
  import("@/composables/room-correction/useRoomCorrectionSession"),
  async (importOriginal) => {
    const { computed, ref } = await import("vue");
    return {
      ...(await importOriginal()),
      useRoomCorrectionSession: () => {
        const session = ref(state.session);
        state.live = session;
        const detached = ref(false);
        const end = (spy: () => void) => async () => {
          spy();
          if (!state.cancelFails) session.value = null;
        };
        return {
          session,
          busy: computed(() => false),
          refusal: ref(state.refusal),
          detached,
          run: async (action: () => Promise<unknown>) => {
            await action();
            return true;
          },
          start: state.start,
          resume: vi.fn(async (sessionId: string) => {
            state.resume(sessionId);
            return !state.resumeFails;
          }),
          join: vi.fn(async (sessionId: string) => {
            state.join(sessionId);
            detached.value = true;
            return true;
          }),
          edit: state.edit,
          detach: vi.fn(),
          cancel: end(state.cancel),
          discard: end(state.discard),
          save: vi.fn(async () => {
            if (state.saves) {
              session.value = roomCorrectionSession({ state: "applied" });
            }
            return state.saves;
          }),
        };
      },
    };
  },
);

const sessionIn = (
  sessionState: RoomCorrectionState,
  overrides: Partial<RoomCorrectionSession> = {},
) => roomCorrectionSession({ state: sessionState, ...overrides });

const PHONE = {
  connected: true,
  platform: "android",
  model: "Galaxy S23",
  level_dbfs: null,
} as const;
const DESKTOP = { ...PHONE, platform: "desktop" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  state.refusal = null;
  state.cancelFails = false;
  state.saves = false;
  state.resumeFails = false;
  companion.listCompanionAudioInputs.mockResolvedValue(null);
  companion.stopCompanionCapture.mockResolvedValue(undefined);
  client.finish.mockResolvedValue(undefined);
});

function mountWizard(
  current: RoomCorrectionSession | null,
  props: {
    editProfileId?: string;
    resumeSessionId?: string;
    joinSessionId?: string;
  } = {},
) {
  state.session = current;
  return shallowMount(RoomCorrectionWizard, {
    props: {
      playerId: "player-1",
      playerName: "Living room",
      ...props,
    },
    global: {
      mocks: { $t: (key: string) => key },
      renderStubDefaultSlot: true,
    },
  });
}

describe("RoomCorrectionWizard", () => {
  it.each<[string, RoomCorrectionSession | null]>([
    ["before a session", null],
    ["while it waits for a microphone", sessionIn("waiting_for_mic")],
    ["between the spots", sessionIn("spot_done")],
  ])("is titled after the measuring %s", (_, current) => {
    const wrapper = mountWizard(current);

    expect(wrapper.getComponent(RcScreenHeader).props("title")).toBe(
      $t("room_correction.profiles.measure"),
    );
  });

  it("keeps its title when adjusting a saved correction fails", () => {
    const wrapper = mountWizard(
      sessionIn("failed", { profile_id: "profile-1" }),
    );

    expect(wrapper.getComponent(RcScreenHeader).props("title")).toBe(
      $t("room_correction.adjust_sound"),
    );
  });

  it.each<RoomCorrectionState>(["spot_done", "waiting_for_mic"])(
    "asks before leaving a %s measurement",
    (sessionState) => {
      const wrapper = mountWizard(sessionIn(sessionState));
      const leave = vi.fn();

      expect(wrapper.vm.confirmLeave(leave)).toBe(false);
      expect(confirmations).toHaveBeenCalledOnce();
      expect(leave).not.toHaveBeenCalled();
    },
  );

  it("leaves after Stop measuring stopped the measurement", async () => {
    const wrapper = mountWizard(sessionIn("spot_done"));
    const leave = vi.fn();
    wrapper.vm.confirmLeave(leave);

    await confirmations.mock.calls[0][0].onConfirm();
    await flushPromises();

    expect(state.cancel).toHaveBeenCalled();
    expect(leave).toHaveBeenCalledOnce();
  });

  it("lets the user leave a result without asking", () => {
    const wrapper = mountWizard(
      sessionIn("result", { result: roomCorrectionResult() }),
    );

    expect(wrapper.vm.confirmLeave(vi.fn())).toBe(true);
  });

  it("closes on Stop only once the measurement is cancelled", async () => {
    state.cancelFails = true;
    const wrapper = mountWizard(
      sessionIn("spot_done", { capture: PHONE, spots: [] }),
    );

    wrapper.findComponent(RcMeasureStep).vm.$emit("stop");
    await flushPromises();
    expect(wrapper.emitted("close")).toBeUndefined();

    state.cancelFails = false;
    wrapper.findComponent(RcMeasureStep).vm.$emit("stop");
    await flushPromises();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("goes back to the volume step from a refused spot", async () => {
    const wrapper = mountWizard(
      sessionIn("spot_done", {
        next_spot: 0,
        capture: PHONE,
        spots: [{ index: 0, status: "repeat", issues: [] }],
      }),
    );

    wrapper.findComponent(RcMeasureStep).vm.$emit("changeVolume");
    await nextTick();

    expect(wrapper.findComponent(RcLevelStep).exists()).toBe(true);
  });

  it("finishes with the kept spots when the microphone is lost", async () => {
    const wrapper = mountWizard(
      sessionIn("waiting_for_mic", { can_finish: true }),
    );

    wrapper.findComponent(RcMicStep).vm.$emit("finish");
    await flushPromises();

    expect(client.finish).toHaveBeenCalledWith("session-1");
  });

  it("lets the desktop app stop the recording of its own session", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(
      sessionIn("phone_check", {
        phone_checked: false,
        capture: { ...PHONE, platform: "desktop" },
      }),
    );
    await flushPromises();
    const check = wrapper.findComponent(RcPhoneCheckStep);
    expect(check.props("canStopCapture")).toBe(true);

    check.vm.$emit("stopComputer");
    await flushPromises();

    expect(companion.stopCompanionCapture).toHaveBeenCalledWith("session-1");
  });

  it("follows a session another device runs instead of taking it over", async () => {
    mountWizard(sessionIn("measuring"), { joinSessionId: "session-1" });
    await flushPromises();

    expect(state.join).toHaveBeenCalledWith("session-1");
  });

  it("asks before Cancel ends a measurement another device runs", async () => {
    const wrapper = mountWizard(
      sessionIn("phone_check", {
        phone_checked: false,
        capture: PHONE,
        spots: [],
      }),
      { joinSessionId: "session-1" },
    );
    await flushPromises();

    wrapper.findComponent(RcPhoneCheckStep).vm.$emit("cancel");
    await flushPromises();
    expect(state.cancel).not.toHaveBeenCalled();

    const confirmation = confirmations.mock.calls[0][0];
    expect(confirmation.message).toBe($t("room_correction.phone.stop_text"));
    await confirmation.onConfirm();
    expect(state.cancel).toHaveBeenCalledOnce();
  });

  it("leaves a measurement another device runs without ending it", async () => {
    const wrapper = mountWizard(sessionIn("spot_done", { capture: PHONE }), {
      joinSessionId: "session-1",
    });
    await flushPromises();

    expect(wrapper.vm.confirmLeave(vi.fn())).toBe(true);
    expect(confirmations).not.toHaveBeenCalled();
    expect(state.cancel).not.toHaveBeenCalled();
  });

  it("tells a browser that the phone's microphone went away", async () => {
    const GONE = { ...PHONE, connected: false };
    const wrapper = mountWizard(sessionIn("waiting_for_mic"), {
      joinSessionId: "session-1",
    });
    await flushPromises();
    const mic = wrapper.findComponent(RcMicStep);
    expect(mic.props("inputs")).toBeNull();
    expect(mic.props("disconnected")).toBe(false);

    state.live.value = sessionIn("waiting_for_mic", { capture: GONE });
    await nextTick();
    expect(mic.props("disconnected")).toBe(true);

    // an older error says nothing about the microphone
    state.live.value = sessionIn("waiting_for_mic", {
      capture: GONE,
      error: "playback_failed",
    });
    await nextTick();
    expect(mic.props("disconnected")).toBe(true);

    // the session's error already says so
    state.live.value = sessionIn("waiting_for_mic", {
      capture: GONE,
      error: "capture_lost",
    });
    await nextTick();
    expect(mic.props("disconnected")).toBe(false);
    expect(wrapper.findComponent(Alert).exists()).toBe(true);
  });

  it("starts no measurement of its own in a browser after one it followed failed", async () => {
    const wrapper = mountWizard(
      sessionIn("failed", { error: "analysis_failed" }),
      { joinSessionId: "session-1" },
    );
    await flushPromises();

    expect(wrapper.findComponent(RcStoppedStep).props("canTryAgain")).toBe(
      false,
    );
  });

  it("offers no local stop in a browser, which cannot record", async () => {
    const wrapper = mountWizard(
      sessionIn("phone_check", {
        phone_checked: false,
        capture: { ...PHONE, platform: "desktop" },
      }),
    );
    await flushPromises();

    expect(
      wrapper.findComponent(RcPhoneCheckStep).props("canStopCapture"),
    ).toBe(false);
  });

  it("stops the desktop app's recording of the session Stop cancelled", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(
      sessionIn("spot_done", { capture: DESKTOP, spots: [] }),
    );
    await flushPromises();

    wrapper.findComponent(RcMeasureStep).vm.$emit("stop");
    await flushPromises();

    expect(companion.stopCompanionCapture).toHaveBeenCalledWith("session-1");
  });

  it("stops the desktop app's recording when leaving cancels the measurement", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(sessionIn("spot_done", { capture: DESKTOP }));
    await flushPromises();

    wrapper.vm.confirmLeave(vi.fn());
    await confirmations.mock.calls[0][0].onConfirm();
    await flushPromises();

    expect(companion.stopCompanionCapture).toHaveBeenCalledWith("session-1");
  });

  it("closes once the result is saved, and stays when the server refused it", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(
      sessionIn("result", { result: roomCorrectionResult() }),
    );
    const save = () =>
      wrapper.findComponent(RcResultFlow).props("save")("parametric", null);

    await save();
    expect(wrapper.emitted("close")).toBeUndefined();

    state.saves = true;
    await save();
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(companion.stopCompanionCapture).toHaveBeenCalled();
  });

  it("keeps a result that came while it asked to stop measuring", async () => {
    const wrapper = mountWizard(sessionIn("computing"));
    const leave = vi.fn();
    wrapper.vm.confirmLeave(leave);

    state.live.value = sessionIn("result", { result: roomCorrectionResult() });
    await confirmations.mock.calls[0][0].onConfirm();
    await flushPromises();

    expect(state.cancel).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(wrapper.findComponent(RcResultFlow).exists()).toBe(true);
  });

  it("asks before Cancel drops the kept spots after the microphone was lost", async () => {
    const wrapper = mountWizard(sessionIn("waiting_for_mic"));

    wrapper.findComponent(RcMicStep).vm.$emit("cancel");
    await flushPromises();

    expect(state.cancel).not.toHaveBeenCalled();
    expect(confirmations).toHaveBeenCalledOnce();
  });

  it("takes the focus to the new step when the old one had it", async () => {
    const wrapper = mountWizard(sessionIn("ready", { capture: PHONE }));
    document.body.append(wrapper.element);

    state.live.value = sessionIn("result", { result: roomCorrectionResult() });
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.element);

    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    state.live.value = sessionIn("applied");
    await flushPromises();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("asks before Stop drops the kept spots", async () => {
    const wrapper = mountWizard(sessionIn("spot_done", { capture: PHONE }));

    wrapper.findComponent(RcMeasureStep).vm.$emit("stop");
    await flushPromises();
    expect(state.cancel).not.toHaveBeenCalled();
    expect(confirmations.mock.calls[0][0].title).toBe(
      $t("room_correction.leave.title"),
    );

    await confirmations.mock.calls[0][0].onConfirm();
    await flushPromises();
    expect(state.cancel).toHaveBeenCalledOnce();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("shows a correction saved on another device as saved", () => {
    const wrapper = mountWizard(sessionIn("applied", { capture: null }));

    expect(wrapper.findComponent(RcMicStep).exists()).toBe(false);
    expect(wrapper.findComponent(RcStatusPanel).props("title")).toBe(
      $t("room_correction.result.applied_title"),
    );
  });

  it("does not call an adjusted correction saved elsewhere on, as it can be off", () => {
    const wrapper = mountWizard(
      sessionIn("applied", { capture: null, profile_id: "profile-1" }),
    );

    expect(wrapper.findComponent(RcStatusPanel).props("title")).toBe(
      $t("room_correction.result.updated_title"),
    );
  });

  it("does not call a microphone it switched away from lost", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(
      sessionIn("phone_check", { phone_checked: false, capture: DESKTOP }),
    );
    await flushPromises();

    wrapper.findComponent(RcPhoneCheckStep).vm.$emit("stopComputer");
    state.live.value = sessionIn("waiting_for_mic", {
      error: "capture_lost",
    });
    await nextTick();
    expect(wrapper.findComponent(Alert).exists()).toBe(false);

    state.live.value = sessionIn("ready", { capture: PHONE });
    await nextTick();
    state.live.value = sessionIn("waiting_for_mic", {
      error: "capture_lost",
    });
    await nextTick();
    expect(wrapper.findComponent(Alert).exists()).toBe(true);
  });

  it("clears the computer microphone's error once another microphone connects", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    companion.startCompanionCapture.mockRejectedValue("busy");
    const wrapper = mountWizard(sessionIn("waiting_for_mic"));
    await flushPromises();
    wrapper.findComponent(RcMicStep).vm.$emit("useComputer", "mic-1", 0);
    await flushPromises();
    expect(wrapper.findComponent(RcMicStep).props("micError")).not.toBeNull();

    state.live.value = sessionIn("ready", { capture: PHONE });
    await nextTick();
    state.live.value = sessionIn("waiting_for_mic");
    await nextTick();

    expect(wrapper.findComponent(RcMicStep).props("micError")).toBeNull();
  });

  it("drops the result on Discard, which cancel would not", async () => {
    const wrapper = mountWizard(
      sessionIn("result", { result: roomCorrectionResult() }),
    );

    wrapper.findComponent(RcResultFlow).vm.$emit("discard");
    await flushPromises();

    expect(state.discard).toHaveBeenCalledOnce();
    expect(state.cancel).not.toHaveBeenCalled();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("chooses music for the speaker it compares", async () => {
    store.activePlayerId = "kitchen";
    const wrapper = mountWizard(
      sessionIn("result", { result: roomCorrectionResult() }),
    );

    wrapper.findComponent(RcResultFlow).vm.$emit("chooseMusic", "bass_timing");

    expect(store.activePlayerId).toBe("player-1");
    expect(minimizedSession.value?.variant).toBe("bass_timing");
    restoreSession();
  });

  it("keeps a session it follows from another device as followed in the bar", async () => {
    const wrapper = mountWizard(
      sessionIn("result", { result: roomCorrectionResult() }),
      { joinSessionId: "session-1" },
    );
    await flushPromises();

    wrapper.findComponent(RcResultFlow).vm.$emit("chooseMusic");

    expect(wrapper.emitted("minimize")).toEqual([["session-1", true]]);
    expect(minimizedSession.value?.joined).toBe(true);
    restoreSession();
  });

  it("takes a session it opens out of the bar", async () => {
    const comparing = sessionIn("result", { result: roomCorrectionResult() });
    minimizeSession(comparing, "bass_timing");

    const wrapper = mountWizard(comparing, { resumeSessionId: "session-1" });
    await flushPromises();

    expect(minimizedSession.value).toBeNull();
    expect(wrapper.findComponent(RcResultFlow).props("pickedVariant")).toBe(
      "bass_timing",
    );
  });

  it("measures anew on Try again after a session it opened failed", async () => {
    companion.listCompanionAudioInputs.mockResolvedValue([]);
    const wrapper = mountWizard(
      sessionIn("failed", { error: "analysis_failed" }),
      { resumeSessionId: "session-1" },
    );
    await flushPromises();

    const stopped = wrapper.findComponent(RcStoppedStep);
    expect(stopped.props("canTryAgain")).toBe(true);
    stopped.vm.$emit("tryAgain");
    await nextTick();

    expect(wrapper.findComponent(RcSetupStep).exists()).toBe(true);
  });

  it("says in place why a saved correction did not open, instead of measuring anew", async () => {
    state.refusal = "This speaker is being measured right now.";
    state.edit.mockResolvedValue(false);
    const wrapper = mountWizard(null, { editProfileId: "profile-1" });
    await flushPromises();

    expect(wrapper.text()).toContain(state.refusal);
    expect(wrapper.findComponent(RcSetupStep).exists()).toBe(false);
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("names the edit session it opened", async () => {
    state.edit.mockImplementation(async () => {
      state.live.value = sessionIn("result", {
        session_id: "session-7",
        result: roomCorrectionResult(),
      });
      return true;
    });
    const wrapper = mountWizard(null, { editProfileId: "profile-1" });
    await flushPromises();

    expect(wrapper.emitted("editing")).toEqual([["session-7"]]);
  });

  it("opens the edit session again after a reload, keeping its changes", async () => {
    mountWizard(sessionIn("result", { result: roomCorrectionResult() }), {
      editProfileId: "profile-1",
      resumeSessionId: "session-1",
    });
    await flushPromises();

    expect(state.resume).toHaveBeenCalledWith("session-1");
    expect(state.edit).not.toHaveBeenCalled();
  });

  it("opens the profile again on Try again after its edit session closed", async () => {
    const wrapper = mountWizard(
      sessionIn("cancelled", { error: "idle_closed", profile_id: "profile-1" }),
      { editProfileId: "profile-1", resumeSessionId: "session-1" },
    );
    await flushPromises();

    wrapper.findComponent(RcStoppedStep).vm.$emit("tryAgain");
    await flushPromises();

    expect(state.edit).toHaveBeenCalledWith("profile-1");
  });

  it("opens the profile again when the edit session of a reload is gone", async () => {
    state.resumeFails = true;
    state.edit.mockResolvedValue(false);
    const wrapper = mountWizard(null, {
      editProfileId: "profile-1",
      resumeSessionId: "session-1",
    });
    await flushPromises();

    expect(state.edit).toHaveBeenCalledWith("profile-1");
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("gives the calibration used last only to a measurement the desktop app records", async () => {
    localStorage.setItem("room_correction_calibration", "cal-1");
    client.listCalibrations.mockResolvedValue([
      { calibration_id: "cal-1", name: "mic.txt" },
    ]);
    state.start.mockImplementation(async () => {
      state.live.value = sessionIn("waiting_for_mic");
      return null;
    });
    const wrapper = mountWizard(null);
    wrapper
      .findComponent(RcSetupStep)
      .vm.$emit("start", { mode: "seat", mono: false, keepRecordings: false });
    await flushPromises();

    state.live.value = sessionIn("level", { capture: PHONE });
    await flushPromises();
    expect(client.setCalibration).not.toHaveBeenCalled();

    state.live.value = sessionIn("level", { capture: DESKTOP });
    await flushPromises();
    expect(client.setCalibration).toHaveBeenCalledWith("session-1", "cal-1");
  });

  it("asks before it replaces the player's running session", async () => {
    state.start.mockResolvedValueOnce("session-0").mockResolvedValueOnce(null);
    client.get.mockRejectedValue(new Error("Disconnected"));
    const wrapper = mountWizard(null);
    const options = { mode: "room", mono: true, keepRecordings: true } as const;

    wrapper.findComponent(RcSetupStep).vm.$emit("start", options);
    await flushPromises();
    expect(confirmations).toHaveBeenCalledOnce();
    expect(confirmations.mock.calls[0][0].message).toBe(
      $t("room_correction.running.replace_text"),
    );
    await confirmations.mock.calls[0][0].onConfirm();

    expect(state.start.mock.calls).toEqual([
      [options, false],
      [options, true],
    ]);
  });
});
