<template>
  <div ref="root" tabindex="-1" class="scroll-mt-4 outline-none">
    <CardHeader class="border-b p-6 max-sm:p-4">
      <RcScreenHeader
        :title="$t(TITLES[screen])"
        :subtitle="playerName"
        :back="screen !== 'listen' || adjusting"
        @back="goBack"
      />
    </CardHeader>

    <CardContent class="grid gap-6 p-6 max-sm:p-4">
      <slot />

      <template v-if="screen === 'listen'">
        <Alert v-if="result.quick" variant="info">
          <Info />
          <AlertDescription>
            {{
              $t("room_correction.result.quick", {
                count: session.spots_recommended,
              })
            }}
          </AlertDescription>
        </Alert>
        <RcListen
          :player-id="session.player_id"
          :player-name="playerName"
          :correction-on="correctionOn"
          :switching="switching"
          :blind="blindRunning"
          :designing="designing"
          :adjusting="adjusting"
          :quieter-db="result.quieter_db[variant] ?? null"
          @set-correction="setCorrection"
          @save="emit('save')"
          @adjust="open('adjust')"
          @about="aboutOpen = true"
          @discard="confirmDiscard"
          @choose-music="emit('chooseMusic', variant)"
          @open-blind="blindOpen = true"
        />
      </template>

      <template v-else-if="screen === 'adjust'">
        <div class="grid gap-2 rounded-lg border px-4 py-3">
          <RcCorrectionSwitch
            compact
            :correction-on="correctionOn"
            :switching="switching"
            :designing="designing"
            @set="setCorrection"
          />
          <RcBlindRunning v-if="blindRunning" @show="blindOpen = true" />
        </div>
        <div class="rounded-lg border p-4">
          <RcSoundSetting
            :sound="sound"
            :offer-reference="result.follows_speaker"
            @change="(changes) => changeDesign(changes, null)"
          />
        </div>
        <Button size="lg" :disabled="designing" @click="emit('save')">
          <Check />
          {{ $t("room_correction.result.save") }}
        </Button>
        <Accordion type="single" collapsible>
          <AccordionItem
            value="advanced"
            class="rounded-lg border bg-card px-4 shadow-sm last:border-b"
          >
            <AccordionTrigger>
              <span class="flex flex-1 justify-between gap-2">
                {{ $t("room_correction.advanced.title") }}
                <span
                  v-if="changedAdvanced > 0"
                  class="shrink-0 font-normal text-muted-foreground"
                >
                  {{
                    $t("room_correction.advanced.changed", {
                      count: changedAdvanced,
                    })
                  }}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <RcAdvancedSettings
                :options="options"
                :variant="variant"
                :variants="result.variants"
                :option-keys="optionKeys"
                :at-defaults="atDefaults"
                :busy="designing || switching"
                :playing="playing"
                @change-options="(changes) => changeDesign(null, changes)"
                @pick-variant="pickVariant"
                @compare="blindOpen = true"
                @reset="confirmReset"
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </template>
    </CardContent>

    <RcBlindDialog
      v-model:open="blindOpen"
      :session="session"
      :variant="variant"
      :options="options"
      :playing="playing"
      @use="useBlindChoice"
    />

    <Dialog v-model:open="aboutOpen">
      <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{{ $t("room_correction.about.title") }}</DialogTitle>
          <DialogDescription>
            {{ $t("room_correction.about.subtitle") }}
          </DialogDescription>
        </DialogHeader>
        <RcAboutRoom :view="aboutView" :busy="designing" />
      </DialogContent>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { Check, Info } from "@lucide/vue";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  BlindSound,
  RoomCorrectionOptions,
  RoomCorrectionResult,
  RoomCorrectionSession,
  RoomCorrectionSound,
  RoomCorrectionVariant,
} from "@/composables/room-correction/types";
import { useAdvancedSettings } from "@/composables/room-correction/useAdvancedSettings";
import { useResultPreview } from "@/composables/room-correction/useResultPreview";
import { useRoomCorrectionProfiles } from "@/composables/room-correction/useRoomCorrectionProfiles";
import {
  useResultScreen,
  type ResultScreen,
} from "@/composables/room-correction/useResultScreen";
import { aboutRoomView } from "@/helpers/about_room";
import {
  designOptionKeys,
  withKeptRecordings,
} from "@/helpers/room_correction";
import { api } from "@/plugins/api";
import { PlaybackState } from "@/plugins/api/interfaces";
import { eventbus } from "@/plugins/eventbus";
import { $t } from "@/plugins/i18n";
import RcAboutRoom from "./RcAboutRoom.vue";
import RcAdvancedSettings from "./RcAdvancedSettings.vue";
import RcBlindDialog from "./RcBlindDialog.vue";
import RcBlindRunning from "./RcBlindRunning.vue";
import RcCorrectionSwitch from "./RcCorrectionSwitch.vue";
import RcListen from "./RcListen.vue";
import RcScreenHeader from "./RcScreenHeader.vue";
import RcSoundSetting from "./RcSoundSetting.vue";

const props = defineProps<{
  session: RoomCorrectionSession & { result: RoomCorrectionResult };
  playerName: string;
  // the server designs the result again for a changed sound or option
  designing: boolean;
  // the version On plays, when the user picked another one than the session has selected
  pickedVariant?: RoomCorrectionVariant | null;
  // resolves to false when the server refused the preview
  runPreview: (preview: RoomCorrectionVariant | null) => Promise<boolean>;
}>();
const emit = defineEmits<{
  design: [Partial<RoomCorrectionSound> | null, RoomCorrectionOptions | null];
  save: [];
  discard: [];
  chooseMusic: [variant: RoomCorrectionVariant];
}>();

