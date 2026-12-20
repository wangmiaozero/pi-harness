import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_INVOKE, IPC_EVENT } from '../shared/ipc/channels'
import type { SkyBarAPI, SkyBarCommand } from '../shared/ipc/api-types'
function listen<T>(channel: string, fn: (e: T) => void) {
  const handler = (_: IpcRendererEvent, data: T) => fn(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}
async function voice<T>(op: string, data: object = {}): Promise<T> {
  const result = await ipcRenderer.invoke(IPC_INVOKE.skyVoice, { op, ...data })
  if (!result.ok) throw new Error(result.error)
  return result.data
}
const bar: SkyBarAPI = {
  request: (input: SkyBarCommand) => ipcRenderer.invoke(IPC_INVOKE.skyBar, input),
  subscribe: (fn) => listen(IPC_EVENT.skyPanel, fn),
  voice: {
    get: () => voice('get'),
    prepare: () => voice('prepare'),
    start: (callId, offerSdp) => voice('start', { callId, offerSdp }),
    signal: (callId, message) => voice('signal', { callId, message }),
    audio: (callId, data) => voice('audio', { callId, data }),
    stop: (callId) => voice('stop', { callId }),
    mute: (callId, muted) => voice('mute', { callId, muted }),
    onEvent: (fn) => listen(IPC_EVENT.voiceEvent, fn)
  }
}
contextBridge.exposeInMainWorld('skyBar', bar)
// Reuse the audio client without granting the panel the main window's API.
contextBridge.exposeInMainWorld('piSwitch', { agentSettings: { voice: bar.voice } })
