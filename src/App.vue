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
  badgeLabel: string
  url: string
}

type VirtualFeedRow = {
  key: string
  item: FeedItem | null
  offsetTop: number
  position: number
  accent: string
}

type GitHubRepo = {
  id: number
  name: string
  description: string | null
  language: string | null
  stargazers_count: number
  forks_count: number
  updated_at: string
  pushed_at: string
  archived: boolean
  fork: boolean
  private: boolean
  visibility?: string
  topics?: string[]
  html_url: string
  owner: {
    login: string
  }
}

type GitHubUserProfile = {
  login: string
  public_repos: number
}

const PAGE_SIZE = 30
const OVERSCAN = 6
const LOAD_AHEAD = 10
const CACHE_PAGE_RADIUS = 2
const GITHUB_API_BASE = 'https://api.github.com'
const GITHUB_API_VERSION = '2022-11-28'
const githubUsername = (import.meta.env.VITE_GITHUB_USERNAME ?? '').trim()

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

const fullNumber = new Intl.NumberFormat('en-US')
const relativeTimeFormatter = new Intl.RelativeTimeFormat('en-US', {
  numeric: 'auto',
})
const relativeTimeIntervals: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 1000 * 60 * 60 * 24 * 365],
  ['month', 1000 * 60 * 60 * 24 * 30],
  ['week', 1000 * 60 * 60 * 24 * 7],
  ['day', 1000 * 60 * 60 * 24],
  ['hour', 1000 * 60 * 60],
  ['minute', 1000 * 60],
  ['second', 1000],
]
const accentPalette = [
  '#58c4dc',
  '#8ddf8a',
  '#f6ad55',
  '#5fd2b8',
  '#c3df65',
  '#ff8fc7',
  '#79b8ff',
  '#a5b4fc',
]
const languageAccents = new Map<string, string>([
  ['TypeScript', '#58c4dc'],
  ['JavaScript', '#f6d365'],
  ['Vue', '#5fd2b8'],
  ['Go', '#8ddf8a'],
  ['Rust', '#f6ad55'],
  ['GraphQL', '#ff8fc7'],
  ['Python', '#7dd3fc'],
  ['CSS', '#79b8ff'],
  ['HTML', '#f59e0b'],
  ['Shell', '#c3df65'],
  ['Node', '#c3df65'],
])

