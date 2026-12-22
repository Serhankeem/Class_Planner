import { validateTemplates, type Draft } from './quick-plan.ts'
import { empty, validate, type Data } from './planner.ts'

export type Workspace = 'personal' | 'workshop' | 'bakery'
export type Snapshot = { revision: number; data: Data }
let connection: Promise<IDBDatabase> | undefined

function database() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('class-planner', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('workspaces')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      connection = undefined
      reject(request.error)
    }
  })
  return connection
}

export async function load(workspace: Workspace): Promise<Snapshot> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const request = db.transaction('workspaces').objectStore('workspaces').get(workspace)
    request.onsuccess = () => resolve(request.result ?? { revision: 0, data: empty() })
    request.onerror = () => reject(request.error)
  })
}

export async function write(workspace: Workspace, previous: Snapshot, data: Data, draft?: Draft): Promise<Snapshot> {
  validate(data)
  validateTemplates(data.templates)
  const db = await database()
  const next = { revision: previous.revision + 1, data }
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspaces', 'readwrite')
    const store = tx.objectStore('workspaces')
    const request = store.get(workspace)
    let conflict = false
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== previous.revision) {
        conflict = true
        tx.abort()
      } else {
        store.put(next, workspace)
        if (draft) store.put(draft, 'draft:' + workspace)
      }
    }
    tx.oncomplete = () => resolve(next)
    tx.onabort = () => reject(new Error(conflict
      ? '다른 탭에서 변경했습니다. 새로고침한 후 다시 시도하세요.'
      : '브라우저에 저장할 수 없습니다. 저장 공간을 확인하세요.'))
  })
}

export function readBackup(raw: string, workspace: Workspace): Data {
  const file = JSON.parse(raw)
  if (file?.version !== 1 || file.workspace !== workspace) {
    throw new Error('현재 공간과 일치하는 클래스 플래너 백업 파일을 선택하세요.')
  }
  validate(file.data)
  validateTemplates(file.data.templates)
  return file.data
}

export function download(filename: string, contents: string, mime: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function csv(rows: string[][]) {
  return '\uFEFF' + rows.map((row) => row.map((cell) => {
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell
    return '"' + safe.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}

export async function loadDraft(workspace: Workspace): Promise<Draft | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const request = db.transaction('workspaces').objectStore('workspaces').get('draft:' + workspace)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function saveDraft(workspace: Workspace, draft: Draft) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('workspaces', 'readwrite')
    tx.objectStore('workspaces').put(draft, 'draft:' + workspace)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
