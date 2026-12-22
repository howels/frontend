<template>
  <section
    ref="page"
    tabindex="-1"
    class="p-4 outline-none max-sm:px-3"
    :aria-label="$t(`room_correction.steps.${step}`)"
  >
    <Card class="mx-auto w-full max-w-2xl gap-0 py-0">
      <RcResultFlow
        v-if="resultSession"
        ref="resultView"
        :session="resultSession"
        :player-name="playerName"
        :picked-variant="pickedVariant"
        :run="run"
        :save="saveResult"
        :busy="busy"
        @discard="discardResult"
        @choose-music="minimize"
      >
        <Alert v-if="session?.error" variant="warning">
          <TriangleAlert />
          <AlertDescription>{{ sessionErrorMessage }}</AlertDescription>
        </Alert>
      </RcResultFlow>

      <CardHeader v-if="!resultSession" class="gap-5 border-b p-6 max-sm:p-4">
        <RcScreenHeader :title="title" :subtitle="playerName" />
        <RcStepIndicator
          v-if="step !== 'result'"
          :steps="STEPS"
          :current="step"
        />
      </CardHeader>

      <CardContent v-if="!resultSession" class="grid gap-6 p-6 max-sm:p-4">
        <Alert v-if="sessionError" variant="warning">
          <TriangleAlert />
          <AlertDescription>{{ sessionErrorMessage }}</AlertDescription>
        </Alert>

        <template v-if="loading || (!session && unsavedFirst)">
          <RcUnsavedResult
            v-if="!loading && unsavedFirst"
            class="rounded-lg border p-4"
            :session="unsavedFirst"
            @continue="(sessionId) => openSession(sessionId)"
            @discarded="openProfile"
          />
          <RcStatusPanel
            v-else
            tone="busy"
            :title="$t('room_correction.adjust.loading')"
          />
          <RcActions>
            <template #start>
              <Button variant="outline" @click="emit('close')">
                {{ $t("cancel") }}
              </Button>
            </template>
          </RcActions>
        </template>

        <template v-else-if="!session && opens">
          <Alert v-if="refusal" variant="warning">
            <TriangleAlert />
            <AlertDescription>{{ refusal }}</AlertDescription>
          </Alert>
          <RcActions>
            <Button @click="emit('close')">{{ $t("close") }}</Button>
          </RcActions>
        </template>

        <RcSetupStep
          v-else-if="!session"
          :refusal="refusal"
          :busy="busy"
          @start="startSession"
          @cancel="emit('close')"
        />

        <RcStoppedStep
          v-else-if="STOPPED_STATES.has(session.state)"
          :session="session"
          :message="sessionErrorMessage"
          :can-try-again="canTryAgain"
          @close="emit('close')"
          @try-again="tryAgain"
        />

        <template v-else-if="session.state === 'applied'">
          <RcStatusPanel
            tone="success"
            :icon="CircleCheck"
            :title="$t(`room_correction.result.${appliedKey}_title`)"
            :description="$t(`room_correction.result.${appliedKey}_text`)"
          />
          <RcActions>
            <Button @click="emit('close')">
              {{ $t("done") }}
            </Button>
          </RcActions>
        </template>

        <RcLevelStep
          v-else-if="screen === 'volume'"
          :session="session"
          :can-stop-capture="canStopCapture"
          :run="run"
          :busy="busy"
          @start="steps.startLevel"
          @stop="steps.stopLevel"
          @continue="steps.measure"
          @set-volume="steps.setVolume"
          @stop-computer="useAnotherMic"
          @cancel="stopMeasuring"
        />

        <RcMicStep
          v-else-if="screen === 'mic'"
          :session="session"
          :inputs="capture.inputs.value"
          :starting="capture.starting.value"
          :mic-error="capture.error.value"
          :disconnected="micDisconnected"
          :run="run"
          :busy="busy"
          @use-computer="capture.start"
          @refresh-inputs="capture.refresh"
          @finish="steps.finish"
          @cancel="stopMeasuring"
        />

        <RcPhoneCheckStep
          v-else-if="screen === 'check'"
          :session="session"
          :can-stop-capture="canStopCapture"
          :busy="busy"
          @stop-computer="useAnotherMic"
          @try-again="steps.startLevel"
          @continue-anyway="steps.continueAnyway"
          @cancel="stopMeasuring"
        />

        <RcMeasureStep
          v-else-if="screen === 'spots'"
          :session="session"
          :busy="busy"
          @measure="steps.measure"
          @change-volume="settingVolume = true"
          @skip="steps.skipSpot"
          @measure-again="steps.measureAgain"
          @continue-anyway="steps.continueAnyway"
          @finish="steps.finish"
          @stop="stopMeasuring"
        />
      </CardContent>
    </Card>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { CircleCheck, TriangleAlert } from "@lucide/vue";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type {
  RoomCorrectionStartOptions,
  RoomCorrectionState,
  RoomCorrectionVariant,
} from "@/composables/room-correction/types";
import { pickLastCalibration } from "@/composables/room-correction/useCalibrations";
import { useLeaveMeasuring } from "@/composables/room-correction/useLeaveMeasuring";
import { useMeasuring } from "@/composables/room-correction/useMeasuring";
import { useNativeCapture } from "@/composables/room-correction/useNativeCapture";
import { useOpenedSession } from "@/composables/room-correction/useOpenedSession";
import {
  confirmReplace,
  useRoomCorrectionSession,
} from "@/composables/room-correction/useRoomCorrectionSession";
import { useSettingsPageTitle } from "@/composables/useSettingsPageTitle";
import { errorMessage } from "@/helpers/room_correction";
import {
  measuringScreen,
  takesCalibration,
} from "@/helpers/room_correction_measuring";
import { $t } from "@/plugins/i18n";
import RcActions from "./RcActions.vue";
import RcLevelStep from "./RcLevelStep.vue";
import RcMeasureStep from "./RcMeasureStep.vue";
import RcMicStep from "./RcMicStep.vue";
import RcPhoneCheckStep from "./RcPhoneCheckStep.vue";
import RcResultFlow from "./RcResultFlow.vue";
import RcScreenHeader from "./RcScreenHeader.vue";
import RcSetupStep from "./RcSetupStep.vue";
import RcStatusPanel from "./RcStatusPanel.vue";
import RcStepIndicator from "./RcStepIndicator.vue";
import RcStoppedStep from "./RcStoppedStep.vue";
import RcUnsavedResult from "./RcUnsavedResult.vue";

