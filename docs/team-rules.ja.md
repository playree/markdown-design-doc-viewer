# チームの規則（.mdddrc.json）

[English](team-rules.md) | 日本語

[Markdown 設計書ビューア](../README.ja.md)で、`.mdddrc.json` に書いたチームの規則で設計書を検査する方法の詳細です。

チームの決まりを `.mdddrc.json` に書くと、自作のスクリプトを使わずに設計書を検査できます。検査するのは、front matter のキーと値、章とその順序、種類ごとの表の列、シーケンス図と見出しのシステムの名前、trace の `change` の値、break とエラーコードの表のエラーコード、避ける語です。規則への違反は、ほかの警告と同じく、プレビューの上部、問題パネル（規則をその問題のコードとして表示）、[コマンドライン](cli.ja.md)（`--strict` で失敗）に出ます。重要度が info の違反（既定の `error-code.unused` など）は、問題パネルにだけ出ます。例は [examples/rules](../examples/rules) にあります。

```json
{
  "rules": {
    "frontMatter": {
      "required": ["title", "version", "status", "updated"],
      "properties": {
        "status": { "enum": ["作成中", "レビュー中", "承認済み"] },
        "updated": { "pattern": "^\\d{4}-\\d{2}-\\d{2}$" }
      }
    },
    "vocabulary": {
      "terms": [
        { "name": "注文API", "aliases": ["注文サービス"] },
        { "name": "在庫システム", "aliases": ["在庫サーバ", "在庫DB"] }
      ]
    },
    "trace": { "change": ["新規", "改修", "削除"] },
    "errorCodes": { "pattern": "E\\d{5}", "table": { "kind": "エラーコード", "column": "コード" } }
  },
  "schemas": [
    {
      "name": "基本設計",
      "match": { "type": "design_doc", "phase": "基本設計" },
      "headings": {
        "chapters": [{ "level": 2, "text": "概要" }, { "level": 2, "pattern": "^処理" }],
        "order": true,
        "format": [{ "level": 2, "pattern": "^\\d+\\. ", "message": "章に番号を付けてください。" }]
      },
      "tables": {
        "電文": { "requiredColumns": ["項目名", "属性", "桁", "必須"], "nonEmpty": ["項目名", "属性"] }
      },
      "patterns": [
        { "id": "code-word", "pattern": "`[^`]+`", "scope": "basic", "message": "コードの語は詳細設計に書いてください。" }
      ],
      "severity": { "heading.order": "info" }
    }
  ]
}
```

- **使うファイル**: 文書のフォルダから上へ、ワークスペースのフォルダまで（コマンドラインは `--root` まで、デスクトップアプリはディスクのルートまで）たどり、最も近い `.mdddrc.json` を 1 つだけ使います。上のフォルダの設定とは合成しません。ワークスペースの外の文書は自分のフォルダの設定だけを使い、無題の文書には設定を使いません。VS Code では、設定ファイルを変えると検査し直し、文書により近いフォルダに作ったり削除したりすると、使う設定が切り替わります。デスクトップアプリは文書を表示し直すたびに設定を読み直し、表示したままの設定ファイルの変更では検査し直しません。VS Code では JSON Schema で補完・検証します。
- **設定ファイルの誤り**（JSON でない、使えないキーや値、正しくない正規表現や、先読み・後読み・後方参照を使った正規表現）は、文書の 1 行目に規則 `config` の警告として出し、規則は何も適用しません（上のフォルダの設定にも戻りません）。
- `rules` はすべての文書に適用します。`schemas` の各スキーマは、front matter が `match` の値（値の配列なら、そのどれか。front matter の配列は要素ごとに比べます）の文書に、`rules` の後に配列の順で適用します。一致したスキーマはすべて適用します。必須のキーと種類ごとの列は合わせ、同じキーの条件はすべて検査し、章はスキーマごとに検査し、パターンは同じ `id` の前のものを置き換えます。
- `frontMatter`: `required` のキーには値が要ります（`front-matter.required`）。`properties` で、キーの値を `enum` か `pattern` で決めます（`front-matter.value`。配列は要素ごと）。`default` は、[`md-design-doc new`](cli.ja.md#規則から設計書を作る) が新しい文書に書くキーの値で、`match` が値を与えないときに使います（検査には使いません）。
- `headings`: `chapters` の章を、見出しのレベルと名前（`text`、または `pattern`）で探します。名前は手書きの番号（`3.`・`(3)`・`①` など）を外して比べます（`heading.chapter`）。`order: true` で章の順序を検査します（`heading.order`）。`format` で、そのレベルの見出しの形を、番号を含む書いたままの見出しで検査します（`heading.pattern`）。リストや引用の中の見出しは章としません。`template` は、`md-design-doc new` が章に書く見出しで、`text` の代わりに使います（番号付きの `"1. Overview"` など。検査には使いません）。`template` のない `pattern` の章は、パターンそのものを書いて警告します。
- `tables`: 表のオプション `kind=`（`<!-- table: kind=電文 -->`）で書いた種類ごとに、必須の列（`requiredColumns`、`table.column`）と、空にできない列（`nonEmpty`、`table.empty-cell`）を決めます。列はヘッダのセルの文字列で指定します。セルは `merge=`・`group` で表示を変える前の値で検査し、グループの見出しの行は検査しません。適用する規則の `tables` に種類が 1 つ以上あれば、どれにもない種類を警告します（`table.kind`。`"tables": {}` だけなら警告しません）。
- `vocabulary`: 書く名前を `terms` に、正式名 `name` と、正式名に置き換える別名 `aliases` で定義します。シーケンス図の参加者は、正式名で名付けます（`vocabulary.participant`）。検査するのは表示される名前で、`as` があればその後ろ（`participant api as 注文API` の `api` は図の中の識別子なので検査しません）、なければ識別子です。矢印やノートで暗黙に作られた参加者も検査します。シーケンス図（`%% @link-headings` の有無を問いません）の矢印のラベルと見出しに書いた別名を警告します（`vocabulary.alias`）。別名は文字列の中のどこにあっても見つけますが、正式名の一部になっている箇所（両方を定義したときの `在庫システム` の中の `在庫`）と、英字・数字で始まる（終わる）別名が英単語の途中にある箇所（別名 `API` に対する `CAPITAL`）は除き、長い別名から照合します。正式名を丸ごと含む別名（正式名 `注文API` に対する `旧注文API`）は見つけます。参加者の名前と正式名の比較、正式名の一部かどうかの判定では、`<br>` と連続する空白を 1 つの空白とみなします。適用する規則の `terms` はすべて合わせます。合成した語彙で、別名が正式名と一致するか、複数の語に割り当てられていれば、文書に設定エラー（`config`）が出ます。
- VS Code では、クイックフィックスで別名を正式名に置き換えられます。矢印と見出しは文字列の一致で紐付くので、同じ文字列で紐付いている箇所も一緒に置き換えます。対象は、ラベルで紐付いた矢印の見出し、その見出しにラベルで紐付いたほかの矢印、Mermaid 図からその見出しを参照する `%% @ref` の値、その見出しへの文書の中の `#フラグメント` のリンク（[見出しの番号を外す](diagrams.ja.md#規則)ときと同じ）です。`%% @ref` で紐付いた矢印は、ラベルだけを置き換えます。見出しでは表示文字列を編集し、リンク先や HTML 属性は維持します。別名の編集範囲を特定でき、ワイヤーフレームのパーツも含めて既存の紐付けを維持できるときに修正を提示します。
- `trace`: `change` で、`<!-- trace: … -->` の `change` に書ける値を決めます（[トレーサビリティ](traceability.ja.md)、`trace.change`）。適用する複数の規則に書いた場合、値はそれぞれのリストに含まれている必要があります。
- `errorCodes`: エラーコードの形を `pattern` で決めます（`E\d{5}` など。空の文字列に一致するものは使えません）。前後に英字・数字・`_` が続く箇所は、より長い文字列の一部としてコードとみなしません（`E123456`・`XE12345`）。シーケンス図（`%% @link-headings` の有無を問いません）の `break` には、条件か、中の条件（`alt`・`else`・`opt` など）・矢印・ノートのどれかにコードが要ります（`error-code.break`）。中に入れ子にしたブロックの中も数えますが、入れ子の `break` の中は外側の `break` には数えず、それぞれの `break` に自分のコードを求めます。`table` で、コードを定義する表を、表のオプション `kind=` の種類 `kind` と、コードの列 `column`（`requiredColumns` と同じく列名で指定。列がなければ `table.column`）で決めます。文書にその表があれば、文書で使ったコード（段落・リスト・引用、表のセル、見出し、図、コードブロック。コードの列のセルは除く）が表になければ警告し（`error-code.undefined`）、表にあってどこでも使われていないコードを知らせます（`error-code.unused`。`severity` で変えなければ info）。その表がない文書（コードを別の文書で定義するもの）は、`break` だけを検査します。シーケンス図では参加者の識別子と表示名、条件、矢印のラベル、ノートを個別に照合します。`rect` と `box` の描画用の引数や、Mermaid のコメント（コメント行と、ブロックの行の `#` から後ろ）は検査から除きます。コードは書いたままの文字列で比べます（`E10001` と `e10001` は別のコードです）。`table` の `kind` は、`tables` に書かなくても既知の種類とします。`errorCodes` にはそれぞれ `pattern` が要ります。後から適用したものが前の規則の `pattern` を置き換え、`table` も書いてあれば置き換えます。
- `patterns`: 正規表現に一致したら警告します（`pattern:<id>`。文言は `message`）。`scope` は `body`（段落・リスト・引用の各行と表の各セル。コードブロック・図・HTML は除く）、`basic`（`body` から [詳細設計](detailed-design.ja.md) の範囲と `detail=` の列のセルを除いたもの）、`headings`（番号を含む書いたままの見出し。リストや引用の中の見出しも含む）のいずれかです。
- 正規表現は RE2 の構文で（先読み・後読み・後方参照は使えません）、`^`・`$` で固定しなければ文字列のどこかに一致すれば当てはまります。どんなパターンでも線形時間で照合します。
- **重要度**: 規則は warning（`error-code.unused` は info）ですが、`severity` で規則 ID ごとに `warning`・`info`（問題パネルだけに出す）・`off` に変えられます。`rules` と各スキーマに書け（後から適用したものが勝ちます）、パターンには自分の `severity` も書けます。設定ファイルの誤り（`config`）は常に warning です。規則 ID は `front-matter.required`・`front-matter.value`・`heading.chapter`・`heading.order`・`heading.pattern`・`table.kind`・`table.column`・`table.empty-cell`・`vocabulary.participant`・`vocabulary.alias`・`trace.change`・`error-code.break`・`error-code.undefined`・`error-code.unused`・`pattern:<id>`・`config` です。
- コマンドラインでは `--config <ファイル>` で設定ファイルを指定でき、`--no-config` で規則を使わずに実行できます。埋め込みのビューアには、`config` オプションで規則を渡します。
