# markdown-design-doc-viewer-embed

[![npm](https://img.shields.io/npm/v/markdown-design-doc-viewer-embed.svg)](https://www.npmjs.com/package/markdown-design-doc-viewer-embed)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)

[English](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/embed.md) | 日本語

[Markdown 設計書ビューア](https://github.com/playree/markdown-design-doc-viewer/blob/main/README.ja.md)のビューアを、Web アプリの部品にしたものです。Markdown で書いた設計書を、VS Code 拡張のプレビューと同じようにページの要素の中に表示します。**mermaid のシーケンス図・フローチャート・ER 図・状態遷移図と処理概要を横並びにして**、矢印（ノード）と見出しを紐付け、同じ処理の図をタブで切り替え、画面のワイヤーフレームと項目の表も紐付けます。トレーサビリティのバッジ、チームの規則による検査、目次、front matter の設計書のヘッダ、ライト・ダークのテーマもあります。拡張と同じく、設計書を 1 つの HTML ファイルに書き出すこともできます（[HTML ファイルに書き出す](#html-ファイルに書き出す)）。

![シーケンス図の矢印にマウスを載せると右の処理概要がハイライトされ、クリックするとそこまでスクロールし、見出しにマウスを載せると矢印がハイライトされる](https://raw.githubusercontent.com/playree/markdown-design-doc-viewer/main/images/demo.ja.gif)

## インストール

```sh
npm install markdown-design-doc-viewer-embed mermaid
```

図を描く [mermaid](https://www.npmjs.com/package/mermaid)（`^13.0.0`）は peer dependency です。React の部品を使うときは React と React DOM（`^19.3.1`）も要ります。ほかに使うライブラリ（markdown-it、DOMPurify、highlight.js など）は同梱しています。

アプリのバンドラ（Vite、webpack、Next.js、esbuild など）で取り込む ES モジュールです。

## React

```tsx
import { DesignDocViewer } from 'markdown-design-doc-viewer-embed/react';
import 'markdown-design-doc-viewer-embed/viewer.css';

export function DesignDoc({ markdown }: { markdown: string }) {
  return <DesignDocViewer markdown={markdown} baseUrl="https://example.com/docs/" style={{ height: 600 }} />;
}
```

- **高さが要ります。** ビューアはその高さいっぱいに広がり、中でスクロールします。
- props は下のオプションと、要素に付ける `className`・`style` です。
- `readFile`・`resolveResource` と、オブジェクトで渡した `config` が変わると描画し直すので、描画のたびに変わらないようにします（`useCallback`・`useMemo`）。ほかのコールバックは変わってもかまいません。
- `lang` はビューアを作るときだけ読みます。変わるとビューアを作り直します。
- `ref` で `scrollToLine(line)`・`markLine(line)` を呼べます（`DesignDocViewerHandle`）。
- `react.js` はクライアントコンポーネント（`'use client'`）なので、Next.js のサーバーコンポーネントからも使えます。設計書はブラウザで表示します。

## React を使わない場合

```ts
import { createViewer } from 'markdown-design-doc-viewer-embed';
import 'markdown-design-doc-viewer-embed/viewer.css';

const viewer = createViewer(element, { markdown, baseUrl: 'https://example.com/docs/' });
await viewer.ready; // 図も含めて表示し終わった
await viewer.update({ markdown: edited, theme: 'dark' }); // documentId が同じならスクロール位置を保つ
viewer.destroy();
```

`createViewer(container, options)` は `container`（高さが要ります）の中にビューアを作ります。返す `Viewer` には次があります。

| | |
| --- | --- |
| `ready` | 図も含めて設計書を表示し終わると解決します。 |
| `update(options)` | オプション（`lang` 以外）を変えて描画し直します。表示し終わると解決します。 |
| `scrollToLine(line)` | Markdown のこの行（0 始まり）が先頭に来るようにスクロールします。 |
| `markLine(line)` | この行（0 始まり）の要素に印を付け、見えるところまでスクロールします（エディタのカーソルの行など）。 |
| `destroy()` | ビューアを要素から取り除きます。 |

## オプション

| オプション | 既定値 | |
| --- | --- | --- |
| `markdown` | （必須） | 設計書の Markdown。 |
| `documentId` | | 文書を見分けます。変わると別の文書として先頭から表示し、同じ間は（編集したときのように）スクロール位置を保って更新します。 |
| `baseUrl` | | 設計書のフォルダの URL。絶対 URL または埋め込み先のページからの相対 URL を指定します。画像のパスをここから解決します。`readFile` を省略すると、ワイヤーフレームと、設計書のフォルダかその配下にある出典台帳をここから `fetch` で読みます。出典台帳の取得でリダイレクトは許可しません。 |
| `readFile` | `baseUrl` から `fetch` | `(path) => Promise<string \| undefined>`。ワイヤーフレーム（HTML とスタイルシート）と出典台帳を読みます。ワイヤーフレームのパスはデコードした相対パスで、先頭が `/` ならルートからのパスです。台帳のパスは文書からの相対パスをそのまま渡します。許可していないパスや読めないパスには undefined を返します。指定した場合は、戻り値が undefined のときもこのコールバックの結果を使います。ワイヤーフレームは `readFile`・`baseUrl`・`documentId` が同じあいだ再利用し、読み取りに失敗したものは次の描画で再試行します。出典台帳は文書の描画ごとに読み込みます。 |
| `config` | | 設計書を検査する[チームの規則](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.ja.md)。`.mdddrc.json` の内容を、オブジェクトか JSON の文字列で渡します。ビューアはファイルを探しません。規則への違反は（重要度が `info` の規則を除き）ほかの警告と一緒に設計書の上に出し、規則自体の誤りは 1 行目に規則 `config` の警告として出します。変わると解析し直します（オブジェクトは同一性で判定します）。`exportHtml` には渡せません（書き出したページは警告を出さないため）。 |
| `resolveResource` | `baseUrl` から解決 | `(src) => string`: 設計書の画像の `src` の URL。 |
| `lang` | ブラウザの言語 | `'en'` か `'ja'`: ビューアの文言の言語。ビューアを作るときだけ読みます。 |
| `theme` | `'auto'` | `'light'`、`'dark'`、またはシステムに合わせる `'auto'`。 |
| `diagramLook` | `'neo'` | 図の見た目。`'neo'`（mermaid の標準）か `'classic'`（mermaid 12 以前のフラットな見た目）。 |
| `splitMinWidth` | `1000` | 図と処理概要を横並びにするビューアの幅（px）。 |
| `toc` | `true` | 右側の目次。 |
| `limitContentWidth` | `true` | 本文の幅を制限します。 |
| `stickyTableHeader` | `true` | 長い表のヘッダ行をスクロールしても上に固定します。 |
| `tableTreeHighlight` | `true` | 木構造で表示した表の行の親子をハイライトします。 |
| `showDetails` | `false` | 詳細設計の範囲（`<!-- detail -->`）を開き、`detail=` を書いた表の列を表示します。オフのときは、範囲をクリックで開くバーに畳み、列を隠します。変えると、すべての範囲と列を開閉します。 |
| `frontMatter` | `true` | front matter を（設計書のヘッダ、または表として）表示します。 |
| `headingNumbers` | `true` | 紐付いた見出しに `autonumber` の番号を表示します。 |
| `messageWrapWidth` | `40` | シーケンス図の矢印のラベルをこの文字数（全角は 2 文字と数える）で改行します。`0` にすると改行しません。 |
| `restrictHtml` | `false` | 設計書の生 HTML を、ビューアの外（埋め込み先のページ）に影響しないものに制限します。アプリの利用者以外が書いた設計書を表示するときに使います。`<style>`・`<link>`・`<meta>`・`<base>`、フォーム（`<form>`・`<textarea>`・`<select>` と、タスクリストのチェックボックス・表のボタン・図のタブ以外の `<input>`・`<button>`）、イメージマップ（`<map>`・`<area>`）、`<dialog>` と、属性 `popover`・`autofocus`・`tabindex`・`for`・`usemap`・`form`・`name` を除きます。`style` 属性は表のセルの揃えだけを、`class` 属性はビューアのクラスだけを残します（ビューアの中のクラスには、Tailwind CSS の `fixed` など、ページのスタイルが効くため）。ほかの `id` は、ページの id と重なりにくいよう、見出しと同じく `sn-` で始めます（ページに `sn-` で始まる id があれば重なることがあります。`#id` のリンクはそのまま使えます）。その id を参照する属性（`aria-labelledby` や SVG の `url(#id)` など）も合わせて書き換えます。ワイヤーフレームの `@font-face`・`@property` はページに追加せず（そのフォントは読み込まれません）、`:host` の規則と `@import` も除きます。 |
| `onOpenLink` | `openLinkInNewTab` | `(href) => void`: 設計書のリンク（ビューアがスクロールする `#見出し` 以外）を開きます。既定では http(s) と mailto のリンクを新しいタブで開き、ほかは何もしません。 |
| `onRevealLine` | | `(line) => void`: ビューアでダブルクリックした Markdown の行（0 始まり）で呼ばれます（エディタでその行を表示するなど）。ないときはダブルクリックしても何もしません。 |
| `compareWith` | | 設計書の別の版（古い版など）の Markdown。指定すると、`markdown` をその版からの差分付きで表示します（[版との差分を表示する](#版との差分を表示する)）。ないときは設計書だけを表示します。 |
| `compareLabel` | | 比べる版の説明（`バージョン 3（2026-11-01）と比較` など）。差分バーに表示します。 |
| `onCloseDiff` | | `() => void`: 差分バーを閉じたとき（× ボタン）に呼ばれます（`compareWith` を外すなど）。ないときは、`compareWith` が変わるまでビューアが設計書だけを表示します。 |

## 版との差分を表示する

```tsx
<DesignDocViewer
  markdown={latest}
  compareWith={compared?.markdown}
  compareLabel={compared ? `バージョン ${compared.version} と比較` : undefined}
  onCloseDiff={() => setCompared(undefined)}
  style={{ height: 600 }}
/>
```

`compareWith` に設計書の別の版の Markdown を渡すと、拡張の Git の版との比較と同じく、`markdown` をその版からの差分付きで表示します。追加・変更・削除したブロックに印を付け、変更したブロックでは変わった語を示し、図、ワイヤーフレーム、文字を桁に揃えて表示するコードブロックを変更した場合は、その下に変更前のものを折りたたんで表示します（そのコードブロックは全体で比べ、変わった語は示しません）。下部の差分バーには、比べている版（`compareLabel`）、変更したブロックの数と、変更の間を移動するボタンを表示します。古い版から新しい版への変更を見るときは、新しい版を `markdown` に、古い版を `compareWith` に渡します。

- `compareWith` を外す（`undefined` にする）と、設計書だけの表示に戻ります。
- 差分バーの × ボタンは `onCloseDiff` を呼びます。利用側はそこで `compareWith` を外します。`onCloseDiff` がないときは、`compareWith` が変わるまでビューアが自分で設計書だけを表示します。
- `compareWith` だけが参照するものを含め、両方の版のワイヤーフレームとスタイルシートを、現行版の `readFile` または `baseUrl` で読み込みます。差分には Markdown の変更を表示します。
- `exportHtml` も `compareWith` と `compareLabel` を受け取ります。書き出したファイルは差分を表示し、差分バーで差分を隠したり表示したりできます。

## 設計書一覧

```tsx
import { DesignDocList } from 'markdown-design-doc-viewer-embed/react';

<DesignDocList
  documents={[
    { markdown: loginMarkdown, href: '/docs/login', file: 'login.md' },
    { markdown: frontMatterOnly, href: '/docs/screens/top', folder: 'screens', file: 'top.md' },
  ]}
  onOpenLink={(href) => router.push(href)}
/>
```

`DesignDocList`（React を使わないときは `createDesignDocList(container, options)`）は、拡張・デスクトップアプリの設計書一覧と同じ一覧を表示します。フォルダごとの表に、文書のタイトルとファイル名、front matter の版数・プロダクト・ステータス・更新日（どれかの文書が持つ列）を並べ、絞り込みの入力欄と並べ替えられる列見出しが付きます。ビューアと違って高さは要らず、一覧の高さで表示します。`createDesignDocList` は `ready`、`update(options)`（絞り込みと並び順は保ちます）、`destroy()` を返します。

- 文書の `markdown` は Markdown 全体か、front matter だけでもかまいません。タイトルとメタ情報はビューアと同じように読み取ります。
- `documents` が変わると表示し直すので、変わらない間は描画のたびに同じ配列を渡してください（`useMemo`）。

| オプション | 既定値 | |
| --- | --- | --- |
| `documents` | （必須） | `{ markdown, href, folder?, file?, title? }[]`: 文書。`href` はタイトルのリンク。`folder`（フォルダの間は `/`、最上位は `''`）ごとに表と見出しを分けます。`file` はタイトルの横に出します。`title` は Markdown のタイトル（front matter の `title`、最初の `#` の見出し、`file`、または `href`）の代わりに使います。 |
| `title` | `設計書一覧`（`Design Docs`） | 一覧の見出し。 |
| `fileLabel` | `ファイル`（`File`） | `file` の列の見出し（ページの番号など）。 |
| `filterPlaceholder` | | 絞り込みの入力欄のプレースホルダ。既定ではタイトル・ファイル名・メタ情報を挙げます。 |
| `empty` | | 文書がないときの文言。既定は拡張と同じです。 |
| `keepOrder` | `false` | フォルダと文書を、名前順ではなく `documents` の順（フォルダは最初の文書の位置）に並べます。 |
| `lang`, `theme`, `limitContentWidth` | ビューアと同じ | ビューアと同じオプション（[オプション](#オプション)）。 |
| `onOpenLink` | `openLinkInPage` | `(href) => void`: タイトルのリンクを開きます。既定ではページをそのリンクへ移します（`javascript:`・`data:`・`vbscript:` のリンクを除く）。`#` で始まるリンクは、代わりに一覧の中のその位置へスクロールします。 |

## HTML ファイルに書き出す

```ts
const { exportHtml } = await import('markdown-design-doc-viewer-embed/export');

const html = await exportHtml({
  markdown,
  lang: 'ja',
  title: '設計書', // 設計書にタイトルがないとき
  resolveImage: async (path) => toDataUri(path), // 画像をファイルに埋め込む
});
// 例: ファイルとしてダウンロードさせる
const link = document.createElement('a');
link.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
link.download = 'design-doc.html';
link.click();
setTimeout(() => URL.revokeObjectURL(link.href), 1000);
```

`exportHtml(options)` は、設計書を 1 つの HTML ファイルにした文字列を返します。拡張の **Export Design Doc as HTML** や CLI の `md-design-doc export` と同じファイルです。スタイルとスクリプトを含むので、そのファイルだけで目次、図と処理概要の横並び、矢印と見出しのハイライト、印刷したときの縦並びが動きます。ライトテーマで、警告と紐付け漏れの印は入れません。

- 図はビューアと同じく、呼び出したページの中でブラウザが描きます。図はそのスタイルで測るので、ビューアと同じく `viewer.css` を読み込んでください。ページのビューアの配色は変わりません（mermaid の描画は順番に行います）。
- 描けない図は、ビューアと同じくエラーとともにファイルに入ります。そのときも `exportHtml` は完了します。
- `export.js` は書き出すファイルのスタイルとスクリプトを含みます（ビューアの `index.js` には入っていません）。使うときに読み込んでください（`import()`）。

| オプション | 既定値 | |
| --- | --- | --- |
| `markdown` | （必須） | 設計書の Markdown。 |
| `title` | | 設計書にタイトル（front matter の `title` も `#` の見出しも）がないときの、ページのタイトル。 |
| `resolveImage` | `baseUrl` から解決 | `(path) => string \| Promise<string>`: 設計書の画像（URL ではなくパス）を、ファイルの中で何にするか。埋め込むなら data URI、リンクにするなら URL を返します。画像の `src` からクエリとフラグメントを除いたもの（`icons.svg#save` なら `icons.svg`）を受け取り、返した URL にはそれを付け直します。失敗したときは `src` のままにします。 |
| `baseUrl` | | 設計書のフォルダの URL。`readFile` を省略した場合はビューアと同じ範囲でここからワイヤーフレームと出典台帳を取得し、`resolveImage` を省略した場合はここから画像の URL を解決します。 |
| `readFile` | `baseUrl` から `fetch` | ビューアと同じく、ワイヤーフレームと出典台帳を読みます。 |
| `lang` | ブラウザの言語 | `'en'` または `'ja'`: ファイルの文言の言語。 |
| `restrictHtml` | `false` | ビューアと同じです。書き出したファイルでも設計書の生 HTML を制限します。 |
| `compareWith`, `compareLabel` | | ビューアと同じです。書き出したファイルは `compareWith` からの差分を表示し、差分バーで隠したり表示したりできます。 |
| `omitDetails` | `false` | 詳細設計の範囲（`<!-- detail -->`）と、`detail=` を書いた表の列を、畳まずにファイルから除きます（コマンドラインの `--no-details` と同じ）。範囲の中の見出しは目次に出ず、範囲の中を指す矢印・Markdown のリンクは紐付けのない表示になります。`showDetails` は効きません。`compareWith` とは併用できません（`exportHtml` が失敗します）。 |
| `diagramLook`, `splitMinWidth`, `toc`, `limitContentWidth`, `stickyTableHeader`, `tableTreeHighlight`, `showDetails`, `frontMatter`, `headingNumbers`, `messageWrapWidth` | ビューアと同じ | 書き出すファイルについての、ビューアと同じオプション（[オプション](#オプション)）。 |

## サーバーで検査する

`checkDesignDoc` は、設計書を表示せずに問題を返します。たとえば設計書を保存するサーバーで、直すところを作成者（や AI アシスタント）に伝えるときに使います。Node で動き、ページの document も mermaid も使いません。

```ts
import { checkDesignDoc } from 'markdown-design-doc-viewer-embed/check';

const issues = checkDesignDoc(markdown, { lang: 'ja' });
// [{ line: 11, severity: 'warning', message: '表のオプションの直後に表がありません。' }, …]
const warnings = issues.filter((issue) => issue.severity === 'warning');
```

`checkDesignDoc(markdown, options)` は、行順の配列を返します（問題がなければ空）。

| プロパティ | |
| --- | --- |
| `line` | Markdown の行。ほかの API と同じ 0 始まり。 |
| `message` | 問題の内容。 |
| `severity` | ビューアが設計書の上に出すものは `'warning'`、それ以外は `'info'`（紐付いていない矢印・見出しなど。ビューアではその場所に印を付けます）。 |
| `rule` | `config` の規則への違反だけに付く、規則の ID（規則自体の誤りは `config`）。ビューアでは文言の後ろに表示します。 |

| オプション | 既定 | |
| --- | --- | --- |
| `lang` | `'en'` | `'en'` か `'ja'`。文言の言語。ビューアの `lang` と違い、環境によって変わりません。 |
| `config` | | 設計書を検査する[チームの規則](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.ja.md)。ビューアと同じです。 |

- 設計書が参照するファイルは読みません。ビューアが警告する、[ワイヤーフレーム](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/wireframes.ja.md)のパーツの紐付けと、出典の台帳の処理（[トレーサビリティ](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/traceability.ja.md)）は検査しません。
- 図を mermaid で読むわけではないので、図の構文エラーは返しません。
- 同期関数のため、検査が終わるまで呼び出し元のスレッドはほかの処理を実行できません。特殊な設計書では、同じ大きさのほかの設計書よりずっと多くの時間やメモリを使うことがあります（たとえば `level=` を指定した表の行が何千段も深くなると、プロセスのメモリを使い切ることがあります）。信頼できない設計書を検査するときは、入力サイズを制限し、ワーカースレッドで検査してください。JavaScript のヒープサイズは `node:worker_threads` の `resourceLimits` で制限できます。実行時間を制限するには、親スレッドでタイマーを設定し、制限時間を超えたら `worker.terminate()` を呼び出してください。

## スタイル

`viewer.css` はビューアのスタイルで、すべてビューアの要素（`.seqnotes-viewer`）の下に効き、ライト・ダークのテーマの色も含みます。**カスケードレイヤーに入れずに**（`@import "…" layer(components)` などにせずに）そのまま読み込んでください。設計書の要素（見出し・リスト・表など）のスタイルは詳細度を持たない（`:where()`）もので、ビューアはレイヤーに入れた CSS リセット（レイヤー `base` に入る Tailwind CSS v4 の preflight など）が消すブラウザの既定のスタイルを戻します。レイヤーの外にあるので、それらに勝ちます。レイヤーの外にある、ページの要素に対するグローバルなスタイル（`h1 { … }` や、Tailwind CSS v3 の preflight・normalize.css などのリセット）はビューアの中にも効きます。

## サーバーサイドレンダリング

モジュールはサーバー（Next.js など）で import できます。document や window を使うのはビューアを作るとき（と設計書を書き出すとき）だけです。`DesignDocViewer` はビューアを effect の中、つまりブラウザで作ります。

## 制約

- mermaid の設定はグローバルです。ページの複数のビューアは図を順番に描き、ビューアが自分の設定で mermaid を初期化します。
- ワイヤーフレームの `@font-face` は、Shadow DOM の中ではフォントを読み込まないので、ページに追加します（`document.adoptedStyleSheets`）。ビューアを削除しても残ります。`restrictHtml` を指定したビューアは追加しませんが、それより前に（ほかのビューアや、`restrictHtml` を指定する前に）追加されたものは削除しません。
- 設計書の生 HTML は（Shadow DOM ではなく）ページの一部です。ページのグローバルなスタイル（`h1` などの要素や、クラス・id のセレクタ）が効き、その `id` もページの id に加わります。`restrictHtml` は、生 HTML がページのスタイルを変えたりページの要素を操作したりすることを防ぎますが、ページのスタイルが効くことは防ぎません。
- 設計書のリンク（`<a href>` と `<area href>`。左ボタンと中ボタンのクリック）は `onOpenLink` に回します。ただし見出しへのリンク（`#見出し`）は、ビューアがスクロールし、`onOpenLink` には渡しません。フォームは送信しません。どちらも `restrictHtml` の有無によりません。
- 拡大した図と脚注のポップアップは、ページ全体の上に表示します（`position: fixed`）。
- 画像は同期で解決します（`resolveResource`）。URL から読むようにしてください。

## 書き方

図に `%% @link-headings` を書くと、その後ろの見出しに紐付きます。矢印・ノードと見出しは文言、または `%% @ref` で対応付けます。記法は[図と見出しの紐付け](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/diagrams.ja.md)を、画面は[ワイヤーフレーム](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/wireframes.ja.md)を見てください。

## Agent Skill

パッケージには、AI アシスタントにこの設計書の書き方を教える [Agent Skill](https://agentskills.io/) も入っています（このバージョンのリリースの [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip) と同じもの）。MCP サーバーなど、ネットワークなしで Skill をインストールするアプリのためのものです。Node で import できます。

```ts
import { agentSkill } from 'markdown-design-doc-viewer-embed/skill';

// agentSkill.name: 'markdown-design-doc'。スキルのフォルダ（~/.claude/skills/ など）の中のフォルダ名
// agentSkill.files: { 'SKILL.md': '…', 'references/cli.md': '…' }。そのフォルダからのパスごとの内容
// agentSkill.revision: ファイルが変わるたびに上がる番号
```

インストールするには、ファイルをスキルのフォルダの中の `markdown-design-doc` フォルダに書きます。revision は SKILL.md の front matter（`metadata.revision`）にもあります。すでにあるコピーの revision が小さければ（またはなければ）古いもの、大きければ新しいものなので、新しいものは置き換えないでください。

## ライセンス

[MIT](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)。同梱したライブラリのライセンスは ThirdPartyNotices.txt にあります。