const props = defineProps<{
  playerId: string;
  playerName: string;
  // a session another device runs, to follow and drive from here too
  joinSessionId?: string;
  // this device's own session with a result, opened again
  resumeSessionId?: string;
  // a saved profile to adjust, saved in place
  editProfileId?: string;
}>();
const emit = defineEmits<{
  close: [];
  minimize: [sessionId: string, joined: boolean];
  // the edit session of the profile opened
  editing: [sessionId: string];
}>();

type WizardStep = "setup" | "phone_check" | "measuring" | "result";
const STEPS: WizardStep[] = ["setup", "phone_check", "measuring", "result"];
// an applied session has its own screen, so only these show the stopped step
const STOPPED_STATES = new Set<RoomCorrectionState>(["failed", "cancelled"]);
const control = useRoomCorrectionSession(() => props.playerId);
const { session, busy, refusal, run, start, discard, save } = control;
const sessionId = () => session.value?.session_id ?? "";
const steps = useMeasuring(sessionId, run);
const capture = useNativeCapture(sessionId);
const resultView = useTemplateRef("resultView");
const { stopMeasuring, confirmLeave } = useLeaveMeasuring(control, {
  resultView: () => resultView.value,
  stopCapture: capture.stop,
  close: () => emit("close"),
});
const {
  opens,
  loading,
  unsavedFirst,
  pickedVariant,
  tryAgain,
  openProfile,
  openSession,
  minimize,
} = useOpenedSession(props, control, {
  close: () => emit("close"),
  minimize: (id, joined) => emit("minimize", id, joined),
  editing: (id) => emit("editing", id),
});