const viewportEl = ref<HTMLElement | null>(null)
const viewportHeight = ref(0)
const viewportWidth = ref(0)
const scrollTop = ref(0)
const pageCache = ref(new Map<number, FeedItem[]>())
const totalRepoCount = ref(0)
const isLoading = ref(false)
const errorMessage = ref<string | null>(null)
const sourceProfile = ref<GitHubUserProfile | null>(null)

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
const hasConfiguredUsername = computed(() => githubUsername.length > 0)
const totalRows = computed(() => totalRepoCount.value)
const totalPages = computed(() => Math.ceil(totalRows.value / PAGE_SIZE))
const visibleStart = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / rowHeight.value) - OVERSCAN),
)
const visibleCount = computed(() =>
  Math.max(1, Math.ceil(viewportHeight.value / rowHeight.value) + OVERSCAN * 2),
)
const visibleEnd = computed(() =>
  Math.min(totalRows.value, visibleStart.value + visibleCount.value),
)
const prefetchEnd = computed(() =>
  Math.min(totalRows.value, visibleEnd.value + LOAD_AHEAD),
)
const renderRangeStart = computed(() =>
  totalRows.value === 0 ? 0 : visibleStart.value + 1,
)
const renderedItems = computed(() => visibleEnd.value - visibleStart.value)
const totalHeight = computed(() => totalRows.value * rowHeight.value)
const cachedPageCount = computed(() => pageCache.value.size)
const cachedRowCount = computed(() =>
  Array.from(pageCache.value.values()).reduce((sum, pageItems) => {
    return sum + pageItems.length
  }, 0),
)
const hasMore = computed(() => totalRows.value > 0 && visibleEnd.value < totalRows.value)
const requestedPages = computed(() => {
  if (totalRows.value === 0) {
    return []
  }

  const startPage = pageForIndex(visibleStart.value)
  const endPage = pageForIndex(Math.max(0, prefetchEnd.value - 1))

  return range(startPage, endPage)
})
const cacheWindowPages = computed(() => {
  if (requestedPages.value.length === 0) {
    return []
  }

  const firstPage = requestedPages.value[0]
  const lastPage = requestedPages.value[requestedPages.value.length - 1]
  const keepStart = Math.max(1, firstPage - CACHE_PAGE_RADIUS)
  const keepEnd = Math.min(totalPages.value, lastPage + CACHE_PAGE_RADIUS)

  return range(keepStart, keepEnd)
})
const virtualRows = computed<VirtualFeedRow[]>(() => {
  const rowCount = Math.max(0, visibleEnd.value - visibleStart.value)

  return Array.from({ length: rowCount }, (_, offset) => {
    const index = visibleStart.value + offset
    const item = getCachedItem(index)

    return {
      key: item ? `${item.id}` : `placeholder-${index}`,
      item,
      offsetTop: index * rowHeight.value,
      position: index + 1,
      accent: item?.accent ?? '#33566c',
    }
  })
})
const showFeedPlaceholder = computed(() => {
  if (!hasConfiguredUsername.value) {
    return true
  }

  if (cachedRowCount.value === 0 && errorMessage.value) {
    return true
  }

  return cachedRowCount.value === 0 && totalRows.value === 0
})
const heroLede = computed(() => {
  if (!hasConfiguredUsername.value) {
    return 'Set VITE_GITHUB_USERNAME in .env.local to replace the placeholder feed with your public GitHub repositories while keeping the list virtualized.'
  }

  return `This feed streams ${githubUsername}'s public GitHub repositories through a page cache. Only nearby pages stay in memory, and only the cards inside the viewport plus a small overscan buffer are mounted at once.`
})
const sourceLabel = computed(() => {
  return (sourceProfile.value?.login ?? githubUsername) || 'GitHub'
})
const statusLabel = computed(() => {
  if (!hasConfiguredUsername.value) {
    return 'Add VITE_GITHUB_USERNAME'
  }

  if (errorMessage.value && cachedRowCount.value === 0) {
    return 'GitHub fetch failed'
  }

  if (errorMessage.value) {
    return 'Page cache stalled'
  }

  if (isLoading.value && cachedRowCount.value === 0) {
    return 'Loading repositories'
  }

  if (isLoading.value) {
    return 'Hydrating page cache'
  }

  if (totalRows.value === 0) {
    return 'No repositories found'
  }

  if (hasMore.value) {
    return 'Ready to stream more'
  }

  return 'Reached list end'
})
const footerMessage = computed(() => {
  if (!hasConfiguredUsername.value) {
    return 'Set VITE_GITHUB_USERNAME to start syncing your public repos.'
  }

  if (errorMessage.value && cachedRowCount.value === 0) {
    return errorMessage.value
  }

  if (errorMessage.value) {
    return `${errorMessage.value} Retry to rehydrate the missing pages.`
  }

  if (isLoading.value && cachedRowCount.value === 0) {
    return `Syncing public repositories from ${sourceLabel.value}.`
  }

  if (isLoading.value) {
    return 'Caching nearby GitHub pages for the current viewport.'
  }

  if (hasMore.value) {
    return 'Scroll deeper to fetch and cache more repo pages.'
  }

  if (totalRows.value > 0) {
    return 'Reached the end of the repo list. Scrolling back will rehydrate evicted pages.'
  }

  return `${sourceLabel.value} does not have any public repositories to display yet.`
})
const placeholderTitle = computed(() => {
  if (!hasConfiguredUsername.value) {
    return 'Configure a GitHub account'
  }

  if (errorMessage.value) {
    return 'GitHub fetch failed'
  }

  if (isLoading.value) {
    return 'Syncing repository feed'
  }

  return 'No repositories to display'
})
const placeholderMessage = computed(() => {
  if (!hasConfiguredUsername.value) {
    return 'Create a .env.local file and set VITE_GITHUB_USERNAME to the GitHub handle whose public repositories you want to stream.'
  }

  if (errorMessage.value) {
    return errorMessage.value
  }

  if (isLoading.value) {
    return `Pulling the first GitHub page for ${githubUsername}.`
  }

  return `${sourceLabel.value} did not return any public repositories from the GitHub API.`
})

let resizeObserver: ResizeObserver | null = null
const pendingRequests = new Set<AbortController>()

function range(start: number, end: number) {
  if (end < start) {
    return []
  }

  return Array.from({ length: end - start + 1 }, (_, index) => start + index)
}

function pageForIndex(index: number) {
  return Math.floor(index / PAGE_SIZE) + 1
}

