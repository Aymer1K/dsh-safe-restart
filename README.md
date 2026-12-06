# dsh-safe-restart

DeepSeek Harness 的 Windows 重启与插件恢复工具。左键单击标题栏的 **↻** 可以立即重启。右键可以选择安全模式、恢复插件或回滚配置。支持 Desktop 和本机浏览器中的 `dsh web`。

[English guide](README.en.md) · [MIT 许可证](LICENSE)

## 安装到本机配置

需要 Node.js 20 或更高版本。将仓库保存在固定目录，在仓库根目录打开 PowerShell。关闭对应的 DSH 实例，然后注册需要使用的配置。

```powershell
node bin/cli.mjs install-profile --profile=desktop
node bin/cli.mjs install-profile --profile=web
```

再次启动 DSH 即可使用按钮。命令会备份配置、登记本地 `file:` 依赖，并在配置的 `node_modules` 下建立指向本仓库的目录联接。移动仓库会使联接失效。已有的其他安装副本会触发冲突提示。`DSH_HOME` 可指定数据根目录，默认是用户目录下的 `.dsh`。所有离线配置命令默认选择 `desktop`。

## 标题栏和系统托盘

标题栏和恢复面板默认使用中文。若需英文，在当前 DSH 页面的开发者工具控制台运行 `localStorage.setItem('dsh-safe-restart:lang', 'en')` 并重新加载。运行 `localStorage.removeItem('dsh-safe-restart:lang')` 后重新加载即可恢复中文。插件添加的托盘菜单始终使用中文。

从右键菜单或托盘进入安全模式时会先提示影响范围和恢复方法，默认选中「取消」。启动后，标题栏下方的「安全模式运行中」提示提供「恢复并重启」按钮。从标题栏、菜单或提示条发起重启时，居中等待框会显示本次操作。等待超过两秒会显示交接进度，新实例就绪后自动刷新。重启请求失败时，等待框关闭，按钮下方显示原因，控制台记录带 `[dsh-safe-restart]` 前缀的警告。

Desktop 按钮贴在系统最小化按钮左边，随 Windows 标题栏可用区域变化自动移动。网页按钮在右上角。左键重启会沿用当前的隔离设置。右键菜单中的「退出安全模式并恢复重启」会同时退出安全模式、恢复所有隔离的插件并重启。琥珀色圆点表示存在隔离设置，悬停可查看数量。

右键菜单支持上下方向键选择和 Esc 关闭。「插件安全与崩溃恢复」顶部显示当前模式、启动健康状态、托盘补丁连接状态和连续失败次数。下方按列表显示已启用和已隔离的插件、带备份原因和时间的配置快照，以及最近的崩溃诊断。禁用、恢复和回滚会立即写入配置，重新启动后加载相应插件。

### 安装或还原 Desktop 托盘补丁

补丁针对 DSH v44.11.5 和 `@deepseek-ai/dsh-desktop` 0.2.3-alpha.2 的 Electron 主进程。以下目录是示例，请替换为包含 `resources\app.asar` 的 Desktop 安装目录。

```powershell
$installDir = 'C:\Apps\DeepSeek Harness'
node bin/cli.mjs patch status "--install=$installDir"
node bin/cli.mjs patch dry-run "--install=$installDir"
node bin/cli.mjs patch build "--install=$installDir"
```

`dry-run` 在内存中验证锚点和改写结果。`build` 将原始档案备份到 `app.asar.orig`，写入候选档案 `app.asar.dsh-safe-restart`、SHA256 记录和带内容哈希的引导模块目录。补丁会调整 ASAR 偏移并重算 `lib/main.js` 的文件与分块 SHA256，然后逐文件读回验证。外置的 `app.asar.unpacked` 文件继续使用原路径。

- **手动替换**。完全退出 Desktop 后运行 `node bin/cli.mjs patch swap "--install=$installDir"`，再手动启动。
- **自动替换**。运行 `node bin/cli.mjs patch detach "--install=$installDir"`。它通过 Windows WMI 创建独立工作进程，退出当前实例、替换档案并启动 Desktop。工作进程在 30 秒内看不到目标程序窗口时，会还原原始档案并重新启动。可在 `resources\app.asar.dsh-safe-restart.log` 查看结果。返回的 PID 表示工作进程已提交。
- **撤销补丁**。退出 Desktop 后运行 `node bin/cli.mjs patch revert "--install=$installDir"`，再启动。还原会核对备份哈希。也可使用 `--asar=<完整文件路径>` 指定档案。
- **Desktop 升级**。先还原旧补丁并归档旧版本的备份和记录，再针对新版本执行 `dry-run`。锚点不匹配、原始备份属于其他版本或候选档案校验失败时，工具会停止替换。若发行版额外在可执行文件中强制验证原始 ASAR，修改后的档案可能无法启动，使用上述还原流程。

**从托盘补丁 v1 升级到 v2** 时，`patch status` 会对 v1 显示 `patched: true` 和 `outdated: true`。完全退出 DSH Desktop，保留原有的 `.orig` 备份和哈希记录，按顺序执行以下命令，成功后再启动 Desktop。

```powershell
node bin/cli.mjs patch revert "--install=$installDir"
node bin/cli.mjs patch build "--install=$installDir"
node bin/cli.mjs patch swap "--install=$installDir"
```

