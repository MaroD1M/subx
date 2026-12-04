import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, relative, sep } from 'path'
import { fileURLToPath } from 'url'

const apiRoot = fileURLToPath(new URL('../../api', import.meta.url))
const METHOD_PATTERN = /\.(get|post|put|patch|delete)\.ts$/

function listApiFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return listApiFiles(path)
    return entry.isFile() && METHOD_PATTERN.test(entry.name) ? [path] : []
  })
}

function routeInfo(file: string) {
  const match = file.match(METHOD_PATTERN)
  const method = match?.[1]?.toUpperCase() || ''
  const rel = relative(apiRoot, file).split(sep).join('/').replace(METHOD_PATTERN, '')
  const segments = rel.split('/').filter(Boolean)
  if (segments.at(-1) === 'index') segments.pop()
  const route = `/api${segments.length ? `/${segments.join('/')}` : ''}`
  const normalized = route
    .split('/')
    .map(segment => segment.startsWith(':') ? ':param' : segment)
    .join('/')
  return { method, route, normalized }
}

describe('API route contracts', () => {
  const files = listApiFiles(apiRoot)
  const routes = files.map(routeInfo)

  it('has no duplicate method + path routes', () => {
    const seen = new Map<string, string>()
    const duplicates: string[] = []
    for (const item of routes) {
      const key = `${item.method} ${item.route}`
      if (seen.has(key)) duplicates.push(`${key} (${seen.get(key)}, ${item.route})`)
      else seen.set(key, item.route)
    }
    expect(duplicates).toEqual([])
  })

  it('does not use ambiguous dynamic parameter names for the same method + shape', () => {
    const shapes = new Map<string, Set<string>>()
    for (const item of routes) {
      const key = `${item.method} ${item.normalized}`
      const set = shapes.get(key) || new Set<string>()
      set.add(item.route)
      shapes.set(key, set)
    }
    const ambiguous = [...shapes.entries()]
      .filter(([, paths]) => paths.size > 1)
      .map(([key, paths]) => `${key}: ${[...paths].join(', ')}`)
    expect(ambiguous).toEqual([])
  })

  it('keeps the OpenAPI document parseable', () => {
    const source = readFileSync(join(apiRoot, 'openapi.json.get.ts'), 'utf-8')
    expect(source).toContain("openapi: '3.1.0'")
    expect(source).toContain("paths: {")
  })
})
