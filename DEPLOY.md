# 黄金三张 · 部署与 Android APK 打包指南

## 1. 本地开发模式（三端热更新）

```bash
pnpm install
pnpm --filter @zhajinhua/game-core build
# 分别启动（或用三个终端）：
pnpm dev:server   # 后端 API + WebSocket: http://localhost:3100
pnpm dev:client   # 用户端 H5 / PC Web: http://localhost:5173
pnpm dev:admin    # 运营管理后台: http://localhost:5174
```

## 2. 单进程生产模式（推荐私域/云服务器运行）

一条命令编译全部前后端，并由 `apps/server` 单端口同时托管用户端、管理后台和 WebSocket：

```bash
pnpm start:prod
```

启动后访问：
- **用户端**：`http://服务器IP:3100/`
- **管理后台**：`http://服务器IP:3100/admin/`
- **健康检查**：`http://服务器IP:3100/health`

重要环境变量：
- `PORT`（默认 `3100`）
- `DB_PATH`（默认 `./data/zhajinhua.db`）
- `TOKEN_SECRET`（务必修改为随机长密钥）
- `ADMIN_USERNAME` / `ADMIN_PASSWORD`（默认 `admin` / `admin123456`，上线务必修改）

## 3. Docker 部署（任意 VPS / 轻量云）

```bash
docker build -t zhajinhua-game .
docker run -d \
  --name zhajinhua \
  -p 3100:3100 \
  -v zhajinhua_data:/app/data \
  -e TOKEN_SECRET="请替换为随机密钥" \
  -e ADMIN_PASSWORD="请替换为强密码" \
  zhajinhua-game
```

## 4. 云端一键免费部署（Render Free Tier）

仓库根目录已内置 [render.yaml](render.yaml)（已适配 0 元 Free Tier，无需绑定信用卡或付费磁盘）：
1. 确保最新代码已推送到 GitHub。
2. 点击一键部署链接：[Deploy to Render](https://render.com/deploy?repo=https://github.com/Bamboo-zhuliao/zhajinhua-game)（或在 Render.com → **New +** → **Blueprint** 选择本仓库）。
3. 部署完成后获得 `https://xxx.onrender.com` 外网域名，手机 4G/5G 流量也可直接联机测试。
   > 注：Render 免费版使用临时容器存储，实例长时间无访问休眠重启后测试数据会重置；正式长期运营可在 Render 挂载持久化磁盘或切换为外接 PostgreSQL。

## 5. 云端自动打包 Android APK（无需本机安装 Android Studio / JDK）

仓库已内置 GitHub Actions 工作流 [.github/workflows/build-android-apk.yml](.github/workflows/build-android-apk.yml)：
1. 打开 GitHub 仓库 → **Actions** → 选择 **Build Android APK** → **Run workflow**。
2. 可选填入 `server_url`（例如你的外网服务地址 `https://xxx.onrender.com` 或内网 `http://172.20.10.14:3100`）。
3. 构建完成后在 Artifacts 下载 `zhajinhua-android-debug-apk` 解压安装即可。
4. **免重打包换服**：APK 安装后在登录页底部点击 `⚙ 服务器地址`，可随时切换任意局域网或云端服务器地址。
