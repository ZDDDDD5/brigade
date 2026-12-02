# DD Bot

**有事滴一下。** DD Bot 是一个在自己电脑上运行的中文 AI 队友工作台。你可以和单个队友聊，也可以建固定群，把任务交给群管理员，再点名让其他队友接手。

## 在 Mac 上使用

已经部署好本地服务时，从「应用程序」打开 **DD Bot**，或在本机浏览器打开 [中文工作台](http://127.0.0.1:3000/app)。两种入口连接同一套服务，使用相同工作区里的队友、聊天和文件。

- 在侧栏整理或置顶常用队友和群聊。进入群后可以布置任务、查看回执、审批和生成的文件。
- 在首次设置里选择「连接这台 Mac」，核对工作区后确认。队友执行本地任务时，这台电脑需要保持开机；在线模型还需要网络。
- 工作台账号管理成员与工作区。模型账号单独连接。本地版使用 Codex 时，任务记录保存在各自执行目录下的 `codex/`。

已有部署安装 Mac 窗口，在仓库根目录运行：

```sh
apps/desktop/local-macos/install.sh
open "/Applications/DD Bot.app"
```

## 构建和维护

Git 仓库沿用 [ZDDDDD5/brigade](https://github.com/ZDDDDD5/brigade)。构建使用 Node.js 24 和 pnpm 10.34.6。中文界面、数据库升级和本地服务的启动方式见[本地部署与更新说明](docs/zh-cn-workbench.md#中文版构建与升级)。首次搭建所需的服务与配置见[开发指南](docs/development.md)。已有本机数据的部署应使用自己的服务配置。

主要目录有 `apps/web`（工作台）、`apps/api`（数据与工作区）、`apps/runner`（执行任务）、`apps/desktop/local-macos`（Mac 窗口）和 `scripts/zh-cn`（中文版本构建）。

## 项目来源

DD Bot 源自 Georges Petrov 的开源项目 Brigade。在这个基础上，我们增加了中文工作台、Mac 本地窗口、置顶分组、固定群和任务分工，以及独立的 Codex 对话记录。[上游仓库](https://github.com/gmpetrov/brigade) · [MIT 许可证与原作者版权声明](LICENSE)
