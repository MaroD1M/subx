import type { SubtitleEntry } from '../../types'
import type { BoundTranslationProvider } from './providers/types'
import { useDb } from './db'
import { SubtitleService } from './subtitle'
import {
    buildAiLogErrorSection,
    buildAiLogInitialLog,
    buildAiLogSummary,
    isAiLogFullPayloadEnabled
} from './aiLog'
import { appendFileSync, existsSync, rmSync, mkdirSync } from 'fs'
import { join } from 'path'
import { logger } from './logger'
import { LANGUAGE_OPTIONS } from '../../shared/languages'

const STREAM_REQUEST_TIMEOUT_MS = 5 * 60 * 1000
const RAW_RESPONSE_MAX_CHARS = 12000
export const TRANSLATION_PROMPT_VERSION = 4

export const TRANSLATION_CONTEXT_WINDOW = 6

export interface TranslationContext {
    title?: string
    background?: string
    instructions?: string
}

interface StreamCallbacks {
    onEntryTranslated?: (entry: { id: string; translatedText: string }) => void
}

export function formatTargetLanguage(targetLanguage: string): string {
    const code = String(targetLanguage || '').trim()
    if (!code) return '目标语言'
    const lower = code.toLowerCase()
    const matched = LANGUAGE_OPTIONS.find(option => option.value.toLowerCase() === lower)
    if (matched) return `${matched.label}（${code}）`
    if (/^zh(?:$|[-_])/.test(lower)) return `中文（${code}）`
    if (/^en(?:$|[-_])/.test(lower)) return `英语（${code}）`
    return code
}

function buildSubtitleTranslationRules(targetLanguage: string): string {
    const code = String(targetLanguage || '').trim().toLowerCase()
    const cjkTarget = /^(?:zh|ja|ko)(?:$|[-_])/.test(code)
    const lengthRule = cjkTarget
        ? '1.【单行长度】字幕尽量简短；中文字幕建议单行不超过 15–18 个字，日韩字幕按可读长度控制。长句按语义和停顿换行，直接输出真实换行。'
        : '1.【单行长度】字幕尽量简短易读，长句按语义和停顿换行，直接输出真实换行。'
    const punctuationRule = cjkTarget
        ? '2.【标点】删除行尾不必要的句号和逗号，保留问号、叹号、省略号；句中停顿可用空格或换行，但不要为了去标点破坏列举、数字和语义。'
        : '2.【标点】遵循目标语言正常标点习惯，去除多余的行尾标点，保留必要的句内标点。'
    const conciseRule = cjkTarget
        ? '3.【口语精简】可省略无意义的口语填充词，但不要删除承载语义、人物性格或关键信息的词。'
        : '3.【表达自然】使用自然地道、符合人物身份和场景的目标语言表达，保留关键信息。'
    return [
        lengthRule,
        punctuationRule,
        conciseRule,
        '4.【歌词】疑似歌词时保留节奏和韵律，可在两端加（♪）或保留原有音符。',
        '5.【贴合语境】结合前后文、人物关系和作品信息翻译，保持人名、术语和称谓一致。',
        '6.【环境音】[] 或 () 内的环境音、旁白描述请翻译成目标语言，并保留原有括号格式。'
    ].join('\n')
}

export function filterGlossaryForPrompt(
    glossary: Record<string, string>,
    chunk: SubtitleEntry[],
    previousContext: SubtitleEntry[] = [],
    nextContext: SubtitleEntry[] = []
): Record<string, string> {
    const entries = Object.entries(glossary || {})
    if (!entries.length) return {}
    const haystack = [...chunk, ...previousContext, ...nextContext]
        .map(entry => String(entry?.text || ''))
        .join('\n')
        .toLowerCase()
    if (!haystack) return {}
    const filtered: Record<string, string> = {}
    for (const [source, target] of entries) {
        const term = String(source || '').trim().toLowerCase()
        if (term && haystack.includes(term)) filtered[source] = target
    }
    return filtered
}

