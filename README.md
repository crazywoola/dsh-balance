# dsh-balance

[简体中文](./README.md) | [English](./README_EN.md)

DeepSeek Harness 插件，用于查询 DeepSeek / StepFun API 余额，以及 DeepSeek / StepFun / Tokener 的可用模型和多维消费统计。API Key 仅由本机 Host 使用，不会发送到浏览器。

界面使用 Harness 原生侧栏、主页面和主题变量。侧栏“插件”下方新增“用量统计”，独立查看所有对话的提供方、模型、会话和日期统计；默认显示全部提供方与全部时间，支持提供方和日期范围筛选。活动打卡图按浏览器时区的星期 × 24 小时汇总请求次数，圆点大小随次数变化；悬停或使用方向键可查看请求数与 token 明细。选择器采用主题化浮层菜单，支持方向键、Home/End、Enter、Escape 和按名称检索。设置页支持 DeepSeek / StepFun / Tokener 切换。统计范围除今日 / 7 天 / 30 天 / 全部时间外，还可自定义起止日期；时区默认跟随浏览器，可切换为 UTC 等常用时区，日期分组、打卡图与月度预测均按所选时区计算。总消费卡片在限定范围时显示与上一同期的对比，并按当月已用天数线性预测本月花费。余额走势会写入本机 `$DSH_HOME/dsh-balance/balance-history.json`（最近 90 天、最多 400 次查询），重启后仍会显示，并按近期下降幅度估算约还可使用的天数；DeepSeek 账户会同时给出高峰 / 低谷速率。走势图按实际时间间隔绘图。「会话」分类下点击会话名可下钻查看该会话的完整请求明细（不受范围与提供方筛选影响），随时返回总览；「导出 JSON / CSV」分别导出完整摘要与当前分类表格（会话视图导出请求级记录），汇率输入框可即时换算人民币合计。运行 `pnpm preview` 可查看使用示例数据的新版界面。

聊天框底部会跟随当前会话所选的提供方与模型更新余额；设置页可独立切换提供方。

## 功能

- DeepSeek：查看总余额、充值余额和赠送余额
- StepFun：查看可用余额、总充值金额、总赠送金额及预付费 / 后付费账户类型
- Tokener：按提供方、模型、会话、日期统计本地请求和 token，以公开目录价估算美元费用；通过官方 `/v1/models` 查询模型
- 提供方独立缓存；支持大小写不敏感的 Provider ID
- 在聊天框下方显示当前 provider、模型和余额，兼容模型选择器与 `/model` 切换
- 从当前提供方的 `/models` 接口读取可用模型、所属组织与创建时间
- 在设置页按所选 provider、模型、会话和日期查看实际 usage 消费，并在当前会话的“消费”Tab 查看请求明细
- 明确区分已计费、免费（已知价格且费用为 0）与未计费请求；缺少 provider usage、未知 provider 或未知模型时不进行费用估算
- 日期按浏览器 IANA 时区分组；DeepSeek 峰谷价格始终按北京时间计算，仅周一至周五适用，中国法定节假日全天低谷
- DeepSeek 费用显示 USD、StepFun 显示原生 CNY；配置 `usdToCny` 后显示人民币合计
- 缓存查询结果并支持手动刷新
- 模型列表标注内置参考价（输入 / 输出每百万 tokens），未收录价格的模型明确标记
- 统计页「会话」分类中点击任一会话，下钻查看该会话的完整请求明细，可随时返回总览
- 按本会话近期已计费请求的 token 构成估算下轮费用：当前时段、下个峰谷切换后、新开会话（全部未命中缓存）、现在 /compact（摘要请求 + 压缩后首轮；摘要长度按约 4,000 tokens 假设），以及本 Harness 已配置且可计价的其他官方模型；同时给出继续本会话相对新开因缓存节省的费用。这是估算而非官方账单，不会自动换模型，也不会把会话内容送出本机。计算细节见 [估算是怎么算的](./docs/estimates.md)
- 一键导出当前视图为 JSON 或 CSV（总览导出所选分类或完整摘要，会话导出请求级记录），数据不离开本机
- 统计页可直接填写 USD→CNY 汇率（存于浏览器 localStorage，无需重启）；插件配置 `usdToCny` 优先生效
- 配置 `pricingOverrides` 可用自定义费率替换内置价格（按 provider + model 匹配，支持生效时间），模型列表与计费估算同步生效
- 设置页展示近期余额走势（持久化到 `$DSH_HOME`，最近 90 天），并按消耗估算约还可使用的天数；可按币种配置低额预警（`lowBalance`），聊天框下方同步提示可用天数与余额不足
- 统计页支持自定义日期范围与 12 个常用时区（默认跟随浏览器），月度按当前节奏预测，限定范围时与上一同期对比
- 余额与模型查询对 429 / 5xx 自动重试（尊重 `Retry-After`，指数退避，最多 3 次尝试）
- 依据 DeepSeek 峰谷定价，在高峰时段（北京时间周一至周五 9:00–12:00、14:00–18:00，中国法定节假日除外）将聊天框下方的余额指示灯变为橙色
- 原生支持简体中文、繁體中文（zh-TW，缺失键回退到简体中文）和英文，并跟随 Harness 系统语言切换
- 支持 Harness 已保存的 `DEEPSEEK_API_KEY`

