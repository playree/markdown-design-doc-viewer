# Wireframes

English | [日本語](wireframes.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how to put the wireframe of a screen into a design document and link its parts to their item tables and headings.

Screen designs can have their wireframe beside the description of its parts. Write the screen as an HTML file (a static mock-up), number its parts with `data-item`, and put it into the document like an image:

````markdown
<!-- wireframe: link-headings width=375 -->
[![Sign-in screen](screens/login.png)](screens/login.html)

<!-- table: item=No merge=Item,Name -->
| No | Item | Name | Type |
|---|---|---|---|
| 1 | Member ID | `memberId` | Text box |
| 2 | Password | `password` | Password box |
| 4 | Sign in | `signIn` | Button |

### 4. Sign in

Calls the sign-in API with the member ID and the password.
````

```html
<!-- screens/login.html -->
<link rel="stylesheet" href="wireframe.css">
<label>Member ID <input type="text" data-item="1"></label>
<label>Password <input type="password" data-item="2"></label>
<button data-item="4">Sign in</button>
```

![The wireframe of an order confirmation screen with a number on each part, beside the table of its items: the two rows of the items list are highlighted with the row of their number](../images/screenshot-wireframe.png)

- A paragraph made of an image of a local `.html` (or `.htm`) file, of a link to one, or of an image in such a link is shown as a wireframe: `![Sign-in screen](screens/login.html)`, `[Sign-in screen](screens/login.html)` or `[![Sign-in screen](screens/login.png)](screens/login.html)`. The links are taken only at the top level, not in a list or a blockquote, and a link in a sentence stays a link. The image of the last one is optional: GitHub and other viewers show it in place of the wireframe (the others show the text, or the link).
- The HTML is shown in a frame as in a browser, with its own styles, which do not apply to the document (nor those of the document to it). Its local style sheets (`<link rel="stylesheet">`) and images are read relative to it, from the document's folder and the workspace like images, and embedded into exported HTML. Its text can be selected and copied, and its form controls used (they are reset when the preview is updated), but its links and forms do not leave the document. Scripts are not run and external style sheets are not loaded: write a static page, or capture a screen of a running app (see [Screens of a running app](#screens-of-a-running-app)). The preview follows the changes of its files.
- Number the parts with `data-item="<number>"` (full-width digits too). The number is shown at the top left of each part. Elements with the same number are one part (for example the options of a radio button).
- Parts can also be numbered in the options, without changing the HTML: `item.<number>="<CSS selector>"` numbers the elements matching the selector (`item.1="#email"`, `item.4="form button[type=submit]"`) as if they had `data-item`. Write the quotes of the selector as `'`; the options may span several lines. A selector that matches nothing, or is not a valid one, is noted below the wireframe (and reported as a warning by the command line's export). An element matched by the selectors of two parts is part of the first one.
- The options are written in an HTML comment right before it (on the line before it, or with a blank line between): `link-headings` puts it beside the headings and the item tables after it and links its parts to them, like `%% @link-headings` for a diagram (up to `<!-- link-headings:end -->`, the next linked diagram or wireframe, or the end of the document). `width=<pixels>` lays the page out at that width (for example `375` for a phone) and scales it down to fit the column; without it, the page is as wide as the column. `stacked` always puts the headings below it, for wide screens.
- A part is linked to the first heading after it numbered like it (`### 4. Sign in`, `### (4) Sign in`, `### ④ Sign in`...), or to the heading of `data-ref="<heading>"` on its element, and to the rows of the item tables with its number in the column of `item=` (see [Tables of items](tables.md)). Hovering and clicking a part, a heading or a row highlight and scroll both ways.
- Parts linked to no heading nor row have a faded number, and the headings at the level of the linked ones and the rows without a part get a "no part" mark; the Problems panel reports them too. A file that cannot be read, a `data-item` that is not a number and a `data-ref` to a missing heading are reported as warnings.
- Hover a wireframe and click the button at its top right to show it full screen, as for diagrams. There too, its text can be selected and its form controls used: drag the space around the page, or hold Space and drag, to pan it.

See [examples/wireframe.md](../examples/wireframe.md).

## Screens of a running app

Instead of writing a mock-up, a screen of a web app that runs (on its development server, for example, also a single-page app that its scripts draw) can be captured as the HTML file of a wireframe with the [command line](cli.md#capturing-screens): the page as it is shown, with the styles that apply to it and its images and fonts embedded, without its scripts. Actions before it is captured show what the first view does not, such as an error message or a dialog. Its parts are numbered with `item.<number>=` in the options, which stay when it is captured again.

```sh
npx markdown-design-doc-viewer capture http://localhost:5173/signin -o screens/signin-error.html --width 375 \
  --fill '#email=a@example.com' --click 'button[type=submit]' --wait-for '[role=alert]'
```

````markdown
<!-- wireframe: link-headings width=375
  item.1="#email"
  item.2="input[name='password']"
  item.3="button[type=submit]"
  item.4="[role=alert]"
-->
[Sign-in screen with an error](screens/signin-error.html)
````

The page is laid out as in the window it was captured in: write its `--width` as the `width=` of the wireframe.
