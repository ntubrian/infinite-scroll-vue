<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watchEffect,
} from 'vue'

type FeedItem = {
  id: number
  owner: string
  name: string
  summary: string
  language: string
  stars: number
  updatedLabel: string
  tags: string[]
  accent: string
  velocity: string
}

const PAGE_SIZE = 30
const TOTAL_ITEMS = 720
const OVERSCAN = 6
const LOAD_AHEAD = 10

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

const fullNumber = new Intl.NumberFormat('en-US')

const viewportEl = ref<HTMLElement | null>(null)
const viewportHeight = ref(0)
const viewportWidth = ref(0)
const scrollTop = ref(0)
const items = ref<FeedItem[]>([])
const pagesLoaded = ref(0)
const isLoading = ref(false)

const catalog = createFeedCatalog(TOTAL_ITEMS)

const cardMode = computed(() => {
  if (viewportWidth.value > 0 && viewportWidth.value < 520) {
    return 'mobile'
  }

  if (viewportWidth.value > 0 && viewportWidth.value < 900) {
    return 'compact'
  }

  return 'desktop'
})
const rowHeight = computed(() => {
  if (cardMode.value === 'mobile') {
    return 352
  }

  if (cardMode.value === 'compact') {
    return 272
  }

  return 224
})
const cardHeight = computed(() => rowHeight.value - 20)
const hasMore = computed(() => items.value.length < catalog.length)
const visibleStart = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / rowHeight.value) - OVERSCAN),
)
const visibleCount = computed(() =>
  Math.max(1, Math.ceil(viewportHeight.value / rowHeight.value) + OVERSCAN * 2),
)
const visibleEnd = computed(() =>
  Math.min(items.value.length, visibleStart.value + visibleCount.value),
)
const renderedItems = computed(() => visibleEnd.value - visibleStart.value)
const totalHeight = computed(() => items.value.length * rowHeight.value)
const virtualItems = computed(() =>
  items.value.slice(visibleStart.value, visibleEnd.value).map((item, index) => {
    const position = visibleStart.value + index

    return {
      ...item,
      offsetTop: position * rowHeight.value,
      position: position + 1,
    }
  }),
)
const statusLabel = computed(() => {
  if (isLoading.value) {
    return 'Fetching next page'
  }

  if (hasMore.value) {
    return 'Ready to stream more'
  }

  return 'End of catalog'
})

let resizeObserver: ResizeObserver | null = null
let loadDelay: ReturnType<typeof setTimeout> | null = null

function createFeedCatalog(total: number) {
  const owners = [
    'northstar',
    'harbor',
    'rivet',
    'meridian',
    'signal',
    'atlas',
    'cinder',
    'lattice',
  ]
  const names = [
    'traceboard-ui',
    'queue-keeper',
    'edge-cache',
    'stream-router',
    'ops-canvas',
    'build-lens',
    'deploy-thread',
    'replay-kit',
    'event-capsule',
    'metric-hub',
  ]
  const summaries = [
    'Ranks repository activity into a clean, operator-friendly stream for fast triage.',
    'Keeps release events searchable and stable even when the feed is under sustained load.',
    'Surfaces the highest-signal repository updates first so large teams can move without lag.',
    'Combines issue traffic, deployment movement, and ownership data into a single viewport.',
    'Cuts DOM pressure by rendering only the cards close to the current scroll position.',
    'Turns noisy repository motion into a calm backlog that still feels live and immediate.',
  ]
  const languages = [
    { name: 'TypeScript', accent: '#58c4dc' },
    { name: 'Go', accent: '#8ddf8a' },
    { name: 'Rust', accent: '#f6ad55' },
    { name: 'Vue', accent: '#5fd2b8' },
    { name: 'Node', accent: '#c3df65' },
    { name: 'GraphQL', accent: '#ff8fc7' },
  ]
  const tagSets = [
    ['virtual-list', 'perf'],
    ['feeds', 'ops'],
    ['release', 'telemetry'],
    ['queueing', 'alerts'],
    ['search', 'ranking'],
    ['frontend', 'ux'],
  ]
  const updateWindows = [
    'updated 2m ago',
    'updated 14m ago',
    'updated 39m ago',
    'updated 1h ago',
    'updated today',
    'updated yesterday',
  ]

  return Array.from({ length: total }, (_, index) => {
    const language = languages[index % languages.length]
    const tagPair = tagSets[index % tagSets.length]
    const sequence = Math.floor(index / names.length) + 1

    return {
      id: index + 1,
      owner: owners[index % owners.length],
      name: `${names[index % names.length]}-${sequence}`,
      summary: summaries[index % summaries.length],
      language: language.name,
      stars: 1200 + index * 37 + (index % 5) * 110,
      updatedLabel: updateWindows[index % updateWindows.length],
      tags: [...tagPair, sequence % 2 === 0 ? 'batched' : 'smooth-scroll'],
      accent: language.accent,
      velocity: `+${6 + ((index * 3) % 19)}%`,
    } satisfies FeedItem
  })
}

function updateViewport() {
  const viewport = viewportEl.value

  if (!viewport) {
    return
  }

  viewportHeight.value = viewport.clientHeight
  viewportWidth.value = viewport.clientWidth
  scrollTop.value = viewport.scrollTop
}

function handleScroll() {
  const viewport = viewportEl.value

  if (!viewport) {
    return
  }

  scrollTop.value = viewport.scrollTop
}

function waitForMockRequest(delay = 220) {
  return new Promise<void>((resolve) => {
    loadDelay = window.setTimeout(() => {
      loadDelay = null
      resolve()
    }, delay)
  })
}

