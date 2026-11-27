import RcBlindCompare from "@/components/room-correction/RcBlindCompare.vue";
import RcResultStep from "@/components/room-correction/RcResultStep.vue";
import RcSoundSetting from "@/components/room-correction/RcSoundSetting.vue";
import type {
  RoomCorrectionOptions,
  RoomCorrectionResult,
  RoomCorrectionSession,
  RoomCorrectionVariant,
} from "@/composables/room-correction/types";
import { Dialog } from "@/components/ui/dialog";
import { api } from "@/plugins/api";
import { PlaybackState, type Player } from "@/plugins/api/interfaces";
import { eventbus } from "@/plugins/eventbus";
import { i18n } from "@/plugins/i18n";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRouter, createWebHistory } from "vue-router";
import {
  roomCorrectionResult,
  roomCorrectionSession,
} from "../fixtures/roomCorrection";

enableAutoUnmount(afterEach);

const { listProfiles } = vi.hoisted(() => ({ listProfiles: vi.fn() }));
vi.mock("@/composables/room-correction/serverClient", () => ({
  serverClient: {
    listProfiles,
    getRoomCorrection: vi.fn(() => new Promise(() => {})),
    subscribeProfiles: vi.fn(() => () => {}),
    subscribeRoomCorrection: vi.fn(() => () => {}),
    blindGet: vi.fn(async () => null),
    subscribeBlind: vi.fn(() => () => {}),
  },
}));

async function playMusic() {
  api.players["player-1"] = {
    player_id: "player-1",
    playback_state: PlaybackState.PLAYING,
    group_members: [],
  } as unknown as Player;
  await flushPromises();
}
afterEach(() => {
  delete api.players["player-1"];
});

const confirmations = vi.fn();
eventbus.on("deleteConfirmationDialog", confirmations);
afterEach(() => confirmations.mockReset());

async function confirm() {
  await confirmations.mock.calls.at(-1)![0].onConfirm();
  await flushPromises();
}

type ResultSession = RoomCorrectionSession & { result: RoomCorrectionResult };

const RESULT = roomCorrectionResult();
const sessionWith = (
  overrides: Partial<RoomCorrectionSession> = {},
  result: Partial<RoomCorrectionResult> = {},
): ResultSession => ({
  ...roomCorrectionSession({ state: "result", ...overrides }),
  result: { ...RESULT, ...result },
});
const SESSION = sessionWith();
const QUICK = {
  ...RESULT.variants,
  bass_timing: { not_allowed: "quick" },
  full_timing: { not_allowed: "quick" },
} as const;
const withOptions = (options: RoomCorrectionOptions) => ({
  ...RESULT.design,
  options: { ...RESULT.design.options, ...options },
});

async function mountStep(
  session = SESSION,
  designing = false,
  extra: { pickedVariant?: RoomCorrectionVariant } = {},
) {
  const runPreview = vi.fn(() => Promise.resolve(true));
  const router = createRouter({
    history: createWebHistory(),
    routes: [{ path: "/", component: { render: () => null } }],
  });
  await router.push("/");
  listProfiles.mockResolvedValue([
    {
      profile_id: "profile-1",
      variant: "parametric",
      sound: RESULT.design.sound,
      options: RESULT.design.options,
    },
  ]);
  const wrapper = mount(RcResultStep, {
    props: {
      session,
      playerName: "Living room",
      designing,
      runPreview,
      ...extra,
    },
    global: {
      plugins: [i18n, router],
      // the chart library does not run in this test environment
      stubs: { RcRoomResponse: true, RcEarlySound: true },
    },
    attachTo: document.body,
  });
  const button = (label: string) =>
    wrapper.findAll("button").find((item) => item.text() === label)!;
  const preset = (label: string) =>
    wrapper.findAll("button").find((item) => item.text().startsWith(label));
  const listen = (label: "Off" | "On") =>
    wrapper.findAll('[role="radio"]').find((item) => item.text() === label)!;
  const state = () => wrapper.find('[data-testid="correction-state"]').text();
  const click = async (label: string) => {
    await button(label).trigger("click");
    await flushPromises();
  };
  const openAdjust = () => click("Adjust the sound");
  const goBack = async () => {
    await wrapper.find('button[aria-label="Back"]').trigger("click");
    await flushPromises();
  };
  const toggle = (label: string) => {
    const name = wrapper
      .findAll("label")
      .find((item) => item.text().startsWith(label))!;
    return wrapper.find(`[id="${name.attributes("for")}"]`);
  };
  const advancedTrigger = () =>
    wrapper
      .findAll("button")
      .find((item) => item.text().startsWith("Advanced settings"))!;
  const openAdvanced = async () => {
    await openAdjust();
    await advancedTrigger().trigger("click");
    await flushPromises();
  };
  const openAbout = () => click("About your room");
  await flushPromises();
  return {
    wrapper,
    router,
    runPreview,
    state,
    button,
    preset,
    listen,
    click,
    openAdjust,
    goBack,
    toggle,
    advancedTrigger,
    openAdvanced,
    openAbout,
  };
}

