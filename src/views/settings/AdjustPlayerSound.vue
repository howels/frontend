<template>
  <RoomCorrectionWizard
    ref="wizard"
    :key="playerId"
    :player-id="playerId"
    :player-name="player?.name ?? playerId"
    :join-session-id="joinSessionId"
    :resume-session-id="resumeSessionId"
    :edit-profile-id="editProfileId"
    @close="close"
    @minimize="minimize"
    @editing="rememberEdit"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import RoomCorrectionWizard from "@/components/room-correction/RoomCorrectionWizard.vue";
import { minimizedSession } from "@/composables/room-correction/useMinimizedSession";
import { routeScreen } from "@/composables/room-correction/useResultScreen";
import { api } from "@/plugins/api";

const props = defineProps<{ playerId: string }>();

const route = useRoute();
const router = useRouter();
const wizard = useTemplateRef("wizard");

// Escape and the back gesture leave through the router
onBeforeRouteLeave(
  (to) => wizard.value?.confirmLeave(() => leaveTo(to.fullPath)) ?? true,
);

const player = computed(() => api.players[props.playerId]);
const joinSessionId = computed(() =>
  typeof route.query.session === "string" ? route.query.session : undefined,
);
const resumeSessionId = computed(() =>
  typeof route.query.resume === "string" ? route.query.resume : undefined,
);
const editProfileId = computed(() =>
  typeof route.query.edit === "string" ? route.query.edit : undefined,
);

// leaves for the route the wizard held back, once the user confirmed
function leaveTo(path: string) {
  if (router.options.history.state.back === path) router.back();
  else void router.push(path);
}

// a session loaded again opens on Listen, so the screens' history entries match
onMounted(() => {
  if (route.query.screen) {
    const query = { ...route.query };
    delete query.screen;
    void router.replace({ query });
  }
});

function leaveScreens(): Promise<void> {
  if (routeScreen(route) === "listen") return Promise.resolve();
  return new Promise((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
    router.back();
  });
}

// back to this entry opens the minimized session again, not the one the address asked for
async function minimize(sessionId: string, joined: boolean) {
  const edit = minimizedSession.value?.profileId;
  await leaveScreens();
  await router.replace({
    query: joined
      ? { session: sessionId }
      : { resume: sessionId, ...(edit ? { edit } : {}) },
  });
  await router.push("/");
}

// a reload opens the edit session again instead of the stored profile, which would drop its changes
function rememberEdit(sessionId: string) {
  void router.replace({ query: { ...route.query, resume: sessionId } });
}

// the wizard leaves no history entry of its own, so back from the room correction page never opens it again
async function close() {
  await leaveScreens();
  const back = router.options.history.state.back;
  const previous = typeof back === "string" ? router.resolve(back) : null;
  if (
    previous?.name === "playerroomcorrection" &&
    previous.params.playerId === props.playerId
  ) {
    router.back();
  } else {
    void router.replace({
      name: "playerroomcorrection",
      params: { playerId: props.playerId },
    });
  }
}
</script>