async function loadMore() {
  if (isLoading.value || !hasMore.value) {
    return
  }

  isLoading.value = true
  await waitForMockRequest()

  const nextCount = Math.min(catalog.length, items.value.length + PAGE_SIZE)

  items.value = catalog.slice(0, nextCount)
  pagesLoaded.value = Math.ceil(nextCount / PAGE_SIZE)
  isLoading.value = false

  await nextTick()
  updateViewport()
}

function formatCompact(value: number) {
  return compactNumber.format(value)
}

function formatFull(value: number) {
  return fullNumber.format(value)
}

watchEffect(() => {
  if (!viewportHeight.value || isLoading.value || !hasMore.value) {
    return
  }

  if (visibleEnd.value >= items.value.length - LOAD_AHEAD) {
    void loadMore()
  }
})

onMounted(() => {
  updateViewport()

  const viewport = viewportEl.value

  if (!viewport) {
    return
  }

  resizeObserver = new ResizeObserver(() => {
    updateViewport()
  })

  resizeObserver.observe(viewport)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()

  if (loadDelay !== null) {
    clearTimeout(loadDelay)
  }
})
</script>

<template>
  <main class="app-shell">
    <section class="hero-panel">
      <div class="hero-copy">
        <p class="eyebrow">Vue 3 + TypeScript</p>
        <h1>Infinite scroll with a virtual list.</h1>
        <p class="lede">
          This feed only mounts the rows inside the viewport and a small overscan
          buffer. As you approach the end of the loaded slice, the next page is
          fetched and appended without blowing up the DOM.
        </p>
      </div>

      <dl class="metric-strip">
        <div class="metric-card">
          <dt>Loaded rows</dt>
          <dd>{{ formatFull(items.length) }}</dd>
          <p>of {{ formatFull(catalog.length) }} generated entries</p>
        </div>
        <div class="metric-card">
          <dt>Mounted now</dt>
          <dd>{{ renderedItems }}</dd>
          <p>current DOM nodes in the render window</p>
        </div>
        <div class="metric-card">
          <dt>Pages loaded</dt>
          <dd>{{ pagesLoaded }}</dd>
          <p>{{ PAGE_SIZE }} rows per request</p>
        </div>
        <div class="metric-card">
          <dt>Overscan buffer</dt>
          <dd>{{ OVERSCAN }}</dd>
          <p>rows above and below the viewport</p>
        </div>
      </dl>
    </section>

    <section class="workspace">
      <aside class="inspector-panel">
        <p class="panel-kicker">Implementation notes</p>
        <h2>How this stays smooth</h2>
        <ul class="rule-list">
          <li>
            Fixed-height rows keep the virtual math cheap and predictable while
            the viewport scrolls.
          </li>
          <li>
            The render window is derived from <code>scrollTop</code>,
            <code>clientHeight</code>, and a small overscan margin.
          </li>
          <li>
            When the visible tail nears the loaded tail, the next page is
            appended and the total spacer height grows.
          </li>
        </ul>

        <div class="tech-grid">
          <div>
            <span>Row height</span>
            <strong>{{ rowHeight }}px</strong>
          </div>
          <div>
            <span>Range</span>
            <strong>{{ visibleStart + 1 }}-{{ visibleEnd }}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{{ statusLabel }}</strong>
          </div>
          <div>
            <span>Viewport</span>
            <strong>{{ Math.round(viewportHeight) }}px</strong>
          </div>
        </div>
      </aside>

      <section class="feed-panel">
        <header class="feed-header">
          <div>
            <p class="panel-kicker">Repository activity</p>
            <h2>Virtualized stream</h2>
          </div>

          <div class="status-pill" :class="{ busy: isLoading }">
            <span class="status-dot"></span>
            {{ statusLabel }}
          </div>
        </header>

        <div
          ref="viewportEl"
          class="feed-viewport"
          :class="cardMode"
          role="feed"
          tabindex="0"
          aria-label="Virtualized repository activity stream"
          :aria-busy="isLoading"
          :style="{
            '--card-height': `${cardHeight}px`,
          }"
          @scroll="handleScroll"
        >
          <div class="feed-spacer" :style="{ height: `${totalHeight}px` }">
            <article
              v-for="item in virtualItems"
              :key="item.id"
              class="feed-card"
              :style="{
                transform: `translateY(${item.offsetTop}px)`,
                '--card-accent': item.accent,
              }"
              :aria-posinset="item.position"
              :aria-setsize="catalog.length"
            >
              <header class="card-head">
                <div>
                  <p class="repo-owner">{{ item.owner }}</p>
                  <h3 class="repo-name">{{ item.name }}</h3>
                </div>

                <span class="trend-pill">{{ item.velocity }}</span>
              </header>

              <p class="repo-summary">{{ item.summary }}</p>

              <footer class="card-footer">
                <div class="repo-meta">
                  <span class="meta-pill">
                    <span
                      class="meta-dot"
                      :style="{ backgroundColor: item.accent }"
                    ></span>
                    {{ item.language }}
                  </span>
                  <span class="meta-pill">{{ formatCompact(item.stars) }} stars</span>
                  <span class="meta-pill">{{ item.updatedLabel }}</span>
                </div>

                <ul class="repo-tags">
                  <li v-for="tag in item.tags" :key="tag">{{ tag }}</li>
                </ul>
              </footer>
            </article>
          </div>
        </div>

        <footer class="feed-footer">
          <span>
            Rendering {{ renderedItems }} cards from rows
            {{ visibleStart + 1 }} through {{ visibleEnd }}.
          </span>
          <span v-if="isLoading">Loading the next slice...</span>
          <span v-else-if="hasMore">Scroll deeper to fetch more rows.</span>
          <span v-else>All {{ formatFull(catalog.length) }} rows are loaded.</span>
        </footer>
      </section>
    </section>
  </main>
</template>
