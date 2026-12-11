# 线上域名配置

## bosye.com（2026-11-11）

- `bosye.com`、`www.bosye.com` 和 `wap.bosye.com` 均解析到 `114.55.103.210`，通过 HTTPS 访问同一官网。
- HTTP 请求返回 301，保留域名、路径和查询参数并跳转到 HTTPS。
- [bosye.nginx.conf](bosye.nginx.conf) 对应服务器 `/etc/nginx/conf.d/bosye.conf`，反向代理到 `127.0.0.1:4173` 的 `bosye-web` 容器，同时保留 IP 地址的 HTTP 入口。
- 旧的 `/etc/nginx/conf.d/bosye_https.conf` 已停用，避免重复声明域名和默认服务。
- 修改前的 Nginx 配置保存在服务器 `/var/backups/bosye/nginx-bosye-com-20261111-I1eCeP/`。
- `bosyejm.com` 和 `www.bosyejm.com` 继续使用 [bosyejm.nginx.conf](bosyejm.nginx.conf)。应用的 `PUBLIC_ORIGIN` 仍为 `https://www.bosyejm.com`，因此 canonical 和 sitemap 的主地址沿用该域名。

### 证书

`bosye.com` 与 `bosyejm.com` 两组域名均使用 Certbot 管理的 Let's Encrypt 证书，每份证书覆盖对应的裸域名和 `www` 域名；`bosye.com` 证书还覆盖 `wap.bosye.com`。

服务器安装路径：

| 域名                                          | 证书链                                                | 私钥                                                |
| --------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------- |
| `bosye.com`、`www.bosye.com`、`wap.bosye.com` | `/etc/letsencrypt/live/bosye.com/fullchain.pem`       | `/etc/letsencrypt/live/bosye.com/privkey.pem`       |
| `bosyejm.com`、`www.bosyejm.com`              | `/etc/letsencrypt/live/www.bosyejm.com/fullchain.pem` | `/etc/letsencrypt/live/www.bosyejm.com/privkey.pem` |

`live/` 下的文件由 Certbot 以符号链接管理，实际版本保存在 `/etc/letsencrypt/archive/`。不要手动覆盖这些文件；证书和私钥不存入代码仓库。

自动续期共用 `/etc/cron.d/bosyejm-certbot` 中已有的任务，每天 **03:15 和 15:15（北京时间）** 执行 `/app/npm/certbot-renew.sh`，脚本对应仓库中的 [certbot-renew.sh](certbot-renew.sh)。任务名称沿用早期名称，但 `certbot renew` 会检查上述两份证书，在需要时续期，并通过 `/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx` 加载新证书。使用绝对命令路径，兼容定时任务的环境。日志位于 `/var/log/bosyejm-certbot.log`。

域名验证使用 HTTP-01，验证文件位于 `/var/www/acme/.well-known/acme-challenge/`。上述所有域名的 80 端口都为该路径保留直接访问，其余请求跳转到 HTTPS。

手动验证自动续期流程：

```bash
/root/.local/bin/certbot renew --dry-run --no-random-sleep-on-renew \
  --run-deploy-hooks --deploy-hook "/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx"
```

原阿里云证书保留在 `/etc/nginx/ssl/bosye.com/`，仅用于回退，当前 Nginx 不再引用它。

### 已完成的验收

- 两个域名的证书链和主机名校验通过。
- 首页、品牌资讯、文章详情、资料中心、联系咨询、健康接口、站点地图和图标资源均返回 HTTP 200。
- 两个域名的 HTTP 请求均按原路径和查询参数跳转到 HTTPS。
- 浏览器检查首页、品牌资讯、资料中心、联系咨询，未发现页面脚本错误、同域请求失败或已加载图片损坏。
- 两个 `bosyejm.com` 入口仍正常，Nginx 配置检查通过且没有域名冲突警告。
- Certbot 对两份证书的模拟续期均成功，并执行了 Nginx 检查及重载流程。

## wap.bosye.com（2026-11-23）

- 已加入 `bosye.conf` 的 HTTP 和 HTTPS 服务，沿用现有官网容器及移动端适配。
- 已扩展 `bosye.com` 证书覆盖 `wap.bosye.com`，当前证书到期日为 2027-02-21；续期后以证书实际日期为准。
- `/etc/letsencrypt/renewal/bosye.com.conf` 的 `webroot_map` 已包含 `wap.bosye.com`，沿用上述自动续期和 Nginx 重载任务。
- 接入前的小体积配置备份位于服务器 `/var/backups/bosye/wap-domain-20261123/`，包含 Nginx 配置和证书续期配置，不含私钥。
- 首页、品牌介绍、品牌资讯及详情、资料中心、联系咨询、公共 API、样式、脚本、图片和站点地图均返回 200；HTTPS 证书链和主机名校验通过。
- HTTP 跳转保留域名、路径与查询参数；原有四个 `bosye.com`、`bosyejm.com` 入口均通过 HTTPS 访问检查。
- `bosye.com` 证书模拟续期成功，包含新增的 `wap` 域名，并执行了 Nginx 配置检查及重载。
- 浏览器在 390×844 手机和 1440×1000 桌面视口检查首页、品牌资讯、资料中心及联系咨询，未发现脚本错误、同域资源失败、损坏图片或横向溢出。

## 百度统计与在线咨询（2026-11-26）