### 为什么托盘图标能干净退出

主进程只扩展现有 `DesktopTray` 的菜单。普通重启、安全模式和恢复模式复用内置的 `app.relaunch()` 与 `quitWithoutConfirmation()`。DSH 的 `finishQuit()` 调用 `tray.dispose()`、`tray.destroy()` 并关闭后端，Explorer 因此收到旧图标的移除通知。

安装补丁时，标题栏通过现有 Node IPC 通道请求同一条退出路径。未安装补丁时，独立助手先请求关闭已识别的父窗口。超时后按可执行文件、PID 和进程启动时间重新核对身份，才结束旧进程。助手等待后端退出、清除 `ELECTRON_RUN_AS_NODE`，并向经典通知区域及溢出区域的工具栏投递 `WM_MOUSEMOVE` 刷新图标。新版 Explorer 的通知区域结构可能不同，备用刷新只能尽力清理。

## 安全启动与离线救援

```powershell
node bin/cli.mjs status --profile=desktop
node bin/cli.mjs safe-mode on --profile=desktop
node bin/cli.mjs safe-mode off --profile=desktop
node bin/cli.mjs quarantine list --profile=desktop
node bin/cli.mjs quarantine disable example-plugin --profile=desktop
node bin/cli.mjs quarantine restore example-plugin --profile=desktop
node bin/cli.mjs quarantine restore-all --profile=desktop
node bin/cli.mjs rescue --profile=desktop
```

安全模式保留 `@deepseek-ai/*` 与 `dsh-safe-restart`。隔离操作保护这些包。单独隔离的插件在执行 `safe-mode off` 后仍然保持隔离，`restore-all` 清空隔离列表。快照包含 `profiles/<profile>/package.json` 与 `cordis.patch.yml` 的原始字节以及之前的隔离状态。最后一层隔离解除后，原来的 BOM、换行、注释以及文件缺失状态均可恢复。隔离期间发现外部编辑时会提示冲突，可在恢复面板选择快照回滚。回滚前也会保存当前文件。

Cordis 补丁支持以块形式书写的 `id`、`name`、`insert` 条目，按身份匹配，配置正文作为原文保留。遇到无法安全解析的 YAML 写法时，单插件隔离会返回错误，安全模式会临时清空用户补丁，再通过快照恢复。配置写入使用进程间互斥、临时文件替换和可重放事务。凭据、会话和模型目录不参与操作。

启动状态保存在 `$DSH_HOME/dsh-safe-restart/boot-state.json`，同目录下有 `snapshots/`、`crash-history.json` 和助手运行时的 `relaunch.log`。Desktop 补丁在启动后端进程之前检查上一次启动。连续两次未达到健康状态时，第三次启动会先隔离插件。主机和客户端通过启动 ID 共享一次尝试；客户端成功挂载后发送心跳，或在主机稳定运行 15 秒后标记健康。致命错误诊断可识别缺包、重复语言命名空间和插槽冲突。

如果界面已经无法打开，退出 DSH，运行 `rescue` 并查看报告。它检查配置和现有诊断日志，修复重复或损坏的 bundle 列表，必要时启用安全模式。无法解析的 JSON 在有可用快照时可以恢复。没有 Desktop 预启动补丁且插件尚未加载时，离线 CLI 仍可使用。

## 网页重启与 HTTP 接口

独立的 `dsh web` 使用当前 Node 可执行文件、启动参数、工作目录和环境启动助手。主机关闭后，助手等待原 PID 退出和端口释放，再执行原命令。浏览器轮询状态，看到新的启动 ID 后刷新页面。

前缀 `/dsh-safe-restart` 下的路由检查回环连接与 DSH 的连接拒绝策略。每个写请求必须携带 `x-dsh-safe-restart: 1` 与 `Content-Type: application/json`。浏览器提供的 `Origin` 必须与主机 URL 同源。Desktop 代理验证 `dsh-app://app` 来源后会移除 `Origin`，主机接受这种带自定义请求头的本机请求。

| 方法 | 路径后缀 | 作用 |
| --- | --- | --- |
| GET | `/state` | 配置、启动 ID、健康状态和恢复记录 |
| POST | `/health` | 标记当前启动健康 |
| POST | `/restart` | 接受 `{}`、`{"safeMode":true}` 或 `{"restoreNormal":true}` |
| POST | `/quarantine` | 传入 `bundle` 和 `disable` 或 `restore` 动作 |
| POST | `/snapshot/restore` | 回滚至 `snapshotId`，省略时选择最近快照 |

## 开发与验证

```powershell
npm test
node bin/cli.mjs --help
```

运行时只使用 Node 内置模块和 Windows 自带的 PowerShell。测试在临时目录构造配置和 ASAR，执行改写后的托盘与 IPC 回调，通过本机 HTTP 测试安全边界，并实际启动独立的网页测试进程。真实 Electron 窗口、Explorer 图标清理和 WMI 脱离作业对象的效果需要在目标发行版上验证。

## 致谢

感谢 [dsh-plugin-restart](https://github.com/IHS470/dsh-plugin-restart) 提供的标题栏重启思路，感谢 [dsh-tray-restart](https://github.com/hxh230802/dsh-tray-restart) 提供的系统托盘重启思路。
