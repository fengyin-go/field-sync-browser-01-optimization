/**
 * 网络连通性检测与状态管理。
 * 监听浏览器 online/offline 事件，提供当前网络状态和变化回调。
 */

import { ref } from 'vue'

const online = ref(typeof navigator !== 'undefined' ? navigator.onLine : true)

type ConnectionCallback = (isOnline: boolean) => void
const listeners: ConnectionCallback[] = []

function handleOnline() {
  online.value = true
  for (const cb of listeners) cb(true)
}

function handleOffline() {
  online.value = false
  for (const cb of listeners) cb(false)
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
}

export function isOnline(): boolean {
  return online.value
}

export function onConnectivityChange(callback: ConnectionCallback): () => void {
  listeners.push(callback)
  return () => {
    const index = listeners.indexOf(callback)
    if (index >= 0) listeners.splice(index, 1)
  }
}

export function watchOnline(): typeof online {
  return online
}