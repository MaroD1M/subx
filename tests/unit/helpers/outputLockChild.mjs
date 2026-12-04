import { acquireOutputLocks } from '../../../server/utils/outputLock.ts'

const [mode, target] = process.argv.slice(2)

function send(message) {
  if (process.send) process.send(message)
}

if (mode === 'hold') {
  const release = acquireOutputLocks([target])
  send({ type: 'acquired' })
  process.on('message', (message) => {
    if (message === 'release') {
      release()
      send({ type: 'released' })
      process.exit(0)
    }
  })
  process.on('disconnect', () => {
    release()
    process.exit(0)
  })
} else if (mode === 'acquire-exit') {
  acquireOutputLocks([target])
  send({ type: 'acquired' })
  process.exit(0)
} else if (mode === 'try-once') {
  send({ type: 'ready' })
  process.once('message', (message) => {
    if (message !== 'go') return
    try {
      const release = acquireOutputLocks([target])
      send({ type: 'result', ok: true })
      process.on('message', (next) => {
        if (next === 'release') {
          release()
          process.exit(0)
        }
      })
    } catch (error) {
      send({ type: 'result', ok: false, message: String(error?.message ?? error) })
      process.exit(0)
    }
  })
  process.on('disconnect', () => process.exit(0))
}