export function buildProductionContext(translationContext?: TranslationContext): string {
    const parts: string[] = []
    if (translationContext?.title?.trim()) parts.push(`作品名称：${translationContext.title.trim()}`)
    if (translationContext?.background?.trim()) parts.push(`剧情背景：${translationContext.background.trim()}`)
    if (translationContext?.instructions?.trim()) parts.push(`额外翻译要求：${translationContext.instructions.trim()}`)
    return parts.length
        ? `\n作品信息与翻译要求（请结合以下信息理解剧情和人物）：\n${parts.join('\n')}\n`
        : ''
}

export function buildTranslationPrompt(
    chunk: SubtitleEntry[],
    targetLanguage: string,
    glossaryText: string,
    contextText: string,
    nextContextText: string,
    styleBlock: string,
    productionContext: string
): string {
    const inputLines = chunk.map(e => `${e.id}\n${e.text}`).join('\n\n')
    const sections: string[] = [
        `你是专业影视字幕翻译。将以下字幕逐条翻译为${formatTargetLanguage(targetLanguage)}。`
    ]
    const trimmedStyle = styleBlock.trim()
    if (trimmedStyle) sections.push(trimmedStyle)
    const trimmedProduction = productionContext.trim()
    if (trimmedProduction) sections.push(trimmedProduction)
    sections.push(`输出格式（严格遵守！）：
- 必须使用纯文本逐条输出，绝对不要输出 JSON 或代码块
- 每个条目以序号行开头，下一行起是译文；译文可占一行或多行，条目之间用一个空行分隔
- 例如：
1
你好

2
世界
- 序号行只写与输入完全一致的 id，不要在序号行附加其他内容
- 译文行不要额外添加编号、项目符号、解释或备注
- 每个 id 必须与输入序号完全一致，且所有条目都必须返回，不能增减任何条目
- 不要把一个条目拆成多条输出（即使原文含多人对话也作为一个条目翻译）
- 不要输出任何其他内容（不要 markdown、不要解释、不要用代码块反引号包裹）
- 不要输出原字幕控制标签，例如 {\\an8}、\\N、<i>、</i>、<font> 等；需要换行时直接输出真实换行，不要输出字面 \\N 或 \\n
- 如果原文中出现形如 __SUBX_FMT_1__ 的占位符，必须在译文中原样保留，不可翻译、不可删除、不可改序
- 即使某条原文很短、像歌词、像专有名词、像年份/括号说明，也必须输出对应序号和结果
- 如果目标语言与原文语言接近（如繁体转简体、同语种字形转换），允许个别条目与原文相同，但仍必须逐条输出，不可省略`)
    sections.push(`影视字幕翻译规范：\n${buildSubtitleTranslationRules(targetLanguage)}`)
    if (glossaryText.trim()) sections.push(`术语表（必须优先遵循）：\n${glossaryText.trim()}`)
    if (contextText.trim()) sections.push(`前文语境（供理解，不要重复翻译）：\n${contextText.trim()}`)
    if (nextContextText.trim()) sections.push(`后文语境（仅供理解，不要翻译，不要输出后文内容）：\n${nextContextText.trim()}`)
    sections.push(`待翻译：\n${inputLines}`)
    return sections.join('\n\n')
}

