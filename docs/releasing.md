# リリース手順

拡張機能（VS Code Marketplace と Open VSX）と CLI（npm パッケージ `markdown-design-doc-viewer`）、埋め込みのビューア（npm パッケージ `markdown-design-doc-viewer-embed`）は同じバージョン（package.json の `version`）・同じ GitHub Release（タグ `vX.Y.Z`）で出す。デスクトップアプリは別のバージョン（tauri.conf.json の `version`）・別の Release（タグ `desktop-vX.Y.Z`）で出す（後述）。

## 拡張機能・CLI・埋め込みのビューア

1. package.json の `version` を上げ、CHANGELOG.md の `Unreleased` をそのバージョンにして、PR で main に入れる。
2. main から GitHub Release（タグ `vX.Y.Z`）を作る。[.github/workflows/release.yml](../.github/workflows/release.yml) が 2 つの npm パッケージを公開する（CLI は `npm` ジョブ、埋め込みのビューアは `npm-embed` ジョブが検査して tarball を作り、`npm-publish`・`npm-embed-publish` ジョブがそれを公開する。依存のコードを実行するジョブに OIDC トークンを要求させないよう、`id-token: write` は checkout も依存のインストールもしない公開のジョブだけに付ける）。
   - 公開の前に共通の `validate-release` ジョブが、タグのコミットが main にありタグと `version` が一致することを確かめる。
   - 公開する tarball を別のフォルダにインストールし、CLI でエクスポートできること（埋め込みのビューアは peer の mermaid・React と一緒にインストールして Node で import できること）も確かめる。
   - npm の Trusted Publishing（OIDC、トークンなし、provenance 付き）で公開する。プレリリース（`-rc.1` など）は dist-tag `next` で出す。ビルドメタデータ（`+` から後ろ）にある `-` はプレリリースとみなさない。
   - そのバージョンが npm にすでにあれば公開を飛ばす。
   - 続けて Agent Skill の zip（`markdown-design-doc-skill.zip`）を Release に添付する。README は `releases/latest/download/` の固定 URL でリンクしているので、ファイル名を変えない。
   - 同じ Release で [.github/workflows/pages.yml](../.github/workflows/pages.yml) が `pnpm pages` でサイトを作り、GitHub Pages（https://playree.github.io/markdown-design-doc-viewer/）に公開する。`/`（英語）と `/ja/`（日本語）は紹介用のランディングページ、`/sample/` と `/ja/sample/` は examples/screenshot.md と screenshot.ja.md を CLI でエクスポートしたサンプル。プレリリースでは更新しない。main からの手動実行（workflow_dispatch）でも更新できる。最新のサイトだけをデプロイできればよいので、Release を続けて作ると待っている実行は後の実行に取り消される（後の実行が失敗したら、それを再実行するか手動実行する）。Pages の Source は「GitHub Actions」で、環境 `github-pages` に main とタグ `v*` からのデプロイを許可してある。
