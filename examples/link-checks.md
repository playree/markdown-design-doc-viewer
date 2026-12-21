---
type: design_doc
title: Link Checks
version: 0.1
product: Example
status: Draft
updated: 2026-10-11
---

# Link Checks

This file has deliberate mistakes, to show how the preview reports arrows and headings that do not match. The same problems are listed in the Problems panel.

## Diagram with mistakes

```mermaid
%% @link-headings
sequenceDiagram
    autonumber
    participant App
    participant API
    participant Cache

    App->>API: Fetch profile
    API->>Cache: Read cache
    Cache-->>API: Cache miss
    %% @ref Load from database
    API->>API: Query profile table
    API-->>App: Profile
```

### 1. Fetch profile

Linked, and the number matches the arrow, so no extra number is shown. Numbering the steps with `autonumber` alone (as under "Profile") is recommended, as numbers written in the headings drift from the arrows'.

### 3. Read cache

Linked to arrow 2. The number in the heading is different, so the arrow's number is shown next to it as well, and the Problems panel reports it with a quick fix that removes the number from the heading.

### Profile

Linked to arrow 5. The heading has no number, so the arrow's number is shown next to it.

### Retry policy

No arrow is linked to this heading, so it gets a "no arrow" mark.

Arrow 3 (`Cache miss`) has no heading, and the `@ref` of arrow 4 points to a heading that does not exist, which is reported as a warning. Both arrows are shown faded.

<!-- link-headings:end -->

## Diagram without links

```mermaid
%% @link-headings
sequenceDiagram
    Client->>Server: Ping
    Server-->>Client: Pong
```

### Health check

No arrow of this diagram is linked, so nothing is faded or marked in the preview. The Problems panel reports it once, at the diagram.

<!-- link-headings:end -->

## Other warnings

- `%% @link-headings` has no effect inside a list:

  ```mermaid
  %% @link-headings
  sequenceDiagram
      A->>B: Inside a list
  ```

A diagram without `%% @link-headings` is not paired, so its `@ref` is reported:

```mermaid
sequenceDiagram
    %% @ref Health check
    A->>B: Not paired
```

The right border of a box drawn with box-drawing characters must be at the column of its top right corner, counting two columns for a wide character (such as Japanese) and one for the others. The second line of this box ends one column too far, and the Problems panel reports it with a quick fix that aligns it:

```text
┌──────────────────┐
│ Login            │
│ ログイン画面      │
└──────────────────┘
```
