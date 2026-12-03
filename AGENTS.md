# Smart Paper Translator 项目指南

本文件适用于仓库根目录及其所有子目录。

## 开发前强制步骤

在检查、设计、修改、调试、打包或验证 Zotero 插件代码之前，必须先完整加载并阅读：

`./.agents/skills/develop-zotero-plugins/SKILL.md`

随后按照该 Skill 的路由说明，读取本次任务需要的 references。不得仅凭通用 WebExtension 或旧版 Zotero 经验推断 Zotero 9/10 API；迁移时核对官方对应版本开发文档与本机 `omni.ja`。

开发完成后仅执行静态检查、自动测试和 XPI 归档检查，不要求操控真机 Zotero 做原生解析、运行时探针或 UI 验证，也不为完成交付请求辅助功能权限。只有用户另行明确要求真机调试或验证时，才按 Skill 的可选 `references/cli-native-probes.md` 执行：每次核对 PID/版本，只操作自建探针窗口，完整保留剪贴板，以本轮 JSON 与最终 XPI 哈希确认结果；不输出真实文库 AX 树，不覆盖用户已有脚本或修改 profile/TCC。未执行真机验证时如实披露，不阻塞交付。

## 项目概要

- 插件名称：Smart Paper Translator
- 插件 ID：`smart-paper-translator@zotero.local`
- 当前本地构建：`0.1.73`（上一正式 Release 为 0.1.70；全文翻译仍为测试功能）
- 目标平台：macOS Zotero 10.0.4；保留 Zotero 9.0.6 既有支持
- 0.1.73 新增按窗口调整回答字号，回归覆盖范围、恢复默认、主窗口/分离/分支隔离与无重绘。通过 1008 项 JavaScript 测试及可复现 63 文件 XPI 检查；合成 Chromium 宽窄窗核对正文缩放，不代表原生 Zotero 验证。未调用真实 Agent 或重跑未改动的 Python 工作器测试。
- 0.1.72 支持将 Codex/Pi/OpenCode 主对话移到固定论文的独立窗口；新增窗口交接、授权/草稿/截图与生命周期回归。通过 1003 项 JavaScript 测试、静态检查与两次可复现的 63 文件 XPI 检查；使用合成 Chromium 页面核对 720×800、370×600 布局，不代表 Zotero 多屏实测。未安装或操控 Zotero、下载适配器、调用真实 Agent 或重跑未改动的 Python 工作器测试。
- 0.1.71 增加三 Agent 侧栏新建/重载前刷新模型与按需查询所选模型档位。通过 976 项 JavaScript 测试、静态检查及可复现的 60 文件 XPI 检查；未安装或操控 Zotero、运行真实 Agent、下载适配器或调用模型，未重跑未修改的 Python 工作器测试。
- 0.1.48 另在本机 Zotero 10.0.6 / Gecko 140.17.0 完成非安装式 XPI 解析和模拟后端的独立分支窗口验证；不代表完整插件/真实 Agent 验证，截图精确版本白名单不变。
- 0.1.49 历史验证为 392 项自动测试及可复现 XPI；当轮因 AX 权限未完成原生解析/UI 验证。
- 0.1.50 为全文翻译测试包：通过 461 项 JavaScript 测试与 37 项 Python 离线测试。早期候选包在 Zotero 10.0.6 / Gecko 140.17.0 通过非安装式解析、本地 Python 检测、合成 PDF 预览和 MathML 显示，但 PDF 打印出现 iframe 加载超时；修正内容域 load 事件监听后，原生复测因模态窗口阻塞并按用户要求停止。最终包未完成原生复测，不得宣称中文 PDF 导出、真实附件导入、真实 OXR/DeepSeek 或完整安装流程已验证。候选/最终哈希见技术参考。
- 0.1.51 修复全文翻译工具栏对齐及 Python/PDF 路径诊断，通过 467 项 JavaScript 测试、静态检查与可复现 XPI 检查。本轮 Python 离线测试因现成环境版本/依赖不符未能运行，未修改 Python 脚本；未执行真机、上传、模型或导入验证。
- 0.1.52 增加全文解析的可折叠页码分块时间轴与耗时，仅点亮实际观察状态，通过 479 项 JavaScript 测试、17 项无第三方依赖 Python 进度测试及可复现 XPI 检查。Python 完整 PDF 套件因缺少 PyMuPDF 未能运行（进度专用模式跳过 38 项）；未执行真机、真实 OXR/DeepSeek、PDF 导出或附件导入验证。
- 0.1.53 增加按 OXR 逐页识别块重建的当前页预览、旧任务重解析归档和算法伪代码数学渲染。通过 492 项 JavaScript 测试、29 项无第三方依赖 Python 进度/逐页记录测试及可复现 XPI 检查；完整 Python PDF 套件缺少 PyMuPDF（跳过 38 项）。未执行真机、真实 OXR/DeepSeek、PDF 导出或导入验证，未取得截图对应原始 Markdown；公式回归基于转录样例。
- 0.1.54 增加统一逐页稿、单块编辑/原文全文预览及受信任 OXR 图片自动缓存，旧任务显式迁移并备份。通过 552 项 JavaScript 测试、29 项无第三方依赖 Python 测试及两次可复现 XPI 检查；完整 Python 套件缺少 PyMuPDF（进度专用模式跳过 38 项）。未访问用户实际图片链接、操作真机、真实上传/模型、PDF 导出或附件导入。
- 0.1.55 修复真实图片307跳转被拒绝，按用户授权支持通用公网HTTP(S)图片/签名query/有界跨域跳转，新增Gecko匿名流与DNS公网预检。通过652项JavaScript测试、29项无第三方依赖Python测试（跳过38项）及可复现60文件XPI检查；完整Python套件本轮未重跑。仅获授权检查一张实际图片（200、有效PNG），未操作真机、上传PDF、调用模型或验证导出/导入。
- 0.1.56 修复代理Fake-IP域名解析被误拦，仅域名DNS结果兼容198.18.0.0/15，不放开IP字面目标或其他私网。用户手动回传Zotero10.0.6/0.1.55的DNS结果198.18.0.103用于定位，不代表新包真机显示已验证。通过661项JavaScript测试、29项Python进度测试（跳过38项）及可复现60文件XPI检查；完整Python套件未重跑，未操作Zotero、请求真实图片、上传PDF、调用模型或验证导出/导入。
- 0.1.57 按用户选择将全文单块保护后输入提高至128000 UTF-16单元、译文独立限256000，配套131072输出tokens/15分钟全文专用超时及截断拒绝；修复长词/内部空白扫描回溯。通过672项JavaScript测试、29项Python进度测试（跳过38项）与可复现60文件XPI检查；完整Python套件未重跑，未操作Zotero、上传PDF、调用真实模型或验证用户s000435、PDF导出/导入。
- 0.1.58 增加全文默认5路/可调1–8路并发、串行检查点、独立失败草稿及真实完成进度条；失败停止派发并收尾暂停，主动暂停取消全部。通过692项JavaScript测试（全文服务/UI93项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查。完整Python套件未重跑，未操作Zotero、上传PDF、调用真实模型或验证PDF导出/导入；UI为示意非真机验证。
- 0.1.59 修复失败草稿保存不过导致重试被锁，新增当前段原文重译、可选折叠高级修正/格式标记参照及放弃修改；无效旧稿不白占重试额度，逐请求复核异步准备后的配置。通过704项JavaScript测试（全文服务/UI105项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查。完整Python套件未重跑，未操作Zotero、上传PDF、调用真实模型或验证用户原始失败段/导出/导入。
- 0.1.60 按用户授权破坏性替换未发布的长标记协议，统一正文片段JSON及本地骨架恢复；旧译文/草稿不续用，重新确认后全部翻译，原稿和既有附件保留。高级修正改为JSON，Unicode边缘/独立空白本地保护。通过718项JavaScript测试（编解码/服务/UI161项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查；未运行完整Python PDF套件、操作Zotero、上传PDF、调用真实模型或验证PDF导出/导入。
- 0.1.61 修复公式两侧语序调整导致纯标点片段误报正文缺失；逐片段字母/数字要求改为整段正文最低检查，系统指令允许同句行内语序调整并按整段校对。协议2/配置修订和默认提示词不变，0.1.60进度可续用。通过723项JavaScript测试（编解码/服务/UI166项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查；未操作Zotero、上传PDF、调用真实模型或验证导出/导入，用户12片段以合成公式回归，完整Python PDF套件未重跑。
- 0.1.62 按本机Zotero10.0.6/Gecko140.17.0源码修正打印iframe内容上下文、Mozilla Save to PDF及初始化顺序；导出错误带阶段/nsresult，Markdown成功/取消不重显旧PDF错误。用户确认旧版Markdown实际生成，但PDF真实失败行未原生定位。通过743项JavaScript测试（运行时/服务/UI157项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查；未操作Zotero、上传PDF、调用模型或验证原生PDF生成/附件导入，完整Python PDF套件未重跑。协议2与既有译文进度保持不变。
- 0.1.63 针对用户回报0.1.62加载打印文档超时，移除Gecko顶层内容srcdoc用法，改为显式about:blank真实导航后CSP优先的安全DOM克隆；可信精确Document事件、异步身份复核及监听清理，不放宽sandbox/父CSP或延长超时。通过779项JavaScript测试（运行时75项，运行时/服务/UI193项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查；旧0.1.62 VM基线在新回归中32通过/43失败，不代表原生复现。协议2和译文进度不变。未操作Zotero、上传PDF或调用模型，未验证原生PDF生成/附件导入，完整Python PDF套件未重跑。
- 0.1.64 接入短生命周期打印宿主，精确来源/仅OPEN_PRINT_BROWSER/单克隆，拒绝导航/window.print/旧回调，不覆盖已有宿主，XPConnect读回身份匹配后才清理，失败仍回收其他资源。用户手动合成A/B在Zotero10.0.6/Gecko140.17.0/插件0.1.63下无桥接复现0x8053000b，有桥接生成9017字节PDF签名文件并清理；不是最终XPI、真实论文/字体公式/Python解析/附件导入验证。通过821项JavaScript测试（运行时117项，运行时/服务/UI235项）、29项Python进度测试（跳过38项）及可复现60文件XPI检查；未自动操控Zotero、上传PDF或调用模型，完整Python PDF套件未重跑。协议2和译文进度不变。
- 0.1.65 修复打印未接图片缓存导致图片标记被输出为文字；按用户授权生成前自动补图，验证后嵌入惰性DOM，坏图/缺图/取消停止输出，保持数据图片CSP及原下载限制。完成任务可确认后用现有译文重新生成新附件，不重译、不删除旧附件；导入意图先清旧ID，未调用导入时失败恢复，结果不确定仍阻止重复。通过871项JavaScript测试（运行时155、运行时/服务/UI285）、29项Python进度测试（跳过38）及可复现60文件XPI检查。用户回报0.1.64成品在Zotero打开但缺图；未读取真实成品、运行0.1.65真机验证、请求真实图片/模型、上传PDF或重跑完整Python PDF套件。
- 0.1.68 修复 Python 依赖版本仅允许三段的误判，支持三段及更多 ASCII 数字段（最多128字符），保留 PyMuPDF >=1.24.4,<2 / requests >=2.31,<3 和实际 PDF 能力检测；无法导入、版本格式、过低、跨大版本及功能失败分别提示，不猜解析后缀、不自动安装。通过899项JavaScript测试、44项无第三方依赖Python测试（跳过39项）及可复现60文件XPI检查。完整Python套件因缺PyMuPDF未能加载；未操作Zotero、请求真实OXR/模型、上传PDF或验证原生PDF/附件导入，1.27.2.3为版本回归样例而非实装验证。
- 0.1.69 增加原稿Markdown问题列表/行号/精确页码及定位编辑，保存自动重查；私有无输出检查器复用渲染行内边界，每块首错、有界分页且不猜旧稿页码。通过916项JavaScript测试（Markdown/服务/UI226项）、44项Python无第三方依赖测试（跳过39项）及可复现60文件XPI检查；完整Python套件缺PyMuPDF未能加载。合成Chromium宽/窄窗明暗布局与定位保存检查，非Zotero真机。未操作Zotero、上传PDF、调用真实OXR/模型或验证原生PDF/附件导入，未取得用户原始错误稿。协议2和已有检查点不变。
- 0.1.70 将中文PDF默认改为本机黑体栈（苹方/微软雅黑优先）、12pt/1.75倍行距与显式标题分级；设置提供宋体和有界白名单自定义字体。打印开始快照字体偏好，不进入模型配置/Markdown/检查点，不下载字体、不放宽CSP，既有译文可确认后重新生成新附件。通过924项JavaScript测试、静态检查与可复现60文件XPI检查；合成Chromium排版对比及900/390px设置交互检查，非Zotero真机。Python未修改且未重跑；未上传PDF、调用真实OXR/模型或验证原生PDF字体嵌入/附件导入。协议2及兼容范围不变。
- 清单兼容范围：Zotero `9.0`–`10.0.*`；私有 PDF.js 截图桥仅开放 `9.0.6` / `10.0.4`
- 0.1.65 本地修复包（上游 Pre-0.1.65 保持不变）修复 Windows 预览/版面 PDF 以只读描述符 fsync 导致的 worker_failed，以及 DirEntry.stat 的硬链接数为 0 导致普通缓存误报 invalid_cache；保持原子输出及链接拒绝规则。Windows Python 3.13.9 / PyMuPDF 1.28.2 / requests 2.32.5 通过 70 项完整离线 Python 测试，无跳过；未操控 Zotero、上传论文或调用真实 OXR/模型，未验证原生中文 PDF/附件导入。通过 870 项 JavaScript 测试，另 1 项 POSIX 原生 shell 测试在 Windows 明确跳过；JS 语法、静态与可复现 60 文件 XPI 检查通过。
- 0.1.66 优化全文工作区：阶段主操作、明暗主题、可调双栏/窄窗切换、跳页、失败摘要与可靠原文页定位、焦点恢复及低频读屏播报。模型翻译期间可只读浏览，预览图片下载暂缓；编辑/配置/输出门控不变。仅预览取消不影响模型与检查点；协议2、配置修订及既有译文进度不变。通过897项JavaScript测试、31项Python进度/记录测试（跳过39项）与可复现60文件XPI检查；完整Python套件因缺PyMuPDF未能加载。合成浏览器检查1100/620/390px及明暗布局，非Gecko真机验证。未操作Zotero、上传PDF、调用真实OXR/模型或验证原生PDF/附件导入。
- 0.1.67 针对用户截图中的预览模式下拉选项重叠，将该二选一控件替换为同组原生radio内联切换；保留当前页、编辑丢弃确认、拒绝后双checked恢复及迟到预览隔离。通过898项JavaScript测试、静态检查及可复现60文件XPI检查，验证合成浏览器宽/窄窗及键盘切换；未操作Zotero或原生复测，Python未修改且本轮未重跑。源码只读核对本机Zotero10.0.7/Gecko140.17.0的forms.css，不代表根因原生定位或实际验证版本扩展。
- 插件源码根目录：`plugin/`
- 最终 XPI 中只能包含 `plugin/` 下的运行时文件，不得包含 `.agents/`、测试、文档或构建工具。
- 未经用户明确授权，不得安装插件、修改 Zotero profile、运行真实 npx 下载，或使用真实 API Key/Codex 发起模型请求。
- 内置 Agent 只允许 `codex` / `pi` / `opencode`；Codex/Pi 适配器分别固定为 `@agentclientprotocol/codex-acp@1.6.2` / `pi-acp@0.0.33`。只有设置页“准备并检测”可联网准备，聊天启动必须使用离线 npm 模式，不得静默下载或升级。
- OpenCode 直接使用已选本机绝对路径运行 `opencode acp`，无需 Node/npx；以 1.18.30 为验证基线，只允许不低于它的稳定版 1.x，并验证 ACP 1、agentInfo 版本与 loadSession/session.close 能力。公共 Node 若已选择，目录仍排在子进程 PATH 首位，但不得成为 OpenCode 检测或启动的必填条件。禁用自动升级与模型目录后台刷新，npm 保持 offline；依赖缺失时提供终端准备说明，不静默下载。
- OpenCode 自带 HTTP 服务必须显式绑定 `127.0.0.1`、随机端口、关闭 mDNS；随机认证凭据仅存在于当前进程环境，不写入参数、偏好、目录缓存或日志。检测使用独立连接、临时数据库和空 session，不发提示词；结束时关闭 session、进程并清理插件自己的临时数据，不删除用户会话。清理与重新启动必须串行，不能让旧清理删除新工作区。
- OpenCode `model` 保留完整模型 ID，`effort` 映射思考强度，动态 `mode` 显示为“运行模式”并保存到当前论文的 `session.config.agentMode`，与 Codex 权限 `mode` 分开。新会话默认跟随本机模式；选项完全来自 ACP，变更确认成功后保存，失败恢复原值；恢复先应用模型再校验思考档位。授权沿用本机规则并通过 ACP 交互卡片明确选择。
- OpenCode 检测有界读取 `models --verbose`，输出最多 16 MiB、模型最多 10000；仅保留模型 ID 与明确的图片/PDF 输入能力，禁止持久化原始输出、provider headers/options 或密钥。路径或本机版本变化必须失效检测缓存，保留历史。模型没有明确图片能力时阻止发送并保留完整截图草稿；没有原生 PDF 能力时提供工作区 source.txt 引用。回放跳过合成上下文及类型化 PDF/图片块，只通过已验证截图 ID 关联本地副本。
- OpenCode 禁用终端标题和彩色输出；兼容本机扩展仍写入 stdout 的 OSC 0/1/2 标题控制码，流式过滤必须处理分块，单序列最多 4096 字节，拒绝未闭合、其他控制码及普通非 JSON 日志，不得放宽 Codex/Pi JSON 校验。只读 `models --verbose` 使用固定 `/bin/sh` 收集脚本：路径仅经 argv 传递，清除 ENV/BASH_ENV，收到随机结束标记后才关闭 stdin 释放管道，避免 Gecko HUP 提前截断；保持退出码和输出/超时上限，取消时杀死并回收所属子进程。不得执行用户 shell 启动文件、下载依赖或将原始输出写入文件。ACP 会话仍直接启动本机 OpenCode。
- Codex 动态模型选项检测使用不发送提示词的临时空 session，并以 `session/close` 释放；不得为清理该空 session 调用会归档 thread 的 `session/delete`。Pi 必须用独立连接检测，无提示词，结束后关闭进程；不得套用 Codex 的 `--version`、`authentication/status`、`session/close`。
- Codex 新会话默认受审批的 `agent`，用户可在当前论文的 Codex 会话中选择 `agent-full-access`。Full Access 明示允许工作区外文件操作与联网；已有会话恢复保存的模式，切换收到成功响应后才持久化，失败必须阻止使用未确认权限。不得把会话权限升级为插件全局授权。
- ACP 设置共用一个 Node / npx 运行环境，Codex、Pi 与 OpenCode 用 Tab 分开配置自身路径、模型和检测状态；公共路径继续使用旧 `codexNodePath` / `codexNpxCliPath` 偏好键以保留升级配置。选择的 Node 目录必须排在子进程 PATH 首位，Agent 路径探测不得覆盖公共路径；公共版本检测只运行本机 `--version`，不启动 ACP 或下载。检测期间锁住公共及 Agent 配置，Tab 切换只显示本地面板；窗口销毁后丢弃迟到结果。版本不满足、进程失败及无法读取版本必须区分并保留具体诊断。
- 路径控件必须同时提供本地候选下拉、手动输入及浏览文件，打开设置自动只读枚举当前进程 PATH、默认/自定义 NVM（含 `NVM_DIR` / `XDG_CONFIG_HOME`）、`~/.opencode/bin` 和常见位置；NVM 目录按版本数字排序，每个来源最多 128 个目录，去重并过滤非常规文件。只读解析 npm 的 `npx → npx-cli.js` 软链接，不运行 shell 启动脚本或候选程序。刷新不得覆盖现有/手动路径。OpenCode 的“刷新路径列表”和“检测 OpenCode”仅在路径为空时可填入本次发现的首个候选；异步返回后必须重新检查视图与输入，关闭视图不得保存或启动检测。文件选择必须使用 Zotero `chrome://zotero/content/modules/filePicker.mjs`，传入当前设置窗口；由仍存活的设置视图提交选择结果，取消或关闭后不写偏好。
- Windows 路径支持范围为公共 Node/npx/Agent 候选发现、Codex/Pi npm 启动参数、当前 PDF 附件与 Codex View Image 的盘符路径；不据此宣称完整 Windows Pi/OpenCode 已验证。路径发现补充 `NVM_HOME` / `NVM_SYMLINK`、ProgramFiles 与 APPDATA，Windows PATH 用分号，Unix 用冒号。进入 Gecko PathUtils/IOUtils/Subprocess 前用 `ACP.toNativeAbsolutePath()` 统一盘符/UNC 分隔符，拒绝盘符相对路径、NUL 和不属于当前平台的根路径，不改写已选偏好。PDF 文件须先确认存在；`pdftotext` 按平台探测，路径构造及文件访问异常均须隔离并回退 PDFWorker。OpenCode 的原生启动与模型目录收集继续沿用 main 的实现。
- Pi 首版验证目标为本机 Pi `0.85.1`，离线启动要求 Pi >= 0.85.1 / Node >= 22.19.0；使用 `PI_ACP_PI_COMMAND` 选择本机 Pi，设置 `PI_OFFLINE=1`、`PI_TELEMETRY=0`、`PI_SKIP_VERSION_CHECK=1`。用初始化响应校验 pi-acp 版本；`model` / `thought_level` 分别映射模型与思考强度，Pi `mode` 不作为权限。扩展交互请求必须保留。
- Pi `max` 兼容补丁只在插件启动的 Node 进程中生效：`pi-acp-compat.js` 用 Node `module.registerHooks()` 对固定 `pi-acp@0.0.33` 入口做内存转换，先检查包名、版本及 SHA-256；源码不符必须失败，不得修改 npm 缓存、全局 Pi 或静默下载。`get_available_thinking_levels` 是当前模型档位的唯一来源，设置后必须回读 `get_state` 确认；不支持的档位和无效响应必须拒绝，不得补造 `max` 或回退成 `medium`。独立配置探测按模型读取档位，不发送提示词；兼容修订变更只失效 Pi 的选项目录，保留会话与已准备状态。恢复先应用保存的模型再校验思考档位，配置中的中间通知不得覆盖尚未确认的选择。
- Codex、Pi、OpenCode 侧栏仅在明确「新建会话」或「重新加载」时自动刷新当前 Agent 的模型目录；新建确认后先探测，成功才归档，失败保留会话、媒体和输入草稿并允许重试。只在所选模型需要时读取其思考档位，不全表轮询，不把别的模型档位当作它的能力。探测使用独立连接，不发提示词、不下载或升级。相同 Agent 与运行环境的论文共享最近目录，不共享论文选择、草稿或权限。明确不可用的已选模型须重选，不静默回退。设置页保留完整检测；分支不触发主目录刷新。验证以自动测试和 XPI 静态检查为界，不代表实际 Agent 或 Zotero 验证。
- 主对话的独立窗口不是临时分支：每个经过 Reader 精确验证的 PDF 附件全局最多一个，可多论文并排；普通非模态可缩放窗口由用户摆放，不保存屏幕坐标。固定附件但共用主会话服务、Agent 配置、草稿及授权；分离不连接/发问/刷新模型，打开后侧栏只提供定位和移回，不允许第二个可操作的对话。切换/关闭标签不换论文或关闭聊天；移回或系统关闭不取消生成/授权或切换标签。独立期间从 PDF 加选文与截图只更新相应草稿，不展开侧栏或抢焦点。新增截图须复核活着的精确 Reader。所属主窗口关闭/插件退出回收独立窗口，先清理窗口后注销 chrome 注册。
- Agents 每篇论文记住当前 Agent（默认 Codex）；历史、模型、思考、文字/选区/截图草稿均按论文和 Agent 隔离。切换只加载本地历史，连接、生成、授权和停止期间禁用 Agent/权限切换；截图捕获绑定启动时的 Agent。异步视图回调必须复核附件、Agent 与请求序号。
- Pi 和 OpenCode 每篇论文懒创建独立 ACP 连接，避免单连接 session 替换或 cwd 混用影响其他论文；无 Reader 引用的空闲连接回收，重新发送用持久 session 恢复。探测连接独立；退出清理所有连接及子进程。
- 原 Codex 数据在 `codex-acp/` 原路径兼容升级，旧记录缺失 agentId 时视为 Codex，保留 session ID、工作区与图片引用；Pi / OpenCode 分别使用 `pi-acp/` / `opencode-acp/` 独立目录。重建只影响当前 Agent；文字/选区草稿仅内存，截图草稿沿用本机恢复与删除规则。
- 临时分支仅从单条已完成 Agent 正文内的原生选区创建，复核 Reader 附件、Agent、请求序号与本地会话；只复制选中文字、同一回复的完整正文与对应用户问题，排除思考、工具、截图和其他历史。选区最多 16384 UTF-16 单元，完整上下文 JSON 最多 256 KiB UTF-8，超限不得静默截断。打开不启动 ACP、不写盘；用户首次发送后才准备独立临时论文副本。每个主窗口最多一个非模态分支，替换须确认并等旧清理完成；分支绑定打开时论文/Agent/模型/思考，不随主界面切换，不回写主会话、草稿、偏好或配置目录。
- 三 Agent 分支必须使用新连接、新 session 与随机独立临时目录，聊天镜像只存内存；不继承 Codex Full Access，只提供 ACP 一次性批准/拒绝选项，保留 Pi 表单交互。OpenCode 分支使用工作区外的独立临时数据库，不用主数据库；Codex/Pi 子进程 workdir 也指向分支工作区。关闭、替换、所属主窗口关闭及退出时取消请求并回收进程，再清理自有文件/媒体/内存；不得调用 session/delete 或删除外部 Agent 历史。连接丢失后不回放外部持久历史，要求重新创建。明确披露独立工作区非沙箱、Agent/供应商可能留存、异常退出或清理失败可能残留临时文件，不承诺绝对零痕迹。取消和关闭 RPC 必须有包含 stdin 写入的时限；停止不得等待堵塞的 stdin.close 才杀进程，未回收进程须保留引用并阻止重启。即使进程关闭报错，也先等完整 send/load（包括创建 turn 前的 await）和媒体写入结束；无法确认进程退出时保留文件而不与在途写入竞态删除，清理失败明确提示并阻止替换。
- 分支窗口通过 bootstrap 的运行时 registerChrome 映射打开固定本地 XHTML，不将 jar/file 视为特权页面；监听器核对目标 document/URI，忽略初始 about:blank，早关和迟到回调必须清理。退出先关闭窗口再 destruct 注册句柄。窗口仅展示标题、对话和输入操作区；不常驻展示 Agent/模型/思考、说明横幅或选文/源上下文卡片，后台仍保留固定配置与首轮上下文，隐私与留存边界继续在 README/技术说明中披露。正文复用独立 CodexChatUI 实例的安全渲染/权限卡，不注册第二个 Item Pane、不提供递归分支；错误/授权/停止入口必须保留，选择期间仅推迟正文重绘，不打断授权表单输入。
- 回答字号是仅窗口内存中的阅读设置：侧栏、独立窗口与临时分支都用同一安全控件，只缩放 Agent 正文，保持问题/思考/工具/输入原样；不触发网络、重绘或变更会话。每次独立窗口继承源窗口当时比例，再各自调节。详见展示 SPEC。
- 思考展示按实际模型而非 Agent 区分，侧栏与分支一致；模型识别、流式折叠、历史回放及纯文本边界遵循 `docs/agents-presentation/SPEC.md`。
- Agents 消息区必须显式启用原生文本选择与复制；有选区时只延后当前论文/Agent/本地会话的消息 DOM 重绘，状态与停止/授权控件继续更新。选区取消后立即显示最新状态；切换论文、Agent、会话或重新加载不得被旧选区阻塞，窗口/视图销毁时移除监听器。
- Agents 文本/思考流式更新按 50 ms 合并，镜像写盘按 500 ms 防抖；结束、停止、授权、错误和图片更新即时推送并清理待发计时器。公开快照必须与内部状态隔离。三 Agent 的单工具 `rawOutput` 以序列化 JSON 的 UTF-8 字节数限制为 64 KiB，包含转义、键名与数组开销；超限仅保留有界文本尾部与固定标量元数据，不复制任意键或数组索引，不拆 Unicode 代理对。旧镜像加载时幂等规范化并原子保存。折叠工具卡片延迟创建内容，恢复展开状态时先挂载并填充再恢复滚动；旧节点的迟到 toggle 不得加载内容。
- Agents 侧栏模型/思考控件使用单列布局，选中全名可换行；保留原生 select 的菜单和键盘语义，展示副本设为 `aria-hidden`，配置失败同步恢复原值，忙碌状态同时禁用原生控件和更新展示样式。不得以裁切、省略号或仅悬停提示代替完整名称。
- Agents Item Pane 只能用 `tabID → Zotero.Reader.getByTabID()` 精确解析 Reader PDF 附件；失败时禁用，不得猜测父条目附件。独立 Reader 窗口不注册聊天。
- PDF 选区加入 Codex 必须再次用 `tabID → Zotero.Reader.getByTabID() → itemID` 精确复核附件，只复制白名单文本与有限数值 PDF 坐标；未发送草稿仅驻留内存并按附件隔离，精确坐标只在用户发送时交给本机 Codex。侧栏自动展开只能操作同一 tab 的 `item-details`，能力缺失时保留草稿并失败关闭。
- PDF 截图只能通过同一 `tabID → Zotero.Reader.getByTabID() → itemID` 映射加入对应 Codex 草稿。Zotero 9.0.6 / 10.0.4 的私有 PDF.js 原页渲染桥必须隔离在 `pdf-screenshot.js`；读取私有字段前检查精确版本白名单并失败关闭，不得随清单范围放开。Zotero 10 的 Reading Mode 重排视图没有原页 PDF.js 能力时禁用截图，不得改用后台隐藏的 PDF 视图、屏幕抓图或携带界面/批注。桥接代码不得把特权回调直接传入 PDF.js 内容域数组方法，PDFPageProxy 只能受控解包，`getViewport()`/`render()` 参数必须在目标 iframe 域内创建。跨页框选按页面拆图，图片和可复现 PDF 位置在用户发送时分别作为 ACP 图片块与受边界保护的 JSON 交给 Codex。截图副本只能保存在 ACP 工作区外的 `screenshots/论文标识/本地会话标识`；未发送草稿需可恢复，移除即清理，已发送副本随会话保留，重建会话统一删除。单图和单轮资源上限不得绕过，模型不支持图片时必须原子保留草稿并阻止发送。
- Codex 消息中的文件引用只能在当前 PDF 的专用工作区内定位；不得让模型输出的路径越过工作区边界。首轮安全前缀和资源链接不得作为用户问题显示。
- Agents 的 `visualize` 标记只可读取当前论文、当前 Agent、当前本地会话工作区内不超过 1 MiB 的 UTF-8 HTML 常规文件，逐级拒绝软链接；切换论文、Agent、会话、重绘和销毁后丢弃迟到结果并清理预览。HTML 只能交给双层 `sandbox="allow-scripts"` 的不透明源 iframe；外层只运行插件固定桥接代码，以 `frame-src 'none'` 阻止内层导航，内层 CSP 禁止网络、外部资源、表单、弹窗和子资源。不得开放同源权限或把模型 HTML/JS 注入 Zotero 文档或特权 sandbox。固定 D3 7.9.0 随 XPI 内置，脚本和主题必须用 `Zotero.File.getResourceAsync()` 读取 UTF-8 文本并校验返回类型，不得把 `getContentsAsync(jarURI)` 返回的请求对象字符串化。只替换明确支持的固定 CDN 引用，不在运行时联网；其他外部脚本报错并保留原标记。外层在内层开始解析前注册消息监听，只接收精确 child/source 与随机 token 匹配的有界状态/尺寸和关闭通知；Gecko 禁止内容页调用特权窗口的 `postMessage`，原生侧须捕获所属 iframe 的内容 load 事件，再读取并观察外层固定状态属性，复核当前 frame/document/token，限制 JSON 长度并在清理时断开观察器。不得读取内层模型 DOM 作为状态源、向内容域暴露特权回调，或接受工具、文件及链接操作。生成、连接、等待授权和停止期间不创建预览或读取 HTML，回复结束后渲染，避免流式重绘反复启动脚本。当前消息区最多同时预览 4 个图表，放大层最多增加 1 个；加载超时后移除 iframe，关闭支持按钮、背景点击和 Escape（含图表焦点）。
- Codex 文本与 Web Search 卡片中的外部链接只能接受 HTTP/HTTPS，必须在用户点击后通过 `Zotero.launchURL()` 交给系统默认浏览器；不得在 Item Pane 内导航、自动打开链接或加载远程图片。Codex 文件引用需兼容单冒号 `:codex-file-citation{...}` 与双冒号格式，并继续执行工作区边界检查。
- 完成态 View Image 只能在状态、read 语义、标题、输入路径、位置和资源链接相互印证后处理；源文件必须是 25 MiB 以内且扩展名与签名一致的 PNG/JPEG/GIF/WebP/AVIF 常规文件，拒绝 SVG。副本只能写入 ACP 工作区外的 `tool-images/论文标识/本地会话标识`，不得作为 cwd、资源、附加目录或软链接交给 Codex；界面不得回退渲染源路径。卡片默认折叠并在展开后才解码，放大层必须支持关闭按钮、背景点击、Escape 以及适应窗口/1:1 切换。重建会话必须删除旧会话图片目录。
- Codex 公式固定使用 XPI 内置 KaTeX `0.18.4` 生成 MathML；必须保持 `trust: false`、宏展开/尺寸上限、每公式独立宏环境和 MathML 外部元素/资源属性过滤。不得使用 `innerHTML`、远程公式服务、运行时 CDN、KaTeX HTML 输出或可加载资源的可信命令。
- Codex Mermaid 固定使用 XPI 内置 Mermaid `11.16.1`，只在出现 `mermaid` fenced code block 时按窗口延迟加载，不得使用 CDN 或运行时下载。由于 Zotero Item Pane 属于无 `body` 的 XUL 文档，运行时必须留在同窗口的本地 `about:blank` HTML iframe 与专用 Gecko sandbox 中；sandbox 必须以该 HTML 窗口为原型继承只读的 `window`/`document`，不得再次赋值，关闭插件时移除 iframe 并丢弃 sandbox 引用；不得在 Zotero 9.0.6 调用 `Cu.nukeSandbox()`。必须保持 `securityLevel: strict`、`htmlLabels: false`、安全配置锁定、源文本/边数/超时/SVG 大小与节点数上限。返回 SVG 只允许 Mermaid flowchart 生成的本地 `feDropShadow` 滤镜，不得放行其他滤镜原语，并继续拒绝活动元素、HTML、链接和非本地资源引用；结果需写入最长边不超过 4096 像素的固有尺寸并序列化为隔离的数据图片，宽图在侧栏横向滚动，不得作为活动 SVG 注入 Item Pane。解析、超限或安全校验失败时必须保留原始源码。
- Codex 开发者模式必须默认关闭；关闭时不得采集或保留额外的可复制诊断日志，也不得显示复制入口。开启后仅允许在内存中有界记录当前实时 turn 的工具与思考诊断事件，脱敏常见密钥和用户主目录，不得自动落盘或上传；关闭模式、重建会话和插件退出必须清空。
- 全文翻译持久契约见 `docs/fulltext-translation/SPEC.md`。任务绑定文库、原 PDF 附件 key 和文件 SHA-256；OXR 上传与 DeepSeek 翻译分别经用户确认。默认 OXR 地址可配置，仅 HTTPS/本机 HTTP，不跟随重定向；Python 使用用户选择的现成环境，固定插件脚本、独立 argv 和隔离模式，不运行 shell、不自动准备依赖。中间版面 PDF 只做本地逐页预览，不预先写文库。确认后的 Markdown 按内容哈希保存，逐段译文检查点原子写入；恢复复核原 PDF、模型/地址/提示词及保护内容，不混用新旧配置。参考文献条目整体保留，正文引用标记、公式、代码、图片/链接地址和 Markdown/HTML 表格结构不能被翻译改写。每段独立翻译、模型校对和程序校验，最多三轮，最终失败停止派发并收尾暂停，不静默缺段。只有全部通过才生成中文 MD/PDF 并导入原论文下的新附件，原 PDF 和批注不变；批注与页码不跨语言同步。关闭确认页暂停并保存进度，远端已提交 OXR 任务可能继续；导入事务结果不确定时阻止重复导入。全文预览/打印只用白名单静态 DOM、本地 KaTeX MathML 和有界签名验证的内嵌图片；DOM 不直接加载远程资源、file 引用或活动 HTML。原文预览及PDF生成前可由独立受控后端自动下载公网 HTTP(S) 图片并缓存，不逐图弹确认；PDF输出先复用任务缓存，再补齐未缓存图片，全部验证/提交惰性DOM后才加载打印frame，DOM仍不可联网。任何缺图/坏图禁止打印及导入，暂停/关闭/失败取消下载并拒绝迟到提交；代码示例和普通链接不下载。Markdown导出不下载图片。已有中文附件的默认finish仍幂等，仅明确确认后重新生成新附件，不重译、不删除旧附件；新导入意图与清空旧附件ID一起保存，导入前失败恢复旧ID，导入结果不确定保留意图并禁重复/重置。Gecko 打印使用独立 settings，不修改全局打印偏好；未通过原生验证不得声称 PDF 导出已验证。
- 全文PDF字体是输出专用本机偏好`fulltextPDFFont`/`fulltextPDFCustomFont`，默认黑体、可选宋体或一个本机字体家族名；自定义最多128 UTF-16单元，仅Unicode文字/组合标记/数字及ASCII空格、连字符、下划线，拒绝CSS/路径/控制字符/字体列表。空或缺失字体回退黑体，非法非空名称在分配资源前报错，不下载字体或放宽CSP。每次打印开始同步生成CSS快照，字体不进入模型请求/配置哈希/Markdown/检查点；公式math与代码等宽字体独立。更改只影响下次生成，完成任务沿用确认后新增附件流程，不删除旧附件、不重译。设置预设同步恢复自定义控件禁用状态并保留值，关闭移除监听。详见全文SPEC。
- 全文PDF打印iframe挂载前须设置mozframetype="content"，保留空sandbox和无网络CSP，只打印自有内容frame，不退回chrome顶层或放宽沙箱。禁止顶层内容srcdoc，显式导航about:blank，只在可信、精确Document/URI/complete的load后向现有head先导入CSP，再克隆白名单内容；不使用同步初始空白页或合成元素load，不改父CSP。固定Document/BrowsingContext并在异步后复核，取消/失败清理监听/计时器/frame并拒绝迟到事件。原生打印期间仅给当前确认窗口安装自有nsIBrowserDOMWindow，只接受精确parent/OPEN_PRINT_BROWSER的一个内容克隆；openURI/普通导航/window.print/旧回调拒绝，URI参数不加载。已有非空宿主不覆盖，不使用主窗口宿主或全功能PrintUtils；以安装后读回的接口身份清理，保留他人替换对象。克隆close只清理自己，不关闭确认窗口；监听清理失败仍尝试移除其他资源并明确报错。独立settings使用Mozilla Save to PDF，全部参数设置后再标记初始化，不改全局打印偏好。错误保留有界阶段/nsresult且脱敏，不采集额外日志。Markdown导出用当前确认窗口的FilePicker，关闭/退出后丢弃选择；独立显示成功/取消/失败，不重显旧PDF错误，不为清理提示清空检查点或导入意图。实现依据及未验证边界见全文SPEC。
- 全文模型翻译默认5路、可调1–8路并按任务保存；每段内部翻译/校对/校验串行。单段最终失败停止派发、在途收尾保存后暂停，手动暂停/关闭立即取消全部在途并等保存/回滚结束。草稿与错误按段隔离，新协议JSON草稿可选择修正；选中未完成段可确认后从原文独立重译，不复用该段失败草稿、不影响其他检查点。继续任务保留有效已保存草稿，无效旧草稿直接重新翻译且不占一次格式重试额度；更改并发不清空已完成结果。检查点写入串行，原子成功且请求序号有效才计入完成；迟到响应/排队提交失效，不允许旧保存覆盖新任务。翻译进度只按已保存通过段/待译总段，不按时间估算，100%不代表PDF导入完成；不改变OXR分块解析。详见全文SPEC。
- 失败段的手动草稿修正是可选高级能力，不得要求用户修好JSON才能重试。默认提供单段原文重译和继续未完成段落；有未保存修正时先确认丢弃，取消不发请求、不清草稿。“保存草稿”只校验并写本地，仍需模型校对，不直接计入完成；“放弃未保存修改”只恢复本地已保存稿，不写盘不请求模型。原文片段JSON参照只在高级面板展开且空闲时按选中段生成，关闭/换段/忙碌时清理；只修改text，保留所有id和顺序。发起翻译与校对前（含异步准备和读密钥之后）复核当前原稿/模型配置，改变后拒绝继续请求，不按格式错误重试。
- 全文统一正文片段协议：请求source为{id,text}数组、context只含正文id或保护类别，响应只含translations数组；公式、代码、图片/链接、引用和结构原值只在本地，模型不复制长标记。不保留旧标记适配器。translationProtocol=2、配置revision=2；按用户授权破坏性更新，旧确认任务只取原稿、不续用旧译文/草稿/进度，重新确认前禁请求/导出；无需重传或重解析PDF，不删除原PDF和既有附件，导入不确定仍阻止重置。恢复本地骨架后再校验，拒绝缺片/重复/乱序/多字段/新增结构，不猜补；Unicode边缘及独立空白保留本地。仅固定格式反馈可进入重试，不转发原始错误。局部非空片段可仅含标点，不按逐片段字母/数字判断漏译；原段有正文时整段译文正文不能全为标点/符号，公式字符不计入正文。不填补空片段或猜造标点，空/缺片/结构变化仍拒绝；同句行内保护元素附近可调整措辞，语义完整交由整段独立校对核查，结构规则和模型校对均不保证语义绝对正确。详见全文SPEC。
- 全文单块正文输入合计最多128000 UTF-16单元、译文正文合计最多256000单元，最多4096正文片段/16384上下文项，JSON响应限6×256000+128×4096+64后再校验正文总长；输入{source,context}外壳限6×128000+128×16384+64。这些是插件资源边界，不是模型token上限。全文翻译/校对请求使用131072输出tokens及15分钟逐请求超时，显式拒绝finish_reason=length并暂停，不自动重复计费；其他翻译请求沿用原超时。不得因此自动合并/截断段落或切换用户模型，新协议检查点继续按原哈希、分段及保护结构验证，旧协议不回退。
- 全文逐页稿只使用 OXR JSON 的实际页归属与白名单块内容重建，不猜测全文 Markdown 页界、不增加逐页请求。`pages-<内容哈希>.json` 保留不可变识别页，只有完整页映射才构建 `document-<内容哈希>.json` 统一稿；校验 PDF/原稿/逐页文件绑定、页数与哈希。当前页、原文全文预览和翻译输入同源；原始 OXR 全文保留 `source.md` 与 `original-<哈希>.md` 备份。旧任务不自动迁移，首次编辑明确确认并归档旧稿/检查点；缺页/损坏禁编辑，不模糊定位。单块编辑用精确偏移与版本，原子保存成功才发布，取消/失败保留旧稿；已保存编辑可重开，未保存导航须确认。修改后保留旧批准稿/译文但禁止继续翻译或导出，重新确认后才重置。译文不替换原文预览，不声称跨语言页码对齐。翻页/重解析清除旧内容，PDF 返回复核窗口/请求/页码；图片切换/暂停/关闭同样丢弃迟到结果。算法数学及确认重解析/归档/不删既有附件/导入不确定拒绝等约束继续遵循该 SPEC。
- 全文图片按用户授权支持公网HTTP(S)任意域/路径、签名query、相对地址及最多5次跨域跳转，不绑定OXR命名规则或文件扩展名。禁止URL用户名/密码、私网/本机、非HTTP(S)、SVG和活动HTML。Gecko专用通道截停每次自动跳转，仅交付元数据，图片模块逐跳校验再请求；不能用标准fetch manual的opaque redirect或无条件follow替代。每跳连接前DNS预检最多64个地址；仅非本机/内部名称的多标签域名结果可额外接受标准IPv4的198.18.0.0/15代理Fake-IP，保留原域名请求，不改系统代理/DNS。IP字面URL、映射IPv6形式的Fake-IP及其他私网结果仍拒绝，混合结果逐个检查。特殊网段不能证明代理存在，此例外信任现有网络路由，不声称绝对防重绑定/特殊网段服务/代理重路由。通道匿名、无referrer、禁缓存/认证弹窗，不使用会记录签名URL的Zotero HTTP辅助函数，所有跳共用15秒取消时限。原生读前/流累计及MIME/签名/尺寸均受限，允许无扩展名、带参数或通用binary MIME的有效图片；HTTP压缩长度不等同解压图片长度。单图12 MiB、任务64 MiB/128张，磁盘保守计数不因重开重置；只持久化初始URL哈希/MIME/内容哈希/data URI，不保存临时跳转签名。逐级拒绝软链接、串行原子写及释放时等待在途写入；DOM仅接收复核的data URI，只替换对应占位节点，不追加模型输入。
- Python 依赖版本校验接受三段及更多 ASCII 数字段（总长最多128字符）并按完整整数元组比较，保留 PyMuPDF >=1.24.4,<2 / requests >=2.31,<3 及现有本地PDF能力检测；不截掉预发布/开发/本地后缀冒充正式版。缺失/无法导入、格式无法识别、过低、大版本未支持、功能失败分别以固定错误码和有界提示呈现，不自动安装或修改环境。版本范围准入不代表全部发行版已验证。
- 全文工作区的阶段主操作、响应式布局、只读浏览与失败定位遵循全文SPEC：仅模型翻译阶段开放只读翻页，禁止运行期预览图片下载及任何原稿/草稿写入，打印/解析/停止阶段仍锁住预览；预览独立取消不影响模型，暂停/关闭仍等待预览进程回收。失败摘要有界按需生成，页码仅来自已确认哈希绑定的统一稿精确偏移，旧稿或修改后原稿不猜映射。布局不写偏好，原文块保留阅读语义及原生选区。PDF二选一模式使用同组原生radio，不复用有选项叠显反馈的下拉框；拒绝变更须同时恢复两项checked并保留当前页。
- 全文原稿 Markdown 问题列表只读已保存工作稿，每块首错、160码点摘要、前200处显式截限与5条分页；私有无输出检查器复用实际渲染行内边界，不创建真实DOM/加载MathML/解码图片或调用宿主回调；空闲且原稿/版本/映射改变才重查，不随进度重复扫描。页码仅来自经验证且逐字拼接一致的当前统一稿；未批准或编辑后的新稿可定位，旧稿/损坏映射不能猜测。定位复核偏移、修订与PDF预览，导航/关闭/迟到结果失效；沿用整页源码回退、丢弃确认、原子编辑及忙碌/导入门控，不自动修复、迁移、上传或请求模型。详见全文SPEC。
- 全文解析进度遵循 `docs/fulltext-translation/SPEC.md`：只展示实际页码与已观察状态，不虚构百分比或缓存命中的远端经历；运行及完成后可展开/收起且刷新不重置，普通分块通知合并，暂停/关闭使迟到事件与计时器失效。
- 悬浮面板术语删除仅清理当前论文中同一规范化原文的全部 selection 缓存配置变体；原子写入成功后更新列表与计数，不改摘要、智能标签或其他论文。删除必须使此前在途的对应划线请求及缓存探测失效，防止旧结果恢复缓存；异步列表刷新和删除回调复核 Reader、论文与请求序号，失败保留术语并允许重试。
- 划线译文和摘要译文必须支持原生拖选与复制；仅在译文节点阻止 Reader 的 pointerdown 冒泡，不取消默认选择。复制只接受完全位于当前译文节点内的选区，清除 Reader 可能添加的批注格式后仅写入所选纯文本，不修改译文或全局复制行为。
- 当前 PDF 的划线翻译禁用开关默认关闭，禁用附件 ID 列表仅持久化在本机 Zotero 偏好中；命中禁用状态时不得追加插件划线翻译 UI、查询划线缓存或发起翻译请求，且不得影响其他 PDF 或独立的“添加到 Agents”入口。
- 列表页智能标签的编辑、添加、删除和清空只写插件当前论文缓存；手动标签最多 20 个、每个最多 64 字符，允许多语言和无摘要条目。`manual: true` 记录及空数组优先于所有自动配置，迟到生成不得覆盖；写入按论文串行且原子提交，用修订号拒绝其他窗口的陈旧保存，成功后才刷新。单元格绑定条目 ID 和论文标识，不按行号或当前选择猜测目标；异步编辑复核窗口、条目和视图，关闭后清理浮层并丢弃迟到结果。保留 `.cell-text` 包装，防止 Zotero 重建首列时丢失编辑监听器。
- 单个智能标签的文章汇总限定为被点击条目所在文库，跨分类读取已有标签，排除回收站、子附件和笔记；完整名称按既有空白/大小写规则匹配，沿用手动标签和手动清空优先级。查询不得生成新标签或修改缓存；损坏记录显示不完整结果提示，全部结果分页可达。点击结果定位前复核条目身份、标签及当前视图；关闭、切换和销毁丢弃迟到结果，标签或文库变化使旧结果失效。

