import { contextBridge, ipcRenderer, webUtils } from 'electron'

const IPC_CHANNEL = 'quesita:call'
const DRAG_CHANNEL = 'quesita:drag'

// Espone al renderer pochi punti d'accesso, senza API di Node.
contextBridge.exposeInMainWorld('quesita', {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke(IPC_CHANNEL, method, args),
  /** Percorso sul disco di un file trascinato nella finestra. */
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  /** Avvia il trascinamento di un file di una lezione fuori dall'app. */
  startDrag: (fileId: string) => ipcRenderer.send(DRAG_CHANNEL, fileId)
})
