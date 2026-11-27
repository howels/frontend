<template>
  <CardContent
    class="grid justify-items-start gap-4 px-5 pb-5 max-sm:px-4 max-sm:pb-4"
  >
    <p class="text-sm text-muted-foreground">
      {{ $t("room_correction.handover.app_needed") }}
    </p>
    <Button
      as="a"
      variant="outline"
      class="no-underline"
      :href="getExternalLinkUrl(APP_STATUS_URL)"
      target="_blank"
      rel="noopener noreferrer"
    >
      <ExternalLink />
      {{ $t("room_correction.handover.see_when_ready") }}
    </Button>
  </CardContent>
</template>

<script setup lang="ts">
import { ExternalLink } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { getExternalLinkUrl } from "@/helpers/utils";

const APP_STATUS_URL =
  "https://music-assistant.io/room-correction/#what-is-needed";
</script>
