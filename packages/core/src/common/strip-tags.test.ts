import { describe, expect, it } from 'vitest'
import { stripTags } from './strip-tags.js'

describe('stripTags', () => {
  it.each([
    ['tags', '<p>One</p><p>Two</p>', ' One  Two '],
    ['a tag that holds another opening', 'a <b <i> c', 'a   c'],
    ['a tag split over two lines', 'a <b\nclass="x"> c', 'a   c'],
  ])('replaces %s with a space', (_case, text, expected) => {
    expect(stripTags(text)).toBe(expected)
  })

  it.each(['', 'plain', '5 < 6', '6 > 5'])('keeps %j', (text) => {
    expect(stripTags(text)).toBe(text)
  })

  it('keeps what follows the last tag', () => {
    expect(stripTags('<b>x</b> 5 < 6')).toBe(' x  5 < 6')
  })

  it('handles a long text in linear time', () => {
    const text = '<'.repeat(300_000)
    const start = performance.now()

    expect(stripTags(text)).toBe(text)

    expect(performance.now() - start).toBeLessThan(1000)
  })
})
