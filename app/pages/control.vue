<template>
  <div class="flex min-h-dvh flex-col">
    <!-- On small screens the title row scrolls away and only what is needed while counting stays. -->
    <header class="on-cobalt sticky top-0 z-40 bg-cobalt-800 pt-[env(safe-area-inset-top)] text-white max-sm:-top-16 [@media(max-height:500px)]:-top-16">
      <div class="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
        <h1 class="min-w-0 flex-1 truncate font-display text-2xl">Puffertracker</h1>
        <p class="text-lg font-semibold">{{ t('stats.puffers', { n: n(store.totalCount) }, store.totalCount) }}</p>
        <button class="-mr-2 grid h-12 w-12 place-items-center rounded-full hover:bg-cobalt-600" :aria-label="t('menu.title')" @click="dialog = 'menu'">
          <AppIcon name="menu" />
        </button>
      </div>

      <p v-if="store.isOffline" class="bg-danger px-4 py-2 text-center font-semibold" role="alert">{{ t('error.offline') }}</p>

      <div v-if="store.config.isFrozen" class="bg-puffer-300 text-cobalt-900">
        <div class="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2">
          <p class="font-semibold">{{ t('frozen.notice') }}</p>
          <button class="min-h-11 shrink-0 rounded-full bg-cobalt-800 px-4 font-semibold text-white" @click="attempt(() => store.setFrozen(false))">
            {{ t('frozen.resume') }}
          </button>
        </div>
      </div>
      <div v-else-if="store.isFromEarlier" class="bg-puffer-300 text-cobalt-900">
        <div class="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2">
          <p class="font-semibold">{{ t('leftOver.notice', { date: d(store.clockAt, { dateStyle: 'medium' }) }) }}</p>
          <button class="min-h-11 shrink-0 rounded-full bg-cobalt-800 px-4 font-semibold text-white" @click="dialog = 'newRound'">
            {{ t('newRound.open') }}
          </button>
        </div>
      </div>
      <p v-else-if="isMoving" class="bg-puffer-300 px-4 py-3 text-center font-semibold text-cobalt-900" aria-live="polite">
        {{ picked ? t('move.pickSeat', { name: picked.name }) : t('move.pickGuest') }}
      </p>
      <div v-else-if="next.length" class="bg-cobalt-700">
        <div class="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5">
          <h2 class="shrink-0 font-semibold">
            <span class="sm:hidden">{{ t('next.short') }}</span>
            <span class="max-sm:hidden">{{ t('next.title') }}</span>
          </h2>
          <ol class="flex min-w-0 flex-1 gap-1 sm:gap-3">
            <li v-for="({ guest, waitingMs }, index) in next" :key="guest.id" class="min-w-0" :class="{ 'shrink-0 max-w-[45%]': index === 0 }">
              <button
                class="flex min-h-11 w-full items-center gap-1.5 rounded-full px-2 hover:bg-cobalt-600"
                :aria-label="t('next.show', { name: guest.name })"
                @click="showGuest(guest.id)"
              >
                <span
                  class="grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-bold leading-none text-cobalt-900"
                  :class="index === 0 ? 'bg-puffer-300' : 'bg-white'"
                >{{ index + 1 }}</span>
                <span class="truncate text-lg font-semibold">{{ guest.name }}</span>
                <span v-if="store.totalCount" class="shrink-0 text-cobalt-300 max-lg:hidden">{{ t('next.waiting', { time: duration(waitingMs) }) }}</span>
              </button>
            </li>
          </ol>
        </div>
      </div>
    </header>

    <main class="mx-auto flex w-full max-w-7xl flex-1 flex-col px-2 py-3 sm:px-4">
      <div v-if="!store.isLoaded" class="m-auto flex flex-col items-center gap-4 p-6 text-center text-lg">
        <p>{{ store.loadFailed ? t('error.loadFailed') : t('loading') }}</p>
        <button v-if="store.loadFailed" class="button button-primary" @click="store.refresh()">{{ t('error.tryAgain') }}</button>
      </div>

      <div v-else-if="store.guests.length === 0" class="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center">
        <GuestPlate seed="empty" class="w-32" />
        <h2 class="mt-2 font-display text-3xl text-cobalt-800">{{ t('empty.title') }}</h2>
        <p class="mb-3 text-lg">{{ t('empty.text') }}</p>
        <button class="button button-primary w-full" @click="dialog = 'add'"><AppIcon name="plus" />{{ t('addGuest.open') }}</button>
        <button class="button w-full bg-enamel text-cobalt-800 hover:bg-enamel-line" @click="attempt(() => store.addGuests(REGULARS))">
          {{ t('empty.addRegulars', { n: REGULARS.length }) }}
        </button>
      </div>

      <SeatPlan
        v-else-if="isMoving"
        v-model:picked-id="pickedId"
        :guests="store.guests"
        @move="(id, seat) => attempt(() => store.moveGuest(id, seat))"
      />

      <div v-else class="table-grid gap-x-1 gap-y-1.5 landscape:gap-y-5">
        <SeatCell
          v-for="guest in store.guests"
          :id="`guest-${guest.id}`"
          :key="guest.id"
          :guest="guest"
          :now="store.now"
          :place="places.get(guest.id)"
          :disabled="store.config.isFrozen"
          :style="{ '--pair': Math.floor(guest.seat / 2) + 1, '--side': guest.seat % 2 + 1 }"
          @add="addPuffer(guest)"
          @remove="removePuffer(guest)"
          @options="openGuest(guest.id)"
        />
      </div>
    </main>

    <footer v-if="store.guests.length" class="sticky bottom-0 [@media(max-height:500px)]:static z-30 border-t-2 border-enamel-line bg-enamel-tint pb-[env(safe-area-inset-bottom)]">
      <div class="mx-auto flex max-w-7xl gap-3 px-4 py-2.5 sm:justify-center">
        <button v-if="isMoving" class="button button-primary flex-1 sm:max-w-xs" @click="isMoving = false">{{ t('move.done') }}</button>
        <template v-else>
          <button class="button min-w-0 flex-1 bg-enamel px-3 text-cobalt-800 hover:bg-enamel-line sm:max-w-xs" @click="dialog = 'add'">
            <AppIcon name="plus" />{{ t('addGuest.open') }}
          </button>
          <button class="button min-w-0 flex-1 bg-enamel px-3 text-cobalt-800 hover:bg-enamel-line sm:max-w-xs" @click="startMoving">
            <AppIcon name="swap" />{{ t('move.start') }}
          </button>
        </template>
      </div>
    </footer>

    <AddGuestDialog v-if="dialog === 'add'" @close="dialog = null" />
    <MenuDialog v-if="dialog === 'menu' || dialog === 'newRound'" :start-new-round="dialog === 'newRound'" @close="dialog = null" />
    <GuestDialog v-if="dialog === 'guest' && openedGuest" :guest="openedGuest" @close="dialog = null" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useKeepAwake } from '~/composables/useKeepAwake'
