'use client'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { Me } from '@/lib/api'

const endpoint = '/ddbot-local/computer'

/** Only the installed Mac gateway offers pairing. Other deployments keep their setup flow. */
export function useLocalMacPairing() {
  const [available, setAvailable] = useState<boolean | null>(null)
  useEffect(() => {
    if (location.hostname !== '127.0.0.1') {
      setAvailable(false)
      return
    }
    const controller = new AbortController()
    fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(async (res) => res.ok && (await res.json()).available === true)
      .then(setAvailable)
      .catch(() => {
        if (!controller.signal.aborted) setAvailable(false)
      })
    return () => controller.abort()
  }, [])
  return available
}

export function LocalMacComputer({ me, onStart }: { me: Me; onStart: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'confirm' | 'waiting'>('idle')
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (phase !== 'waiting') return
    const timer = setTimeout(() => {
      setMessage('暂未收到这台 Mac 的上线通知。请检查本机服务后重试。')
      setPhase('idle')
    }, 30_000)
    return () => clearTimeout(timer)
  }, [phase])
  async function connect() {
    if (phase !== 'idle' || !me.memberId || !me.activeWorkspaceId) return
    setMessage('')
    setPhase('confirm')
    try {
      const result = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-ddbot-workspace': me.activeWorkspaceId,
          'x-ddbot-member': me.memberId,
        },
      })
      const body = await result.json()
      if (!result.ok) throw new Error(body.error || '未能连接这台 Mac，请重试。')
      setPhase('waiting')
      onStart()
    } catch (error) {
      setMessage(
        error instanceof TypeError ? '本机服务暂时无法连接，请重试。' : (error as Error).message,
      )
      setPhase('idle')
    }
  }
  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div>
          <h2 className="font-bold">在这台 Mac 上运行</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            DD Bot 已安装。授权后，这个工作区的 AI 队友就可以使用这台 Mac 和本机已登录的模型账号。
          </p>
        </div>
        <Button onClick={() => void connect()} disabled={phase !== 'idle'}>
          {phase === 'confirm'
            ? '请在 Mac 上确认…'
            : phase === 'waiting'
              ? '正在等待本机上线…'
              : '连接这台 Mac'}
        </Button>
        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
