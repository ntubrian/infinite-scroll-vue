import { defineConfig } from 'cypress'

export default defineConfig({
  screenshotOnRunFailure: false,
  video: false,
  viewportHeight: 900,
  viewportWidth: 1280,
  e2e: {
    baseUrl: 'http://127.0.0.1:4173',
    supportFile: 'cypress/support/e2e.ts',
  },
})
