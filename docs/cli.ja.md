# markdown-design-doc-viewer

[![npm](https://img.shields.io/npm/v/markdown-design-doc-viewer.svg)](https://www.npmjs.com/package/markdown-design-doc-viewer)
[![CI](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)

[English](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/cli.md) | 日本語

[Markdown 設計書ビューア](https://github.com/playree/markdown-design-doc-viewer/blob/main/README.ja.md)のコマンドライン版です。Markdown で書いた設計書を、CI やバッチ処理で VS Code なしに 1 つの HTML ファイルへ書き出します。

書き出す HTML は VS Code 拡張の `設計書を HTML にエクスポート` コマンドと同じです。**mermaid のシーケンス図やフローチャートと処理概要を横並びにして**表示し、図の矢印（フローチャートではノード）と見出しが紐付いて、マウスを載せたりクリックしたりするとハイライトします。図はヘッドレス Chrome で描画し、ローカルの画像は埋め込むので、どのブラウザでも開けて、印刷から PDF にもできます。

![シーケンス図の矢印にマウスを載せると右の処理概要がハイライトされ、クリックするとそこまでスクロールし、見出しにマウスを載せると矢印がハイライトされる](https://raw.githubusercontent.com/playree/markdown-design-doc-viewer/main/images/demo.ja.gif)

**[サンプル](https://playree.github.io/markdown-design-doc-viewer/ja/sample/)**: このコマンドで [examples/screenshot.ja.md](https://github.com/playree/markdown-design-doc-viewer/blob/main/examples/screenshot.ja.md) から書き出した HTML です。

## 使い方

```sh
npx markdown-design-doc-viewer export docs -o site     # docs/ 以下の Markdown をすべて site/docs/*.html に
npx markdown-design-doc-viewer export docs -o site --index   # 加えて文書の一覧を site/index.html に
npx markdown-design-doc-viewer export docs -o site --diff-base v1.0   # タグ v1.0 からの差分付きで
npx markdown-design-doc-viewer export docs/order.md --diff-with drafts/order.md   # 別のファイルからの差分付きで
npx markdown-design-doc-viewer export README.md        # 隣に README.html を
npx markdown-design-doc-viewer capture http://localhost:5173/signin -o docs/screens/signin.html --width 375   # 画面をワイヤーフレームに
npx markdown-design-doc-viewer trace docs > trace-report.md
npx markdown-design-doc-viewer new docs/order.md --schema "Basic design"   # .mdddrc.json の規則から新しい設計書を
```

プロジェクトにインストールした場合（`npm install --save-dev markdown-design-doc-viewer`）、コマンド名は `md-design-doc` です。

```sh
md-design-doc export docs -o site
```

## 必要なもの

- Node.js 22 以降。
- `export` と `capture` には Chrome か Chromium が必要です。`--chrome <パス>` か `$CHROME_PATH`、なければ `npx playwright-core install chromium` で入れた Chromium、それもなければシステムにインストールされた Google Chrome（GitHub Actions の Ubuntu ランナーには入っています）を使います。
- 日本語などの CJK の文書には、そのフォント（Debian / Ubuntu では `fonts-noto-cjk`）。ないと図の文字が四角で描かれます。

## オプション

| オプション | 説明 |
|---|---|
| `-o`, `--out-dir <dir>` | HTML をこのフォルダに、`--root` 以下での文書と同じサブフォルダ構成で書き出す。省略時は各文書の隣に書き出す |
| `--root <dir>` | `/` で始まる画像パスの基準のフォルダ（VS Code のワークスペースに相当）。この中と文書のフォルダの画像は埋め込み、それ以外はリンクのまま。既定はカレントフォルダ |
| `--lang <lang>` | 文書に加える文言と紐付けの警告の言語。`en`（既定）か `ja` |
| `--diagram-look <look>` | 図の見た目。`neo`（既定。mermaid の標準で、角が丸く影が付く）か `classic`（mermaid 12 以前の平坦な見た目と配色） |
| `--split-min-width <px>` | 図と処理概要を横並びにする最小のウィンドウ幅 (px)。既定は `1000` |
| `--full-width` | 本文を最大 1280px の中央の列に収めない |
| `--no-heading-numbers` | 紐付いた見出しの先頭に矢印の番号（`autonumber`）を表示しない |
| `--message-wrap-width <n>` | シーケンス図の矢印のラベルを `<n>` 文字（全角は 2 文字と数える）で改行する。`0` にすると改行しない。既定は `40` |
| `--no-front-matter` | YAML front matter（メタ情報の表、`type: design_doc` ではヘッダ）を表示しない |
| `--no-sticky-table-header` | 長い表のヘッダ行をスクロール中に上端に固定しない |
| `--no-table-tree-highlight` | ツリーとして表示する表（表のオプションの `level=`）で、マウスを乗せた行の親と子をハイライトしない |
| `--no-toc` | ページの右端にマウスを乗せると開く目次（見出し h1〜h5）を表示しない |
| `--details` | ページを開いたときに詳細設計の範囲（`<!-- detail -->`）を開き、`detail=` を書いた表の列を表示しておく。省略時はそれぞれをクリックで開く 1 行のバーに畳む（ページ右下のボタンでまとめて開閉できる） |
| `--no-details` | 提出用などに基本設計だけを書き出す（詳細設計の範囲と、`detail=` を書いた表の列を出力しない）。ページと一覧のタイトルは front matter のタイトル、残った最初の `#` 見出し、ファイル名の順で選ぶ。目次には残った見出しを載せる。除いた範囲を指す矢印・パーツの紐付けを外す。その範囲だけで参照する脚注は除く。除いた見出し・脚注を指す Markdown リンクは文字だけにし、残った脚注へのリンクは新しい番号に合わせる。生 HTML のリンクはそのまま出す。ワイヤーフレームのセレクタを含む警告は文書全体を対象とする。Mermaid は出力する図だけを描画する。`--details`・`--diff-base`・`--diff-with` とは併用できない |
| `--chrome <path>` | 図の描画に使う Chrome か Chromium |
| `--strict` | 警告（壊れた `@ref`、置き場所の誤ったマーカー、2 回定義したノートのラベルや遷移先の見つからないラベルなどの紐付けの警告、適用できない表のオプション、何にも一致しないワイヤーフレームのパーツのセレクタ（`item.<番号>=`）、呼び出しか戻りのない `%% @ref-pair`、`%% @link-headings` のあるシーケンス図の `autonumber N`（N は 1 より大きい）が、前の `%% @link-headings` のシーケンス図の番号に続かないもの、トレーサビリティの警告（誤った `<!-- trace: … -->`、`requirements:` の一覧を宣言している文書で一覧にない `req` の ID、説明のないアラート、読めないか誤りのある `trace-sources` の出典台帳、文書が `trace-sources` を宣言して台帳をすべて読めたときだけ、どの台帳にもない `src` の ID）、`.mdddrc.json` の規則の警告（後述））があれば失敗にする。紐付いていないだけの矢印・見出しでは失敗しない |
| `--config <file>` | 各文書の `.mdddrc.json` の代わりに、このファイルの規則ですべての文書を検査する。ファイルがなければ終了コード 2 |
| `--no-config` | `.mdddrc.json` の規則で検査しない |
| `--diff-base <rev>` | 各文書の、git のリビジョン `<rev>`（タグ・コミット・ブランチ）からの差分を表示する。VS Code 拡張の履歴との比較と同じく、追加・変更・削除したブロックに緑・青・赤の帯を付け、変わった語を強調し、変更した図には変更前の図を折りたたんで添える。ページ下部のバーで前後の変更へ移動したり、差分を隠したり表示したりできる。そのリビジョンの同じパスにない文書（その後に追加・名前を変更したもの）は全体を追加として表示する。git と、クローンにそのリビジョンまでの履歴が必要（[GitHub Actions](#github-actions) を参照）。`--index` と使うと、一覧に各文書の差分の列が付く |
| `--diff-with <file>` | 文書の、Markdown ファイル `<file>`（既存の設計書・AI が作った設計書・修正した版など）からの差分を表示する。VS Code 拡張の別のファイルとの比較と同じで、`--diff-base` と同じ印を付け、バーにはファイル名を表示する。書き出す文書が `<file>` とは別の 1 つのファイル（フォルダではない）のときだけ使え、`--diff-base` とは併用できない。削除・変更前のブロックの画像とワイヤーフレームは、書き出す文書のフォルダから探す |
| `--index` | 書き出した文書の一覧を `--out-dir`（必須）の `index.html` にも書き出す。フォルダごとの表に、タイトル（リンク）・ファイル名と、front matter の `version`・`product`・`status`・`updated` を載せる。ページの検索欄で文書を絞り込め、列見出しで並べ替えられる |
| `--index-title <title>` | `index.html` のタイトル。既定は `Design Docs`（`--lang ja` では `設計書一覧`） |
| `--index-design-docs` | `index.html` に設計書（front matter に `type: design_doc`）だけを載せる。ほかの文書もエクスポートはする |
| `--shared-assets` | ページのスタイルとスクリプトを、各 HTML ファイル（1 つあたり約 85KB）に入れる代わりに、`--out-dir`（必須）の `assets/` に 1 回だけ書き出し、各ページと `index.html` から参照する。ファイル名には内容のダイジェストが付く（`md-design-doc.<hash>.css`・`.js`）ので、別のバージョンで書き出したページも自分のファイルを使い続ける。ページはそのフォルダが同じ位置にないと表示が崩れるので、`--out-dir` ごとコピー・公開する。前に書き出したファイルは削除しない |
| `-h`, `--help` | ヘルプを表示する |
| `-v`, `--version` | バージョンを表示する |

フォルダはサブフォルダも含めて `*.md` と `*.markdown` を探します（`node_modules` とドットで始まるフォルダは除く）。紐付けの警告と表のオプションの警告は標準エラーに出します（GitHub Actions では注釈になります）。

一緒に書き出す文書どうしの Markdown のリンク（`[注文](order.md#注文を登録)`）は、書き出したファイル（`order.html#注文を登録`）を指すように書き換えます。そのほかのローカルのファイル（ほかの文書や `spec.pdf` など）への Markdown のリンクは、`--out-dir` に書き出しても使えるよう、HTML のフォルダからそのファイルを指すように書き換えます。リンクのパスは文書のフォルダから（先頭が `/` なら画像と同じく `--root` から）たどります。HTML で書いたリンクはそのままにします。書き出したファイルを見出し付き（`order.html#注文を登録`）で開くと、その見出しへ移動します。

各文書に最も近い `.mdddrc.json` のチームの規則でも検査します。文書のフォルダから上へ `--root` までたどって（`--root` の外の文書は自分のフォルダだけ）、実パスで判定します。使うのはその 1 つだけで、上のフォルダの設定とは合成しません。設定ファイルに誤り（JSON でない、正しくない正規表現など）があれば、文書の 1 行目に規則 `config` の警告を出し、規則は適用しません。規則の警告の末尾には、`docs/order.md:12: warning: The table of kind "message" has no column "Length". [table.column]` のように規則を括弧で付けます。重要度が `info` の規則は出しません。規則の書き方は [チームの規則](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.ja.md) を参照してください。

文書を書き出せなかったとき（`--diff-base` で、不明なリビジョンなどで git が失敗したときも）、mermaid が描画できない図があったとき（HTML は書き出します）、`--strict` で警告があったときは終了コード 1、コマンドラインの誤り（`--diff-with` で、書き出す文書が複数・フォルダのとき、書き出す文書そのものを指定したとき、ファイルがないとき、`--no-details` を `--details`・`--diff-base`・`--diff-with` と、`--config` を `--no-config` と一緒に指定したときも）は 2 で終わります。

## トレーサビリティの集計

`trace` は、一つ以上の Markdown ファイルやフォルダを読み、入力全体を一つのレポートにまとめます。[トレーサビリティ](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/traceability.ja.md)の `trace:` コメントと `[!TODO]`・`[!OMIT]` を読み取ります。Chrome は不要です。

```sh
md-design-doc trace docs design/checkout.md --root . > trace-report.md
md-design-doc trace docs --format csv > trace-report.csv
md-design-doc trace docs --format json > trace-report.json
```

- フォルダは `export` と同じように検索します。要件 ID ごとに参照元の設計書と見出しを一覧にします。入力全体の `requirements:` に宣言されていて、どの入力文書からも参照されない ID も確認できます。
- 要確認、変更、省略とその理由も一覧にします。項目から見出しへ、見出しがなければ文書へリンクします。見出しへのリンクにはビューアの ID を使い、同名見出しは末尾の連番で区別します。パスは実行したディレクトリからの相対パスなので、リンクをたどるには Markdown のレポートをそのディレクトリに保存してください。
- `--format` の既定は `md` です。CSV の列は `kind,requirement,document,path,heading,line,href,text` です。行の種類には要件の参照ごとの `requirement`、未参照要件の `unused_requirement`、`todo`、`change`、`omission` があり、`text` には確認内容・変更の種類・省略理由が入ります。JSON では `requirements`、`unusedRequirements`、`todos`、`changes`、`omissions` にまとめ、参照された要件には `id` と `references` が入ります。どちらも `line` はコメントかアラートの行番号で、1 から始まります。
- `trace` と `export` は `trace-sources` のパスを文書からの相対パスとして解決します。文書のフォルダと `--root`（既定はカレントディレクトリ）の配下を読み込めます。シンボリックリンクの解決先もその範囲内で、同じ形式のファイルである必要があります。
- 出典の網羅状況は、同じ解決済みパスの台帳を宣言する入力文書をまとめて集計します。一つの処理に複数の記載や理由つき省略があれば、見出しごとに行を出します。空の OMIT しかない見出しは網羅に含めません。`src` がない省略も省略一覧に残ります。有効な対応先がない処理は、台帳の該当行に未対応の警告を出します。
- 台帳の網羅状況を含むとき、CSV には `ledger`、`process`、`status` の列と `source` の行が加わります。省略理由は `text` に出ます。JSON には `sources` が加わり、各行の `ledger`、`process`、`status` と、該当する場合は `location` と `reason` が入ります。状態の値は `documented`（記載あり）、`omitted`（理由つき省略）、`uncovered`（未対応）です。
- 表計算ソフトで数式と解釈され得る CSV の `source` 行のセルには、先頭にアポストロフィを付けます。元の値が必要なときは JSON を使います。
- レポートは標準出力、トレーサビリティの警告は標準エラーに出ます。レポートを出力できた場合は警告があっても終了コード 0、入力の Markdown を読み込めなかった場合は 1、引数の誤りや文書が見つからなかった場合は 2 です。

## 規則から設計書を作る

`new` は、[チームの規則](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.ja.md)（`.mdddrc.json`）のスキーマから、規則が与える値で新しい設計書を書き出します。規則が与えない値と、書いた設計書がなお規則に反する箇所（すべての値が与えられていても、`enum` にない `default` など）は警告します。Chrome は不要です。

```sh
md-design-doc new docs/order.md --schema "Basic design"
md-design-doc new docs/order.md --config rules/.mdddrc.json
```

| オプション | 説明 |
|---|---|
| `--schema <name>` | 従うスキーマの `name`。規則のスキーマが 1 つだけ（またはなく、`rules` だけを使う）なら省略できます。 |
| `--config <file>` | 新しいファイルに最も近い `.mdddrc.json`（そのフォルダから上へ `--root` まで）の代わりに、このファイルの規則に従います。 |
| `--root <dir>` | `.mdddrc.json` を探すのをやめるフォルダ。既定はカレントフォルダです。 |

- **front matter**：スキーマの `match` のキーと、`rules` とスキーマの `required` のキー。値は `match` の値（リストなら最初の値。選んだスキーマのものを優先）、なければ `properties` のそのキーの `default`（適用する規則の複数にあれば、`rules`、続いて `schemas` に並ぶ順（選んだスキーマと、ほかに適用するスキーマ）で最後のもの）、なければすべての `enum` にある最初の値（`rules` が `[a, b]`、スキーマが `[b, c]` なら `b`）です。
- **タイトルと章**：`#` のタイトル（`title` の値、なければファイル名）と、`headings.chapters` の各章の見出し。見出しは章の `template`（番号付きの `"1. Overview"` など）、なければ `text` です。共通の見出しは、適用する規則の章順が両立する範囲でその順序に従います。
- **表**：`tables` で列を指定した kind ごとに、見出し行だけの表を `<!-- table: kind=… -->` 付きで書きます。`requiredColumns` を使い、必須の列がなければ `nonEmpty` を使います。`errorCodes.table` の表にはコードの列も書きます。
- front matter が `match` に一致するほかのスキーマも適用します。すでに一致した値は維持します。
- 規則が与えない値や章の見出し（`match`・`default`・`enum` のどれもないキー、`template` のない `pattern` の章）は、仮の値（`"<owner>"`、パターンそのもの）で書き、警告します。書いた雛形は規則で検査し、なお規則に反するもの（章に一致しない `template`、`enum` にない `default` など）を `export` と同じ形で警告します（例 `docs/order.md:13: warning: Number the chapters. [heading.pattern]`）。
- ファイルのフォルダがなければ作ります。既存のファイルは上書きしません。
- ファイルを書き出せたら（警告があっても）終了コード 0、ファイルが既にある・`.mdddrc.json` が見つからない・設定に誤りがあるときは 1、コマンドラインの誤り（存在しないスキーマや、スキーマが複数あるのに `--schema` がないときも）は 2 です。

## 画面を撮る

`capture` は、動いている Web アプリ（開発サーバなど。`file:` の URL も使えます）の画面を[ワイヤーフレーム](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/wireframes.ja.md)の HTML ファイルに書き出します。ヘッドレス Chrome で表示したとおりのページを（スクリプトで描画するシングルページアプリも）、スクリプトを除き、効いているスタイルとともに書き出すので、プレビューでブラウザと同じように表示できます。画像と使っているフォントも埋め込むので、ファイル 1 つで表示できます（`file:` のページでは、ローカルのファイルはそのフォルダかカレントフォルダのものだけを埋め込みます）。

```sh
md-design-doc capture http://localhost:5173/signin -o docs/screens/signin.html --width 375
```

- スタイルシートは、スクリプトが追加したルール（CSS-in-JS）も含めて取り込み、撮ったときのウィンドウと同じようにレイアウトされるようにします。`@media` のルールはその幅と高さで残すかを決め、ウィンドウに対する長さ（`100vh`）はピクセルにします。`--width` の値をワイヤーフレームの `width=` に書いてください。
- フォームの部品の状態（入力した文字、チェック、選んだ選択肢）も残します。パスワードの文字は伏せ、隠しフィールドと `<meta>` 要素（セッションのトークンなどを含むことがあるため）は除きます。最前面（top layer）に開いたダイアログ・ポップオーバーは、表示された位置に残します。
- エラーメッセージ、ダイアログ、別のタブなど、初期表示にないものは、ページを操作してから撮ります。`--fill`・`--click`・`--hover`・`--press` を書いた順に実行します。操作で表示されるものは `--wait-for` で待ちます。

  ```sh
  md-design-doc capture http://localhost:5173/signin -o docs/screens/signin-error.html --width 375 \
    --fill '#email=a@example.com' --fill 'input[name=password]=wrong' --click 'button[type=submit]' --wait-for '[role=alert]'
  ```

- 込み入った準備は、`--script` で渡す Playwright のスクリプトで行います。既定のエクスポートの関数はページを開いた後に、`setup` は開く前に、[ページ](https://playwright.dev/docs/api/class-page)を引数に呼ばれます。たとえば画面が要る API の応答を差し替えられます。

  ```js
  // error.mjs
  export async function setup(page) {
    await page.route('**/api/signin', (route) => route.fulfill({ status: 401, json: { message: 'パスワードが違います。' } }));
  }
  export default async function (page) {
    await page.getByLabel('メールアドレス').fill('a@example.com');
    await page.getByRole('button', { name: 'ログイン' }).click();
    await page.getByRole('alert').waitFor();
  }
  ```

- 画面のパーツには、ワイヤーフレームのオプションで番号を振ります（撮り直しても消えません）: `<!-- wireframe: link-headings width=375 item.1="#email" item.2="button[type=submit]" -->`。
- 撮れないもの: `:hover`・`:focus` の見た目（ホバーで表示される要素は撮れます）、モーダルの `<dialog>` の背景（`::backdrop`）、フレームの中身、Web コンポーネントの Shadow root の中身、動画。

| オプション | 説明 |
|---|---|
| `-o`, `--out <file.html>` | HTML ファイルをここに書き出します（必須）。フォルダがなければ作ります。 |
| `--width <px>` | ウィンドウの幅。既定値: `1280`。 |
| `--height <px>` | ウィンドウの高さ（`100vh` の長さ）。既定値: `800`。ページは長さにかかわらず全体を撮ります。 |
| `--color-scheme <scheme>` | `light`（既定値）か `dark`。システムの配色に従うページ向けです。 |
| `--storage-state <file>` | ページを開くときの Cookie とローカルストレージ。Playwright の [storage state](https://playwright.dev/docs/auth) で、ログインしたユーザーのものなどを渡します。 |
| `--script <file.mjs>` | ページを準備する Playwright のスクリプト（上記）。自分のコードとして、コマンドと同じ権限で動きます。 |
| `--fill <selector>=<text>` | 入力欄に文字を入力します。セレクタは、角かっこ・引用符の外の最初の `=` までです（`input[name=email]=a@example.com`）。 |
| `--click <selector>` | 要素をクリックします。 |
| `--hover <selector>` | 要素の上にポインタを移します。 |
| `--press <key>` | キーを押します（`Enter`、`Escape` など）。 |
| `--wait-for <selector>` | 要素が表示されるまで待ってから撮ります。 |
| `--wait <ms>` | 撮る前にこの時間待ちます（アニメーションなど）。 |
| `--chrome <path>` | ページを開く Chrome か Chromium。 |

セレクタは Playwright のもので、CSS セレクタのほか `text=ログイン` なども使えます。ページはネットワークが落ち着いてから開いたものとし、操作は要素を最大 30 秒待ちます。ページを開けない、操作に失敗したときは終了コード 1 で、ファイルは書きません。コマンドラインの誤りは 2 です。取得できなかった画像・フォントはリンクのまま、スタイルシートは除き、警告を出します。

## GitHub Actions

たとえば、リポジトリの設計書をビルドごとに成果物として公開するには:

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npx markdown-design-doc-viewer export docs -o site
- uses: actions/upload-artifact@v4
  with:
    name: design-docs
    path: site
```

`--diff-base` で前回のリリースからの差分を表示するには、`actions/checkout` が既定では取得しない履歴も取得します。

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0   # 比較するタグやコミット
- run: npx markdown-design-doc-viewer export docs -o site --index --diff-base v1.0
```

## 書き方

図の中に `%% @link-headings` を書くと、その図が後ろの見出しと紐付きます。矢印・ノードと見出しは文言で、または `%% @ref` で対応付けます。記法は [図と見出しの紐付け](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/diagrams.ja.md) を、AI アシスタントにこの形式で書かせるには [AI 向けの記法ガイド](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/ai-authoring-guide.ja.md) を参照してください。ガイドとこのコマンドの使い方は Agent Skill の [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip) にもしてあります。

エディタとプレビューを同期させながら書くには、[VS Code 拡張](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)を使ってください。

## ライセンス

[MIT](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)
