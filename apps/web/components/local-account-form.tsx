'use client'

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'

/** Use the deployment's existing password provider in a self-hosted local window. */
export function LocalAccountForm({
  register = false,
  onSignedIn,
  children,
}: {
  register?: boolean
  onSignedIn: () => void
  children: ReactNode
}) {
  const [enabled, setEnabled] = useState<boolean>()
  const [other, setOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
      setEnabled(false)
      return
    }
    let active = true
    void authClient
      .$fetch<{ enabled: boolean }>('/local-password-mode')
      .then(({ data }) => {
        if (active) setEnabled(data?.enabled === true)
      })
      .catch(() => {
        if (active) setEnabled(false)
      })
    return () => {
      active = false
    }
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email')).trim()
    const password = String(fields.get('password'))
    setBusy(true)
    setError('')
    try {
      const result = register
        ? await authClient.signUp.email({
            email,
            password,
            name: String(fields.get('name')).trim(),
          })
        : await authClient.signIn.email({ email, password })
      if (result.error) {
        const messages: Record<string, string> = {
          INVALID_EMAIL_OR_PASSWORD: '邮箱或密码不正确。',
          USER_ALREADY_EXISTS: '此邮箱已经注册，请返回登录。',
          USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: '此邮箱已经注册，请返回登录。',
          PASSWORD_TOO_SHORT: '密码至少需要 8 个字符。',
        }
        setError(messages[result.error.code ?? ''] ?? result.error.message ?? '请求失败，请重试。')
      } else if (result.data?.token) onSignedIn()
      else setError('请返回登录页，用你的邮箱和密码登录。')
    } catch {
      setError('暂时无法连接本机服务，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }
  if (enabled === undefined)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        正在读取登录方式…
      </p>
    )
  if (!enabled || other)
    return (
      <>
        {children}
        {enabled && (
          <Button variant="link" onClick={() => setOther(false)}>
            使用本机账号
          </Button>
        )}
      </>
    )
  return (
    <>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {register && (
          <div className="grid gap-2">
            <Label htmlFor="name">昵称</Label>
            <Input name="name" id="name" autoComplete="name" required maxLength={80} />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="email">电子邮箱</Label>
          <Input name="email" id="email" type="email" autoComplete="username" required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">密码</Label>
          <Input
            name="password"
            id="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            minLength={register ? 8 : undefined}
            maxLength={register ? 128 : undefined}
            required
          />
        </div>
        {register && (
          <p className="text-sm text-muted-foreground">
            新账号在这台电脑上创建。已有工作区请用原账号登录。
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive-text">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {register ? '创建本机账号' : '登录'}
        </Button>
      </form>
      <Button variant="link" onClick={() => setOther(true)}>
        其他登录方式
      </Button>
    </>
  )
}