- visualize 文件逐级检查必须保留原生绝对路径根：Windows 盘符从 `C:\` 开始，UNC 从完整的 `\\server\share` 开始，并检查共享根、各级目录与最终文件，读取前后均不得跳过软链接或类型校验。D3 的固定哈希以仓库 LF 字节为准，`.gitattributes` 固定该 bundle 的 LF 换行，不得用本机 CRLF 转换后的哈希替换。

上述 PDF/媒体/Markdown/外链/公式/Mermaid/开发者日志边界同样适用于 Pi 和 OpenCode；Codex View Image 的形状识别只作用于 Codex 工具事件，不得猜测其他 Agent 输出文件路径。

## 当前项目结构

```text
zotero-translate/
├── AGENTS.md                         # 本项目开发约束与结构说明
├── README.md                         # 英文主介绍：Agents/全文翻译、安装配置、测试包边界与数据说明
├── README.zh-CN.md                   # 中文介绍，与英文主版对应
├── package.json                      # Node 测试和静态检查入口
├── .gitattributes                    # 固定 D3 bundle 的 LF 换行与跨平台字节一致性
├── .gitignore
├── .thinkrail/context/mockups/       # 本地忽略的历史示意与fulltext-workspace-preview.html合成工作区（加载真实UI/CSS），不随XPI分发
├── .agents/
│   └── skills/
│       └── develop-zotero-plugins/   # 插件开发、版本迁移、静态检查与可选真机调试指南
│           ├── SKILL.md              # 按任务路由与交付/授权边界
│           ├── agents/
│           │   └── openai.yaml       # Skill 发现与界面元数据
│           ├── references/
│           │   ├── implementation-patterns.md    # 生命周期、Reader 与设置模式
│           │   ├── source-and-debugging.md       # 官方来源、XPI 解析、CLI 入口、隔离探针与跨域调试
│           │   ├── cli-native-probes.md         # 仅另行请求真机调试时使用：PID/AX、剪贴板保护、JSON 和合成窗口
│           │   ├── zotero-10-migration.md        # 9→10 API 检查、Reading Mode 与精确版本桥
│           │   └── abstract-popup-case-study.md  # 历史悬浮窗/兼容报错案例
│           └── scripts/
│               ├── scaffold_zotero_plugin.py     # 显式指定版本的插件骨架
│               ├── inspect_zotero_source.py      # 本机 omni.ja 字面/正则搜索
│               └── build_xpi.py                  # Skill 通用可复现打包器
├── docs/
│   ├── agents-presentation/
│   │   └── SPEC.md                 # 按模型展示思考、折叠/选择与回放边界
│   ├── fulltext-translation/
│   │   └── SPEC.md                 # 全文任务、确认/保护/恢复、Python/打印及双语附件契约（待单独审阅）
│   ├── screenshots/                 # 中英文 README 共用的 Zotero 实际界面截图
│   │   ├── agent-settings.png       # 公共运行环境与 Pi 模型、适配器准备状态
│   │   ├── paper-context.png        # 对话中展开的 PDF 截图、页码与问题
│   │   ├── sidebar-overview.png     # PDF 框架图与 Agents 侧栏全景
│   │   └── sidebar-results.png      # PDF 原文旁的 Agents 交互图表
│   └── technical-reference.zh-CN.md  # 详细功能、配置、实现边界与历史验证记录
├── plugin/                           # XPI 的唯一运行时源码根目录
│   ├── manifest.json                 # 插件清单、ID、版本和兼容范围
│   ├── bootstrap.js                  # 生命周期入口、分支窗口运行时 chrome 注册与注销
│   ├── prefs.js                      # 默认偏好设置（含输出专用PDF字体）
│   ├── locale/
│   │   ├── en-US/smart-paper-translator-codex-chat.ftl   # Agents Item Pane / ACP 设置英文本地化
│   │   └── zh-CN/smart-paper-translator-codex-chat.ftl   # Agents Item Pane / ACP 设置中文本地化
│   └── content/
│       ├── constants.js              # 常量、默认服务、默认 Prompt 与工具/截图安全上限
│       ├── agent-providers.js        # Codex/Pi/OpenCode 固定注册表、配置映射、默认权限与 Reader 双语入口
│       ├── logic.js                  # 模板、术语、生成/手动智能标签校验、URL 和签名逻辑
│       ├── credentials.js            # Mozilla Login Manager 密钥存储
│       ├── cache.js                  # 译文/智能标签持久化、手动标签原子覆盖/冲突保护、术语删除和损坏恢复
│       ├── chat-cache.js             # Agent 目录选项白名单/原子保存与失效回滚、会话镜像/旧 Codex 兼容及工作区/媒体生命周期
│       ├── pdf-screenshot.js         # Zotero 9.0.6/10.0.4 精确版本桥、原页框选/跨页拆图、PNG 校验与资源保护
│       ├── api.js                    # OpenAI Chat Completions 客户端、逐请求超时与可选截断拒绝、安全错误映射
│       ├── service.js                # 翻译/摘要、智能标签生成/本地保存、缓存探测、术语删除及在途失效
│       ├── fulltext-service.js       # 统一稿/正文片段/检查点/导入意图、原稿语法诊断/失败摘要精确页映射与独立预览取消
│       ├── fulltext-markdown.js      # 无损分段/语法诊断/正文骨架、Unicode/资源边界、安全DOM与图片、PDF字体白名单/CSS
│       ├── fulltext-images.js        # 公网图片/逐跳策略、签名与MIME/缓存校验、取消与任务限额
│       ├── fulltext-image-network.js # Gecko匿名有界流、DNS/域名Fake-IP准入、重定向截停、取消及无认证交互
│       ├── fulltext-runtime.js       # Python/附件/图片补齐、PDF字体快照/中文语言、空白内容/CSP/自有宿主打印/导出/导入
│       ├── fulltext-ui.js            # 原稿Markdown问题分页/定位编辑、阶段操作/跳页/原生radio/只读浏览、焦点/响应式及迟到保护
│       ├── fulltext.xhtml            # 固定本地chrome页面与无网络CSP
│       ├── fulltext.css              # 明暗主题/可调双栏/窄窗面板、原稿问题列表/阶段/恢复/进度及可访问操作样式
│       ├── fulltext-python/          # 随XPI打包的固定脚本，不打包Python解释器或第三方库
│       │   ├── worker.py             # 隔离入口，check/convert/preview有界JSON协议
│       │   ├── pdf_to_markdown.py    # 多段依赖版本/能力校验、分块/进度JSONL、跨平台原子输出/缓存、逐页识别/哈希/安全HTTP
│       │   ├── layout_pdf.py         # 原PDF的无损版面分析叠加副本、可写描述符同步/原子保存
│       │   └── requirements.txt      # 手动准备PyMuPDF/requests的版本范围
│       ├── pi-acp-compat.js          # 固定 Pi 适配器哈希校验、Node 内存补丁、按模型读取档位与确认 max
│       ├── opencode-acp.js          # 原生启动、OSC/模型收集、检测与分支临时数据库/能力解析
│       ├── acp-client.js             # 跨平台路径、npm/原生启动、分支 workdir、Pi 补丁及进程清理
│       ├── codex-chat.js             # 共用聊天核心、模型目录探测/重选/归档门控、配置与回放、PDF/媒体/图表及流式限幅
│       ├── agents-chat.js            # Agent 路由、三 Agent 独立目录探测/发布，Pi/OpenCode 每论文连接及引用回收
│       ├── branch-chat.js            # 有界源回复快照、内存镜像、独立 ACP/临时工作区与关闭清理
│       ├── math-renderer.js          # KaTeX→MathML、有界不可信输入与安全导入/原始 TeX 回退
│       ├── mermaid-renderer.js       # Mermaid XUL/HTML sandbox、按窗口取消/释放、串行缓存及安全SVG数据图片
│       ├── visualize-renderer.js     # visualize 标记、Unix/Windows/UNC 工作区逐级校验、双层无网络 iframe、资源/状态与清理
│       ├── visualize-theme.css       # 隔离图表的本地明暗主题与基础控件样式
│       ├── codex-chat-ui.js          # Item Pane/独立窗口主视图、草稿/权限交接、分支入口与共用安全渲染
│       ├── detached-chat-window.js   # 按附件去重的主对话窗口宿主、可信文档挂载与关闭清理
│       ├── detached-chat.xhtml       # 注册的本地主对话窗口，无页面脚本
│       ├── detached-chat.css         # 可缩放独立窗口中的聊天与滚动布局
│       ├── codex-chat.css            # Agents 配置/权限、分支按钮、消息选择及公式/媒体/图表样式
│       ├── branch-chat-ui.js         # 极简分支窗口、后台固定上下文、确认替换、多轮/权限和异步销毁
│       ├── branch-chat.xhtml         # 运行时 chrome 映射的独立非模态窗口骨架
│       ├── branch-chat.css           # 标题/对话/输入区布局、消息填满剩余空间与明暗主题
│       ├── codex.svg                 # 旧 Codex 单色图标（保留历史资源）
│       ├── agents.svg                # Agents Item Pane/Sidenav 中性对话图标
│       ├── vendor/
│       │   ├── d3/
│       │   │   ├── d3.min.js         # D3 7.9.0 离线图表运行时，仅在隔离内容域运行
│       │   │   ├── LICENSE.txt       # D3 ISC 许可证
│       │   │   └── README.md         # 固定版本、npm 来源、哈希与网络隔离边界
│       │   ├── katex/
│       │   │   ├── katex.min.js      # KaTeX 0.18.4 离线单文件运行时
│       │   │   ├── LICENSE.txt       # KaTeX MIT 许可证
│       │   │   └── README.md         # 版本、来源、摘要与集成边界
│       │   └── mermaid/
│       │       ├── mermaid.min.js    # Mermaid 11.16.1 离线浏览器运行时
│       │       ├── LICENSE.txt       # Mermaid MIT 许可证
│       │       └── README.md         # 版本、来源、哈希与安全集成边界
│       ├── item-tree-ui.js           # 智能标签列、同标签文章汇总/定位、本地编辑、条目绑定/迟到隔离与列刷新
│       ├── item-tree.css             # 智能标签列、编辑浮层/原生控件对齐、主题色胶囊与无障碍模式样式
│       ├── reader-ui.js              # Agents 选区/截图、划线缓存/重译/禁用、工具栏及悬浮面板术语删除/拖拽缩放
│       ├── reader.css                # Reader 工具栏/截图、Agents 选区、悬浮面板/悬停删除、缩放和划线弹窗样式
│       ├── main.js                   # 翻译/三Agent/主聊天独立窗口/分支/全文任务组装、标签通知、清理与FilePicker桥接
│       ├── preferences.xhtml         # 翻译/全文Python与OXR/公共ACP环境、路径候选、三Agent与开发者模式
│       ├── preferences.js            # 设置页路径发现、全文本地依赖检测/PDF字体控件同步、Tab/思考默认项与迟到隔离
│       └── preferences.css           # 设置页路径组合控件、分段Tab、全文字体说明/窄布局与诊断样式
├── tests/
│   ├── helpers.js                    # Zotero、缓存/偏好 mock 与 Gecko Windows 原生路径契约
│   ├── logic.test.js                 # 模板、术语、URL、签名和论文标识
│   ├── credentials.test.js           # API Key 隔离测试
│   ├── cache.test.js                 # 缓存/手动标签优先级/冲突、术语删除、论文隔离、原子写入和损坏恢复
│   ├── chat-cache.test.js            # 旧 Codex 兼容与三 Agent 镜像/配置/媒体目录隔离、损坏备份、并发和归档清理
│   ├── pdf-screenshot.test.js         # 原页截图坐标/渲染、跨页/域、9/10 精确版本与 Reading Mode 失败关闭
│   ├── api.test.js                   # 请求结构、隐私、逐请求超时/截断拒绝/取消与错误映射
│   ├── pi-acp-compat.test.js          # max/能力/确认失败/哈希拒绝；可选现成适配器无提示词验证
│   ├── opencode-acp.test.js         # 原生参数/认证、OSC/长消息、模型收集握手/取消回收、能力与临时数据清理
│   ├── acp-client.test.js            # Windows/Unix 原生路径/PATH/NVM/软链接、JSONL、npm/原生准备与清理
│   ├── agents-chat.test.js           # Agent 切换/忙碌锁、三 Agent 目录分发与隔离、Pi/OpenCode 每论文连接回收
│   ├── model-catalog.test.js         # 完整/轻量探测、模型专用档位、能力白名单及路径变化/关闭/写盘失败回滚
│   ├── codex-chat.test.js            # 三 Agent 配置/恢复、原生 PDF/媒体、UTF-8 输出限幅/幂等迁移、流式与图表隔离
│   ├── codex-chat-ui.test.js         # Agent/草稿/选择、分支入口/身份与主聊天不变、滚动和安全渲染
│   ├── branch-chat.test.js            # 三 Agent 分支隔离、内存记录、固定配置/权限、迟到与临时文件清理
│   ├── detached-chat-window.test.js   # 每附件窗口、文档身份、打开/关闭竞态与所属窗口清理
│   ├── detached-context.test.js       # 分离时选文/截图不抢焦点、复核 Reader 及附件隔离
│   ├── branch-chat-ui.test.js         # 极简窗口/后台上下文、无自动请求、多轮/替换、关闭与选择延期
│   ├── math-renderer.test.js         # 公式回归样本、KaTeX 安全选项、MathML 导入过滤与回退
│   ├── mermaid-renderer.test.js      # Mermaid 上限、固定安全配置、SVG 过滤、延迟加载/串行/缓存与回退
│   ├── visualize-renderer.test.js    # 标记/路径/文件限制、UNC 共享根与逐级安全检查、离线脚本/双层隔离、原生状态与清理
│   ├── main.test.js                  # ACP 设置/只读发现/FilePicker、分支 chrome 注册和窗口关闭顺序
│   ├── preferences.test.js           # 路径下拉/编辑/刷新/空路径发现/迟到结果、Tab/表单保留与检测锁
│   ├── service.test.js               # 摘要、手动标签/迟到生成、缓存探测、术语删除/在途失效、并发与取消
│   ├── fulltext-service.test.js      # 协议/并发/检查点/导入意图、原稿诊断/失败摘要精确页映射/缓存隔离与预览取消
│   ├── fulltext-markdown.test.js     # 原稿有界语法诊断/渲染边界、片段ID/容量/骨架/Unicode、块偏移/图片/数学与安全DOM
│   ├── fulltext-images.test.js       # 通用URL/签名query/有界跳转、MIME嗅探、超时/取消及缓存限额
│   ├── fulltext-image-network.test.js # 公网IP/DNS与代理Fake-IP、图片缓存链、Gecko通道/重定向/匿名/流限额及迟到
│   ├── fulltext-runtime.test.js      # JSONL/真实渲染图片/缓存补齐/取消、内容/CSP/宿主/身份/清理及导出
│   ├── fulltext-ui.test.js           # 问题列表/分页/定位编辑/重查、阶段操作/窄窗/焦点/只读预览/图片/导出与迟到拒绝
│   ├── fulltext_worker_test.py       # Python多段依赖版本/模拟能力、离线PDF/HTTP、Windows保存/缓存及进度/逐页/哈希/路径测试
│   ├── item-tree-ui.test.js          # 标签编辑/聚合/分页/定位、手动优先、失败重试、异步隔离与清理
│   └── reader-ui.test.js             # 选区/截图 Agents 入口、划线翻译/禁用、术语删除/重试、Tabs、拖拽缩放和陈旧 UI 防护
├── scripts/
│   ├── build.sh                      # 完整 XPI 构建与归档检查入口
│   ├── build_xpi.py                  # 无依赖、可复现的 XPI 打包器
│   └── validate_static.py            # 清单、XHTML 和安全边界检查
└── dist/                             # 生成的交付物（历史XPI保留，下列列出最近四版），不是运行时源码
    ├── smart-paper-translator-0.1.70.xpi         # 上一正式版：中文 PDF 默认黑体/可配置字体
    ├── smart-paper-translator-0.1.71.xpi         # 三 Agent 侧栏模型列表刷新
    ├── smart-paper-translator-0.1.72.xpi         # Agents 主对话独立窗口
    ├── smart-paper-translator-0.1.73.xpi         # 当前本地包：按窗口调整回答字号
    └── SHA256SUMS