![会话下钻与下轮费用估算](./docs/dsh-session-drilldown.png)

## 兼容性

插件 `0.16.1` 支持 DSH **`>=0.2.1-rc.3 <1.0.0-0`**，需要 Node.js **24.9+**。DSH 的安装和启动检查将预发布版本纳入匹配，范围内无需添加版本豁免。DSH peer 依赖也显式涵盖 `0.2.2-rc.1` 起的 `0.2.2` 预发布版，以及 `0.2.3` 预发布版（`0.2.3-alpha.1` 起，已确认包含 `0.2.3-alpha.3`），以便包管理器使用标准 semver 规则解析这些版本。Cordis peer 范围为 `^4.0.5`。React / React DOM peer 范围为 `^18.2.0 || ^19.0.0`，以同时支持 DSH 0.2.2（React 18）和 0.2.3（React 19）。开发依赖仍固定在 DSH `0.2.2-rc.1`、Cordis `~4.1.0` 和 React 18，以保持构建可复现，且不中断对 React 18 宿主的支持。

已在 DSH `0.2.1-rc.3` 和 `0.2.2-rc.5` 的 Web profile 验证安装和启动。对 DSH `0.2.3-alpha.3`，本版本通过 peer/semver 测试、API 兼容检查和会话计费夹具验证（完整 GUI 启动未在本环境执行）。仍使用 DSH `0.2.1-rc.2` 的用户可使用插件 `0.11.0`，DSH `0.2.0-rc.2` 的用户可使用插件 `0.10.2`。

也可在本地构建并打包源码，再用 `dsh plugin --profile web add /absolute/path/to/package.tgz` 安装生成的 `.tgz` 文件，随后重启 Harness：

```bash
pnpm install --frozen-lockfile
pnpm pack
```

消费统计通过 `SessionPersistence` 的只读会话句柄读取（包括官方 SQLite 存储，以及闲置归档后再次打开的会话），以 `inheritedEventCount` 排除分叉、子智能体和 `/side` 侧栏会话从父会话继承的记录，避免与父会话重复计费；会话页在 token 用量变化或一轮运行结束后刷新；统计页面每 15 秒检查更新，重新聚焦或返回页面时刷新，隐藏页面暂停查询。兼容 `assistant/message` 和重试/取消请求的 `assistant/attempt`，读取最后一条 stream usage，并以重试边界区分独立请求，同一次请求的重复结算仅计一次。

全局统计会跳过当前 dsh 无法读取的旧格式或损坏会话，并显示未纳入统计的会话数量；其余会话仍正常统计。部分汇总结果不缓存，下次刷新会重试失败会话；已成功读取且 revision 未变化的会话复用精简用量记录。单个会话无法读取或所有会话都读取失败时，仍明确显示读取错误，不将失败记录当作零消费。

自 `0.12.1` 起，统计查询逐个读取会话，提取请求用量后即释放完整日志；所有请求共享读取队列，同一会话的并发读取合并。缓存仅保留用量与标题，不保留消息或工具输出。切换提供方、日期范围或重复刷新不再同时加载多份完整历史，避免大量会话引起堆内存耗尽。手动强制刷新会重新读取日志。