describe("RcResultStep", () => {
  it("switches between Off and the selected version", async () => {
    const { runPreview, listen, state } = await mountStep();
    runPreview.mockReturnValue(new Promise(() => {}));

    await listen("On").trigger("click");
    await listen("Off").trigger("click");
    await listen("Off").trigger("click");

    expect(runPreview.mock.calls).toEqual([["parametric"], ["off"]]);
    expect(state()).toBe(
      "Switching. Some speakers take a few seconds to change.",
    );
  });

  it("says that a switch takes a moment until the server tells it is heard", async () => {
    const { wrapper, state } = await mountStep(
      sessionWith({ preview: "parametric", preview_switching: true }),
    );
    expect(state()).toBe(
      "Switching. Some speakers take a few seconds to change.",
    );

    await wrapper.setProps({ session: sessionWith({ preview: "parametric" }) });

    expect(state()).toBe("This is what you hear now.");
  });

  it("leaves Adjust with the back arrow", async () => {
    const { wrapper, openAdjust, goBack } = await mountStep();
    await openAdjust();
    expect(wrapper.text()).toContain("Character");

    await goBack();
    expect(wrapper.text()).toContain("Sounds good, save it");
  });

  it("takes the keyboard along when the screen changes", async () => {
    const { wrapper, button, openAdjust } = await mountStep();
    button("Adjust the sound").element.focus();

    await openAdjust();

    expect(document.activeElement).toBe(wrapper.element);
  });

  it("notes that the correction plays quieter only while something is compared", async () => {
    const quieter = { quieter_db: { parametric: 3 } };
    const { wrapper } = await mountStep(sessionWith({}, quieter));
    expect(wrapper.text()).toContain("Nothing is playing");
    expect(wrapper.text()).not.toContain("playing on");
    expect(wrapper.text()).not.toContain("a little quieter");

    await wrapper.setProps({
      session: sessionWith({ preview: "parametric" }, quieter),
    });
    expect(wrapper.text()).toContain("a little quieter");
  });

  it("discards a measurement only once the user confirms", async () => {
    const { wrapper, click } = await mountStep();

    await click("Discard");
    expect(wrapper.emitted("discard")).toBeUndefined();

    await confirm();
    expect(wrapper.emitted("discard")).toHaveLength(1);
  });

  it.each([
    [false, "You have to measure again to get it back."],
    [
      true,
      "You have to measure again to get it back. Any kept recordings stay on your server for up to 7 days.",
    ],
  ])(
    "says that kept recordings stay only when the measurement keeps them (%s)",
    async (kept, message) => {
      const { click } = await mountStep(sessionWith({ recordings_kept: kept }));

      await click("Discard");

      expect(confirmations.mock.calls.at(-1)![0].message).toBe(message);
    },
  );

  it("leaves a saved correction right away, and asks first once it changed", async () => {
    const { wrapper, goBack, openAdjust } = await mountStep(
      sessionWith({ profile_id: "profile-1" }),
    );
    expect(wrapper.text()).not.toContain("Discard");

    await goBack();
    expect(wrapper.emitted("discard")).toHaveLength(1);

    await openAdjust();
    wrapper.findComponent(RcSoundSetting).vm.$emit("change", {
      preset: "warm",
    });
    await goBack();
    await goBack();
    expect(confirmations).toHaveBeenCalledOnce();
    expect(wrapper.emitted("discard")).toHaveLength(1);
  });

  it("asks before leaving a saved correction it could not compare against", async () => {
    listProfiles.mockRejectedValueOnce(new Error("Disconnected"));
    const { goBack } = await mountStep(
      sessionWith({ profile_id: "profile-1" }),
    );

    await goBack();

    expect(confirmations).toHaveBeenCalledOnce();
  });

  it("asks before leaving changes made before the result step opened again", async () => {
    const { goBack } = await mountStep(
      sessionWith(
        { profile_id: "profile-1" },
        {
          design: {
            ...RESULT.design,
            sound: { preset: "warm", bass_db: 0, treble_db: 0 },
          },
        },
      ),
    );

    await goBack();

    expect(confirmations).toHaveBeenCalledOnce();
  });

  it("shows a sound change until the server designed it, then the server's sound", async () => {
    const { wrapper, state, preset, openAdjust } = await mountStep();
    await openAdjust();

    wrapper.findComponent(RcSoundSetting).vm.$emit("change", {
      preset: "warm",
    });
    await wrapper.setProps({ designing: true });
    expect(preset("Warm")!.attributes("aria-pressed")).toBe("true");
    expect(state()).toBe("Updating the correction.");

    // the server refused the change and keeps the neutral sound
    await wrapper.setProps({ designing: false });

    expect(wrapper.emitted("design")).toEqual([[{ preset: "warm" }, null]]);
    expect(preset("Neutral")!.attributes("aria-pressed")).toBe("true");
  });

  it("offers Reference only while the presets follow the speaker, unless it plays", async () => {
    const { wrapper, preset, openAdjust } = await mountStep();
    await openAdjust();
    expect(preset("Reference")).toBeUndefined();

    await wrapper.setProps({
      session: sessionWith({}, { follows_speaker: true }),
    });
    expect(preset("Reference")).toBeDefined();

    await wrapper.setProps({
      session: sessionWith(
        {},
        {
          design: {
            ...RESULT.design,
            sound: { preset: "reference", bass_db: 0, treble_db: 0 },
          },
        },
      ),
    });
    expect(preset("Reference")!.attributes("aria-pressed")).toBe("true");
  });

  it("shows the server's bass after a refused change made with the keyboard", async () => {
    const { wrapper, openAdjust } = await mountStep();
    await openAdjust();
    const bass = wrapper.find('[role="slider"][aria-label="Bass"]');
    await bass.trigger("keydown", { key: "End" });
    expect(bass.attributes("aria-valuetext")).toBe("+15 dB");

    await wrapper.setProps({ designing: true });
    await wrapper.setProps({ designing: false });

    expect(bass.attributes("aria-valuetext")).toBe("0 dB");
  });

  it("says the room is updating while the next version is designed", async () => {
    const { wrapper, openAbout } = await mountStep();
    await openAbout();
    const updating = () =>
      [...document.body.querySelectorAll("span")].find(
        (item) => item.textContent?.trim() === "Updating",
      )!;
    expect(updating().classList).toContain("invisible");

    await wrapper.setProps({ designing: true });

    expect(updating().classList).not.toContain("invisible");
  });

  it("compares blindly against the other versions it offers and the options that change something", async () => {
    const { wrapper, button, openAdvanced } = await mountStep(
      sessionWith(
        {},
        {
          variants: QUICK,
          available_options: ["strong_correction", "dip_lift", "pair_cancel"],
        },
      ),
    );
    await playMusic();

    await openAdvanced();
    await button("Start").trigger("click");

    const blind = wrapper.findComponent(RcBlindCompare);
    expect(blind.props("control")).toEqual({
      variant: "parametric",
      options: null,
    });
    expect(blind.props("alternatives")).toEqual([
      { variant: "detailed", options: null },
      { variant: "parametric", options: { strong_correction: true } },
      { variant: "parametric", options: { dip_lift: true } },
      { variant: "parametric", options: { pair_cancel: true } },
    ]);
  });

  it("offers a blind comparison only while music plays", async () => {
    const { wrapper, button, openAdvanced } = await mountStep();

    await openAdvanced();

    const start = button("Start");
    expect(start.attributes("disabled")).toBeDefined();
    expect(
      wrapper.find(`[id="${start.attributes("aria-describedby")}"]`).text(),
    ).toBe("Play some music first.");
  });

  it("designs and plays the chosen option once the blind comparison closes", async () => {
    const { wrapper, runPreview, button, openAdvanced } = await mountStep(
      sessionWith({}, { available_options: ["dip_lift"] }),
    );
    await playMusic();
    await openAdvanced();
    await button("Start").trigger("click");

    wrapper
      .findComponent(RcBlindCompare)
      .vm.$emit("use", { variant: "parametric", options: { dip_lift: true } });
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted("design")).toEqual([[null, { dip_lift: true }]]);
    expect(runPreview.mock.calls.at(-1)).toEqual(["parametric"]);
  });

  it("opens a running blind comparison again from Listen", async () => {
    const { wrapper, button } = await mountStep(
      sessionWith({ preview: "unknown" }),
    );

    await button("Show").trigger("click");

    expect(wrapper.findComponent(RcBlindCompare).exists()).toBe(true);
  });

  it("opens a running blind comparison again from Adjust", async () => {
    const { wrapper, button, openAdjust } = await mountStep(
      sessionWith({ preview: "unknown" }),
    );
    await openAdjust();

    await button("Show").trigger("click");

    expect(wrapper.findComponent(RcBlindCompare).exists()).toBe(true);
  });

  it("starts no blind comparison while a switch is under way", async () => {
    const { button, openAdvanced } = await mountStep(
      sessionWith({ preview: "parametric", preview_switching: true }),
    );
    await playMusic();

    await openAdvanced();

    expect(button("Start").attributes("disabled")).toBeDefined();
  });

  it("follows the server back to the selected version once a block ends", async () => {
    const { wrapper, runPreview, button, listen, openAdvanced } =
      await mountStep(sessionWith({ preview: "unknown" }));
    expect(wrapper.text()).toContain("A blind comparison is running");
    await playMusic();
    await openAdvanced();
    await button("Start").trigger("click");

    wrapper.findAllComponents(Dialog)[0].vm.$emit("update:open", false);
    await flushPromises();
    await wrapper.setProps({ session: sessionWith({ preview: "parametric" }) });

    expect(wrapper.findComponent(RcBlindCompare).exists()).toBe(false);
    expect(listen("On").attributes("aria-checked")).toBe("true");
    expect(runPreview).not.toHaveBeenCalled();
  });

  it("offers the design options of the result", async () => {
    const { wrapper, toggle, openAdvanced } = await mountStep(
      sessionWith(
        {},
        { available_options: ["strong_correction", "ignore_mic_limits"] },
      ),
    );
    await openAdvanced();

    expect(wrapper.text()).toContain("Correct more strongly");
    expect(wrapper.text()).not.toContain("Fill wide dips");
    await toggle("Trust my microphone fully").trigger("click");

    expect(wrapper.emitted("design")).toEqual([
      [null, { ignore_mic_limits: true }],
    ]);
  });

  it("shows no count while every advanced setting the result offers is recommended", async () => {
    const { advancedTrigger, openAdjust } = await mountStep(
      sessionWith({}, { design: withOptions({ pair_cancel: true }) }),
    );
    await openAdjust();

    expect(advancedTrigger().text()).toBe("Advanced settings");
  });

  it("starts collapsed with changed advanced settings, and collapsing keeps them", async () => {
    const { wrapper, button, advancedTrigger, openAdjust } = await mountStep(
      sessionWith(
        {},
        {
          selected: "bass_timing",
          design: withOptions({ strong_correction: true }),
        },
      ),
    );
    await openAdjust();
    const advanced = () => wrapper.find('[data-testid="advanced-settings"]');

    expect(advancedTrigger().text()).toBe("Advanced settings 2 changed");
    expect(advanced().exists()).toBe(false);

    await advancedTrigger().trigger("click");
    expect(advanced().exists()).toBe(true);
    await advancedTrigger().trigger("click");
    await flushPromises();
    await button("Save").trigger("click");

    expect(advanced().exists()).toBe(false);
    expect(wrapper.emitted("design")).toBeUndefined();
    expect(wrapper.emitted("save")).toHaveLength(1);
    expect(wrapper.vm.variant).toBe("bass_timing");
  });

  it("turns the earlier precision steps on with a later one, and the later ones off with an earlier one", async () => {
    const { toggle, openAdvanced } = await mountStep();
    await openAdvanced();
    const checked = () =>
      ["More detail", "Bass timing", "Full timing"].map(
        (label) => toggle(label).attributes("aria-checked") === "true",
      );

    await toggle("Full timing").trigger("click");
    expect(checked()).toEqual([true, true, true]);

    await toggle("Bass timing").trigger("click");
    expect(checked()).toEqual([true, false, false]);

    await toggle("More detail").trigger("click");
    expect(checked()).toEqual([false, false, false]);
  });

  it("goes back to the selected version when a new design rules out the one picked while Off plays", async () => {
    const { wrapper, click, listen, runPreview } = await mountStep(
      sessionWith({ preview: "off" }),
      false,
      {
        pickedVariant: "bass_timing",
      },
    );
    await click("Choose music");
    expect(wrapper.emitted("chooseMusic")).toEqual([["bass_timing"]]);

    await wrapper.setProps({
      session: sessionWith(
        { preview: "off" },
        {
          variants: {
            ...RESULT.variants,
            bass_timing: { not_allowed: "phase_unusable" },
          },
        },
      ),
    });
    await listen("On").trigger("click");
    expect(runPreview).toHaveBeenLastCalledWith("parametric");
  });

  it("says why a result offers no timing correction", async () => {
    const { wrapper, openAdvanced } = await mountStep(
      sessionWith({}, { variants: QUICK }),
    );
    await openAdvanced();

    expect(wrapper.text()).toContain("More detail");
    expect(wrapper.text()).not.toContain("Bass timing");
    expect(wrapper.text()).toContain(
      "Timing correction needs at least 3 spots.",
    );
  });

  it("resets only the advanced settings, never the sound", async () => {
    const { wrapper, button, openAdvanced } = await mountStep(
      sessionWith(
        {},
        {
          selected: "detailed",
          design: {
            sound: { preset: "neutral", bass_db: 3, treble_db: 0 },
            options: withOptions({ strong_correction: true }).options,
          },
        },
      ),
    );
    await openAdvanced();

    await button("Reset advanced settings").trigger("click");
    await confirm();
    await button("Save").trigger("click");

    expect(wrapper.emitted("design")).toEqual([
      [null, { strong_correction: false }],
    ]);
    expect(wrapper.emitted("save")).toHaveLength(1);
    expect(wrapper.vm.variant).toBe("parametric");
  });

  it("previews the recommended version only once the reset options are designed", async () => {
    const { wrapper, runPreview, button, openAdvanced } = await mountStep(
      sessionWith(
        { preview: "detailed" },
        {
          selected: "detailed",
          design: withOptions({ strong_correction: true }),
        },
      ),
    );
    await openAdvanced();

    await button("Reset advanced settings").trigger("click");
    await confirm();
    await wrapper.setProps({ designing: true });
    expect(runPreview).not.toHaveBeenCalled();

    await wrapper.setProps({ designing: false });
    expect(runPreview.mock.calls).toEqual([["parametric"]]);
  });
});