// the user went back from a refused spot to change the test volume
const settingVolume = ref(false);
// a microphone this device stopped on purpose is not lost
const switchingMic = ref(false);
// a session this page started, until the desktop app records it and it gets the calibration used last
const calibrationPending = ref<string | null>(null);

const resultSession = computed(() => {
  const current = session.value;
  return current?.state === "result" && current.result
    ? { ...current, result: current.result }
    : null;
});
const screen = computed(() =>
  session.value && !resultSession.value
    ? measuringScreen(session.value, settingVolume.value)
    : null,
);
const step = computed<WizardStep>(() => {
  const current = session.value;
  if (!current) return opens.value ? "result" : "setup";
  if (current.state === "result" || current.state === "applied") {
    return "result";
  }
  return screen.value === "spots" ? "measuring" : "phone_check";
});
const title = computed(() => {
  // what another device runs is most likely still measuring
  const joining = !session.value && opens.value && !!props.joinSessionId;
  const adjusts = step.value === "result" || !!session.value?.profile_id;
  return adjusts && !joining
    ? $t("room_correction.adjust_sound")
    : $t("room_correction.profiles.measure");
});
useSettingsPageTitle(title);

// the desktop app stops only a recording of its own, also one from before a reload
const canStopCapture = computed(
  () =>
    capture.inputs.value !== null &&
    session.value?.capture?.platform === "desktop",
);

// a browser cannot record, so it follows a measurement but starts none
const canTryAgain = computed(
  () => capture.inputs.value !== null || !!props.editProfileId,
);
// a step that lost its microphone says so with the session's error
const micDisconnected = computed(
  () =>
    session.value?.capture?.connected === false &&
    session.value.error !== "capture_lost" &&
    !switchingMic.value,
);

// an adjusted correction that is off stays off when it is saved
const appliedKey = computed(() =>
  session.value?.profile_id ? "updated" : "applied",
);
const sessionError = computed(() => {
  const current = session.value;
  if (!current?.error || STOPPED_STATES.has(current.state)) return false;
  return !(switchingMic.value && current.error === "capture_lost");
});
const sessionErrorMessage = computed(() => {
  const current = session.value;
  // this device's own cancel leaves the session before it ends
  if (current?.state === "cancelled" && !current.error) {
    return $t("room_correction.stopped_elsewhere");
  }
  return errorMessage(current?.error ?? null, current);
});

// the session ends with the save, and with it the view that asked for it
async function saveResult(variant: RoomCorrectionVariant, name: string | null) {
  if (!(await save(variant, name))) return;
  capture.stop();
  emit("close");
}

async function startSession(
  options: RoomCorrectionStartOptions,
  replace = false,
) {
  const existingId = await start(options, replace);
  if (existingId) {
    void confirmReplace(existingId, () => startSession(options, true));
  } else {
    calibrationPending.value = session.value?.session_id ?? null;
  }
}

// a phone records with its own microphone, which the calibration used last does not describe
watch(
  () =>
    session.value?.capture?.platform === "desktop" &&
    takesCalibration(session.value) &&
    session.value.session_id === calibrationPending.value,
  (desktop) => {
    if (!desktop) return;
    calibrationPending.value = null;
    void pickLastCalibration(sessionId, run);
  },
);

function useAnotherMic() {
  switchingMic.value = true;
  capture.stop();
}

async function discardResult() {
  await discard();
  if (!session.value) emit("close");
}

// a step that goes takes the focus with it, so the keyboard continues at the new one
const page = useTemplateRef("page");
watch(
  () => screen.value ?? session.value?.state,
  async () => {
    await nextTick();
    if (document.activeElement === document.body) {
      page.value?.focus({ preventScroll: true });
    }
  },
);
watch(
  () => session.value?.state,
  (state) => {
    const idle = state === "ready" || state === "spot_done";
    if (state !== "level" && !idle) settingVolume.value = false;
  },
);
watch(
  () => session.value?.capture?.connected,
  (connected) => {
    if (!connected) return;
    capture.error.value = null;
    if (!session.value?.error) switchingMic.value = false;
  },
);
watch(
  () => session.value?.error,
  (error) => {
    if (!error) switchingMic.value = false;
  },
);

defineExpose({ confirmLeave });
</script>