import { useSaveErrors } from '~/composables/useSaveErrors'
import { useTimeText } from '~/composables/useTimeText'
import { useToast } from '~/composables/useToast'
import { useEventStore } from '~/stores/event'
import { newLogId } from '~/utils/contest'
import type { Guest } from '~/utils/contest'
import { REGULARS } from '~/utils/regulars'

const { t, n, d } = useI18n()
const { duration } = useTimeText()
const { show } = useToast()
const store = useEventStore()
const attempt = useSaveErrors()
useKeepAwake()

const dialog = ref<'add' | 'menu' | 'newRound' | 'guest' | null>(null)
const openedId = ref<string | null>(null)
const openedGuest = computed(() => store.guests.find(guest => guest.id === openedId.value))

const next = computed(() => store.suggestions.slice(0, 3))
const places = computed(() => new Map(next.value.map(({ guest }, index) => [guest.id, index + 1])))

const isMoving = ref(false)
const pickedId = ref<string | null>(null)
const picked = computed(() => store.guests.find(guest => guest.id === pickedId.value))

function openGuest(id: string) {
  openedId.value = id
  dialog.value = 'guest'
}

function startMoving() {
  pickedId.value = null
  isMoving.value = true
}

async function addPuffer(guest: Guest) {
  navigator.vibrate?.(20)
  const id = newLogId()
  show(t('toast.counted', { name: guest.name, n: guest.count + 1 }), {
    action: { label: t('toast.undo'), run: () => attempt(() => store.removePuffer(id)) },
  })
  await attempt(() => store.addPuffer(guest.id, id), t('error.pufferNotSaved', { name: guest.name }))
}

async function removePuffer(guest: Guest) {
  if (await attempt(() => store.removeLastPuffer(guest.id))) show(t('toast.takenBack', { name: guest.name }))
}

async function showGuest(id: string) {
  await nextTick()
  const cell = document.getElementById(`guest-${id}`)
  cell?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  cell?.querySelector('button')?.focus({ preventScroll: true })
}
</script>
