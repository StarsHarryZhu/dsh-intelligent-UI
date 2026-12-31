# 渐进式交互（dsh-intelligent-ui）

在 DeepSeek Harness 的对话里显示可交互的界面，做法和 Claude、ChatGPT 一样：模型写一个小网页（HTML、SVG、CSS 和 JavaScript），对话把它放进回复里的沙盒框架中运行，深浅色都跟随宿主样式。滑块、图表、示意图、模拟和测验都在你的浏览器里响应，不会再调用模型；点击可以把你的下一条消息发出去。

[English](README.md)

| | |
|---|---|
| 版本要求 | DeepSeek Harness **0.4.1-alpha.1 至 0.4.1 正式版**（低于 0.4.2） |
| 平台 | 网页版、macOS 桌面版、Windows 桌面版——同一份构建，两个桌面版加载的就是同一个网页客户端 |
| 已验证 | 已通过 0.4.1-alpha.1 单元测试与打包自检（含 Agent Mode PTC 派发与同轮修订）。此前在 0.4.0-rc.1 网页版使用模拟模型和无头 Chrome 验证了流式预览、正文定位、本地图片显示与预览、公式排版、滑块、按钮追问、草稿保留和刷新恢复；0.4.1 网页版与桌面端完整实测待做，详见 [验证记录](docs/VERIFY.md#recorded-runs) |
| 安装 | 左侧栏 → 插件 → 添加插件 → 输入 `https://github.com/StarsHarryZhu/dsh-intelligent-UI`（需在 `PATH` 中安装 `git`）。安装后重启 Harness 并刷新页面 |

## 能画什么

下面每张图都是本插件画出的、内置技能里教的界面。

<img src="assets/savings-chart.png" alt="带两个滑块、总额和面积图的储蓄估算" width="720">

可以调的估算：拖动滑块，图表和总额立刻重画。

<img src="assets/code-trace.png" alt="逐行演示二分查找" width="720">

逐行演示算法，旁边是它处理的数据。

<img src="assets/loan.png" alt="深色主题下带追问按钮的贷款估算" width="720">

一个按钮替你问出下一个问题。

<img src="assets/svg-diagram.png" alt="请求经过浏览器、服务器和数据库的示意图" width="720">

点击示意图的某个部分，就能问它是做什么的。

<img src="assets/quiz-form.png" alt="带填空和复选框的测验" width="720">

一次把所有答案交给模型批改的测验。

<img src="assets/sorting-steps.png" alt="带播放和单步控件的冒泡排序柱状图" width="720">

可以播放或单步的动画。

<img src="assets/mermaid-dark.png" alt="深色主题下的 Mermaid 流程图" width="720">

Mermaid 排版的流程图，用的是对话的配色。

## 工作方式

- 插件注册一个工具 `ui_render` 和一个技能 `dsh-intelligent-ui`。技能教模型什么时候用界面比用文字好、怎样设计、该用哪个库、出错了怎么修；插件管理页把它单独列为插件的一部分。
- 界面出现在回复里模型画它的位置，夹在前后两段文字中间；模型写的时候就在那里逐步显示，写完后脚本才开始运行。模型也可以在回答正文的任意位置写一个只含界面 id 的 ```widget 代码块，界面就移到那里，代码块本身不显示。id 抄错了也能找到对应的界面；指向不存在的界面的代码块会被隐藏。
- 显示之前，每段脚本都会做语法检查（只编译、不运行），模型在同一回合里就能改正。界面运行时出错，下面会有一个按钮，把错误发给模型重画。
- 你在界面里调过的东西（控件的值，以及界面自己选择记住的内容）保存在这个浏览器里，刷新或重启后保持原样。让模型修改界面时，它会画一个新版本，从你的设置开始，旧版本收起。
- 裸写的 HTML 就像宿主自己的样子：按钮、滑块、输入框、表格和代码都跟随对话主题；界面还能通过 CSS 变量拿到对话的配色，以及一套给示意图和图表用的色板。
- 带 `data-prompt` 的按钮、带 `data-send` 的表单，或脚本里的 `sendPrompt()`，都会直接把你的下一条消息发进对话，而且只在你点击之后；输入框里正在写的内容不受影响。
- 卸载后，所有会话照常打开，之前的调用显示为普通工具行。

## 在卡片里引用本地图片

可以直接告诉模型「在卡片里显示 `assets/loan.png`，点击图片打开大图」。模型在 `ui_render` 的 HTML 里这样写就能实现。

```html
<a href="./assets/loan.png">
  <img src="./assets/loan.png" alt="贷款估算示例" width="480" height="270">
</a>
```

只想显示图片时，保留 `<img>` 即可。只想显示链接时，用 `<a href="./assets/loan.png">查看原图</a>`。

相对路径从会话项目目录解析，也可用 Harness 所在机器上的绝对路径。每张卡片最多引用 16 个 PNG、JPEG、WebP、GIF、BMP 或 AVIF 文件。请直接在 HTML 中写路径，避开 `..` 和网络共享路径。

会话保存卡片源码中的路径。图片由宿主读取，卡片脚本无法读取像素。文件被移动、删除或无法访问时，原位置会显示提示。

## 库

插件自带 15 个库。界面照常写它们的 CDN 地址，插件会换成自带的副本，所以离线也能用，也不会向 CDN 发请求。每个库只在有界面用到时才下载。

| 库 | 版本 | 许可证 |
|---|---|---|
| Chart.js | 4.6.1 | MIT |
| ECharts | 5.6.0 | Apache-2.0 |
| D3 | 7.9.2 | ISC |
| topojson-client | 3.1.0 | ISC |
| KaTeX（含字体和 auto-render） | 0.16.47 | MIT |
| Three.js（r128，以及带 OrbitControls 的 0.160） | 0.128.0、0.160.1 | MIT |
| highlight.js | 11.12.0 | BSD-3-Clause |
| marked | 12.0.2 | MIT |
| Mermaid | 11.17.2 | MIT |
| math.js | 14.9.1 | Apache-2.0 |
| Tabler Icons（图标字体） | 3.52.0 | MIT |
| Matter.js | 0.20.0 | MIT |
| Tone.js | 14.9.17 | MIT |
| anime.js | 3.2.2 | MIT |

其他库从 cdnjs、jsDelivr、unpkg 或 esm.sh 加载。各库的许可证全文在 `lib/licenses/`。

## 安全

模型写的代码从不在对话页面里运行。每个界面运行在自己的沙盒框架里：

- 碰不到页面、页面的存储和你的会话；不能弹窗、不能让页面跳转，也用不了摄像头、麦克风和定位；
- 内容安全策略只允许它从插件自带的副本、四个代码 CDN 和 Google Fonts 加载，其他请求（包括把数据发到别的网站）一律拦截；
- 它只收到自己的源码、主题和它保存的内容，收不到令牌、会话 id 或别的界面的数据；
- 页面检查它发来的每条消息：只有你刚在这个界面里点击过，消息或链接才会发出；界面试图跳转到别处会被立即移除。

界面里的脚本仍可能很耗资源；万一卡住，刷新页面即可。

## 从 0.1.x 升级

早期版本用一种声明式语言画卡片。那些卡片现在显示它们保存的文字版本，并附一条说明；新的回答用新的界面。

## 开发

```sh
node scripts/link-dev.mjs   # 从同级受支持版本的 Harness 源码目录链接工具链
node scripts/vendor.mjs     # 下载并校验固定版本的库
node build.js               # 类型检查、构建并自检 bundle
node node_modules/vitest/vitest.mjs run
```

目录规则见 `AGENTS.md`，架构见 `docs/PRINCIPLE.md`，实测清单见 `docs/VERIFY.md`。

## 许可证

[MIT License](LICENSE) © 2026 Starfield。自带的库保留各自的许可证，见上表。
