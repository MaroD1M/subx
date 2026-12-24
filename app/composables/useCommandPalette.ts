export function useCommandPalette() {
  const open = useState<boolean>('ui:command-palette', () => false)

  function show() {
    open.value = true
  }

  function close() {
    open.value = false
  }

  function toggle() {
    open.value = !open.value
  }

  return { open, show, close, toggle }
}
