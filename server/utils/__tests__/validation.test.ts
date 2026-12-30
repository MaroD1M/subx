import { describe, expect, it } from 'vitest'
import { reviewExportSchema, reviewPatchSchema, taskCreateSchema } from '../validation'

describe('task request validation', () => {
  it('accepts normal language tags', () => {
    expect(taskCreateSchema.safeParse({ targetLanguage: 'zh-CN' }).success).toBe(true)
    expect(taskCreateSchema.safeParse({ targetLanguage: 'pt_BR' }).success).toBe(true)
  })

  it('rejects path-like language tags', () => {
    expect(taskCreateSchema.safeParse({ targetLanguage: '../../tmp/pwn' }).success).toBe(false)
    expect(taskCreateSchema.safeParse({ targetLanguage: 'zh/../../x' }).success).toBe(false)
  })

  it('accepts per-file overrides and keeps all batch file fields', () => {
    const result = taskCreateSchema.safeParse({
      files: [{
        path: 'Shows/Demo.S01E01.mkv',
        rootId: 'root-1',
        sourceType: 'embedded',
        trackIndex: 2,
        trackPolicy: { subtitleLanguage: 'zh', subtitleTrackIndex: 2, audioTrackIndex: 1 },
        targetLanguage: 'zh-CN',
        outputMode: 'bilingual',
        stylePreset: 'cinematic',
        stylePrompt: 'keep names',
        subtitleFormat: 'ass',
        subtitleStylePreset: 'bilingual_simple',
        subtitleStyle: { presetId: 'bilingual_simple', translated: { fontSize: 48 } },
        bilingualLayout: 'original_first'
      }]
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.files?.[0]).toMatchObject({
      path: 'Shows/Demo.S01E01.mkv',
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'zh-CN',
      outputMode: 'bilingual',
      subtitleFormat: 'ass',
      bilingualLayout: 'original_first',
      trackPolicy: { subtitleTrackIndex: 2, audioTrackIndex: 1 }
    })
  })

  it('rejects invalid per-file overrides', () => {
    expect(taskCreateSchema.safeParse({ files: [{ path: 'a.mkv', sourceType: 'unknown' }] }).success).toBe(false)
    expect(taskCreateSchema.safeParse({ files: [{ path: 'a.mkv', trackIndex: -1 }] }).success).toBe(false)
    expect(taskCreateSchema.safeParse({ files: [{ path: 'a.mkv', subtitleFormat: 'bad' }] }).success).toBe(false)
    expect(taskCreateSchema.safeParse({ files: [{ path: 'a.mkv', trackPolicy: { subtitleTrackIndex: -2 } }] }).success).toBe(false)
    expect(taskCreateSchema.safeParse({ files: [{ path: 'a.mkv', subtitleStyle: { original: { fontSize: 999 } } }] }).success).toBe(false)
  })

  it('keeps legacy string and path/rootId file entries', () => {
    const result = taskCreateSchema.safeParse({ files: ['Shows/A.mkv', { path: 'Shows/B.mkv', rootId: 'root-2' }] })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.files).toEqual(['Shows/A.mkv', { path: 'Shows/B.mkv', rootId: 'root-2' }])
  })

  it('restricts review export formats', () => {
    expect(reviewExportSchema.safeParse({ subtitleFormat: 'srt' }).success).toBe(true)
    expect(reviewExportSchema.safeParse({ subtitleFormat: 'ass' }).success).toBe(true)
    expect(reviewExportSchema.safeParse({ subtitleFormat: 'vtt' }).success).toBe(true)
    expect(reviewExportSchema.safeParse({ subtitleFormat: 'ttml' }).success).toBe(true)
    expect(reviewExportSchema.safeParse({ subtitleFormat: 'both' }).success).toBe(true)
    expect(reviewExportSchema.safeParse({ subtitleFormat: '../../x' }).success).toBe(false)
  })

  it('accepts valid review timing edits and rejects malformed times', () => {
    expect(reviewPatchSchema.safeParse({ entries: [{ subtitleId: '1', startTime: '00:00:01,200', endTime: '00:00:03.500' }] }).success).toBe(true)
    expect(reviewPatchSchema.safeParse({ entries: [{ subtitleId: '1', startTime: '00:00:03,000', endTime: '00:00:02,000' }] }).success).toBe(true)
    expect(reviewPatchSchema.safeParse({ entries: [{ subtitleId: '1', startTime: 'bad-time' }] }).success).toBe(false)
    expect(reviewPatchSchema.safeParse({ entries: [{ subtitleId: '1', endTime: '00:99:00,000' }] }).success).toBe(false)
  })
})