分类明细采用带数量的 Tab 面板，在模型、提供方、会话和日期之间切换；窄屏自动改用主题化选择器。每页默认 10 条，可选择 5 / 10 / 20 条。会话消费页分别查看模型汇总与请求明细，请求支持模型筛选。长名称省略显示，悬停保留完整名称。

![分类面板与分页示例](./docs/dsh-usage-tabs.jpg)

## 安装

```bash
npm install -g @deepseek-ai/dsh@latest
dsh plugin --profile web add @pinkbanana/dsh-balance@latest
dsh --profile web
```

打开 <http://127.0.0.1:3080/>，进入“设置 → 模型余额”。该入口位于“Agent 预设”下方，余额摘要也会显示在已有会话的聊天框下方。API Key 可在“设置 → 模型”中保存，或通过 `DEEPSEEK_API_KEY` 环境变量提供。

消费统计从已保存会话日志读取，包含当前运行会话已写入的记录，不展示 prompt 内容。可在插件配置中增加固定汇率，例如：

```yaml
usdToCny: 7.2
```

也可按币种配置低额预警阈值（币种大小写不敏感，低于阈值时设置页与聊天框下方会出现提示）：

```yaml
lowBalance:
  - currency: CNY
    amount: 20
  - currency: USD
    amount: 5
```

可选的单会话软预算（仅提示，不会拦截或自动切换；币种为 `USD` 或 `CNY`，默认 `USD`；修改后需重启 Harness）：

```yaml
sessionBudget:
  currency: USD
  amount: 2
```

估算卡片会显示已用 / 剩余，达到 80% 或下一轮可能越线时提示「接近预算上限」，并列出仍在预算内的步骤与最省的一步；聊天框下方折叠的估算按钮也会出现「接近预算 / 已超预算」。CNY 预算只在配置了 `usdToCny` 时才把 USD 花费折算进已用金额，否则标注「未含无法换算的另一币种花费」。判断下一步是否在预算内时，人民币计价的估算（带 `costCny`，例如 StepFun）按人民币金额判断，即使它还带有美元 Search/Fetch 费用；无法按预算币种换算的步骤会列入 `stepsUnknown`，并在卡片与输入框下方的估算面板写明「部分步骤无法按预算币种判断：…」，不会被悄悄略过。当预算因缺少汇率而无法判断或换算某些内容时，卡片和输入框下方估算面板的预算说明里会出现「在此设置 USD→CNY 汇率」输入框。它保存的是与统计页相同的浏览器显示汇率，并以 `/dsh-balance/api/advice?…&usdToCny=…` 发送给 Host；插件配置的 `usdToCny` 仍然优先，响应会用 `usdToCny` 和 `usdToCnySource`（`config` 或 `request`）标明所用汇率及来源。详见 [估算是怎么算的](./docs/estimates.md)。

可选的每日软预算（跨所有会话统计当天花费；仅提示，不会拦截或自动切换）。`currency` 为 `USD` 或 `CNY`，默认 `USD`；`timeZone` 决定「今天」按哪个时区的日历日计算，默认 `Asia/Shanghai`（北京时间，与 DeepSeek 峰谷日历一致），可改为任意 IANA 时区：

```yaml
dailyBudget:
  currency: USD
  amount: 5
  timeZone: Asia/Shanghai
```

`/dsh-balance/api/advice` 会额外返回 `dailyBudget`：今日已用、剩余、`level`、`date`、`timeZone`、已读取的会话数 `sessions` 与无法读取的会话数 `skippedSessions`。混合币种花费只在配置了 `usdToCny` 时按该固定汇率折算，插件不会自行假设汇率。估算卡片、聊天框下方的估算面板和只读工具 `dsh_balance_advise` 都会显示今日预算；超出上限时显示「超出」金额，而不是「剩余 0」。

还可用自定义费率替换内置价格（需完整的 USD 或 CNY 三项费率，`effectiveFrom` 可省略，默认立即生效；修改后需重启 Harness）：

```yaml
pricingOverrides:
  - provider: deepseek
    model: deepseek-v4-flash
    cacheMissUsdPerMillion: 0.10
    cacheHitUsdPerMillion: 0.01
    outputUsdPerMillion: 0.30
  - provider: stepfun
    model: step-5-preview
    effectiveFrom: "2026-11-01T00:00:00Z"
    cacheMissCnyPerMillion: 6
    cacheHitCnyPerMillion: 0.3
    outputCnyPerMillion: 18
```

