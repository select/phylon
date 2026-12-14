<script setup lang="ts">
import { computed, nextTick, ref } from '#imports'
import { onClickOutside, useEventListener } from '@vueuse/core'
import type { SortDir } from '#shared/types/genomes'

export type BarScale = 'log' | 'linear'

export interface ExtraSort {
  key: string
  label: string
  /** Classes for the small color swatch shown next to the label. */
  dotClass?: string
}

const props = withDefaults(
  defineProps<{
    label: string
    icon: string
    /** Whether this column is the active sort column. */
    sorted: boolean
    dir: SortDir
    /** Show the header dropdown with a "hide empty values" filter. */
    nullable?: boolean
    /** Whether rows with empty values for this column are filtered out. */
    notNull?: boolean
    /** Filter enforced by the current view (cannot be toggled off). */
    notNullLocked?: boolean
    notNullLockedReason?: string
    align?: 'start' | 'center'
    /** Additional sort keys offered in the dropdown (e.g. genome sub-parts). */
    extraSorts?: ExtraSort[]
    /** Currently active sort key, used to highlight an active extra sort. */
    activeSortKey?: string
    /** Bar scale for this column; when set, the menu offers a Log/Linear switch. */
    scale?: BarScale
  }>(),
  {
    nullable: false,
    notNull: false,
    notNullLocked: false,
    notNullLockedReason: 'Required by the current view',
    align: 'start',
    extraSorts: () => [],
    activeSortKey: undefined,
    scale: undefined,
  }
)

const emit = defineEmits<{
  sort: []
  'sort-dir': [dir: SortDir]
  'update:notNull': [value: boolean]
  'sort-by': [key: string]
  'update:scale': [value: BarScale]
}>()

const open = ref(false)
const triggerEl = ref<HTMLElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const menuPos = ref({ top: 0, left: 0 })

const MENU_WIDTH = 192

const filterActive = computed(() => props.notNull || props.notNullLocked)
const hasMenu = computed(
  () => props.nullable || props.extraSorts.length > 0 || props.scale !== undefined
)

const SORT_DIR_OPTIONS: { value: SortDir; label: string; title: string; icon: string }[] = [
  {
    value: 'asc',
    label: 'Asc',
    title: 'Sort ascending',
    icon: 'i-mdi-filter-variant -scale-y-100',
  },
  {
    value: 'desc',
    label: 'Desc',
    title: 'Sort descending',
    icon: 'i-mdi-filter-variant',
  },
]

const SCALE_OPTIONS: { value: BarScale; label: string; short: string }[] = [
  { value: 'log', label: 'Log₁₀', short: 'log' },
  { value: 'linear', label: 'Linear', short: 'lin' },
]
const scaleShort = computed(() => SCALE_OPTIONS.find(o => o.value === props.scale)?.short ?? '')
const activeExtra = computed(
  () => props.extraSorts.find(item => item.key === props.activeSortKey) ?? null
)

function updateMenuPos() {
  const el = triggerEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const maxLeft = window.innerWidth - MENU_WIDTH - 8
  menuPos.value = {
    top: rect.bottom + 4,
    left: Math.max(8, Math.min(rect.left, maxLeft)),
  }
}

async function toggleMenu() {
  if (open.value) {
    open.value = false
    return
  }
  updateMenuPos()
  open.value = true
  await nextTick()
  menuEl.value?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
}

function close() {
  open.value = false
}

onClickOutside(menuEl, close, { ignore: [triggerEl] })
useEventListener('keydown', (event: KeyboardEvent) => {
  if (open.value && event.key === 'Escape') {
    close()
    triggerEl.value?.focus()
  }
})
// The menu is fixed-positioned, so close it when the table (or page) scrolls or resizes.
useEventListener('scroll', close, { capture: true, passive: true })
useEventListener('resize', close, { passive: true })

function selectSortDir(dir: SortDir) {
  emit('sort-dir', dir)
  close()
}

function selectExtraSort(key: string) {
  emit('sort-by', key)
  close()
}

function toggleNotNull() {
  if (props.notNullLocked) return
  emit('update:notNull', !props.notNull)
}
</script>