function getCachedItem(index: number) {
  const page = pageForIndex(index)
  const pageItems = pageCache.value.get(page)

  return pageItems?.[index % PAGE_SIZE] ?? null
}

function hashValue(value: string) {
  return value.split('').reduce((hash, char) => {
    return (hash * 31 + char.charCodeAt(0)) >>> 0
  }, 7)
}

function getLanguageAccent(language: string | null) {
  if (language && languageAccents.has(language)) {
    return languageAccents.get(language) ?? accentPalette[0]
  }

  if (!language) {
    return accentPalette[0]
  }

  return accentPalette[hashValue(language) % accentPalette.length]
}

function shortenLabel(value: string, maxLength = 18) {
  if (value.length <= maxLength) {
    return value
  }

  return `${value.slice(0, maxLength - 1)}…`
}

function formatRelativeTime(timestamp: string) {
  const deltaMs = Date.parse(timestamp) - Date.now()

  for (const [unit, unitMs] of relativeTimeIntervals) {
    if (Math.abs(deltaMs) >= unitMs || unit === 'second') {
      return relativeTimeFormatter.format(Math.round(deltaMs / unitMs), unit)
    }
  }

  return relativeTimeFormatter.format(0, 'second')
}

function buildRepoTags(repo: GitHubRepo) {
  const topicTags = (repo.topics ?? []).map((topic) => shortenLabel(topic))
  const fallbackTags = [
    repo.fork ? 'fork' : 'source',
    repo.archived ? 'archived' : 'active',
    repo.visibility ? shortenLabel(repo.visibility) : repo.private ? 'private' : 'public',
  ]

  return Array.from(new Set([...topicTags, ...fallbackTags])).slice(0, 3)
}

function buildRepoBadge(repo: GitHubRepo) {
  if (repo.archived) {
    return 'Archived'
  }

  if (repo.private) {
    return 'Private'
  }

  if (repo.fork) {
    return 'Fork'
  }

  return `${formatCompact(repo.forks_count)} forks`
}

function mapRepoToFeedItem(repo: GitHubRepo): FeedItem {
  return {
    id: repo.id,
    owner: repo.owner.login,
    name: repo.name,
    summary: repo.description?.trim() || 'No description provided for this repository yet.',
    language: repo.language ?? 'Unknown',
    stars: repo.stargazers_count,
    updatedLabel: `updated ${formatRelativeTime(repo.pushed_at || repo.updated_at)}`,
    tags: buildRepoTags(repo),
    accent: getLanguageAccent(repo.language),
    badgeLabel: buildRepoBadge(repo),
    url: repo.html_url,
  }
}

function replacePageCache(nextCache: Map<number, FeedItem[]>) {
  pageCache.value = nextCache
}

function prunePageCache() {
  if (cacheWindowPages.value.length === 0 || pageCache.value.size === 0) {
    return
  }

  const keepPages = new Set(cacheWindowPages.value)
  const nextCache = new Map<number, FeedItem[]>()

  for (const [page, pageItems] of pageCache.value) {
    if (keepPages.has(page)) {
      nextCache.set(page, pageItems)
    }
  }

  if (nextCache.size !== pageCache.value.size) {
    replacePageCache(nextCache)
  }
}

function createGitHubError(status: number, message: string) {
  const error = new Error(message) as Error & { status: number }
  error.status = status
  return error
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

function toErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  return 'Unable to load repositories from GitHub right now.'
}

