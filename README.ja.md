# Markdown Design Doc Viewer

[![CI](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml)
[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![Visual Studio Marketplace Installs](https://vsmarketplacebadges.dev/installs/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![Open VSX Version](https://img.shields.io/open-vsx/v/playree/markdown-design-doc-viewer)](https://open-vsx.org/extension/playree/markdown-design-doc-viewer)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) | 日本語 | [Web サイト](https://playree.github.io/markdown-design-doc-viewer/ja/)

設計書としてのMarkdownをプレビューする拡張機能（Markdown 設計書ビューア）です。主な機能として、**mermaidのシーケンス図やフローチャートと処理概要を横並びにして**表示します。
図の矢印（フローチャートではノード）と処理概要の見出しが紐付き、相互にハイライト・スクロールできます。ER 図・状態遷移図も見出しと紐付けられます。

![シーケンス図の矢印にマウスを載せると右の処理概要がハイライトされ、クリックするとそこまでスクロールし、見出しにマウスを載せると矢印がハイライトされる](images/demo.ja.gif)

**[サンプル](https://playree.github.io/markdown-design-doc-viewer/ja/sample/)**: 設計書（[examples/screenshot.ja.md](examples/screenshot.ja.md)）を HTML にエクスポートしたものです。矢印や見出しにマウスを載せて、ブラウザでハイライトを試せます。

## AI で設計書を作る（最短手順）

1. [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer) から拡張機能をインストールします。Cursor・Windsurf・VSCodium など VS Code をもとにしたエディタでは [Open VSX](https://open-vsx.org/extension/playree/markdown-design-doc-viewer) からインストールします。
2. コマンドパレットから「**Markdown 設計書ビューア: AI 向けの Agent Skill をインストール...**」を実行し、`~/.claude/skills`（Claude Code の場合）を選びます。VS Code の GitHub Copilot では不要です（拡張機能に Skill が入っています）。
3. AI に「ログイン機能の設計書を作って」のように依頼します。できた設計書をプレビューで開くと、図と処理概要が横並びで表示されます。

ほかの AI アシスタントや、VS Code を使わない場合は [AI で設計書を書く](#ai-で設計書を書く) を参照してください。

## 機能

- **横並び表示**: プレビューの幅が広いとき、左に図を固定し、右の処理概要をスクロールして読めます。
- **矢印・ノードと見出しの紐付け**: 矢印（フローチャートのノード、ER 図のエンティティ、状態遷移図の状態、ワイヤーフレームのパーツ）にマウスを乗せる・クリックすると処理概要をハイライトし、見出しから図の該当箇所を探せます。同じ処理のシーケンス図とフローチャートを、同じ処理概要に紐付けてタブで切り替えられます。
- **紐付け漏れの表示**: 処理概要のない矢印は薄く、矢印のない見出しには印を付けて、プレビューと「問題」パネルに表示します。クイックフィックスで直せます。
- **ノートによる遷移**: シーケンス図で「503 → Ⓒ」のようなノートから、Ⓒ のラベルの分岐へ移動できます（文書のほかの図へも）。
- **標準Markdownのまま**: 紐付けの記法はmermaidのコメントとHTMLコメントだけなので、GitHubや標準のMarkdownプレビューでもそのまま正しく表示されます。
- **ワイヤーフレーム**: HTML ファイルで作った画面のモック（またはコマンドラインで撮った、動いているアプリの画面）のパーツに番号を振り、項目の表と見出しに紐付けます。
- **項目の表**: 電文・ファイル・画面の項目の表で、2 つの列を 1 つのセルにまとめ、行を折りたためる階層のツリーで表示します。
- **詳細設計の折りたたみ**: 実装のために書いた部分をバーに畳み、基本設計のレベルで読めるようにします。
- **トレーサビリティ**: 節ごとの要件・出典の処理・変更のバッジと、要確認・省略を表示し、エクスプローラーのビューで一覧し、コマンドラインで集計します。
- **チームの規則**: `.mdddrc.json` で、front matter・章立て・表の列・システムの名前・エラーコード・語を検査します。
- **設計書でよく使う記法**: front matter のヘッダ表示、シンタックスハイライト、GitHub のアラート、タスクリスト、脚注、表のヘッダ行の固定に対応します。
- **プレビューの便利な機能**: エディタとの同期、目次、検索、図・画像の拡大、コードブロックのコピー・行番号・空白の表示、左右の幅の調整、ライト・ダークの切り替えがあります。
- **Git の履歴・別のファイルとの比較**: 追加・変更・削除したブロックに印を付け、変わった語を強調してプレビューに表示します。
- **設計書一覧**: ワークスペースの設計書をメタ情報の表と、エクスプローラーの **設計書** ビューで一覧します。
- **HTML エクスポート**: 同じ表示と紐付けのまま 1 つの HTML ファイルに書き出します。1 つずつでもまとめてでも、VS Code からでもコマンドラインからでも書き出せます。

![プレビューに表示したタスクリスト、GitHub のアラート、折りたたみ](images/screenshot-markdown.ja.png)

## ガイド

README では各機能を短く紹介しています。記法と規則の詳細は次のガイドにあります。

| ガイド | 内容 |
|---|---|
| [図と見出しの紐付け](docs/diagrams.ja.md) | 紐付けの記法と規則、警告とクイックフィックス、ノートによる遷移、長いシーケンスの分割、フローチャート・ER 図・状態遷移図、タブで切り替える図 |
| [ワイヤーフレーム](docs/wireframes.ja.md) | HTML で書く画面のモック、パーツとオプション、動いているアプリの画面 |
| [項目の表](docs/tables.ja.md) | 表のオプション（`merge=`・`level=`・`group`・`item=`・`kind=`・`detail=`） |
| [詳細設計の折りたたみ](docs/detailed-design.ja.md) | `<!-- detail -->` の書き方と、HTML エクスポートでの詳細設計 |
| [トレーサビリティ](docs/traceability.ja.md) | `trace:` コメント、要確認・省略、**トレーサビリティ** ビュー、出典台帳 |
| [チームの規則（.mdddrc.json）](docs/team-rules.ja.md) | `.mdddrc.json` のすべての規則、スキーマ、重要度 |
| [プレビューの機能](docs/preview.ja.md) | レイアウト、エディタとの同期、目次、拡大、配色、比較、HTML エクスポート、設計書一覧 |
| [コマンドライン](docs/cli.ja.md)・[デスクトップアプリ](docs/desktop.ja.md)・[Web アプリへの埋め込み](docs/embed.ja.md) | ビューアのほかの使い方 |
| [AI 向けの記法ガイド](docs/ai-authoring-guide.ja.md) | AI アシスタントに渡すガイド（[AI で設計書を書く](#ai-で設計書を書く) を参照） |

## 使い方

Markdownファイルを開いてエディタのタイトルバーにあるプレビューアイコンをクリックするか、コマンドパレットから次のコマンドを実行します。

- `Markdown 設計書ビューア: 設計書プレビューを横に開く`
- `Markdown 設計書ビューア: 設計書プレビューを開く`

テキストエディタの代わりに開くこともできます。コマンド **エディターを再度開くアプリケーションの選択...**（タブ右上の「テキスト エディター」と表示されている部分）から **設計書プレビュー** を選んでください。Markdownファイルを常にこのプレビューで開くには、同じリストの「'*.md' の既定値を設定する」を選ぶか、設定に次を追加します。

```json
"workbench.editorAssociations": { "*.md": "mdDesignDoc.editor", "*.markdown": "mdDesignDoc.editor" }
```

別の Markdown 文書へのリンク（`[注文](order.md#注文を登録)`）をクリックすると、同じエディタグループにその文書のプレビューを開き（開いていればそれを表示し）、`#フラグメント` があればその見出しへ移動します。行へのリンク（`order.md#L10`）と存在しないファイルへのリンクは、これまでどおりエディタで開きます。

## 書き方

````markdown
---
type: design_doc
title: ログイン機能 設計書
version: 1.0
product: Example
status: 作成中
updated: 2026-10-11
---

# ログイン機能 設計書

## シーケンス

```mermaid
%% @link-headings
sequenceDiagram
    Auth->>DB: ユーザー情報を取得
    %% @ref トークン発行
    Auth-->>API: アクセストークンを返却
```

## 処理概要

### ユーザー情報を取得

ID をキーにユーザーを 1 件取得する。

### トークン発行

有効期限 1 時間の JWT を発行する。

<!-- link-headings:end -->
````

- mermaid ブロックに `%% @link-headings` を書くと、その図（シーケンス図、フローチャート、ER 図、状態遷移図）を後ろの見出しと横並びにします。範囲は `<!-- link-headings:end -->`、次の紐付け対象の図、または文書末尾までです。
- 矢印は同じ文言の見出しに紐付きます（`### 3.` のような見出しの先頭の番号は除いて比較します）。`%% @ref 見出し` は直後の矢印を別の見出しに、`%% @ref-pair 見出し` は呼び出しとその戻りを紐付けます。
- 見出しに紐付いていない矢印は文言を薄く表示し、矢印のない見出しには「矢印なし」の印を付けます。これらと警告は「問題」パネルにも表示し、クイックフィックスで直せます。
- `autonumber` を使うと、紐付いた見出しに矢印の番号を表示します。見出しには番号を書かないでください。
- front matter は任意です。`type: design_doc` を書くと文書のヘッダとして表示します（[設計書のヘッダ](#設計書のヘッダ)を参照）。
- 図は、拡張・デスクトップアプリ・CLI に同梱した Mermaid 13 で描きます。Font Awesome のアイコンなど、以前の Mermaid の一部の機能は描かれません（[Mermaid のバージョン](docs/diagrams.ja.md#mermaid-のバージョン)を参照）。

記法と規則のすべては [図と見出しの紐付け](docs/diagrams.ja.md) を参照してください。

![見出しのない矢印「返金 ID」は薄く表示され、矢印のない見出し「在庫に戻す」には「矢印なし」の印が付く](images/screenshot-link-checks.ja.png)

### ノートによる分岐への遷移

シーケンス図で、`alt` の分岐などに丸囲みの英字でラベルを付けると、その文字を含むノート（`503 → Ⓒ`）から遷移できます。マウスを乗せると分岐をハイライトし、クリックするとそこへ移動し、**↩** で戻れます。`%% @anchor`・`%% @goto` で自由な名前のラベルも使え、長いシーケンスを複数の図に分けたときの続きも示せます。[ノートによる分岐への遷移](docs/diagrams.ja.md#ノートによる分岐への遷移) を参照してください。

![Ⓑ へ遷移するノートにマウスを乗せると、バッジ Ⓑ とその分岐がハイライトされる](images/screenshot-note-jumps.ja.png)

### フローチャート

フローチャート（`graph` / `flowchart`）も同じように紐付けられます。矢印の代わりに**ノード**が見出しと紐付きます。

````markdown
```mermaid
%% @link-headings
flowchart TD
    A[注文を検証] --> B{在庫あり?}
    %% @ref 在庫を確保
    B -->|はい| C[商品を引き当てる]
```

## 注文を検証

## 在庫あり?

## 在庫を確保
````

![左にフローチャート、右に紐付いた処理概要](images/screenshot-flowchart.ja.png)

横向き（`LR` / `RL`）のフローチャートは、処理概要を図の下に表示します。[フローチャート](docs/diagrams.ja.md#フローチャート) を参照してください。

### ER 図・状態遷移図

ER 図（`erDiagram`）と状態遷移図（`stateDiagram` / `stateDiagram-v2`）も、フローチャートと同じように紐付けられます。ノードの代わりに**エンティティ**と**状態**が見出しと紐付くので、テーブルごとの定義や状態ごとの説明を図の横に並べられます。[ER 図・状態遷移図](docs/diagrams.ja.md#er-図状態遷移図) を参照してください。

### シーケンス図とフローチャートをタブで切り替える

`%% @link-headings` のある図を間に空行だけを挟んで続けて書くと、それらの図は後ろの同じ処理概要に紐付き、左カラムにタブで切り替えて表示します。シーケンス図（誰が誰を呼ぶか）の直後に同じ処理のフローチャート（どこで分岐・合流するか）を書く、といった使い方ができます。[シーケンス図とフローチャートをタブで切り替える](docs/diagrams.ja.md#シーケンス図とフローチャートをタブで切り替える) を参照してください。

### ワイヤーフレーム

画面設計書では、画面のワイヤーフレームと各パーツの説明を横並びにできます。画面を HTML ファイル（静的なモック）で書き、パーツに `data-item` で番号を振り、画像と同じように設計書に取り込みます。

````markdown
<!-- wireframe: link-headings width=375 -->
[![ログイン画面](screens/login.png)](screens/login.html)

<!-- table: item=No merge=項目名,物理名 -->
| No | 項目名 | 物理名 | 種別 |
|---|---|---|---|
| 1 | 会員 ID | `memberId` | テキストボックス |
| 2 | パスワード | `password` | パスワード |
| 4 | ログイン | `signIn` | ボタン |

### 4. ログイン

会員 ID とパスワードでログイン API を呼ぶ。
````

```html
<!-- screens/login.html -->
<link rel="stylesheet" href="wireframe.css">
<label>会員 ID <input type="text" data-item="1"></label>
<label>パスワード <input type="password" data-item="2"></label>
<button data-item="4">ログイン</button>
```

![注文完了画面のワイヤーフレームと各パーツの番号、その横の項目の表。注文商品の 2 行と、同じ番号の表の行がハイライトされている](images/screenshot-wireframe.ja.png)

パーツは、同じ番号の見出しと、項目の表のその番号の行に紐付きます。GitHub などでは、代わりに画像（またはリンク）を表示します。動いている Web アプリの画面を、[コマンドライン](docs/cli.ja.md#画面を撮る)でワイヤーフレームとして撮ることもできます。[ワイヤーフレーム](docs/wireframes.ja.md) を参照してください。

## 設計書のヘッダ

設計書では、YAML front matter に `type: design_doc` を書くことをおすすめします。主なメタ情報を表ではなく文書のヘッダとして表示します。

```markdown
---
type: design_doc
title: 注文確定 設計書
version: 2.1
product: Example
status: レビュー中
updated: 2026-10-01
owner: commerce-team
reviewers:
  - payments-team
  - inventory-team
---

# 注文確定 設計書
```

![ヘッダにタイトル・版数・プロダクト・ステータス・更新日、その下に開いたその他のメタ情報の表](images/screenshot-header.ja.png)

- ヘッダは枠で囲み、左に `title` を太字で、右に `version`（版数）・`product`（プロダクト）・`status`（ステータス）・`updated`（更新日）を縦線で区切って並べます（この順で、書かれていないものは省きます）。
- それ以外のキー（この例では `owner` と `reviewers`）は、ヘッダの下の折りたたみ（既定で閉じた状態）に表で表示します。`type` 自体は表示しません。

### 設計書一覧

コマンド `Markdown 設計書ビューア: 設計書一覧を開く` で、ワークスペースの `type: design_doc` の設計書を、タイトル・版数・ステータス・更新日などの表で一覧します。検索欄で絞り込め、列見出しで並べ替えられます。エクスプローラーの **設計書** ビューにもツリーで表示し、まとめて HTML に書き出せます。[設計書一覧](docs/preview.ja.md#設計書一覧) を参照してください。

## トレーサビリティ

トップレベルの見出しの直後に `trace:` コメントを書くと、その節の要件（`req`）、出典の処理番号（`src`）、変更の種類（`change`）をバッジで表示します。要確認と省略の理由は `> [!TODO]`・`> [!OMIT]` に書きます。

![状態の見出しの下に要件・出典・変更のバッジ、要確認と省略のアラート。開いた目次では、見出しの横に「変更」「要確認」「省略」の印が付いている](images/screenshot-traceability.ja.png)

```markdown
---
type: design_doc
requirements: [R-02, R-14]
---

## 注文の事前登録を取得
<!-- trace: req=R-02,R-14 src=A-1-3 change=改修 -->

> [!TODO]
> タイムアウト値は業務部門に確認中。

## Cookie の設定
<!-- trace: src=A-1-4 -->

> [!OMIT]
> 画面層が Cookie を設定するため、この設計書では省略する。
```

目次に印を付け、エクスプローラーの **トレーサビリティ** ビューでワークスペース全体または現在のファイルを一覧し、コマンドラインで複数の設計書を集計できます。要件の ID は front matter の `requirements:` で、出典の処理は以前の設計の台帳で検査できます。[トレーサビリティ](docs/traceability.ja.md) と[トレーサビリティのサンプル](examples/traceability.md)を参照してください。

## 詳細設計の折りたたみ

実装のインプットになる設計書には、基本設計に加えて詳細設計の一部も書きます。読む人がまず基本設計を読めるように、詳細設計の部分を HTML コメントで囲むと、プレビューはそれを 1 行のバーに畳みます。

````markdown
### パスワードを照合

入力されたパスワードをハッシュ化して、保存したハッシュと照合する。

<!-- detail -->
- bcrypt（cost 12）。ユーザーがいない場合もダミーのハッシュと照合し、応答時間から ID の有無が分からないようにする。
- 5 回連続で失敗したら、アカウントを 30 分ロックする。
<!-- detail:end -->
````

バーをクリックすると開き、プレビューのタイトルバーのボタンでまとめて開閉できます。HTML エクスポートでは、詳細設計を除いた基本設計だけのファイルにもできます。GitHub などでは全文を表示します。[詳細設計の折りたたみ](docs/detailed-design.ja.md) を参照してください。

## 項目の表

電文・ファイル・画面の項目の表は列が多くなりがちで、入れ子の関係も読み取りにくくなります。表の直前に、表のオプションを HTML コメントで書きます。

```markdown
<!-- table: level=階層 merge=項目名,物理名 -->
| No | 階層 | 項目名 | 物理名 | 型 | 桁 | 必須 | 説明 |
|---|---|---|---|---|---|---|---|
| 1 | 1 | 注文 | `order` | - | - | ○ | |
| 2 | 2 | 注文 ID | `orderId` | 文字列 | 12 | ○ | 注文 API が採番する。 |
| 3 | 2 | 顧客 | `customer` | - | - | ○ | |
| 4 | 3 | 顧客 ID | `customerId` | 文字列 | 10 | ○ | |
| 5 | 2 | 合計 | `total` | 整数 | 1–9 | ○ | 税込み。 |
```

![リクエスト本文の項目の表。物理名を項目名の下にまとめ、入れ子の項目をツリーで表示し、「支払い」を畳み、「商品」の親と子をハイライトした状態](images/screenshot-tables.ja.png)

`merge=` は複数の列を 1 つのセルにまとめ、`level=` は行を階層のツリーで表示し、`group` は見出しの行の下の行を折りたたみ、`detail=` は詳細設計の列を畳みます。コメントがなければ（また GitHub などでは）、表はそのまま表示します。[項目の表](docs/tables.ja.md) を参照してください。

## チームの規則（.mdddrc.json）

チームの決まりを `.mdddrc.json` に書くと、自作のスクリプトを使わずに設計書を検査できます。検査するのは、front matter のキーと値、章とその順序、種類ごとの表の列、システムの名前、trace の `change` の値、エラーコード、避ける語です。規則への違反は、ほかの警告と同じく、プレビューの上部、問題パネル、[コマンドライン](#コマンドラインci)（`--strict` で失敗）に出ます。コマンドラインでは規則から新しい設計書を作ることもできます。

```json
{
  "rules": {
    "frontMatter": {
      "required": ["title", "version", "status", "updated"],
      "properties": { "status": { "enum": ["作成中", "レビュー中", "承認済み"] } }
    },
    "vocabulary": {
      "terms": [{ "name": "注文API", "aliases": ["注文サービス"] }]
    }
  }
}
```

すべての規則は [チームの規則](docs/team-rules.ja.md) を、例は [examples/rules](examples/rules) を参照してください。

## AI で設計書を書く

AI アシスタント（Claude Code、GitHub Copilot、Cursor など）にこの形式で設計書を書かせるには、[AI 向けの記法ガイド](docs/ai-authoring-guide.ja.md)（[English](docs/ai-authoring-guide.md)）を渡してください。プロジェクトの指示ファイル（`CLAUDE.md`、`AGENTS.md`、`.github/copilot-instructions.md` など）にコピーするか、AI に読ませます。

ガイドは[コマンドライン](#コマンドラインci)の使い方とあわせて [Agent Skill](https://agentskills.io/) にもしてあります。指示ファイルにガイドをコピーしなくても、設計書を書くよう頼むと AI がこれを使います。Skill は英語で書いてありますが、設計書は依頼の言語で書きます。

- **VS Code の GitHub Copilot**: 拡張機能に Skill が入っているので、拡張機能をインストールすれば Copilot が使えます（VS Code 1.109 以降）。
- **Claude Code・ほかの AI アシスタント**: コマンドパレットから「**AI 向けの Agent Skill をインストール...**」を実行し、`~/.claude/skills`（Claude Code、すべてのプロジェクト）、ワークスペースのフォルダの `.claude/skills`（Claude Code、そのプロジェクト。コミットするとチームで共有できます）、またはほかの AI アシスタントのスキルのフォルダを選びます。その中の `markdown-design-doc` フォルダに Skill をコピーします。
- **Claude（claude.ai）・VS Code を使わない場合**: [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip) をダウンロードし、Claude ではスキルの設定からアップロード、ほかの AI アシスタントではそのスキルのフォルダ（Claude Code では `~/.claude/skills/` かプロジェクトの `.claude/skills/`）に展開します。

<details>
<summary>Skill の更新</summary>

- 拡張機能の更新で Skill が新しくなると、インストールした Skill の更新を 1 回だけ（Markdown ファイルを開いたときなど、拡張機能が動き始めたときに）案内します（プロジェクトに入れたものは、そのプロジェクトを開いたウィンドウで案内します。ファイルを変更したものは案内しません）。拡張機能がインストールしたものでなくても（リリースの zip を展開したものなど）、`~/.claude/skills` とワークスペースのフォルダの `.claude/skills` にある古い Skill は案内し、確認してから上書きします。コマンドを実行し直しても更新でき、ファイルが変更されていれば確認してから上書きします。拡張機能のものより新しい Skill（後のリリースのもの）は、確認せずに置き換えません。
- Skill のリビジョン（変わるたびに上がる番号）は SKILL.md の front matter（`metadata.revision`）にあり、これが小さいコピーは古いものです。ネットワークなしで Skill をインストールするツールのために、[埋め込みのビューアの npm パッケージ](docs/embed.ja.md#agent-skill)にも入っています。

</details>

ガイドでは、ファイルの診断を確認するよう AI に指示しています。VS Code の診断を読めるエージェント（Copilot のエージェントモードや、VS Code に接続した Claude Code など）は、紐付いていない矢印や見出しを自分で見つけて直せます。

## デスクトップアプリ

プレビューは Windows・macOS・Linux のデスクトップアプリとしても使え、VS Code がなくても設計書を読めます。表示は拡張機能のプレビューと同じで、ファイルを保存すると表示を更新します。拡張機能と同じ HTML へのエクスポートや、Git の履歴・別のファイルとの比較もできます。アプリは拡張機能とは別のバージョンでリリースしています。Windows では [Microsoft Store](https://apps.microsoft.com/detail/9p9n1qj43tvr) からインストールしてください（更新も Store が行います）。macOS・Linux と、Store を使わない Windows では、[デスクトップアプリのリリース](https://github.com/playree/markdown-design-doc-viewer/releases?q=desktop&expanded=true)からインストーラをダウンロードしてください。

リリースのインストーラにはまだ署名がありません（Store 版は署名されています）。インストーラ版の初回起動時に出る OS の警告への対処と、アプリの使い方は [デスクトップアプリの説明](docs/desktop.ja.md) を参照してください。

## コマンドライン（CI）

HTML エクスポートはコマンドラインからも実行でき、CI やバッチ処理で VS Code なしに設計書を変換できます。`Export Design Doc as HTML` コマンドと同じ HTML ファイルを書き出します（図はプレビューをヘッドレス Chrome で動かして描画します）。Node.js 22 以降と、Chrome か Chromium が必要です。

```sh
npx markdown-design-doc-viewer export docs -o site     # docs/ 以下の Markdown をすべて site/docs/*.html に
npx markdown-design-doc-viewer export docs -o site --index --diff-base v1.0   # タグ v1.0 からの差分付きで、一覧も
```

動いている Web アプリの画面を、ワイヤーフレームの HTML ファイルとして撮ることもできます（`capture`。[動いているアプリの画面](docs/wireframes.ja.md#動いているアプリの画面) を参照）。

`trace` は文書を横断して要件・要確認・変更・省略理由を集計し、元の見出しへのリンクを出します。Chrome は不要です。

`new` は、[チームの規則](#チームの規則mdddrcjson)のスキーマから、front matter・章・表を備えた新しい設計書を書き出します。規則で値が決まらない箇所や、雛形が規則に違反する箇所があれば警告します。

オプションや GitHub Actions での例は [コマンドラインの README](docs/cli.ja.md) を参照してください。

## Web アプリへの埋め込み

ビューアは npm パッケージ [markdown-design-doc-viewer-embed](https://www.npmjs.com/package/markdown-design-doc-viewer-embed) としても使え、Wiki やレビューのツールなどの Web アプリに設計書を表示できます。React の部品（`DesignDocViewer`）と、どのページでも使える関数（`createViewer`）があり、図・紐付け・テーマはプレビューと同じです。拡張の設計書一覧と同じ一覧（`DesignDocList`）も表示できます。

```tsx
import { DesignDocViewer } from 'markdown-design-doc-viewer-embed/react';
import 'markdown-design-doc-viewer-embed/viewer.css';

<DesignDocViewer markdown={markdown} baseUrl="https://example.com/docs/" style={{ height: 600 }} />
```

オプションは [パッケージの README](docs/embed.ja.md) を参照してください。

## 設定

| 設定 | 既定値 | 説明 |
|---|---|---|
| `mdDesignDoc.splitMinWidth` | `1000` | 横並び表示にする最小のプレビュー幅 (px) |
| `mdDesignDoc.limitContentWidth` | `true` | プレビューの幅が広いとき、本文を最大 1280px の中央のカラムに収める（横並びの図は全幅のまま）。プレビューのタイトルバーのボタンでも切り替えられ、HTML エクスポートにも適用される |
| `mdDesignDoc.showDetails` | `false` | [詳細設計の範囲](#詳細設計の折りたたみ)（`<!-- detail -->`）を開き、`detail=` を書いた表の列を表示する（オフにすると範囲をバーに畳み、列を隠す）。プレビューのタイトルバーのボタンでも切り替えられ、HTML エクスポートにも適用される |
| `mdDesignDoc.designDocsFolder` | `""` | [設計書一覧](#設計書一覧)・**設計書** ビュー・トレーサビリティ ビューで設計書を一覧するフォルダ。ワークスペースのフォルダからのパス（例: `docs/design`）で指定する。空ならワークスペースのフォルダ全体。エクスプローラーのフォルダの右クリックメニューの **このフォルダの設計書を一覧** でも設定できる |
| `mdDesignDoc.traceabilityScope` | `workspace` | [トレーサビリティ ビュー](docs/traceability.ja.md#要確認省略を探す)に、ワークスペースの設計書（`workspace`）またはアクティブな Markdown タブ（`currentFile`）を表示する。ビューのタイトルバーのボタンでも切り替えられる |
| `mdDesignDoc.stickyTableHeader` | `true` | 長い表をスクロールしても、ヘッダ行を上端に固定して表示する（プレビューと HTML エクスポート） |
| `mdDesignDoc.tableTreeHighlight` | `true` | ツリーとして表示する表（[表のオプション](#項目の表)の `level=`）で、マウスを乗せた行の親と子をハイライトする（プレビューと HTML エクスポート） |
| `mdDesignDoc.syncEditor` | `true` | エディタとの同期、ダブルクリックでのジャンプを有効にする |
| `mdDesignDoc.toc` | `true` | プレビュー右端に目次を表示する（プレビューと HTML エクスポート） |
| `mdDesignDoc.headingNumbers` | `true` | `autonumber` を使ったとき、紐付いた見出しの先頭に矢印の番号を表示する（プレビューと HTML エクスポート） |
| `mdDesignDoc.messageWrapWidth` | `40` | シーケンス図の矢印のラベルをこの文字数（全角は 2 文字と数える）で改行し、長いラベルで図が縮小されないようにする（プレビューと HTML エクスポート）。`<br>` を書いたラベルは書いたとおりに表示する。`0` にすると改行しない |
| `mdDesignDoc.diagramLook` | `neo` | mermaid の図の見た目。`neo`（mermaid の標準。角が丸く影が付く）または `classic`（mermaid 12 以前の平坦な見た目と配色）。図の front matter に `config: theme:` を書いた図はそのテーマで描く |
| `mdDesignDoc.theme` | `auto` | プレビューの配色。`auto`（VS Code に従う）、`light`、`dark` のいずれか。プレビューのタイトルバーのボタンでも切り替えられる。HTML エクスポートは常にライト |
| `mdDesignDoc.frontMatter` | `true` | 先頭の YAML front matter をメタ情報の表（`type: design_doc` ではヘッダ）として表示する（オフにすると表示しない） |
| `mdDesignDoc.diagnostics` | `true` | 開いている Markdown ファイルの紐付けの警告と漏れを「問題」パネルに表示する |
