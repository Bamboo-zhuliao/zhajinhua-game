# 黄金三张 · 炸金花跨端联机游戏（zhajinhua-game）

一款支持 **PC Web + 手机 H5 + Android APK** 跨端同桌联机的棋牌游戏全栈 Monorepo，包含服务端权威规则引擎、不可篡改筹码账本、5 位常驻 AI 牌友、好友约局房以及独立运营管理后台。

> 原单文件离线原型仍保留在根目录 [index.html](index.html)，可直接浏览器打开体验离线单机/同屏传机版。

## 工程结构

```text
zhajinhua-game/
├── packages/
│   └── game-core/       # 共享规则引擎、牌型判定、AI 策略、WebSocket 协议、皮肤 Schema
├── apps/
│   ├── server/          # Fastify + WebSocket 权威服务端 + node:sqlite 账本与单进程静态托管
│   ├── client/          # 跨端用户端（Vite + React + CSS 主题变量皮肤 + Capacitor APK 配置）
│   └── admin/           # 独立运营管理后台（概览/用户/实时牌桌/账本/历史/场次热配置/AI/公告皮肤）
├── .github/workflows/   # GitHub Actions 云端自动构建 Android APK
├── Dockerfile           # 单容器生产镜像
├── render.yaml          # Render Blueprint 一键云部署配置
└── DEPLOY.md            # 本地/云端部署与 APK 打包完整说明
```

## 核心特性

- **权威服务端防作弊**：洗牌使用 `crypto.randomInt`，未看牌/他人底牌由服务端裁剪不下发。
- **严谨炸金花规则**：
  - 支持豹子 > 顺金 > 金花 > 顺子 > 对子 > 单张、`235 吃豹子`、`A23` 大小可配；
  - 闷牌仅在最后 2 人定输赢阶段允许主动比牌或被比牌（3 人及以上禁闷比）；
  - 第 2 轮起 `2×` 跟注额比牌、筹码不足触发**孤注一掷**、全员弃牌默认隐藏底牌支持主动亮牌。
- **双系统与扩展能力**：
  - **用户端**：游客一键入场 / 注册登录 / 游客转正、金币匹配场（AI 自动补位）、6 位房号好友约局、每日签到、破产补助、排行榜与对局记录。
  - **管理后台**：运营总览、账本调筹码与赠皮肤、实时牌桌监控与强退、场次规则热更新、AI 参数、公告与皮肤上下架。
  - **预留扩展接口**：6 槽位皮肤主题驱动、三币种钱包与 `IAdProvider` (IAA) / `IPaymentProvider` (IAP) / `IExchangeAdapter` 网关接口。

## 快速开始

```bash
pnpm install
pnpm build
pnpm test

# 单进程启动完整服务（含用户端 / 与管理后台 /admin/）
pnpm start:prod
```

更多本地开发、Docker、Render 云部署及 Android APK 打包方式，请查阅 [DEPLOY.md](DEPLOY.md)。
