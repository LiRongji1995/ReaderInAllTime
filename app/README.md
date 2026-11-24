# 书影音 App

自用的书 / 电影 / 音乐文库：前端是可以「添加到主屏幕」的网页 App（PWA），后端是一个 Cloudflare Worker。**不另设数据库，数据就是这个仓库里的 [`data/library.csv`](../data/library.csv)**：在 App 里的每次修改都会变成一次 GitHub 提交，随后 GitHub Actions 自动重建仓库主页（[`scripts/build_page.py`](../scripts/build_page.py)）。

## 功能

- 三个书架：书、电影、音乐（专辑），按「想要 / 进行中 / 已完成」筛选，已完成的按年份分组，3 列封面墙
- 点星星打分（可以打半星）、写一句话短评、记完成日期、改分类
- 状态一键切换：想看 → 在看 → 看过（看完会自动归入当年）
- 添加：输入名字自动搜封面和基本信息（书：豆瓣 + Apple Books；电影：豆瓣 + iTunes + 维基百科；音乐：iTunes），搜不到可以从相册上传
- 🗣 一句话记录：「昨晚看完了阿拉伯的劳伦斯，四星半」→ 自动识别成电影、看过、4.5 星、昨天（Workers AI）
- 读书笔记：查看渲染好的 Markdown，也能直接编辑
- 统计：每年读了 / 看了 / 听了多少，分类分布、评分分布、每月节奏，外加一段年度回顾
- 📴 断网也能用：修改先存在手机里，联网后自动补传；短时间内的连续修改会合并成一次提交
- 自动 / 浅色 / 深色，配色与 GitHub 主页一致
- 访问密码保护；多台设备用同一网址和密码

## 目录

```
src/index.js         Worker 入口：/api/*、/img/*，其余是静态文件
src/api.js           接口逻辑（登录、读取、批量同步、笔记、搜索、封面）
src/store-github.js  把 GitHub 仓库当数据库：读文件、一次提交写多个文件
src/library.js       校验与应用修改（ops）
src/csv.js           读写 library.csv
src/lookup.js        搜封面（无需 API Key）
src/quick.js         一句话记录（Workers AI）
public/              前端（index.html、style.css、js/、sw.js、图标）
scripts/dev.mjs      本地开发服务器（数据存在本仓库的本地副本 .dev-repo 里）
test/                自动测试（npm test）
```

## 本地开发

需要 Node.js 22+。

```bash
cd app
npm install
npm run dev          # 打开 http://localhost:8791 ，密码 dev
npm test
```

本地开发时的修改只会提交到 `app/.dev-repo`（第一次运行时从本仓库克隆的副本），不会碰真正的数据。想同时模拟线上的「自动重建主页」，可以设 `BUILD_PYTHON` 指向装了 `Pillow==11.0.0` 的 Python。

## 部署到 Cloudflare（第一次）

```bash
cd app
npm install
npx wrangler login                    # 浏览器里登录 Cloudflare 并授权
npm run deploy                        # 输出里会有 https://reader-in-all-time.<你的子域>.workers.dev
npx wrangler secret put APP_TOKEN     # 设置 App 的访问密码（建议 12 位以上）
npx wrangler secret put GITHUB_TOKEN  # 粘贴下面生成的 GitHub token
```

**GitHub token（只需要做一次，大约 2 分钟）**

1. 打开 <https://github.com/settings/personal-access-tokens/new>
2. Token name 随便写，比如 `reader-app`；Expiration 选 1 年（到期后重新生成一次，再 `wrangler secret put` 一次）
3. Repository access 选 **Only select repositories** → 只勾 `ReaderInAllTime`
4. Permissions → Repository permissions → **Contents: Read and write**（Metadata 会自动变成只读，其余都不用开）
5. Generate token，复制后在终端里粘贴给 `npx wrangler secret put GITHUB_TOKEN`

token 只存在 Cloudflare 的加密密钥里，不会出现在代码、仓库或手机上。

以后改了代码只需要 `npm run deploy`。改了前端文件时，把 `public/sw.js` 里的 `VERSION` 加 1，手机上下次打开会自动更新。

## 在 iPhone 上安装

1. 用 **Safari** 打开部署后的网址，输入访问密码
2. 点底部「分享」→「添加到主屏幕」
3. 以后从主屏幕图标打开，就是全屏的 App

## 数据怎么流动

```
手机 App ─▶ Worker ─▶ 一次 GitHub 提交（data/library.csv + 新封面 assets/library/ + 笔记 notes/）
                                   │
                                   ▼
            .github/workflows/build-page.yml 重建封面墙和 README（一两分钟）
```

- 在 GitHub 网页上直接改 `library.csv` 也完全可以，App 下次打开就会读到；手动加的行可以不填 `id`，App 会按「类别 + 标题」自动给一个固定的 id
- 两边同时改也不会互相覆盖：Worker 提交前发现仓库已更新，会重新读取后再应用修改
- 删除的条目在 git 历史里都找得回来

## 免费额度（足够个人使用）

- Workers：每天 10 万次请求
- Workers AI：每天 10,000 neurons，一句话记录每次几十个
- GitHub API：每小时 5,000 次