自定义价格同时作用于设置页模型列表标注与消费统计估算；未覆盖的模型仍按内置价格计算。汇率除配置 `usdToCny` 外，也可在统计页直接填写（仅保存在本浏览器，插件配置优先生效）。

官方提供方 ID `deepseek-official` 与旧 ID `deepseek` 均受支持（大小写不敏感），共享 DeepSeek 凭据、余额及模型缓存。底部保留实际模型 ID；请使用 `deepseek-flash`（遗留名 `deepseek-v4-flash`、`deepseek-v4-flash-vision-exp` 以及 `deepseek-chat` / `deepseek-reasoner` 同样按现行 Flash 官方价计费）。价格未知的新模型仍标为“未计费”。

## StepFun 配置

在“设置 → 模型”中添加自定义提供方，Provider ID 填写 `StepFun`（`stepfun`、`STEPFUN` 等大小写写法均可），保存 API Key。Harness 默认将其保存为 `STEPFUN_API_KEY`；也可以直接设置该环境变量。在“设置 → 模型余额”选择 StepFun 即可查询。

按 [StepFun 账户 API](https://platform.stepfun.com/docs/zh/api-reference/accounts/get) 使用 Bearer 认证请求 `GET https://api.stepfun.com/v1/accounts`。金额按 CNY 展示；总充值 / 总赠送金额按文档展示为累计金额，不与当前余额相加。接口没有服务可用性字段，后付费账户不会因为余额为零或负数而显示“服务不可用”。

若模型配置使用其他凭据引用，可在本插件配置中覆盖（`baseUrl` 是 API 前缀，StepFun 应包含 `/v1`）：

```yaml
providers:
  - id: StepFun
    apiKeyRef: MY_STEPFUN_KEY
    baseUrl: https://api.stepfun.com/v1
```

已有的顶层 `apiKeyRef` / `baseUrl` 继续用于 DeepSeek；`providers` 覆盖对应提供方的余额与模型查询。配置不读取自定义模型的 Base URL，默认查询官方 API。余额、可用模型与设置页统计随所选提供方切换。聊天框摘要使用当前会话的实时选择；会话“消费”保留该会话历史上所有 provider 的用量。

模型列表按 [StepFun 列表 API](https://platform.stepfun.com/docs/zh/api-reference/models/list) 请求 `GET /v1/models`，解析 [Model 对象](https://platform.stepfun.com/docs/zh/api-reference/models/object) 的 `id`、`owned_by`、`created`（秒级 Unix 时间戳）。列表已包含这些信息，不需要逐个调用单模型详情接口。Host 路由为 `GET /dsh-balance/api/models?provider=StepFun`，模型缓存按 provider 隔离，`refresh=1` 强制刷新。

## Tokener 配置与统计

在“设置 → 模型”中添加自定义提供方，Provider ID 使用 `Tokener`（大小写不限，也支持 `tokener.ai`），Base URL 使用 `https://api.tokener.ai/v1`，并保存 API Key。插件默认使用 `TOKENER_API_KEY`，也支持 `providers` 配置覆盖：

```yaml
providers:
  - id: tokener
    apiKeyRef: TOKENER_API_KEY
    baseUrl: https://api.tokener.ai/v1
```

根据 [Tokener API 文档](https://www.tokener.ai/zh/docs/reference/api-endpoint)，可用模型由 Host 使用 Bearer 认证查询 `/v1/models`，密钥不发送到浏览器。文档没有公开 API Key 可访问的余额或组织用量接口，因此设置页提供控制台入口，聊天框提示查看“用量统计”，不尝试未知端点。

统计仅覆盖当前 dsh 保存的本地会话，不包含其他客户端或整个组织的调用，也不提供 API Key 维度。请求数、输入、输出、缓存读取与缓存写入按 dsh 标准化的 usage 统计；缓存读取已从标准化输入中拆出，不重复计数。支持提供方、模型、会话、日期和活动时段明细，提供方别名统一归为 Tokener。

内置 2026-12-05 对照 [公开机器可读目录](https://console.tokener.ai/api/public/v1/models) 与 [Tokener 模型说明](https://www.tokener.ai/docs/guides/models) 核验的美元参考价，逐个匹配完整模型 ID。使用 Tokener 目录价格，不套用原厂价格或 DeepSeek 的 2 倍峰谷倍率。目录中公布了官方低谷价的模型（目前为 `deepseek-flash`、`deepseek-v4-pro`）按 [模型页](https://www.tokener.ai/models/deepseek-flash) 的规则计价：北京时间周一至周五 09:00–12:00、14:00–18:00 为高峰（不含中国法定节假日），其余时间为低谷（含周末补班）；低谷价仅适用于 2026-01-01 至 2027-12-31，窗口之外按高峰价。有上下文分档的模型（目前为 `claude-haiku-5-5`）按官方规则，用「含缓存在内的输入 token 数」匹配分档，整次请求套用该档的输入、缓存读取和输出单价。嵌入模型按官方「只计输入」计价；缓存读取单价未公布时，带缓存读取的请求标为未计费。已离开公开目录的模型 ID 仍沿用离开前最后一次核验的价格（多为 2026-11-03 快照；`grok-4.3` 在 2026-11-28 改价后离开目录，沿用该次改价；`minimax-m4` 在 2026-12-05 列入目录，2026-12-08 复核时已离开，沿用 2026-12-05 的价格），便于历史会话估算；2026-11-28 核验时发现改价的模型（`claude-haiku-5-5`、`grok-4.3`、`grok-4.6`）在该日 00:00 北京时间之前沿用旧快照。2026-12-05 的公开目录曾新增 `minimax-m4`（输入 0.80 / 缓存读取 0.05 / 输出 3.10 美元／百万 tokens）、`glm-5.3-flash`、`glm-5.3-fireflash` 与 `stealth-amber`。缓存写入单价仍未公布。自定义或拼写不同的 provider id（如 `tokner`、`tokener-claude`、`deepseek-account`，以及大小写和标点变体）会映射到对应厂商目录计价，价格缺口会同时显示规范名称和原始 id。参考价不代表历史实际扣款。未知模型、会话未记录用量，以及包含未公开价格的缓存写入（或嵌入模型的缓存读取）请求，保留请求数与 token 并标为“未计费”。账户余额、折扣和实际消费以 [Tokener 控制台](https://console.tokener.ai) 为准。

## 统计口径

每条请求按实际返回消息的 provider / model 归属，兼容旧日志的请求头；日期和峰谷价格按该次请求时间计算。Token 总量包括未缓存输入、输出、缓存读取与缓存写入。设置页默认筛选所选 provider，也可选择“全部提供方”；会话页保留混用模型的完整历史。

内置 [DeepSeek 官方美元定价](https://api-docs.deepseek.com/quick_start/pricing/)：现行 Flash 低谷价为每百万 tokens 缓存命中 $0.003 / 未命中 $0.15 / 输出 $0.60，高峰为 2 倍；高峰为北京时间周一至周五 09:00–12:00、14:00–18:00（UTC 01:00–04:00、06:00–10:00），周末及中国法定节假日全天低谷。法定节假日按 [国办发明电〔2025〕7号](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm) 的 2026 年放假日期。现行 Flash 价自 2026-09-10 04:00 UTC 起生效，此前仍使用 2026-08-17 历史档（当前官网已不再列出该档数字，无法复核）。

[StepFun 官方人民币标准价](https://platform.stepfun.com/docs/zh/guides/pricing/details) 于 2026-11-10 复核：`step-5`、`step-5-preview`、`step-3.7-flash`、`step-3.5-flash`、`step-3.5-flash-2603` 和 `step-1o-turbo-vision`。`step-5-preview` 缓存命中标准价自北京时间 2026-10-14 00:30 起由 0.35 元／百万调整为 0.70 元／百万；该时间之前已通过按量付费 API 调用过该模型的账户可能仍适用 0.35 元，插件无法识别账户是否享受此保留价，因此一律按标准生效时间计价。StepFun 未缓存输入（含缓存写入）、缓存读取、输出分别计价，不套用 DeepSeek 峰谷倍率。费用是公开标准价估算，不代表账户实际账单；套餐、折扣和未保存的历史调价不包含在内。

用量统计会计入 DeepSeek Search / Fetch API 的按次费用（成功请求每 1,000 次 $0.75；官方人民币标价为每 1,000 次 5 元，插件只把美元费用计入合计，避免与 `usdToCny` 重复折算）。仅 HTTP 200 且有结果的调用计费：Search 需有非空 sources/results，Fetch 需返回页面正文；失败、空结果、超时和 404 免费。自 2026-11-18 12:00（北京时间）起，调用模型时触发的服务端搜索与网页抓取不再按次计费，只按模型 token 计费；直接调用 Search/Fetch API（包括将「网页搜索提供方」设为 DeepSeek Search API）仍按次计费。日志未记录该设置时：DeepSeek 路由的模型在该时点之后默认按服务端搜索（免费），其他模型默认按 Search API（成功则计费），并在估算中注明这一默认假设。2026-11-01 00:00（北京时间）之前，Harness 的 Search/Fetch 工具调用免费；从该时点到 2026-11-18 12:00，即便服务端调用成功也会按次计费。有此类调用时，用量汇总和会话明细会显示「Search 与 Fetch」一行（计费/免费/总次数及费用），没有调用时不显示；请求列表会标记含联网搜索或抓取的轮次。

美元和原生人民币费用分别展示；设置 `usdToCny` 后，人民币合计才会包含美元折算金额，并明确标为固定汇率换算。未设置汇率时，原生人民币金额不会被表述为包含美元费用的完整人民币合计。已知价格且费用为 0 的请求单列为“免费”；未知 provider / model 和缺失 usage 的请求保留请求数与 token，显示“未计费”。账户余额是实时查询值，与本地用量估算独立；赠送余额与充值余额分别展示，StepFun 的总充值/总赠送为累计值而非剩余余额。会话消费页采用居中内容宽度、响应式外边距，并为底部输入框保留空间。


## 下轮费用估算

会话「消费」页会展示下轮费用估算卡片；在用量统计里点击会话名下钻时也会看到同一卡片。聊天框下方的余额摘要可按需展开该估算，默认收起以免占用空间；收起时开关会直接写出最省的下一步（例如「下轮估算 · 等待切换最省」），无需展开即可参考。同一标签页内的导航（包括切换会话或模型）会记住展开或收起；刷新或关闭标签页后仍默认收起。

卡片对照四种下一步的费用：当前时段继续、等待下个峰谷切换、现在 `/compact`（摘要请求 + 压缩后首轮；摘要约 4,000 tokens，至多历史的四分之一），以及新开会话（全部未命中缓存），并显示继续本会话相对新开因缓存可节省的费用。也可对照本 Harness 已配置且可计价的其他官方模型。当前模型下最便宜的一步会标上“最便宜”（按单轮费用比较，因此 `/compact` 很少在单轮胜出）。仅为估算，不会自动压缩或换模型。

估算使用本会话最近 8 次已计费请求各 token 桶（未缓存输入 / 缓存读取 / 缓存写入 / 输出）的中位数，通过与用量统计相同的计价引擎计算。若这些样本轮次含已计费的 Search/Fetch 调用，继续、等待低谷以及其他已配置模型（对比模型，表示在另一个模型上继续下一轮）的估算会再加上每轮工具费用的中位数（无峰时倍率）；`/compact` 与新开会话不假设仍会发起此类调用，因此不计该费用。会话已产生的 Search/Fetch 费用计入会话预算已用金额。下轮实际用量可能不同，例如上下文压缩、大段粘贴或视觉输入。卡片还会在检测到缓存命中率骤降（例如换模型、前缀变化或上下文被压缩）时列出最近 3 次「缓存断层」及估算多花的费用，帮助定位缓存为何失效；若最近一次请求刚好断层，折叠的输入框下方开关会提示「缓存刚断层」。卡片还会做**回测**：用同一方法回放本会话的过去轮次，显示中位误差、±25% 内的占比以及通常偏高还是偏低，让你知道估算有多可信。会话明细的请求列表会在对应轮次标出「缓存中断」「切换模型」「压缩」，以及「Search/Fetch 计费」或「Search/Fetch 免费」。卡片和底部估算条在会话有联网搜索或抓取时会显示一行费用或「仅按 token 计费」说明。用量页会用「价格缺口」列出未计费的模型、原因和请求数，并提供可直接复制的 `pricingOverrides` YAML 模板补价。「价格覆盖」面板按 provider 显示内置价格目录最近一次对照官方来源的日期、已计价/未计价模型数、已启用（及本期未使用）的 `pricingOverrides`，以及 StepFun 保留价提示。没有已计价样本或估算加载失败时，卡片会说明原因，并提示重新估算或打开用量统计。完整计算说明、峰谷规则和局限见 [估算是怎么算的](./docs/estimates.md)。

![下轮费用估算卡片](./docs/dsh-advisor-card.png)

窄屏（360px）深色主题：

<img src="./docs/dsh-advisor-dark-narrow-zh-tw.png" alt="窄屏深色主题的下轮费用估算（繁體中文）" width="280" />
<img src="./docs/dsh-usage-dark-narrow-zh-tw.png" alt="窄屏深色主题的用量页（繁體中文）" width="280" />

这些数字是公开标准价估算，不是官方账单。StepFun `step-5-preview` 在使用 2026-10-14 之后的标准缓存命中价时，会注明账户可能仍享受 0.35 元／百万的保留价，插件无法识别。Tokener 按 2026-12-05 公开目录计价，已计入官方低谷价和上下文分档（如有），不套用原厂价格或 DeepSeek 的 2 倍峰谷倍率。无法定价的模型会被省略，不会显示为 $0。美元与原生人民币分别展示；只有配置了 `usdToCny` 才会给出人民币合计。

本机只读接口为 `GET /dsh-balance/api/advice?session=…`（也可用 `sessionId`），仅本机可访问，响应不含 prompt 或会话正文。本版本提供只读 agent tool `dsh_balance_advise`：只估算**当前会话**的四向费用（继续 / 等待低谷 / `/compact` / 新开），并可传入可选参数 `compare`（`"provider:model"` 字符串数组）对比其他模型；输出会列出对比模型及费用，不会自行压缩或换模型，也不会把 prompt 或会话正文交给模型。HTTP 接口保持不变。该工具通过可选的 `tools` 依赖注册：即使 Host 的 tools 服务在本插件启动之后才出现，也会注册；tools 服务卸载或重新出现时，工具也会随之注销或重新注册。

## 扩展与设计

- `src/providers.ts` 保存可在前后端共享的 provider 元数据；`src/balance.ts` 的 adapter 表只负责端点与响应解析，传输、错误分类和缓存由公共逻辑处理。
- `GET /dsh-balance/api/balance?provider=StepFun` 查询 StepFun；省略 provider 保持 DeepSeek 兼容，`refresh=1` 绕过对应缓存。不支持的 provider 返回 `UNSUPPORTED_PROVIDER`。
- `GET /dsh-balance/api/advice?session=…` 返回当前会话的下轮费用估算（也可用 `sessionId`）；可选 `provider`、`model`、`refresh=1` 与重复的 `compare=provider:model`。响应不含 prompt 内容。
- 通过原生 `sidebar.panellist` 与 `main` 插槽接入侧栏和主页面，菜单、选中态、侧栏折叠和页面导航由 Harness 管理；插件使用 Harness 的颜色、圆角和布局变量，支持深浅色主题与窄屏。

## 开发

```bash
pnpm install
pnpm check
pnpm check-prices
pnpm preview
```

`pnpm check-prices` 会抓取 DeepSeek（中/英）、StepFun 官方定价页和 Tokener 公开目录，与内置费率表比对（也包括官方 Search/Fetch 每 1,000 次 $0.75 / 5 元）；不在 `pnpm check` 里运行，以免依赖外网。工作日定时工作流发现模型、费率、低谷窗口或节假日日历有实质差异时会开 issue；仅 Tokener `catalogRevision` 哈希变化不会判失败。

预览不使用真实密钥。可使用 `?page=session` 检查会话消费页与下轮估算卡片（StepFun 会话含现在 /compact，以及计费与免费混合的 Search/Fetch 调用），使用 `?page=usage` 查看独立统计页并下钻会话，使用 `?page=usage&lang=en&theme=dark` 或 `?lang=zh-tw` 检查英文、繁体中文与深色主题，`?state=missing` / `error` / `empty` / `loading` 检查不同状态。顶部示例模型选择器可验证底部 provider / 模型切换与可展开的估算。估算计算说明见 [估算是怎么算的](./docs/estimates.md)。StepFun 余额与模型查询、新版账户页面自 `0.6.0` 起提供。实时模型余额和统计修复自 `0.7.0` 起提供。

## License

[MIT](./LICENSE)

<a href="https://www.buymeacoffee.com/pinkbanana"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Crazywoola a coffee" width="199" height="55" /></a>
