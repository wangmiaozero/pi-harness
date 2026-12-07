import { describe, expect, it } from 'vitest'
import { DEFAULT_NAV_ORDER, NAV_ITEM_IDS, moveNavItem, normalizeNavOrder } from './navigation'

describe('navigation order', () => {
  it('defaults to workspace first and keeps settings last', () => {
    expect(DEFAULT_NAV_ORDER.slice(0, 2)).toEqual(['workspace', 'git'])
    expect(DEFAULT_NAV_ORDER.indexOf('settings')).toBe(DEFAULT_NAV_ORDER.length - 1)
    // Overview moved into Settings and must no longer appear in the rail order.
    expect(DEFAULT_NAV_ORDER).not.toContain('overview')
    // Provider management is now a tab inside the unified Models page.
    expect(DEFAULT_NAV_ORDER).not.toContain('providers')
  })

  it('fills missing ids and drops unknowns', () => {
    expect(normalizeNavOrder(undefined)).toEqual(DEFAULT_NAV_ORDER)
    expect(normalizeNavOrder(['settings', 'ghost', 'workspace'])).toEqual([
      'settings',
      'workspace',
      ...NAV_ITEM_IDS.filter((id) => id !== 'settings' && id !== 'workspace')
    ])
  })

  it('dedupes while preserving the first occurrence', () => {
    expect(normalizeNavOrder(['models', 'models', 'overview'])[0]).toBe('models')
    expect(
      normalizeNavOrder(['models', 'models', 'overview']).filter((id) => id === 'models')
    ).toHaveLength(1)
    // A stored 'overview' entry from earlier versions is normalized away.
    expect(normalizeNavOrder(['models', 'models', 'overview'])).not.toContain('overview')
  })

  it('places history below Git for older saved orders and preserves an explicit custom order', () => {
    // Media replaced the old hard-coded Images tab; saved orders simply gain it
    // at the end instead of being reordered under the user.
    expect(normalizeNavOrder(['workspace', 'git', 'models', 'skills', 'settings'])).toEqual([
      'workspace',
      'git',
      'ai-sessions',
      'models',
      'skills',
      'settings',
      'media'
    ])
    const custom = ['ai-sessions', 'models', 'workspace', 'settings', 'git', 'skills']
    expect(normalizeNavOrder(custom)).toEqual([...custom, 'media'])
  })

  it('maps a legacy images entry onto the media tab in place', () => {
    expect(normalizeNavOrder(['workspace', 'images', 'models'])).toEqual([
      'workspace',
      'media',
      'models',
      'git',
      'ai-sessions',
      'skills',
      'settings'
    ])
  })

  it('moves an item within bounds and no-ops otherwise', () => {
    const order = [...NAV_ITEM_IDS]
    expect(moveNavItem(order, 0, 1)[0]).toBe('git')
    expect(moveNavItem(order, 0, 1)[1]).toBe('workspace')
    expect(moveNavItem(order, 0, 0)).toEqual(order)
    expect(moveNavItem(order, -1, 1)).toEqual(order)
    expect(moveNavItem(order, 0, 99)).toEqual(order)
  })
})