const TITLES: Record<ResultScreen, string> = {
  listen: "room_correction.result.listen.title",
  adjust: "room_correction.adjust_sound",
};

const { screen, open, back } = useResultScreen();
const { variant, correctionOn, pending, setCorrection, pickVariant } =
  useResultPreview(() => props.session, props.runPreview, props.pickedVariant);
// only an adjust session loads the saved profiles to compare against
const editedProfiles = props.session.profile_id
  ? useRoomCorrectionProfiles(() => props.session.player_id)
  : null;
const blindOpen = ref(false);
const playing = computed(
  () =>
    api.players[props.session.player_id]?.playback_state ===
    PlaybackState.PLAYING,
);
// a running blind block tells no version
const blindRunning = computed(() => props.session.preview === "unknown");
const aboutOpen = ref(false);
const root = useTemplateRef("root");
// changes sent to the server, shown until it has designed them
const pendingSound = ref<Partial<RoomCorrectionSound>>({});
const pendingOptions = ref<RoomCorrectionOptions>({});
let previewAfterDesign = false;

const result = computed(() => props.session.result);
// a pick is heard once the session shows it and tells that its switch is over
const switching = computed(
  () => pending.value || props.session.preview_switching,
);
const adjusting = computed(() => !!props.session.profile_id);
const sound = computed(() => ({
  ...result.value.design.sound,
  ...pendingSound.value,
}));
const options = computed(() => ({
  ...result.value.design.options,
  ...pendingOptions.value,
}));
const {
  changed: changedAdvanced,
  atDefaults,
  reset: resetAdvanced,
} = useAdvancedSettings(
  () => result.value,
  () => options.value,
  variant,
  (changes, next) => {
    const redesigns = Object.keys(changes).length > 0;
    if (redesigns) changeDesign(null, changes);
    if (next === variant.value) return;
    if (!redesigns) return pickVariant(next);
    // the server checks a preview against the design options in force until the redesign ends
    variant.value = next;
    previewAfterDesign = true;
  },
);
const optionKeys = computed(() => designOptionKeys(result.value));
const aboutView = computed(() => aboutRoomView(props.session));

// the saved correction an adjust session changes, so leaving can tell what it drops
const saved = computed(() =>
  editedProfiles?.profiles.value.find(
    (profile) => profile.profile_id === props.session.profile_id,
  ),
);
// without the saved correction to compare against, any change counts
const hasChanges = computed(
  () =>
    !!editedProfiles?.failed.value ||
    (!!saved.value &&
      (variant.value !== saved.value.variant ||
        differs(sound.value, saved.value.sound) ||
        differs(options.value, saved.value.options))),
);

watch(
  () => props.designing,
  (designing) => {
    if (designing) return;
    pendingSound.value = {};
    pendingOptions.value = {};
    if (previewAfterDesign) {
      previewAfterDesign = false;
      pickVariant(variant.value);
    }
  },
);

// the server moves its own selection when a design rules a version out, but knows no pick made while Off plays
watch(
  () => !props.designing && !!result.value.variants[variant.value]?.not_allowed,
  (ruledOut) => {
    if (ruledOut) variant.value = result.value.selected;
  },
  { immediate: true },
);

watch(screen, async () => {
  const element = root.value;
  if (!element) return;
  if (element.getBoundingClientRect().top < 0) {
    element.scrollIntoView?.({ block: "start" });
  }
  // the link that opened the screen went with the one it was on
  await nextTick();
  if (document.activeElement === document.body) {
    element.focus({ preventScroll: true });
  }
});

function changeDesign(
  soundChanges: Partial<RoomCorrectionSound> | null,
  optionChanges: RoomCorrectionOptions | null,
) {
  if (soundChanges) {
    pendingSound.value = { ...pendingSound.value, ...soundChanges };
  }
  if (optionChanges) {
    pendingOptions.value = { ...pendingOptions.value, ...optionChanges };
  }
  emit("design", soundChanges, optionChanges);
}

function useBlindChoice(choice: BlindSound) {
  if (choice.options && Object.keys(choice.options).length) {
    changeDesign(null, choice.options);
  }
  variant.value = choice.variant;
  setCorrection(true);
}

function goBack() {
  if (screen.value !== "listen") back();
  else if (hasChanges.value) confirmDrop(() => emit("discard"));
  else emit("discard");
}

function confirmReset() {
  eventbus.emit("deleteConfirmationDialog", {
    title: $t("room_correction.advanced.reset_title"),
    message: $t("room_correction.advanced.reset_text"),
    confirmLabel: $t("settings.reset_to_defaults"),
    destructive: false,
    onConfirm: resetAdvanced,
  });
}

function confirmDiscard() {
  eventbus.emit("deleteConfirmationDialog", {
    title: $t("room_correction.result.discard_title"),
    message: withKeptRecordings(
      $t("room_correction.result.discard_text"),
      props.session,
    ),
    confirmLabel: $t("room_correction.result.discard"),
    onConfirm: () => emit("discard"),
  });
}

/** Asks before unsaved changes of a saved correction are dropped, then calls `drop`. */
function confirmDrop(drop: () => void | Promise<void>) {
  eventbus.emit("deleteConfirmationDialog", {
    title: $t("room_correction.unsaved.discard_title_adjust"),
    message: $t("room_correction.unsaved.discard_text_adjust"),
    confirmLabel: $t("room_correction.unsaved.discard"),
    onConfirm: drop,
  });
}

function differs<T extends object>(current: T, before: T): boolean {
  return (Object.keys(before) as (keyof T)[]).some(
    (key) => current[key] !== before[key],
  );
}

defineExpose({ variant, hasChanges, confirmDrop });
</script>