3. 同じ Release で release.yml が拡張機能を VS Code Marketplace に公開する。`vsix` ジョブがタグのコミットで `pnpm typecheck`・`pnpm test`・`pnpm package` を行って .vsix を作り、`marketplace-tool` ジョブが公開用の vsce を用意する。`marketplace-publish` ジョブはこの 2 つの成果物を受け取り、`id-token: write` だけで公開する。
   - Marketplace の Trusted Publishing（`vsce publish --oidc`）で公開する。`marketplace-tool` は [.github/vsce/](../.github/vsce/package.json) の `package-lock.json` で依存まで固定した vsce を `npm ci --ignore-scripts` で入れる（`--oidc` は 4.1.0 以降。.vsix を作る vsce は devDependencies のもの）。公開用の vsce を上げるときは `.github/vsce` で `npm install --ignore-scripts @vscode/vsce@<バージョン> --save-exact` を実行してコミットする。
   - npm と Marketplace は共通のタグ検証が済んだ後は独立して進む。npm のパッケージ作成や公開に失敗しても Marketplace への公開は進む。失敗したジョブを成果物の保存期間（1 日）より後に再実行するときは、ワークフロー全体を再実行する（公開済みのものは飛ばす）。
   - GitHub Release がプレリリースに指定されている場合や、タグに SemVer のプレリリース接尾辞（`-rc.1` など。ビルドメタデータの `-` は含まない）がある場合は Marketplace への公開を飛ばす。ビルドメタデータ（`+build.1` など）のある版も、npm には `latest` で出すが、Marketplace と Open VSX には出さない（`X.Y.Z` の形の版だけを出す）。
   - Marketplace は拡張機能のバージョンとして `X.Y.Z` のみをサポートするので、Marketplace に公開する安定版にはビルドメタデータ（`+build.1` など）を付けない（[公式ドキュメント](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#pre-release-extensions)）。
   - Marketplace への自動公開は、GitHub Release を初めて公開する際に実行する。公開済みの `vX.Y.Z` の Release をプレリリースから安定版に変更した場合は、以下の手動アップロード手順で公開する。
   - そのバージョンが Marketplace にすでにあれば公開を飛ばす（`--skip-duplicate`）。
   - CI から公開できないときは、タグを checkout した変更のない作業ツリーで `pnpm package` を実行して .vsix を作り（例: `git worktree add --detach .work/release vX.Y.Z` → `cd .work/release` → `pnpm install --frozen-lockfile` → `pnpm package`）、Marketplace の管理画面（https://marketplace.visualstudio.com/manage/publishers/playree ）からアップロードする。
4. 同じ Release で release.yml が同じ .vsix を Open VSX（https://open-vsx.org/ 。Cursor・Windsurf・VSCodium など、Marketplace を使えないエディタが使う）にも公開する。`open-vsx-tool` ジョブが公開用の ovsx を用意し、`open-vsx-publish` ジョブが `vsix` ジョブの .vsix とそれを受け取り、`id-token: write` だけで公開する（ビルドし直さない）。
   - Open VSX の Trusted Publishing（`ovsx publish --trusted-publishing`）で公開する。`open-vsx-tool` は [.github/ovsx/](../.github/ovsx/package.json) の `package-lock.json` で依存まで固定した ovsx を `npm ci --ignore-scripts` で入れる。公開用の ovsx を上げるときは `.github/ovsx` で `npm install --ignore-scripts ovsx@<バージョン> --save-exact` を実行してコミットする。
   - Marketplace・npm とは独立して進み、どれかが失敗してもほかは進む。プレリリースを飛ばす条件・公開済みのバージョンを飛ばすこと（`--skip-duplicate`）は Marketplace と同じ。
   - CI から公開できないときは、Marketplace と同じ手順で作った .vsix を、open-vsx.org のアクセストークンで手元から公開する（トークンは https://open-vsx.org/user-settings/tokens で作る）。ovsx は CI と同じく固定したものを使い、トークンはコマンドラインに書かず環境変数 `OVSX_PAT` で渡す（シェルの履歴に残さないよう `read -rs OVSX_PAT && export OVSX_PAT` で入力する）。リポジトリの直下で `npm ci --ignore-scripts --prefix .github/ovsx` → `.github/ovsx/node_modules/.bin/ovsx publish --packagePath <ファイル>.vsix --skip-duplicate` を実行する。

npm の Trusted Publisher は npmjs.com のパッケージ設定に登録する（GitHub Actions、`playree/markdown-design-doc-viewer`、ワークフロー `release.yml`）。パッケージが npm にないと登録できないので、初回だけは手元から公開してから登録した（手元から公開するときは `pnpm npm:package` → `npm publish .work/npm`）。埋め込みのビューアも同じで、初めて出すリリースでは、version を上げたコミット（main）で `pnpm npm:embed-package` → `npm publish .work/npm-embed`（プレリリースなら `--tag next` を付ける）を手元から行い、Trusted Publisher を登録してから Release を作る（`npm-embed` ジョブは既にあるバージョンを飛ばす）。Marketplace の Trusted Publishing は管理画面のパブリッシャー `playree` の Trusted Publishing に登録する（リポジトリ `playree/markdown-design-doc-viewer`、ワークフロー `release.yml`）。Open VSX の Trusted Publisher は open-vsx.org の Settings → Trusted Publishers で名前空間 `playree` の拡張に登録する（GitHub Actions、`playree`・`markdown-design-doc-viewer`、ワークフロー `release.yml`、環境なし）。ワークフローのファイル名を変えると npm にも Marketplace にも Open VSX にも公開できなくなるので、変えるならすべての登録も直す。

Open VSX の Trusted Publisher は、拡張のバージョンが Open VSX に 1 つもないと登録できない。そのため、release.yml で Open VSX に初めて出す Release を作る前に、手元から次を行う（README・ランディングページは Open VSX のページにリンクしているので、Open VSX の公開を加えた変更を main に入れる前に行う）。

1. eclipse.org のアカウントを作り（GitHub Username に open-vsx.org にログインする GitHub アカウントを入れる）、open-vsx.org に GitHub でログインして、Settings の「Log in with Eclipse」から Publisher Agreement に同意する。
2. https://open-vsx.org/user-settings/tokens でアクセストークンを作って環境変数 `OVSX_PAT` に入れ（上記の手動の公開と同じ）、固定した ovsx で名前空間を作る（`.github/ovsx/node_modules/.bin/ovsx create-namespace playree`）。名前空間の所有者の確認（verified の表示）は、Open VSX の Namespace Access の手順で別に申請する。
3. 公開済みの最新の安定版のタグで .vsix を作り（Marketplace の手動アップロードと同じ手順）、上記の手動の公開と同じコマンドで公開する。
4. Trusted Publisher を登録する。手元のトークンは open-vsx.org で削除する。

Release を続けて作ると、release.yml は同じグループの実行を順次処理する（拡張・CLI とデスクトップアプリは別のグループ）。`queue: max` で最大 100 件の実行を待機させることができ、上限に達した後の実行は取り消される。待機を開始した順に処理されるため、バージョン順は保証されない。npm の dist-tag が古いバージョンになった場合は、安定版なら `npm dist-tag add markdown-design-doc-viewer@<新しいバージョン> latest`、プレリリースなら `npm dist-tag add markdown-design-doc-viewer@<新しいプレリリースのバージョン> next` で戻す（埋め込みのビューアはパッケージ名を `markdown-design-doc-viewer-embed` にする）。なるべく前の Release の実行が終わってから次の Release を作る。

`publish` は npm のライフサイクルスクリプト名（`npm publish` の後に実行される）なので、スクリプトに `publish` という名前を付けないこと。

## デスクトップアプリ

1. desktop/src-tauri/tauri.conf.json の `version` を上げ、[desktop/CHANGELOG.md](../desktop/CHANGELOG.md) の `Unreleased` をそのバージョンにして、PR で main に入れる（Cargo.toml の version は使わないので 0.0.0 のまま）。Release を作る前に、main で desktop.yml を手動実行して、3 つの OS でビルドできることを確かめる（リリースと同じ desktop-build.yml でビルドする）。macOS のジョブは、GitHub のランナーが足りずに始まらないまま失敗することがある（注釈に「The job was not acquired by Runner of type hosted」と出る）。そのときは「Re-run failed jobs」でやり直すか、`gh workflow run desktop.yml -f platform=macos` で macOS だけ（`macos-aarch64`・`macos-x64` なら片方だけ）実行する。macOS の署名と公証も確かめるには、main で `-f platform=macos -f sign=true` を付けて実行する（後述）。
2. main から GitHub Release（タグ `desktop-vX.Y.Z`、タイトルは「Desktop app X.Y.Z」）を作る。「Set as latest release」は外す（README などは `releases/latest` で拡張の Release を指し、Agent Skill の zip もそこからダウンロードさせているため）。[.github/workflows/desktop-release.yml](../.github/workflows/desktop-release.yml) が次を行う。release.yml・pages.yml はこのタグでは動かない。
   - タグのコミットが main にあること、タグと tauri.conf.json の `version` が一致することを確かめる。
   - その Release が Latest になっていたら、拡張の Release（タグ `vX.Y.Z`、プレリリースを除く）のうちバージョンが最も大きいものを Latest に戻す（上の確認が失敗しても行う）。
   - インストーラ（Windows の .msi と NSIS の .exe、macOS の Apple シリコン用と Intel 用の .dmg、Linux の .deb・.rpm・.AppImage）を環境（Windows・Linux・macOS の Apple シリコン用・Intel 用）ごとにビルドし、できたものから Release に添付する。環境ごとに独立しているので、1 つが失敗してもほかのインストーラは添付される。macOS のランナーが足りないときなど、失敗したものがあれば、実行のページの「Re-run failed jobs」でそれだけやり直す（すべてのインストーラがそろったことを Release で確かめる）。macOS の .dmg は署名と公証を行い（後述）、Windows・Linux のインストーラには署名しない。ビルド（desktop-build.yml を `release: true` で呼ぶ。ほかのワークフローが書いたキャッシュを使わない）は依存のコードを実行するので読み取りの権限だけで行い、成果物を受け取った別のジョブ（[desktop-publish.yml](../.github/workflows/desktop-publish.yml) の `upload`、checkout も依存のインストールもしない）が書き込みの権限で添付する。MSI は Tauri が数字だけのバージョンしか作れない（`-rc.1` などのプレリリースや `+build.1` などのビルドメタデータでは失敗する）ので、プレリリースかビルドメタデータがあるときの Windows は NSIS だけにする（desktop-build.yml で判定するので desktop.yml も同じ）。
   - 1.0.0 以降の `X.Y.Z` では、Microsoft Store に出す MSIX も作り、ワークフローの成果物 `desktop-msix` にする（後述）。署名がなく利用者はインストールできないので、Release には添付しない。
   - Release を続けて作ると、desktop-release.yml も release.yml と同じように `queue: max` で最大 100 件の実行を待機させ、同じグループの実行を順次処理する。
3. Microsoft Store に出す（1.0.0 以降の `X.Y.Z` だけ）。desktop-release.yml の実行のページから成果物 `desktop-msix` をダウンロードし、その .msix を Partner Center（https://partner.microsoft.com/dashboard ）のアプリの新しい提出にアップロードする（成果物の保存期間のうちに行う）。Store が認定の後に署名して配信する。
   - .msix は、`pnpm desktop:msix`（[scripts/desktop-msix.mjs](../scripts/desktop-msix.mjs)）がビルドしたアプリ・ライセンス・ロゴと [AppxManifest.xml](../desktop/src-tauri/windows/msix/AppxManifest.xml) を Windows SDK の makepri・makeappx で包んで作る。Store はバージョンの先頭の 0 とプレリリースを受け付けないので、0.x・プレリリース・ビルドメタデータのある版では作らない。
   - AppxManifest.xml の `Identity` の `Name`・`Publisher` と `PublisherDisplayName` は、Partner Center がアプリに割り当てた値（製品 ID のページ。秘密ではない）で、変えると Store が受け付けない。アプリの Store ID は `9P9N1QJ43TVR`。Release の前に実行する desktop.yml でも MSIX を作るので、成果物 `desktop-msix` ができることを確かめる。
   - リリースでは、MSIX を作れなくてもインストーラは Release に添付する（ワークフローは成功し、エラーの注釈が付く）。成果物 `desktop-msix` がなければ、注釈を確かめて直す。
   - 初回の提出では、掲載情報（英語・日本語）・スクリーンショット・年齢区分も入力する。制限付きの機能 `runFullTrust` を使う理由には、デスクトップアプリ（Win32）であり、利用者が開いた文書のフォルダの監視と Git の実行を行うことを書く。

### macOS の署名と公証

macOS のアプリは、Apple Developer Program の Developer ID で署名し、Apple の公証を受ける（ダウンロードして開いても Gatekeeper の警告が出ない）。desktop-build.yml を `sign: true` で呼ぶと行い、リリースでは常に、desktop.yml では `-f sign=true` を付けたときだけ行う。

鍵は GitHub の Environment `desktop-signing` の secrets にだけ置く。デプロイ元（Deployment branches and tags）をブランチ `main` とタグ `desktop-v*` に制限しているので、ほかのブランチで `sign=true` にすると macOS のジョブは失敗する。Environment がない状態で実行すると GitHub が制限のないものを自動で作るので、作り直すときは先に制限を付けてから secrets を登録する。

| secret | 内容 |
| --- | --- |
| `APPLE_CERTIFICATE` | Developer ID Application 証明書と秘密鍵の .p12 を base64 にしたもの |
| `APPLE_CERTIFICATE_PASSWORD` | .p12 のパスワード（空にしない） |
| `APPLE_SIGNING_IDENTITY` | 証明書の名前（`Developer ID Application: 名前 (チーム ID)`）。名前を含むので、公開されるログで伏せるために secret にする（名前だけの部分もワークフローがマスクする。アプリの署名からは誰でも読める） |
| `APPLE_API_ISSUER` | App Store Connect の API キー（チームのキー、ロール Developer）の Issuer ID |
| `APPLE_API_KEY` | API キーの Key ID |
| `APPLE_API_KEY_P8` | API キーの .p8 の中身 |

- 証明書（中間証明書は G2 Sub-CA を選ぶ）の有効期間は 1 年なので、期限の前に作り直し、`APPLE_CERTIFICATE`・`APPLE_CERTIFICATE_PASSWORD` を更新する（名前が変わったときは `APPLE_SIGNING_IDENTITY` も）。
- .p12 を OpenSSL 3 で作るときは `openssl pkcs12 -export -legacy` にする（既定の暗号化では macOS のキーチェーンに読み込めないことがある）。
- 鍵は、依存のコードを実行する step（`pnpm install`、`tauri build --no-bundle`）には渡さず、`tauri bundle` を実行する step にだけ渡す。ただし同じランナーなので、先に実行した悪意のある依存が後の step に細工することまでは防げない（疑いがあれば、証明書と API キーを失効させて作り直す）。Environment の secrets は、呼び出し側のワークフローが各段で `secrets: inherit` を付けないと空文字になる（エラーは出ない）ので、呼び出しを増やすときは付ける。
- Tauri は公証の設定が足りないと警告だけで続行するので、ワークフローで .dmg の中のアプリを `codesign`・`stapler`・`spctl` で調べ、公証されていなければ失敗にする。
- 失敗したときは、証明書の期限と失効、API キーの失効、Apple Developer Program の更新と規約への同意（規約が変わると、同意するまで公証できない）を確かめ、「Re-run failed jobs」でやり直す。初めての公証は数時間かかることがある。

### リンク

README・docs/desktop.md・ランディングページ（site/）はデスクトップの Release の一覧（`releases?q=desktop`）にリンクしている。`q=desktop-v` では Release の検索に何も出ない（`desktop-` や `desktop-v0` なら出る）ので使わない。ノートも検索するので、拡張の Release のノートに desktop という語があるとそれも一覧に出る。タグの形を変えるならリンクも直す。

同じ場所と desktop/CHANGELOG.md は、Windows の入手先として Microsoft Store のページ（https://apps.microsoft.com/detail/9p9n1qj43tvr 。Store ID の URL）にもリンクしている。バージョンを上げても URL は変わらないので、リリースごとに直す必要はない。
