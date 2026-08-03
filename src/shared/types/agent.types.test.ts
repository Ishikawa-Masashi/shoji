import { describe, expect, it } from 'vitest'
import { getGeneratedModelsForProvider } from '@cline/llms'
import { AGENT_PROVIDERS, findAgentProvider } from './agent.types'

/**
 * These are hand-written lists, and a wrong id does not fail until a user sends
 * a prompt and the provider answers "no such model". The SDK ships the catalog
 * it routes with, so check against that instead of against our memory.
 */
describe('AGENT_PROVIDERS', () => {
  it.each(AGENT_PROVIDERS)('$id only suggests models the SDK knows', (provider) => {
    const known = new Set(Object.keys(getGeneratedModelsForProvider(provider.id)))

    expect(known.size).toBeGreaterThan(0)
    expect(provider.models.filter((model) => !known.has(model))).toEqual([])
  })

  it.each(AGENT_PROVIDERS)('$id defaults to one of its own suggestions', (provider) => {
    expect(provider.models).toContain(provider.defaultModel)
  })

  it('falls back to the first provider rather than throwing on an unknown id', () => {
    // Settings can name a provider a later build dropped.
    expect(findAgentProvider('no-such-provider')).toBe(AGENT_PROVIDERS[0])
  })
})
