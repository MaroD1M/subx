/* eslint-disable no-console */
function formatScope(scope: string) {
  return `[${scope}]`
}

export function clientWarn(scope: string, ...args: unknown[]) {
  console.warn(formatScope(scope), ...args)
}

export function clientError(scope: string, ...args: unknown[]) {
  console.error(formatScope(scope), ...args)
}
