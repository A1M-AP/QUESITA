import { contextBridge, ipcRenderer } from 'electron'

const IPC_CHANNEL = 'quesita:call'

// Espone al renderer un solo punto d'accesso, senza API di Node.
contextBridge.exposeInMainWorld('quesita', {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke(IPC_CHANNEL, method, args)
})