<template>
  <div
    class="inline-flex items-center gap-0.5"
    :class="align === 'center' ? 'justify-center' : 'justify-start'"
  >
    <button
      ref="triggerEl"
      type="button"
      class="group inline-flex cursor-pointer items-center gap-1 rounded hover:text-theme-text"
      :class="open ? 'text-theme-text' : ''"
      :title="
        hasMenu
          ? filterActive
            ? `${label} column options (empty values hidden)`
            : `${label} column options`
          : `Sort by ${label}`
      "
      :aria-haspopup="hasMenu ? 'menu' : undefined"
      :aria-expanded="hasMenu ? open : undefined"
      @click.stop="hasMenu ? toggleMenu() : emit('sort')"
    >
      <span :class="icon" aria-hidden="true" />{{ label }}
      <span
        v-if="activeExtra"
        class="inline-block size-2 shrink-0"
        :class="activeExtra.dotClass"
        :title="`Sorted by ${activeExtra.label}`"
        aria-hidden="true"
      />
      <span
        v-if="sorted || activeExtra"
        :class="dir === 'asc' ? 'i-mdi-filter-variant -scale-y-100' : 'i-mdi-filter-variant'"
        class="size-4 shrink-0 text-theme-accent"
        aria-hidden="true"
      />
      <span
        v-if="scale"
        class="rounded bg-theme-hover px-1 py-px font-mono text-[9px] font-normal normal-case leading-none text-theme-textmuted"
        :title="`Bar scale: ${scale === 'log' ? 'Log₁₀' : 'Linear'}`"
      >
        {{ scaleShort }}
      </span>
      <span
        v-if="hasMenu"
        :class="[
          filterActive ? 'i-mdi-filter text-theme-accent' : 'i-mdi-chevron-down',
          !filterActive && !open ? 'text-theme-textmuted/70 group-hover:text-theme-text' : '',
        ]"
        class="size-3 shrink-0"
        aria-hidden="true"
      />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="menuEl"
        role="menu"
        class="fixed z-50 rounded-lg border border-theme-border bg-theme-background p-1.5 text-left text-xs font-normal normal-case tracking-normal text-theme-text shadow-lg"
        :style="{ top: `${menuPos.top}px`, left: `${menuPos.left}px`, width: `${MENU_WIDTH}px` }"
      >
        <div class="px-1.5 py-0.5 text-[11px] font-semibold text-theme-text">{{ label }}</div>
        <div class="flex items-center justify-between gap-2 px-1.5 py-0.5">
          <span class="text-[10px] font-medium uppercase text-theme-textmuted">Sort</span>
          <div
            class="inline-flex shrink-0 rounded-md border border-theme-border bg-theme-surface p-0.5 text-[11px]"
            role="group"
            :aria-label="`Sort by ${label}`"
          >
            <button
              v-for="opt in SORT_DIR_OPTIONS"
              :key="opt.value"
              type="button"
              role="menuitemradio"
              :aria-checked="sorted && dir === opt.value"
              :title="opt.title"
              class="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors"
              :class="
                sorted && dir === opt.value
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              @click="selectSortDir(opt.value)"
            >
              <span
                :class="[opt.icon, sorted && dir === opt.value ? 'text-theme-accent' : '']"
                class="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ opt.label }}
            </button>
          </div>
        </div>
        <template v-if="extraSorts.length > 0">
          <div class="my-1 border-t border-theme-border" />
          <div class="px-1.5 py-0.5 text-[10px] font-medium uppercase text-theme-textmuted">
            Sort by part
          </div>
          <button
            v-for="item in extraSorts"
            :key="item.key"
            type="button"
            role="menuitemradio"
            :aria-checked="activeSortKey === item.key"
            class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition-colors hover:bg-theme-hover"
            :class="activeSortKey === item.key ? 'font-medium' : ''"
            @click="selectExtraSort(item.key)"
          >
            <span class="flex size-3.5 shrink-0 items-center justify-center">
              <span v-if="item.dotClass" class="inline-block size-2" :class="item.dotClass" />
            </span>
            <span class="flex-1 truncate">{{ item.label }}</span>
            <span
              v-if="activeSortKey === item.key"
              :class="dir === 'asc' ? 'i-mdi-filter-variant -scale-y-100' : 'i-mdi-filter-variant'"
              class="size-3 shrink-0 text-theme-accent"
            />
          </button>
        </template>
        <template v-if="scale">
          <div class="my-1 border-t border-theme-border" />
          <div class="flex items-center justify-between gap-2 px-1.5 py-0.5">
            <span class="text-[10px] font-medium uppercase text-theme-textmuted">Bar scale</span>
            <div
              class="inline-flex shrink-0 rounded-md border border-theme-border bg-theme-surface p-0.5 text-[11px]"
              role="group"
              :aria-label="`${label} bar scale`"
            >
              <button
                v-for="opt in SCALE_OPTIONS"
                :key="opt.value"
                type="button"
                role="menuitemradio"
                :aria-checked="scale === opt.value"
                class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
                :class="
                  scale === opt.value
                    ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                    : 'text-theme-textmuted hover:text-theme-text'
                "
                @click="emit('update:scale', opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>
        </template>
        <div v-if="nullable" class="my-1 border-t border-theme-border" />
        <button
          v-if="nullable"
          type="button"
          role="menuitemcheckbox"
          :aria-checked="filterActive"
          :disabled="notNullLocked"
          :title="notNullLocked ? notNullLockedReason : undefined"
          class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition-colors"
          :class="
            notNullLocked
              ? 'cursor-default text-theme-textmuted'
              : 'cursor-pointer hover:bg-theme-hover'
          "
          @click="toggleNotNull"
        >
          <span
            :class="
              filterActive
                ? 'i-mdi-checkbox-marked text-theme-accent'
                : 'i-mdi-checkbox-blank-outline text-theme-textmuted'
            "
            class="size-3.5 shrink-0"
          />
          <span class="flex-1">Hide empty values</span>
          <span
            v-if="notNullLocked"
            class="i-mdi-lock-outline size-3.5 shrink-0 text-theme-textmuted/60"
          />
        </button>
      </div>
    </Teleport>
  </div>
</template>
