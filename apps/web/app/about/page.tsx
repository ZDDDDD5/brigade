import type { Metadata } from 'next'
import Link from 'next/link'
import { BrigadeMark } from '@/components/brigade-mark'

export const metadata: Metadata = { title: '关于 DD Bot', robots: { index: false } }

export default function About() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-6 py-12">
      <BrigadeMark className="size-14" />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">DD Bot</h1>
        <p className="mt-1 text-muted-foreground">有事滴一下。</p>
      </div>
      <p>在这个中文工作台里，你可以和 AI 队友单聊，也可以建立固定群、点名分工，或由群管理员接单。常用队友和群聊可以分组、置顶。</p>
      <section>
        <h2 className="font-semibold">本机版如何工作</h2>
        <p className="mt-2">Mac 窗口和浏览器连接同一个本地工作台。账号、聊天和任务文件保存在这套部署中。队友使用在线模型时，相关任务内容会发给模型服务。</p>
      </section>
      <nav className="flex flex-wrap gap-5 underline underline-offset-4" aria-label="工作台与文档">
        <Link href="/app">打开工作台</Link>
        <a href="https://github.com/ZDDDDD5/brigade/blob/main/docs/zh-cn-workbench.md">使用与更新说明</a>
      </nav>
      <footer className="border-t pt-4 text-sm text-muted-foreground">
        DD Bot 在 Georges Petrov 的开源项目 <a className="underline" href="https://github.com/gmpetrov/brigade">Brigade</a> 基础上开发，
        沿用 <a className="underline" href="https://github.com/ZDDDDD5/brigade/blob/main/LICENSE">MIT 许可证</a>。
      </footer>
    </main>
  )
}