- 官网成功返回的公开 HTML 统一加载 `/assets/baidu-analytics.js`，异步接入站点 `c49949fab25fc18f582cf44798b2397b`。首页、品牌资讯及详情、资料中心、产品与服务详情、联系咨询和政策页均覆盖。
- 后台、API、静态资源与错误页面不加载统计或在线咨询。仅公开页 CSP 放行百度统计和关联爱番番（商桥）所需的具体脚本、图片、接口、聊天 iframe 与提示音来源，完整名单见 `server/analytics.js`。
- 公开 HTML 和百度脚本元素使用 `strict-origin-when-cross-origin` 来源策略，以便百度返回有效脚本并初始化在线咨询；跨域仅发送官网来源，不发送页面路径或查询参数。后台、API 和错误页面继续使用 `no-referrer`。
- 隐私政策已补充访问统计、在线咨询与 Cookie 说明。当前线上没有启用自定义隐私正文；以后通过后台启用自定义内容时，应保留相关说明。
- 百度商桥的 Banti 初始化脚本使用 `Function()`，真实浏览器验证确认其需要 CSP 的 `unsafe-eval`。该权限仅用于成功公开 HTML；脚本内联执行仍被禁止，后台 CSP 不变。
- 线上容器 `bosye-web` 使用镜像 `bosye-website:20261126-baidu-im`，宿主源码目录为 `/srv/bosye/releases/20261126-baidu-im/`，实际运行代码仍在容器 `/app/`。
- 本次构建确认本地与原镜像的 `package-lock.json` 哈希一致。服务器的 `Dockerfile.release` 复用原生产镜像的 `node_modules`，其余运行文件全部从本次源码复制；仓库标准 Dockerfile 仍支持完整依赖构建。
- `/app/data` 继续使用原 `bosye-data` 数据卷。发布前数据库备份及原容器配置保存于 `/var/backups/bosye/baidu-analytics-20261126/`；发布后公共内容与门店接口数据哈希保持一致。
- `npm test` 全部 24 项通过，独立候选容器的页面、隐私说明及后台隔离检查通过。
- 五个官网域名共 35 项 HTTPS、加载器、CSP、公开内页与后台隔离检查通过。真实 Chrome 浏览器分别从 `www.bosye.com` 首页、`wap.bosye.com` 资料中心和 `www.bosyejm.com` 联系页确认在线咨询入口可见，点击后打开电脑或手机聊天页，百度统计访问上报返回 HTTP 200；未发现页面脚本错误、CSP 拦截或资源请求失败，独立后台浏览器未发出百度请求。验收未发送聊天消息。

## 品牌资讯编辑优化（2026-12-10）

- 后台品牌资讯顶部统一为作者、发布时间、最后更新时间，两个日期均可编辑。删除原文链接、来源账号、原文图片数、展示图片及重复发布日期输入。
- 正文支持在光标处粘贴、上传或从图库插入图片，多图依次上传并保留原顺序；上传及保存期间保护正文和表单，失败后保留已有输入。
- 品牌资讯 CSV 模板同步为 `作者,发布时间*,最后更新时间,资讯标题*,资讯摘要*,资讯正文*,排序,发布状态`；最后更新时间留空时采用发布时间，旧模板仍可导入。
- 官网详情标题下显示作者、发布时间和最后更新。列表封面优先取正文首张图片，旧封面保留兼容；历史来源账号映射为作者，实际编辑审计时间独立保存。
- 线上镜像为 `bosye-website:20261210-news-editor`，宿主源码目录 `/srv/bosye/releases/20261210-news-editor/`，运行代码位于 `bosye-web` 容器 `/app/`。依赖锁文件未变，发布构建复用上一生产镜像的 Linux 依赖。
- 继续使用原 `bosye-data` 数据卷。发布前数据库、容器配置和数据核对结果位于 `/var/backups/bosye/news-editor-20261210/`；切换前后资讯等内容、设置、媒体、账号及角色表哈希一致，公开资料与门店接口哈希一致。
- `npm test` 全部 24 项通过；品牌资讯浏览器验收覆盖多图粘贴、失败恢复、日期保存回读、只读权限、导入说明及电脑/手机布局，原有图库回归检查通过。隔离候选容器验证新版与历史资讯、正文图片及后台资源后完成生产切换。

## 品牌资讯富文本编辑（2026-12-11）

- 后台必填星号改为紧跟字段名称显示，并使用红色标识；富文本弹窗在桌面和手机宽度下均保持完整可见。
- 资讯正文改为本地 Quill 2.0.3 所见即所得编辑器，支持标题、加粗、斜体、下划线、列表、引用、对齐、链接、撤销、重做、图文粘贴、图片上传和图库插图。正文保存为安全 HTML，旧 Markdown 记录继续兼容。
- 服务端仅保留允许的文本格式、本站 `assets/` 与 `uploads/` 图片及安全链接，删除脚本、事件属性、外部图片和危险节点；公开详情和列表封面均使用清洗后的正文 HTML。
- 本地依赖文件位于 `assets/vendor/quill-2.0.3/`，包含 Quill 脚本、Snow 样式、许可证和校验说明，不依赖外部 CDN。
- `npm test` 通过 25 项；品牌资讯浏览器验收覆盖富文本工具栏、格式化粘贴过滤、多图粘贴、文件和图库插图、上传锁定与失败恢复、HTML 保存回读、只读权限、必填星号同一行及 1440/390/320 像素布局。
- 线上镜像为 `bosye-website:20261211-news-richtext`，宿主源码目录 `/srv/bosye/releases/20261211-news-richtext/`；继续使用 `bosye-data` 数据卷。切换前数据库、容器配置和核对结果位于 `/var/backups/bosye/news-richtext-20261211/`，业务内容、设置、媒体、账号、角色及公开资料和门店接口哈希保持一致。