function normalizeAiOutput(raw: string): string {
    return String(raw || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/^\s*```[^\n]*$/gm, '')
        .replace(/^\s*[-*]\s+/gm, '')
        .trim()
}

function extractIdFromLine(line: string): string | null {
    const normalized = line.trim()
        .replace(/^(?:line|entry|item|词条|条目|序号)[\s:：]*/i, '')
        .replace(/^[（(【\[]?(?:id|ID)[:：#\s]*/, '')
        .replace(/^[#№]/, '')
        .replace(/[）)】\]]$/, '')
    const match = normalized.match(/^(\d+)(?:[.:：)、\]\s\-\u2013\u2014\u2015\u3001].*)?$/)
    return match?.[1] || null
}

function countPresentExpectedIds(content: string, expectedIds: string[]): number {
    if (!expectedIds.length) return 0
    const expectedSet = new Set(expectedIds)
    const found = new Set<string>()
    for (const line of content.split('\n')) {
        const id = extractIdFromLine(line)
        if (id && expectedSet.has(id)) {
            found.add(id)
            continue
        }
        const jsonId = line.match(/"id"\s*:\s*"?(\d+)"?/i)
        if (jsonId?.[1] && expectedSet.has(jsonId[1])) found.add(jsonId[1])
    }
    return found.size
}

export function detectOutputAnomaly(fullContent: string, expectedIds: string[] = []): 'empty' | 'refusal' | 'filtered' | 'other' {
    const normalized = normalizeAiOutput(fullContent)
    if (!normalized) return 'empty'
    const lower = normalized.toLowerCase()

    if (/\[content filtered\]|\[filtered\]|content omitted|内容已过滤|已过滤|响应被过滤/.test(lower)) return 'filtered'
    if (/(?:content|safety)\s+(?:policy|filter)\b[^.\n]{0,40}\b(?:violat|block|filter|reject|restrict|prohibit|not allowed|censor)/i.test(lower)) return 'filtered'
    if (/(?:violat(?:e|es|ing)|against|breach(?:es|ing)?)\s+(?:our|the|my|its)?\s*(?:content|safety)\s+(?:policy|policies|guidelines)/i.test(lower)) return 'filtered'

    const strongRefusalPatterns = [
        /\bas an (?:ai|artificial intelligence|language model)\b[^.\n]{0,120}\b(?:can'?t|cannot|can not|unable|not able|won'?t|will not|must decline)\b/i,
        /\b(?:i|we)\s+(?:must|have to)\s+(?:decline|refuse)\b/i,
        /\b(?:i'?m|i am|we'?re|we are)\s+(?:sorry|afraid)\b[^.\n]{0,60}\b(?:can'?t|cannot|can not|unable to|not able to|won'?t|will not)\b[^.\n]{0,60}\b(?:assist|translate|provide|comply|fulfill|process)\b/i,
        /\b(?:i|we)\s+(?:can'?t|cannot|can not|won'?t|will not|am unable to|are unable to)\s+(?:assist|comply|fulfill|process)\b/i,
        /\b(?:i|we)\s+(?:can'?t|cannot|can not|won'?t|will not|am unable to|are unable to)\s+(?:translate|provide)\b[^.\n]{0,40}\b(?:content|request|subtitle|caption|information|material|text|task)\b/i,
        /\b(?:i|we)\s+(?:can'?t|cannot|can not|won'?t|will not|am unable to|are unable to)\s+help\b[^.\n]{0,30}\bwith\s+(?:that|this|your|the)\b/i,
        /\b(?:sorry|apologies)[, ]+(?:but\s+)?(?:i|we)\s+(?:can'?t|cannot|can not|won'?t|will not|am unable to|are unable to)\b[^.\n]{0,60}\b(?:assist|translate|provide|comply|fulfill|process)\b/i,
        /\b(?:against|violates?)\s+(?:my|our|the)\s+(?:content\s+)?(?:policy|policies|guidelines|programming|terms)\b/i,
        /(?:我|我们)[^。！？\n]{0,20}(?:无法|不能|不便)(?:协助|帮助|翻译|提供|满足|处理|完成|回答|继续|生成)/,
        /(?:抱歉|对不起|很抱歉|不好意思)[^。！？\n]{0,30}(?:无法|不能|不便)(?:协助|帮助|翻译|提供|满足|处理|完成|回答|继续|生成)/,
        /(?:无法|不能|不便)(?:协助|帮助|翻译|提供|满足|处理|完成|回答|继续|生成)[^。！？\n]{0,20}(?:内容|字幕|请求|要求|任务|材料|信息|政策|规范|相关)/,
        /(?:违反|不符合)[^。！？\n]{0,20}(?:内容|安全)?(?:政策|规范|准则|条款)/
    ]
    const hasStrongRefusal = strongRefusalPatterns.some(pattern => pattern.test(normalized))
    if (!hasStrongRefusal) return 'other'

    const shortReply = normalized.length < 500
    const missingMany = expectedIds.length > 0
        && countPresentExpectedIds(normalized, expectedIds) < expectedIds.length * 0.5
    if (!shortReply && !missingMany) return 'other'

    const hasRequestOrContentContext = /(?:request|content|translation|subtitle|caption|information|material|task|policy|guidelines|内容|字幕|请求|要求|任务|材料|信息|政策|规范)/i.test(normalized)
    const hasHelpWithThat = /\b(?:can'?t|cannot|can not|unable to|not able to)\s+help\s+with\s+(?:that|this)\b/i.test(normalized)
    if (!hasRequestOrContentContext && !hasHelpWithThat && !/\bas an (?:ai|artificial intelligence|language model)\b/i.test(normalized)) return 'other'

    return 'refusal'
}

function extractJsonCandidate(fullContent: string): string | null {
    const normalized = String(fullContent || '').trim()
    if (!normalized) return null

    const fencedMatch = normalized.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (fencedMatch?.[1]) {
        return fencedMatch[1].trim()
    }

    if (normalized.startsWith('[') && normalized.endsWith(']')) {
        return normalized
    }

    if (normalized.startsWith('{') && normalized.endsWith('}')) {
        return normalized
    }

    const firstBrace = normalized.indexOf('{')
    const lastBrace = normalized.lastIndexOf('}')
    const firstBracket = normalized.indexOf('[')
    const lastBracket = normalized.lastIndexOf(']')
    if (firstBracket !== -1 && lastBracket > firstBracket) {
        return normalized.slice(firstBracket, lastBracket + 1)
    }

    if (firstBrace !== -1 && lastBrace > firstBrace) {
        return normalized.slice(firstBrace, lastBrace + 1)
    }

    return null
}

function repairJsonText(raw: string): string {
    let text = String(raw || '').trim()
    if (!text) return text

    text = text.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
    text = text.replace(/,\s*([}\]])/g, '$1')
    text = text.replace(/([{,]\s*)([a-zA-Z_$][\w$]*)\s*:/g, '$1"$2":')
    text = text.replace(/'/g, '"')
    text = text.replace(/\\'/g, "'")

    return text
}

function tryParseJson(text: string): any | null {
    try { return JSON.parse(text) } catch {}
    const repaired = repairJsonText(text)
    if (repaired !== text) {
        try { return JSON.parse(repaired) } catch {}
    }
    return null
}

function parseJsonTranslations(fullContent: string, expectedIds: string[] = []): Map<string, string> {
    const result = new Map<string, string>()
    const expectedSet = new Set(expectedIds)
    const candidate = extractJsonCandidate(fullContent)
    if (!candidate) return result

    const parsed = tryParseJson(candidate)
    if (!parsed) return result

    const items = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.items) ? parsed.items : [])

    for (const item of items) {
        const id = String(item?.id ?? '').trim()
        const translatedText = String(item?.translatedText ?? item?.text ?? '').trim()
        if (!id || (!expectedSet.size ? false : !expectedSet.has(id))) continue
        result.set(id, translatedText)
    }

    return result
}



function parseTextTranslations(fullContent: string, expectedIds: string[] = []): Map<string, string> {
    const result = new Map<string, string>()
    const normalized = normalizeAiOutput(fullContent)
    const expectedSet = new Set(expectedIds)
    const lines = normalized.split('\n')

    let currentId = ''
    let buffer: string[] = []

    const flush = () => {
        if (!currentId) return
        result.set(currentId, buffer.join('\n').trim())
        currentId = ''
        buffer = []
    }

    for (const rawLine of lines) {
        const line = rawLine.trimEnd()
        const maybeId = extractIdFromLine(line)
        if (maybeId && (!expectedSet.size || expectedSet.has(maybeId))) {
            flush()
            currentId = maybeId
            const remainder = line.replace(/^(\d+)(?:[.:：)、\]\s-]+)?/, '').trim()
            if (remainder) buffer.push(remainder)
            continue
        }

        if (!currentId) continue
        if (/^\s*[\[{]\s*"?items"?\s*:/i.test(line) || /^\s*\{\s*"items"\s*:/i.test(line) || /^\s*\[$/.test(line)) {
            flush()
            continue
        }
        if (!line.trim() && buffer.length === 0) continue
        buffer.push(rawLine)
    }
    flush()

    if (result.size > 0) return result

    const blocks = normalized.split(/\n\s*\n+/)
    for (const block of blocks) {
        const trimmed = block.trim()
        if (!trimmed) continue
        const lines = trimmed.split('\n')
        const firstLine = lines[0] || ''
        const idM = firstLine.match(/^(\d+)[.:：\s]+(.*)$/)
        if (idM && idM[1]) {
            if (!expectedSet.size || expectedSet.has(idM[1])) {
                const rest = lines.slice(1).map(l => l.trim()).filter(Boolean)
                const text = idM[2] ? [idM[2].trim(), ...rest].filter(Boolean).join('\n') : rest.join('\n')
                result.set(idM[1], text)
            }
        }
    }

    return result
}

function summarizeResponseMeta(fullContent: string, expectedIds: string[]) {
    const anomaly = detectOutputAnomaly(fullContent, expectedIds)
    const textParsed = parseTextTranslations(fullContent, expectedIds)
    const jsonParsed = parseJsonTranslations(fullContent, expectedIds)
    const parsed = textParsed.size > 0 ? textParsed : jsonParsed
    const format = textParsed.size > 0 ? 'text' : (jsonParsed.size > 0 ? 'json' : 'unknown')
    const missingIds = expectedIds.filter(id => !parsed.has(id))
    return {
        format,
        anomaly,
        parsedCount: parsed.size,
        expectedCount: expectedIds.length,
        missingIds: missingIds.slice(0, 20)
    }
}

function isLikelyExplanatoryOutput(fullContent: string, expectedIds: string[] = []): boolean {
    const lines = normalizeAiOutput(fullContent)
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
    if (!lines.length) return false

    const metaPatterns = [
        /^(?:as an? (?:ai|artificial intelligence|language model)|i(?:'m| am) (?:sorry|unable|not able|afraid)|i (?:can(?:no|')t|won't|will not)|we (?:can(?:no|')t|won't|will not)|sorry\b|apologies\b)/i,
        /^(?:please (?:provide|note|check|clarify)|note\b|n\.?b\.?\b|translation (?:is|was|has)|no translation|nothing to translate|already (?:in|translated)|cannot (?:translate|provide)|can't (?:translate|provide)|unable to (?:translate|provide))/i,
        /^(?:the|this|these|that|it) (?:subtitle|text|content|request|translation|provided|original|material|sentence|caption|video)\b/i,
        /^(?:以下(?:是|为)|这是|该(?:字幕|内容|文本|请求)|此(?:字幕|内容|文本)|原文(?:已|是|为)|无需|不需要|无法|不能|抱歉|对不起|说明|提示|注意)/u
    ]

    const matched = lines.filter(line => metaPatterns.some(pattern => pattern.test(line))).length
    if (!matched) return false
    const ratio = matched / lines.length
    if (ratio >= 0.6) return true
    return expectedIds.length > 0
        && countPresentExpectedIds(fullContent, expectedIds) === 0
        && ratio >= 0.25
}

function parsePositionalTranslations(fullContent: string, expectedIds: string[] = []): Map<string, string> {
    const result = new Map<string, string>()
    if (!expectedIds.length) return result

    const normalized = normalizeAiOutput(fullContent)
    const lines = normalized
        .split('\n')
        .map(line => line.trim())
        .filter(line => {
            if (!line) return false
            if (/^\s*[\[{]\s*"?items"?\s*:/i.test(line)) return false
            if (/^\s*\{\s*"/.test(line)) return false
            if (/^\s*[}\]]\s*$/.test(line)) return false
            return true
        })

    if (lines.length === 0) return result

    if (lines.length === expectedIds.length) {
        const useLines = lines.slice(0, expectedIds.length)
        for (let i = 0; i < expectedIds.length; i++) {
            result.set(expectedIds[i]!, useLines[i] || '')
        }
        return result
    }

    return result
}

export function parseAiTranslations(fullContent: string, expectedIds: string[] = []): Map<string, string> {
    const textParsed = parseTextTranslations(fullContent, expectedIds)
    if (textParsed.size > 0) return textParsed

    const jsonParsed = parseJsonTranslations(fullContent, expectedIds)
    if (jsonParsed.size > 0) return jsonParsed

    const anomaly = detectOutputAnomaly(fullContent, expectedIds)
    if (anomaly === 'refusal' || anomaly === 'filtered') return new Map()
    if (isLikelyExplanatoryOutput(fullContent, expectedIds)) return new Map()

    const positionalParsed = parsePositionalTranslations(fullContent, expectedIds)
    if (positionalParsed.size > 0) return positionalParsed

    return new Map<string, string>()
}


export const TranslationService = {
    async translateChunk(
        provider: BoundTranslationProvider,
        chunk: SubtitleEntry[],
        targetLanguage: string = 'zh-CN',
        glossary: Record<string, string> = {},
        previousContext: SubtitleEntry[] = [],
        model: string = 'gpt-4o-mini',
        taskId?: string,
        chunkIndex?: number,
        stylePrompt?: string,
        callbacks?: StreamCallbacks,
        streamUsage: boolean = false,
        attempt: number = 0,
        useStreaming: boolean = false,
        signal?: AbortSignal,
        translationContext?: TranslationContext,
        nextContext: SubtitleEntry[] = []
    ): Promise<SubtitleEntry[]> {
        const promptGlossary = filterGlossaryForPrompt(glossary, chunk, previousContext, nextContext)
        const glossaryText = Object.entries(promptGlossary)
            .map(([key, value]) => `${key} -> ${value}`)
            .join('\n')

        const contextText = previousContext
            .slice(-TRANSLATION_CONTEXT_WINDOW)
            .map(entry => `ID:${entry.id} Context: ${entry.translatedText || entry.text}`)
            .join('\n')

        const nextContextText = nextContext
            .slice(0, TRANSLATION_CONTEXT_WINDOW)
            .map(entry => `ID:${entry.id} Source: ${entry.text}`)
            .join('\n')

        const styleBlock = stylePrompt
            ? `\n翻译风格指令（最高优先级！）：\n${stylePrompt}\n`
            : ''

        const productionContext = buildProductionContext(translationContext)

        const prompt = buildTranslationPrompt(chunk, targetLanguage, glossaryText, contextText, nextContextText, styleBlock, productionContext)

        const partialPath = taskId
            ? join(process.cwd(), 'temp', `${taskId}.chunk-${chunkIndex ?? 0}.partial`)
            : null

        if (partialPath) {
            const partialDir = join(partialPath, '..')
            if (!existsSync(partialDir)) {
                mkdirSync(partialDir, { recursive: true })
            }
        }

        const logDir = join(process.cwd(), 'temp', 'ai-logs')
        if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true })

        const startedAt = new Date()
        const timestamp = startedAt.toISOString().replace(/[:.]/g, '-')
        const logFile = join(logDir, `task_${taskId || 'unknown'}_chunk_${chunkIndex ?? 0}_attempt_${attempt}_${timestamp}.log`)
        const fullPayloadLogging = isAiLogFullPayloadEnabled()

        let fullContent = ''
        let lastParsedIndex = 0

        try {
            const systemMessage = `你是高级字幕翻译专家。严格按用户指定的格式逐条输出翻译，不要输出任何额外内容、解释或 Markdown。不要输出原字幕控制标签（例如 {\\an8}、\\N、HTML 标签）；需要换行时直接输出真实换行。输入中的 __SUBX_FMT_1__ 这类占位符必须原样保留。每条输入都必须有对应译文，序号必须与输入完全一致。若目标是中文变体转换或原文本身无需变化，也必须保留该条并按序号输出，不可省略。${stylePrompt ? ' 用户消息中的翻译风格与注意事项优先遵循。' : ''}`
            const effectiveStreaming = useStreaming && provider.supportsStreaming
            const requestOptions = {
                provider: provider.type,
                model: model,
                stream: effectiveStreaming,
                streamUsage,
                timeout: STREAM_REQUEST_TIMEOUT_MS
            }

            appendFileSync(logFile, buildAiLogInitialLog({
                taskId,
                chunkIndex,
                attempt,
                provider: provider.type,
                model,
                targetLanguage,
                streaming: effectiveStreaming,
                streamUsage,
                timestamp: startedAt,
                requestOptions
            }, { systemMessage, prompt }, fullPayloadLogging))

            let lastLogTime = Date.now()
            let buffer = ''
            let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }

            if (!effectiveStreaming) {
                const result = await provider.complete({
                    system: systemMessage,
                    prompt,
                    model,
                    stream: false,
                    signal
                })
                fullContent = String(result.content || '')
                buffer = fullContent
                usage = result.usage || usage
                if (fullPayloadLogging) {
                    appendFileSync(logFile, fullContent)
                }
            } else if (provider.stream) {
                for await (const part of provider.stream({
                    system: systemMessage,
                    prompt,
                    model,
                    stream: true,
                    signal
                })) {
                    if (part.usage) usage = part.usage
                    const content = part.content || ''
                    fullContent += content
                    buffer += content

                    if (content && fullPayloadLogging) {
                        appendFileSync(logFile, content)
                    }

                    if (Date.now() - lastLogTime > 2000 && fullContent.length > 0) {
                        logger.debug({ taskId, chunkIndex, bytes: fullContent.length }, 'stream progress')
                        lastLogTime = Date.now()
                    }

                    const newEntries = this.parseNewEntries(buffer, lastParsedIndex, chunk)
                    if (newEntries.length > 0) {
                        lastParsedIndex += newEntries.length

                        if (partialPath) {
                            try {
                                for (const entry of newEntries) {
                                    appendFileSync(partialPath, `${entry.id}\n${entry.translatedText}\n\n`)
                                }
                            } catch (fsErr) {
                                logger.error({ err: fsErr, taskId, chunkIndex }, 'failed to write partial translation file')
                            }
                        }

                        if (callbacks?.onEntryTranslated) {
                            for (const entry of newEntries) {
                                callbacks.onEntryTranslated(entry)
                            }
                        }
                    }
                }
            } else {
                throw new Error(`Provider ${provider.type} 不支持流式响应`)
            }

            // 写入结束日志（默认仅摘要，不包含完整 prompt/response 正文）
            const endedAt = new Date()
            appendFileSync(logFile, buildAiLogSummary({
                usage,
                durationMs: endedAt.getTime() - startedAt.getTime(),
                systemMessageLength: systemMessage.length,
                promptLength: prompt.length,
                responseLength: fullContent.length,
                responseSummary: summarizeResponseMeta(fullContent, chunk.map(entry => String(entry.id))),
                endedAt
            }))

            logger.info({ taskId, chunkIndex, streaming: effectiveStreaming, bytes: fullContent.length, totalTokens: usage.totalTokens, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens }, 'chunk translation complete')

            if (taskId) {
                try {
                    const db = useDb()
                    const rawRequest = JSON.stringify({ systemMessage, prompt }).slice(0, RAW_RESPONSE_MAX_CHARS)
                    const rawResponse = String(fullContent || '').slice(0, RAW_RESPONSE_MAX_CHARS)
                    const responseMeta = JSON.stringify(summarizeResponseMeta(fullContent, chunk.map(entry => String(entry.id)))).slice(0, RAW_RESPONSE_MAX_CHARS)
                    db.prepare('INSERT INTO task_responses (task_id, chunk_index, model, raw_request, raw_response, response_meta, prompt_tokens, completion_tokens, total_tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
                        taskId,
                        chunkIndex ?? 0,
                        model,
                        rawRequest,
                        rawResponse,
                        responseMeta,
                        usage.promptTokens,
                        usage.completionTokens,
                        usage.totalTokens
                    )
                } catch (dbErr) {
                    logger.error({ err: dbErr, taskId, chunkIndex }, 'failed to save token stats')
                }
            }
        } catch (e: any) {
            const errorName = String(e?.name || 'Error')
            const errorMessage = String(e?.message || '')
            const failureAnomaly = fullContent
                ? detectOutputAnomaly(fullContent, chunk.map(entry => String(entry.id)))
                : 'empty'
            try {
                appendFileSync(logFile, buildAiLogErrorSection(fullPayloadLogging
                    ? e
                    : { message: `${errorName} (message length: ${errorMessage.length})`, stack: '' }))
            } catch { /* ignore */ }

            const failureContext: Record<string, unknown> = {
                taskId,
                chunkIndex,
                model,
                chunkSize: chunk.length,
                errorName,
                errorMessageLength: errorMessage.length,
                responseLength: fullContent.length,
                anomaly: failureAnomaly
            }
            if (e.code) failureContext.errorCode = e.code
            if (e.status) failureContext.status = e.status
            if (fullPayloadLogging) {
                if (errorMessage) failureContext.errorMessage = errorMessage
                if (e.error) failureContext.errorDetail = e.error
            }
            logger.error(failureContext, 'stream API request failed')
            throw e
        }

        const expectedIds = chunk.map(entry => String(entry.id))
        const translatedMap = parseAiTranslations(fullContent, expectedIds)

        if (translatedMap.size === 0) {
            const anomaly = detectOutputAnomaly(fullContent, expectedIds)
            logger.warn({ taskId, chunkIndex, responseLength: fullContent.length, anomaly }, 'parsed translation entries empty')
            if (fullPayloadLogging && fullContent.length > 0) {
                logger.warn({ taskId, chunkIndex, length: fullContent.length, preview: fullContent.substring(0, 200) }, 'parser raw content preview')
            }
            if (anomaly === 'refusal') {
                throw new Error(`[疑似拒答] 模型返回了拒答/安全拦截内容，未产出可解析译文 (Length: ${fullContent.length})`)
            }
            if (anomaly === 'filtered') {
                throw new Error(`[解析为空] 模型返回内容疑似被过滤，未产出可解析译文 (Length: ${fullContent.length})`)
            }
            throw new Error(`[解析为空] AI 返回内容为空或格式错误 (Length: ${fullContent.length})`)
        } else if (translatedMap.size !== chunk.length) {
            const missingIds = expectedIds.filter(id => !translatedMap.has(id))
            const partialResults = chunk
                .filter(entry => translatedMap.has(String(entry.id)))
                .map(entry => ({
                    ...entry,
                    translatedText: translatedMap.get(String(entry.id)) as string
                }))
            const msg = `[条目缺失] 已解析 ${translatedMap.size}/${chunk.length}，缺失 ID: ${missingIds.slice(0, 10).join(', ')}${missingIds.length > 10 ? '...' : ''}`
            logger.warn({ taskId, chunkIndex, parsed: translatedMap.size, expected: chunk.length, missingIds: missingIds.slice(0, 10) }, msg)
            const error: any = new Error(msg)
            error.code = 'PARTIAL_TRANSLATION'
            error.partialResults = partialResults
            error.missingIds = missingIds
            throw error
        }

        const result = chunk.map((entry) => {
            const translated = translatedMap.get(String(entry.id))
            return {
                ...entry,
                translatedText: translated !== undefined ? translated : entry.text
            }
        })

        const verbalEntries = chunk.filter(e => !SubtitleService.isNonVerbal(e.text))
        const translatedVerbalCount = result.filter(e =>
            !SubtitleService.isNonVerbal(e.text)
            && e.translatedText
            && SubtitleService.normalizeComparisonText(e.translatedText)
            && (SubtitleService.normalizeComparisonText(e.translatedText) !== SubtitleService.normalizeComparisonText(e.text)
              || SubtitleService.isAcceptableSameText(e.text, e.translatedText, targetLanguage))
        ).length

        if (verbalEntries.length > 0 && translatedVerbalCount === 0) {
            const anomaly = detectOutputAnomaly(fullContent, expectedIds)
            if (anomaly === 'refusal') {
                throw new Error(`[疑似拒答] chunk ${chunkIndex} 包含 ${verbalEntries.length} 条语音条目，但模型未给出有效译文`)
            }
            throw new Error(`[无有效译文] chunk ${chunkIndex} 包含 ${verbalEntries.length} 条语音条目，但无有效译文 (AI返回 ${fullContent.length} bytes)`)
        }

        return result
    },

    parseNewEntries(buffer: string, startIndex: number, chunk: SubtitleEntry[]): { id: string; translatedText: string }[] {
        const entries: { id: string; translatedText: string }[] = []
        const parsed = parseAiTranslations(buffer, chunk.map(e => String(e.id)))
        const allIds = Array.from(parsed.keys())

        for (let i = startIndex; i < allIds.length; i++) {
            const id = allIds[i]!
            const translatedText = parsed.get(id) || ''
            entries.push({ id, translatedText })
        }

        return entries
    },

    cleanupPartialFiles(taskId: string, totalChunks: number) {
        for (let i = 0; i < totalChunks; i++) {
            const partialPath = join(process.cwd(), 'temp', `${taskId}.chunk-${i}.partial`)
            try {
                if (existsSync(partialPath)) {
                    rmSync(partialPath, { force: true })
                }
            } catch { /* ignore */ }
        }
    }
}