```

主页智能标签列只读本机缓存，仅用户明确保存编辑时写入插件缓存；不得因选择、排序、渲染或编辑列表条目发起网络请求，标签不得写入 Zotero 原生 Tags。

## 结构同步规则

任何变更只要满足以下任一条件，就必须在同一次修改中同步更新本 `AGENTS.md`：

- 新增、删除、移动或重命名文件或目录；
- 文件职责、模块边界、入口或数据流发生变化；
- 插件 ID、版本、Zotero 兼容范围或实际验证版本发生变化；
- 测试、构建、打包、验证命令或交付物路径发生变化；
- 新增需要开发者遵守的安全、隐私或安装约束。

完成任务前，应将实际目录与“当前项目结构”重新核对；如果不一致，任务不能视为完成。

## 常用验证命令

```bash
npm run check
sh scripts/build.sh
shasum -a 256 -c dist/SHA256SUMS
```

全文 Python 离线测试使用已准备的环境：`PYTHONDONTWRITEBYTECODE=1 /absolute/path/to/python -m unittest discover -s tests -p fulltext_worker_test.py -q`。该命令需要 `plugin/content/fulltext-python/requirements.txt` 中的现成依赖，不安装依赖、不调用真实 OXR。`npm run check` 包含全文 JavaScript 测试，但不替代 Python 测试。仅验证不依赖第三方库的进度协议、逐页识别记录及模拟依赖版本/能力校验时，显式使用 `SPT_TEST_FULLTEXT_PROGRESS_ONLY=1 PYTHONDONTWRITEBYTECODE=1 /absolute/path/to/python -m unittest discover -s tests -p fulltext_worker_test.py -q`；该模式跳过 PDF/依赖测试，不能报告为完整 Python 测试通过。默认命令仍要求现成依赖，缺失时失败，不静默跳过。

Windows PowerShell 可等价执行 JS 语法、测试与静态检查：`Get-ChildItem -Path plugin,tests -Recurse -Filter *.js -File | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.FullName } }`、`npm.cmd test`、`python -B scripts/validate_static.py`。Python 测试使用已选解释器 `-B -m unittest discover -s tests -p fulltext_worker_test.py -q`；沙箱临时目录不可用时，将当前进程 `TEMP`/`TMP` 指向允许写入的临时目录。链接测试需要运行环境允许在测试临时目录创建 symlink/hardlink。没有 POSIX 构建工具时用 `python -B scripts/build_xpi.py plugin --output dist --slug smart-paper-translator` 打包，使用 Python zipfile 验证条目/CRC、两次构建哈希与 `dist/SHA256SUMS`；如已有 unzip，仍运行 `unzip -t`。

可选的已准备 Pi 适配器验证：设置 `SPT_TEST_PI_ACP_ENTRY=/absolute/path/to/pi-acp/dist/index.js`，执行 `node --test tests/pi-acp-compat.test.js`。只对现成模块做初始化握手和使用假 Pi RPC 的配置方法验证，不下载、不创建真实 Pi 会话、不调用模型。

涉及运行时文件的修改还必须遵循 `develop-zotero-plugins` Skill：检查 XPI 根目录并运行 `unzip -t`。不再要求在真机 Zotero 中使用 `AddonManager.getInstallForFile()` 解析最终 XPI，也不要求运行时探针或 UI 冒烟测试；这些操作及实际安装仅在用户另行明确请求并授权相应范围时执行。静态检查通过不得表述为已完成真机验证。
