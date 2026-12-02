import '@testing-library/jest-dom/vitest'

// No test may reach the real network: park hours are fetched by every screen's default deps, and a
// forgotten stub would otherwise make the suite depend on api.themeparks.wiki being reachable.
// Plain assignment, not vi.stubGlobal: a test's own unstubAllGlobals() must restore to this, not to the real fetch.
beforeEach(() => {
  globalThis.fetch = (() => Promise.reject(new TypeError('network disabled in tests'))) as typeof fetch
})
