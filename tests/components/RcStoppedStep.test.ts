import RcStoppedStep from "@/components/room-correction/RcStoppedStep.vue";
import type { RoomCorrectionErrorCode } from "@/composables/room-correction/types";
import { i18n } from "@/plugins/i18n";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { roomCorrectionSession } from "../fixtures/roomCorrection";

describe("RcStoppedStep", () => {
  it.each<[RoomCorrectionErrorCode | null, boolean]>([
    [null, false],
    ["replaced", false],
    ["idle_closed", true],
    ["unknown_session", true],
  ])(
    "for a session cancelled with %s, offers Try again: %s",
    (error, offered) => {
      const wrapper = mount(RcStoppedStep, {
        props: {
          session: roomCorrectionSession({ state: "cancelled", error }),
          message: "",
          canTryAgain: true,
        },
        global: { plugins: [i18n] },
      });

      expect(
        wrapper
          .findAll("button")
          .some((button) => button.text() === "Try again"),
      ).toBe(offered);
    },
  );

  it("offers no Try again where this client starts no measurement", async () => {
    const wrapper = mount(RcStoppedStep, {
      props: {
        session: roomCorrectionSession({
          state: "failed",
          error: "analysis_failed",
        }),
        message: "",
        canTryAgain: false,
      },
      global: { plugins: [i18n] },
    });

    expect(wrapper.findAll("button").map((button) => button.text())).toEqual([
      "Close",
    ]);
  });
});
