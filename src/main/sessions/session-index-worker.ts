import { listSessionMetadata } from './session-metadata'
import { parentPort } from 'node:worker_threads'
import type { SessionIndexRequest, SessionIndexResponse } from './session-index-client'

const port = parentPort!
let queue = Promise.resolve()
port.on('message', (request: SessionIndexRequest) => {
  queue = queue.then(async () => {
    try {
      if (request.agentDir === undefined) delete process.env.PI_CODING_AGENT_DIR
      else process.env.PI_CODING_AGENT_DIR = request.agentDir
      const sessions = await listSessionMetadata(await import('@earendil-works/pi-coding-agent'))
      port.postMessage({ requestId: request.requestId, sessions } satisfies SessionIndexResponse)
    } catch (error) {
      port.postMessage({
        requestId: request.requestId,
        error: error instanceof Error ? error.message : String(error)
      } satisfies SessionIndexResponse)
    }
  })
})