async function fetchGitHubJson<T>(pathname: string) {
  const controller = new AbortController()
  pendingRequests.add(controller)

  try {
    const response = await fetch(`${GITHUB_API_BASE}${pathname}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
      signal: controller.signal,
    })

    if (!response.ok) {
      if (response.status === 404) {
        throw createGitHubError(404, `GitHub account "${githubUsername}" was not found.`)
      }

      if (response.status === 403) {
        throw createGitHubError(
          403,
          'GitHub API rate limit reached. Try again later or fetch private repos through a server-side proxy.',
        )
      }

      throw createGitHubError(response.status, `GitHub API returned ${response.status}.`)
    }

    return (await response.json()) as T
  } finally {
    pendingRequests.delete(controller)
  }
}

async function fetchUserProfile() {
  return fetchGitHubJson<GitHubUserProfile>(
    `/users/${encodeURIComponent(githubUsername)}`,
  )
}

async function fetchRepositoryPage(page: number) {
  const params = new URLSearchParams({
    page: `${page}`,
    per_page: `${PAGE_SIZE}`,
    sort: 'updated',
    direction: 'desc',
    type: 'owner',
  })

  return fetchGitHubJson<GitHubRepo[]>(
    `/users/${encodeURIComponent(githubUsername)}/repos?${params.toString()}`,
  )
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

async function fetchAndCachePages(pages: number[]) {
  const missingPages = Array.from(new Set(pages)).filter((page) => {
    return page >= 1 && page <= totalPages.value && !pageCache.value.has(page)
  })

  if (missingPages.length === 0) {
    prunePageCache()
    return
  }

  isLoading.value = true
  errorMessage.value = null

  try {
    const results = await Promise.allSettled(
      missingPages.map(async (page) => {
        const repositories = await fetchRepositoryPage(page)

        return {
          page,
          items: repositories.map(mapRepoToFeedItem),
        }
      }),
    )

    const nextCache = new Map(pageCache.value)
    let firstError: unknown = null

    for (const result of results) {
      if (result.status === 'fulfilled') {
        nextCache.set(result.value.page, result.value.items)
        continue
      }

      if (!firstError) {
        firstError = result.reason
      }
    }

    replacePageCache(nextCache)
    prunePageCache()
    await nextTick()
    updateViewport()

    if (firstError) {
      throw firstError
    }
  } catch (error) {
    if (isAbortError(error)) {
      return
    }

    errorMessage.value = toErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function initializeFeed() {
  if (!hasConfiguredUsername.value || isLoading.value) {
    return
  }

  isLoading.value = true
  errorMessage.value = null
  replacePageCache(new Map())
  totalRepoCount.value = 0
  sourceProfile.value = null
  scrollTop.value = 0

  const viewport = viewportEl.value

  if (viewport) {
    viewport.scrollTop = 0
  }

  try {
    const profile = await fetchUserProfile()

    sourceProfile.value = profile
    totalRepoCount.value = profile.public_repos

    if (profile.public_repos === 0) {
      return
    }

    const repositories = await fetchRepositoryPage(1)
    const nextCache = new Map<number, FeedItem[]>()
    nextCache.set(1, repositories.map(mapRepoToFeedItem))
    replacePageCache(nextCache)
    prunePageCache()
    await nextTick()
    updateViewport()
  } catch (error) {
    if (isAbortError(error)) {
      return
    }

    errorMessage.value = toErrorMessage(error)
    replacePageCache(new Map())
    totalRepoCount.value = 0
    sourceProfile.value = null
  } finally {
    isLoading.value = false
  }
}

function retrySync() {
  if (cachedRowCount.value === 0) {
    void initializeFeed()
    return
  }

  void fetchAndCachePages(requestedPages.value)
}

function formatCompact(value: number) {
  return compactNumber.format(value)
}

function formatFull(value: number) {
  return fullNumber.format(value)
}

watchEffect(() => {
  if (
    !hasConfiguredUsername.value ||
    isLoading.value ||
    totalRows.value === 0 ||
    !!errorMessage.value
  ) {
    return
  }

  const missingPages = requestedPages.value.filter((page) => !pageCache.value.has(page))

  if (missingPages.length > 0) {
    void fetchAndCachePages(missingPages)
    return
  }

  prunePageCache()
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

  if (hasConfiguredUsername.value) {
    void initializeFeed()
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  pendingRequests.forEach((controller) => {
    controller.abort()
  })
  pendingRequests.clear()
})
</script>

<template>
  <main class="app-shell">
    <section class="hero-panel">
      <div class="hero-copy">
        <p class="eyebrow">Vue 3 + TypeScript + GitHub REST API</p>
        <h1>Infinite scroll with a virtual list.</h1>
        <p class="lede">{{ heroLede }}</p>
      </div>

      <dl class="metric-strip">
        <div class="metric-card">
          <dt>Cached rows</dt>
          <dd>{{ formatFull(cachedRowCount) }}</dd>
          <p>kept in memory right now</p>
        </div>
        <div class="metric-card">
          <dt>Mounted now</dt>
          <dd>{{ renderedItems }}</dd>
          <p>current DOM nodes in the render window</p>
        </div>
        <div class="metric-card">
          <dt>Cached pages</dt>
          <dd>{{ cachedPageCount }}</dd>
          <p>page windows currently resident</p>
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
            GitHub repo pages are cached near the viewport, while distant pages
            are evicted and fetched again on demand.
          </li>
        </ul>

        <div class="tech-grid">
          <div>
            <span>Row height</span>
            <strong>{{ rowHeight }}px</strong>
          </div>
          <div>
            <span>Range</span>
            <strong>{{ renderRangeStart }}-{{ visibleEnd }}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{{ statusLabel }}</strong>
          </div>
          <div>
            <span>Source</span>
            <strong>{{ sourceLabel }}</strong>
          </div>
        </div>
      </aside>

      <section class="feed-panel">
        <header class="feed-header">
          <div>
            <p class="panel-kicker">Repository activity</p>
            <h2>Virtualized stream</h2>
          </div>

          <div class="status-pill" :class="{ busy: isLoading, error: !!errorMessage }">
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
          <div v-if="showFeedPlaceholder" class="feed-placeholder">
            <p class="panel-kicker">GitHub sync</p>
            <h3>{{ placeholderTitle }}</h3>
            <p>{{ placeholderMessage }}</p>
            <code v-if="!hasConfiguredUsername">VITE_GITHUB_USERNAME=your-github-handle</code>
            <button
              v-if="hasConfiguredUsername && errorMessage"
              class="ghost-button"
              type="button"
              @click="retrySync"
            >
              Retry GitHub sync
            </button>
          </div>

          <div v-else class="feed-spacer" :style="{ height: `${totalHeight}px` }">
            <article
              v-for="row in virtualRows"
              :key="row.key"
              class="feed-card"
              :class="{ loading: !row.item }"
              :style="{
                transform: `translateY(${row.offsetTop}px)`,
                '--card-accent': row.accent,
              }"
              :aria-posinset="row.position"
              :aria-setsize="totalRows"
            >
              <template v-if="row.item">
                <header class="card-head">
                  <div>
                    <p class="repo-owner">{{ row.item.owner }}</p>
                    <h3 class="repo-name">
                      <a
                        class="repo-link"
                        :href="row.item.url"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {{ row.item.name }}
                      </a>
                    </h3>
                  </div>

                  <span class="trend-pill">{{ row.item.badgeLabel }}</span>
                </header>

                <p class="repo-summary">{{ row.item.summary }}</p>

                <footer class="card-footer">
                  <div class="repo-meta">
                    <span class="meta-pill">
                      <span
                        class="meta-dot"
                        :style="{ backgroundColor: row.item.accent }"
                      ></span>
                      {{ row.item.language }}
                    </span>
                    <span class="meta-pill">{{ formatCompact(row.item.stars) }} stars</span>
                    <span class="meta-pill">{{ row.item.updatedLabel }}</span>
                  </div>

                  <ul class="repo-tags">
                    <li v-for="tag in row.item.tags" :key="tag">{{ tag }}</li>
                  </ul>
                </footer>
              </template>

              <template v-else>
                <div class="skeleton-layout" aria-hidden="true">
                  <div class="skeleton-header">
                    <div class="skeleton-stack">
                      <span class="skeleton-bar owner"></span>
                      <span class="skeleton-bar title"></span>
                    </div>
                    <span class="skeleton-pill badge"></span>
                  </div>

                  <div class="skeleton-copy">
                    <span class="skeleton-bar summary"></span>
                    <span class="skeleton-bar summary short"></span>
                  </div>

                  <div class="skeleton-footer">
                    <div class="skeleton-row">
                      <span class="skeleton-pill medium"></span>
                      <span class="skeleton-pill medium"></span>
                      <span class="skeleton-pill wide"></span>
                    </div>
                    <div class="skeleton-row">
                      <span class="skeleton-pill medium"></span>
                      <span class="skeleton-pill small"></span>
                      <span class="skeleton-pill wide"></span>
                    </div>
                  </div>
                </div>
              </template>
            </article>
          </div>
        </div>

        <footer class="feed-footer">
          <span>
            Rendering {{ renderedItems }} cards from rows
            {{ renderRangeStart }} through {{ visibleEnd }}.
          </span>
          <div class="feed-footer-actions">
            <span>{{ footerMessage }}</span>
            <button
              v-if="errorMessage && hasConfiguredUsername"
              class="ghost-button"
              type="button"
              @click="retrySync"
            >
              Retry GitHub sync
            </button>
          </div>
        </footer>
      </section>
    </section>
  </main>
</template>
