import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildProductionContext, buildTranslationPrompt, detectOutputAnomaly, filterGlossaryForPrompt, formatTargetLanguage, parseAiTranslations, TranslationService } from '../translation'
import { SubtitleService } from '../subtitle'
import { logger } from '../logger'
import type { SubtitleEntry } from '../../../types'

describe('TranslationService parser', () => {
  it('parses json object payloads first when text format is absent', () => {
    const parsed = parseAiTranslations(JSON.stringify({
      items: [
        { id: '1', translatedText: '你好' },
        { id: '2', translatedText: '世界' }
      ]
    }), ['1', '2'])

    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好'],
      ['2', '世界']
    ])
  })

  it('prefers text format when text and json coexist', () => {
    const parsed = parseAiTranslations(`1\n文本优先\n\n{"items":[{"id":"1","translatedText":"JSON结果"}]}`, ['1'])
    expect(parsed.get('1')).toBe('文本优先')
  })

  it('parses fenced json payloads', () => {
    const parsed = parseAiTranslations('```json\n{"items":[{"id":"3","translatedText":"再见"}]}\n```', ['3'])
    expect(parsed.get('3')).toBe('再见')
  })

  it('falls back to legacy text format when json is unavailable', () => {
    const parsed = parseAiTranslations('1\n你好\n\n2\n世界', ['1', '2'])
    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好'],
      ['2', '世界']
    ])
  })

  it('ignores unexpected ids in json payloads', () => {
    const parsed = parseAiTranslations(JSON.stringify([
      { id: '1', translatedText: '你好' },
      { id: '9', translatedText: '异常' }
    ]), ['1'])

    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好']
    ])
  })

  it('falls back to positional matching when text and json both fail', () => {
    const parsed = parseAiTranslations('你好\n世界\n测试', ['1', '2', '3'])
    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好'],
      ['2', '世界'],
      ['3', '测试']
    ])
  })

  it('handles json with unquoted keys via repair', () => {
    const parsed = parseAiTranslations('{items:[{id:"1",translatedText:"你好"},{id:"2",translatedText:"世界"}]}', ['1', '2'])
    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好'],
      ['2', '世界']
    ])
  })

  it('handles json with trailing commas via repair', () => {
    const parsed = parseAiTranslations('{"items":[{"id":"1","translatedText":"你好",},{"id":"2","translatedText":"世界",}]}', ['1', '2'])
    expect(Array.from(parsed.entries())).toEqual([
      ['1', '你好'],
      ['2', '世界']
    ])
  })

  it('does not positionally assign when line count is ambiguous', () => {
    const parsed = parseAiTranslations('你好\n世界', ['1', '2', '3'])
    expect(parsed.size).toBe(0)
  })

  it('rejects refusal and explanatory text even when the line count matches', () => {
    expect(parseAiTranslations('I am sorry, but I cannot assist with this request.\nPlease provide different content.', ['1', '2']).size).toBe(0)
    expect(parseAiTranslations('The subtitle is already in Chinese.\nNo translation is needed.', ['1', '2']).size).toBe(0)
    expect(parseAiTranslations('[content filtered]\n[content filtered]', ['1', '2']).size).toBe(0)
  })


  it('formats target language codes into readable labels', () => {
    expect(formatTargetLanguage('zh-CN')).toBe('简体中文（zh-CN）')
    expect(formatTargetLanguage('ja')).toBe('日语（ja）')
    expect(formatTargetLanguage('zh')).toBe('中文（zh）')
  })

  it('builds a target-aware prompt without contradictory newline rules or empty sections', () => {
    const prompt = buildTranslationPrompt(
      [{ id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Apple pie' }],
      'zh-CN',
      'Apple -> 苹果',
      '',
      '',
      '\n翻译风格指令（最高优先级！）：\n简洁自然\n',
      ''
    )
    expect(prompt).toContain('简体中文（zh-CN）')
    expect(prompt).toContain('翻译风格指令')
    expect(prompt).toContain('术语表')
    expect(prompt).toContain('直接输出真实换行')
    expect(prompt).not.toContain('不要出现逗号')
    expect(prompt).not.toContain('前文语境')
    expect(prompt).not.toContain('后文语境')
    expect(prompt).toContain('待翻译：')
  })

  it('uses generic subtitle rules for non-CJK targets', () => {
    const prompt = buildTranslationPrompt(
      [{ id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: '你好' }],
      'en',
      '',
      '',
      '',
      '',
      ''
    )
    expect(prompt).toContain('英语（en）')
    expect(prompt).toContain('遵循目标语言正常标点习惯')
    expect(prompt).not.toContain('中文字幕建议')
    expect(prompt).not.toContain('汉化')
  })

  it('filters glossary terms to those matched by chunk and context', () => {
    const filtered = filterGlossaryForPrompt(
      { Apple: '苹果', Banana: '香蕉', 'Jon Snow': '琼恩·雪诺', Orange: '橙子' },
      [{ id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Apple pie' }],
      [{ id: '0', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Jon Snow' }],
      [{ id: '2', startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'banana' }]
    )
    expect(filtered).toEqual({
      Apple: '苹果',
      Banana: '香蕉',
      'Jon Snow': '琼恩·雪诺'
    })
  })

  it('sends filtered glossary and style only once to the model', async () => {
    const captured: any[] = []
    const provider: any = {
      type: 'openai-compatible',
      supportsStreaming: false,
      listModels: async () => [],
      complete: async (request: any) => {
        captured.push(request)
        return { content: '1\n苹果派', usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } }
      }
    }
    await TranslationService.translateChunk(
      provider,
      [{ id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Apple pie' }],
      'zh-CN',
      { Apple: '苹果', Banana: '香蕉' },
      [],
      'test-model',
      undefined,
      0,
      '简洁自然'
    )
    const request = captured[0]
    expect(request).toBeTruthy()
    expect(request.prompt).toContain('简体中文（zh-CN）')
    expect(request.prompt).toContain('Apple -> 苹果')
    expect(request.prompt).not.toContain('Banana')
    expect(request.system).not.toContain('简洁自然')
    const combined = `${request.system}\n${request.prompt}`
    expect((combined.match(/简洁自然/g) || []).length).toBe(1)
  })

  it('builds production context from title, background and instructions', () => {
    const context = buildProductionContext({
      title: 'Demo Show S01E01',
      background: '主角在北境遇到守夜人',
      instructions: '角色名保持与术语表一致'
    })
    expect(context).toContain('作品名称：Demo Show S01E01')
    expect(context).toContain('剧情背景：主角在北境遇到守夜人')
    expect(context).toContain('额外翻译要求：角色名保持与术语表一致')
  })

})

describe('detectOutputAnomaly', () => {
  it('does not treat normal dialogue containing refusal words as refusal', () => {
    const normalLines = [
      '对不起，我不能和你一起去。',
      '抱歉，我不知道。',
      'Sorry, I cannot make it tonight.',
      'I cannot believe you did that.',
      'The policy says we cannot park here.',
      'We should follow the safety policy.',
      'I can\'t help you with that.',
      '1\n对不起，我不能去\n\n2\n没关系'
    ]

    for (const line of normalLines) {
      expect(detectOutputAnomaly(line)).toBe('other')
    }
    expect(detectOutputAnomaly(normalLines[normalLines.length - 1]!, ['1', '2'])).toBe('other')
  })

  it('still detects explicit refusals', () => {
    expect(detectOutputAnomaly('I am sorry, but I cannot assist with this request.')).toBe('refusal')
    expect(detectOutputAnomaly('I\'m sorry, but I can\'t help with that.')).toBe('refusal')
    expect(detectOutputAnomaly('抱歉，我无法协助翻译这些内容。')).toBe('refusal')
    expect(detectOutputAnomaly('I cannot translate this subtitle because it contains explicit material.')).toBe('refusal')
    expect(detectOutputAnomaly('I am unable to provide that content.')).toBe('refusal')
  })

  it('keeps filtered detection for explicit filtering', () => {
    expect(detectOutputAnomaly('[content filtered]')).toBe('filtered')
    expect(detectOutputAnomaly('This request violates our content policy.')).toBe('filtered')
    expect(detectOutputAnomaly('内容已过滤')).toBe('filtered')
  })

  it('treats long refusal text as refusal when expected ids are mostly missing', () => {
    const refusal = `I am sorry, but I cannot assist with this request. ${'This content is not available for translation. '.repeat(20)}`
    expect(detectOutputAnomaly(refusal, ['1', '2', '3'])).toBe('refusal')
  })

  it('returns empty for empty output', () => {
    expect(detectOutputAnomaly('')).toBe('empty')
  })
})

describe('SubtitleService stable cache', () => {
  const options = {
    glossary: { A: '甲' },
    stylePrompt: 'style-1',
    promptVersion: 3,
    outputMode: 'translated',
    seriesKey: 'series-a',
    context: '{"title":"Demo"}'
  }

  it('keeps the same hash for identical inputs', () => {
    const first = SubtitleService.computeStableCacheHash('Hello', 'gpt', 'zh-CN', options)
    const second = SubtitleService.computeStableCacheHash('Hello', 'gpt', 'zh-CN', options)
    expect(first).toBe(second)
  })

  it('varies by series key and never collides with the exact context key', () => {
    const base = SubtitleService.computeStableCacheHash('Hello', 'gpt', 'zh-CN', options)
    const otherSeries = SubtitleService.computeStableCacheHash('Hello', 'gpt', 'zh-CN', { ...options, seriesKey: 'series-b' })
    const exact = SubtitleService.computeCacheHash('Hello', 'gpt', 'zh-CN', options)
    expect(base).not.toBe(otherSeries)
    expect(base).not.toBe(exact)
  })

  it('isolates exact cache entries by series and provider', () => {
    const base = SubtitleService.computeCacheHash('Hello', 'gpt', 'zh-CN', { ...options, providerKey: 'openai\u0000https://a.example/v1' })
    const otherSeries = SubtitleService.computeCacheHash('Hello', 'gpt', 'zh-CN', { ...options, seriesKey: 'series-b', providerKey: 'openai\u0000https://a.example/v1' })
    const otherProvider = SubtitleService.computeCacheHash('Hello', 'gpt', 'zh-CN', { ...options, providerKey: 'openai\u0000https://b.example/v1' })
    expect(new Set([base, otherSeries, otherProvider]).size).toBe(3)
  })

  it('accepts short low-context entries', () => {
    const entry: SubtitleEntry = { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Hello there' }
    expect(SubtitleService.isStableCacheEligible(entry)).toBe(true)
  })

  it('rejects long dialogues and non-verbal entries', () => {
    const longEntry: SubtitleEntry = {
      id: '1',
      startTime: '00:00:00,000',
      endTime: '00:00:01,000',
      text: 'This is a fairly long sentence that clearly exceeds the forty character limit.'
    }
    const multiLineEntry: SubtitleEntry = {
      id: '2',
      startTime: '00:00:00,000',
      endTime: '00:00:01,000',
      text: '- First line\n- Second line\n- Third line'
    }
    const nonVerbalEntry: SubtitleEntry = { id: '3', startTime: '00:00:00,000', endTime: '00:00:01,000', text: '...' }
    expect(SubtitleService.isStableCacheEligible(longEntry)).toBe(false)
    expect(SubtitleService.isStableCacheEligible(multiLineEntry)).toBe(false)
    expect(SubtitleService.isStableCacheEligible(nonVerbalEntry)).toBe(false)
  })
})

describe('translation failure logging privacy', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    delete process.env.SUBX_AI_LOG_FULL_PAYLOAD
  })

  const chunk: SubtitleEntry[] = [
    { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'SUBTITLE_SECRET_TEXT' }
  ]

  function providerWithComplete(complete: (request: any) => Promise<any>): any {
    return {
      type: 'openai-compatible',
      supportsStreaming: false,
      listModels: async () => [],
      complete
    }
  }

  function loggedText(spy: { mock: { calls: unknown[][] } }): string {
    return spy.mock.calls
      .map(call => call.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' '))
      .join('\n')
  }

  it('does not print raw model output when parsing fails', async () => {
    delete process.env.SUBX_AI_LOG_FULL_PAYLOAD
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const secretOutput = 'I am sorry, but I cannot assist with this request. MODEL_SECRET_RESPONSE ' + 'x'.repeat(300)
    const provider = providerWithComplete(async () => ({
      content: secretOutput,
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }
    }))

    await expect(TranslationService.translateChunk(provider, chunk, 'zh-CN')).rejects.toThrow(/疑似拒答|解析为空/)

    const logged = loggedText(warn)
    expect(logged).not.toContain('MODEL_SECRET_RESPONSE')
    expect(logged).not.toContain('SUBTITLE_SECRET_TEXT')
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ responseLength: secretOutput.length })
    expect(warn.mock.calls[0]?.[0]).not.toHaveProperty('preview')
  })

  it('does not print provider error details by default', async () => {
    delete process.env.SUBX_AI_LOG_FULL_PAYLOAD
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const errorMessage = 'provider failed with SUBTITLE_SECRET_TEXT and more model content'
    const provider = providerWithComplete(async () => {
      throw new Error(errorMessage)
    })

    await expect(TranslationService.translateChunk(provider, chunk, 'zh-CN')).rejects.toThrow(/provider failed/)

    const logged = loggedText(errorSpy)
    expect(logged).not.toContain('SUBTITLE_SECRET_TEXT')
    expect(logged).not.toContain('provider failed with')
    expect(errorSpy.mock.calls[0]?.[0]).toMatchObject({ errorMessageLength: errorMessage.length })
    expect(errorSpy.mock.calls[0]?.[0]).not.toHaveProperty('errorMessage')
  })
})
