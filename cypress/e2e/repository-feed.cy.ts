const username = 'cypress-test-user'

type GitHubRepoFixture = {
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
  visibility: string
  topics: string[]
  html_url: string
  owner: {
    login: string
  }
}

function buildRepo(index: number, overrides: Partial<GitHubRepoFixture> = {}): GitHubRepoFixture {
  return {
    id: index,
    name: `repo-${index}`,
    description: `Repository ${index} description for Cypress coverage.`,
    language: index % 2 === 0 ? 'TypeScript' : 'Go',
    stargazers_count: index * 17,
    forks_count: index * 5,
    updated_at: '2026-03-10T12:00:00Z',
    pushed_at: '2026-03-10T12:00:00Z',
    archived: false,
    fork: false,
    private: false,
    visibility: 'public',
    topics: [`topic-${index}`, 'virtual-list', 'cypress'],
    html_url: `https://github.com/${username}/repo-${index}`,
    owner: {
      login: username,
    },
    ...overrides,
  }
}

function buildRepos(start: number, count: number) {
  return Array.from({ length: count }, (_, offset) => buildRepo(start + offset))
}

function profileFixture(publicRepos: number) {
  return {
    login: username,
    public_repos: publicRepos,
  }
}

function repoPageMatcher(page: number) {
  return new RegExp(`https://api\\.github\\.com/users/${username}/repos\\?.*page=${page}(&|$).*`)
}

describe('repository feed', () => {
  it('renders the first page as a virtualized list', () => {
    const firstPage = buildRepos(1, 30)

    cy.intercept('GET', `https://api.github.com/users/${username}`, {
      statusCode: 200,
      body: profileFixture(60),
    }).as('getProfile')
    cy.intercept('GET', repoPageMatcher(1), {
      statusCode: 200,
      body: firstPage,
    }).as('getPage1')

    cy.visit('/')

    cy.wait('@getProfile')
    cy.wait('@getPage1')

    cy.get('[data-cy="status-pill"]').should('contain', 'Ready to stream more')
    cy.get('[data-cy="feed-card"]').its('length').should('be.lessThan', 30)
    cy.contains('[data-cy="feed-card"]', 'repo-1').should('be.visible')
    cy.contains('[data-cy="feed-card"]', 'repo-20').should('not.exist')
  })

  it('fetches the next page when the viewport scrolls deeper', () => {
    const firstPage = buildRepos(1, 30)
    const secondPage = buildRepos(31, 15)

    cy.intercept('GET', `https://api.github.com/users/${username}`, {
      statusCode: 200,
      body: profileFixture(45),
    }).as('getProfile')
    cy.intercept('GET', repoPageMatcher(1), {
      statusCode: 200,
      body: firstPage,
    }).as('getPage1')
    cy.intercept('GET', repoPageMatcher(2), {
      statusCode: 200,
      body: secondPage,
    }).as('getPage2')

    cy.visit('/')

    cy.wait('@getProfile')
    cy.wait('@getPage1')

    cy.get('[data-cy="feed-viewport"]').scrollTo('bottom')

    cy.wait('@getPage2')
    cy.contains('[data-cy="feed-card"]', 'repo-45').should('be.visible')
    cy.get('[data-cy="status-pill"]').should('contain', 'Reached list end')
  })

  it('shows an error state and recovers after retry', () => {
    let profileAttempt = 0

    cy.intercept('GET', `https://api.github.com/users/${username}`, (req) => {
      profileAttempt += 1

      if (profileAttempt === 1) {
        req.reply({
          statusCode: 403,
          body: {
            message: 'API rate limit exceeded',
          },
        })

        return
      }

      req.reply({
        statusCode: 200,
        body: profileFixture(1),
      })
    }).as('getProfile')
    cy.intercept('GET', repoPageMatcher(1), {
      statusCode: 200,
      body: [buildRepo(1)],
    }).as('getPage1')

    cy.visit('/')

    cy.wait('@getProfile')
    cy.get('[data-cy="status-pill"]').should('contain', 'GitHub fetch failed')
    cy.get('[data-cy="feed-placeholder"]').should(
      'contain',
      'GitHub API rate limit reached.',
    )
    cy.get('[data-cy="feed-placeholder"]').find('[data-cy="retry-sync"]').click()

    cy.wait('@getProfile')
    cy.wait('@getPage1')

    cy.get('[data-cy="feed-placeholder"]').should('not.exist')
    cy.contains('[data-cy="feed-card"]', 'repo-1').should('be.visible')
  })
})
