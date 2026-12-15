# better-paseo-mirror

把 [RoundRedDot/better-paseo](https://github.com/RoundRedDot/better-paseo) 的稳定发行版发布到 npm，供访问不到 GitHub 的 Paseo daemon 用 `npm:` 安装。

这是非官方镜像，与 RoundRedDot 无关。镜像的同步和发布问题记在本仓库；插件本身的行为问题记到上游。

## 发布内容

定时任务取上游最新的 `X.Y.Z` tag。手动运行可以指定 tag、分支或提交；指定的版本比 npm 上的 `latest` 旧时，包会发到同名 dist-tag，不会把 `latest` 改回去。该版本已经在 npm 上时，任务直接结束，不再克隆仓库。npm 不允许用同一个版本号重发。已发出的版本若要修正打包，手动运行时填写 `revision`。`1` 会发布下一个正式补丁号，例如 `1.9.0` 加上 `1` 得到 `1.9.1`。内网镜像通常不同步带连字符的预发布版本。以后上游如果打出被这个补丁号占用的 tag，定时任务会改发再下一个空闲补丁号。

还没有发布时，工作流克隆该 tag，在不改插件代码的前提下做成可安装的 npm 包：

- 去掉 `package.json` 的 `private`。
- 用 `files` 收进 Paseo 安装需要的源码、清单和构建脚本。
- 把 `package-lock.json` 复制为 `npm-shrinkwrap.json`。npm 不会发布 `package-lock.json`。安装时先把 shrinkwrap 复制回 `package-lock.json`，因为 npm 12 的 `npm ci` 只读取这个文件名。
- `repository` 指向本仓库，这样 `npm publish --provenance` 能对上 GitHub Actions 的来源。上游地址留在 `homepage`。

包名保持 `better-paseo`，版本号保持上游的 `package.json`。许可证必须仍是 MIT，否则发布会停下来。

## GitHub Actions

`.github/workflows/publish.yml` 每 6 小时跑一次，也可以在 Actions 里手动指定 `ref`。只有默认分支能发布。测试先跑，发布串行。

第一次发布需要 token，因为包还不存在，不能预先配置 Trusted Publishing。

1. 在 npmjs.com 建立一个 granular access token，给予 package 的读写权限，并打开 **Bypass two-factor authentication**。没有 bypass 时，CI 会以 `EOTP` 失败。包还不存在时，token 需要能覆盖所有包；发布成功后可以收窄。
2. 在本仓库 **Settings → Secrets and variables → Actions** 里把 token 存成 `NPM_TOKEN`。
3. 打开 **Actions → publish → Run workflow**。

发布成功后，可以改成 [Trusted Publishing](https://docs.npmjs.com/trusted-publishers)：在 npm 的包设置里把本仓库和 `publish.yml` 加为 trusted publisher，然后删掉 `NPM_TOKEN`。工作流已经申请了 `id-token: write`。在改用 OIDC 之前，`--provenance` 仍然需要这个 token。

Provenance 要求公开仓库，并且发布出去的 `repository` 与运行工作流的仓库一致。

本地试跑不发布：

```shell
npm test
npm run release -- --ref 1.9.0 --dry-run
```

## 内网安装

daemon 那台机器的 PATH 里要有 npm，并且它的 registry 能下载 `better-paseo`、`esbuild`、`@shikijs/*` 和 `remend`。安装本身不访问 GitHub。

```shell
paseo plugin install npm:better-paseo@1.9.0
```

Paseo 要求 `>=0.17.0`。如果同名插件已经从 GitHub 或插件市场装过，先执行 `paseo plugin remove better-paseo`。移除会删掉这个插件已保存的设置。

之后用 `paseo plugin update better-paseo`。npm 安装跟的是这个包的 `latest`。

## 许可

本仓库的脚本、测试和工作流使用根目录的 MIT `LICENSE`。打进 npm 包的代码仍是上游的 MIT 许可，版权归上游作者。
