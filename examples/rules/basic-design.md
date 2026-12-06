---
type: design_doc
phase: basic
title: Point Redemption Basic Design
version: 0.3
product: Example
status: Review
updated: 2026-12-06
owner: loyalty-team
---

# Point Redemption Basic Design

The rules of the team in the file .mdddrc.json of this folder check this document: its front matter, its numbered chapters in their order, the columns of its message tables (with the table option kind=message), the names of the participants of its sequence diagram and the aliases in its arrows and headings, the changes of its traces, the error codes of its breaks and of its error table (with kind=error), and the code words outside the detailed design. Break one of them (e.g. remove the "Length" column, remove the code from the break, or rename the arrow "Redemption request" and its heading to "Redemption request to the Point server") to see the warning in the preview and the Problems panel; in VS Code, a quick fix replaces an alias in an arrow and in its heading at once.

## 1. Overview

A member redeems points for a discount at the checkout of the online store.

## 2. Process

```mermaid
%% @link-headings
sequenceDiagram
    actor Member
    participant Store as Online Store
    participant Points as Point Service

    Member->>Store: Apply points at checkout
    Store->>Points: Redemption request
    break E10001 The balance is short
        Points-->>Store: Redemption refused
        Store-->>Member: Ask for fewer points
    end
    Points-->>Store: Redemption result
    Store-->>Member: Show the discounted total
```

### Apply points at checkout

The member enters the number of points to use, up to the balance shown.

### Redemption request
<!-- trace: change=New -->

The store asks the point service to redeem the points for the order.

<!-- detail -->
#### Implementation

The store calls `POST /v1/redemptions` with the order number as the idempotency key.

### Redemption refused

The point service refuses the redemption with E10001 and the balance.

### Ask for fewer points

The store shows the balance and asks the member for fewer points.

### Redemption result

The point service returns the points redeemed and the new balance.

### Show the discounted total

The store shows the total less the discount of the points.

## 3. Messages

<!-- table: kind=message detail=Name -->
| Item | Name | Type | Length | Required | Description |
|---|---|---|---|---|---|
| Member ID | `memberId` | Text | 12 | Yes | The member who redeems the points. |
| Order number | `orderNo` | Text | 20 | Yes | The order the discount is for. |
| Points | `points` | Number | 7 | Yes | The points to redeem, 1 or more. |

## 4. Errors

When the point service does not answer, the store completes the order without the discount and logs E10002.

<!-- table: kind=error -->
| Code | Case | Response |
|---|---|---|
| E10001 | The balance is short | The store shows the balance and asks for fewer points. |
| E10002 | The point service does not answer | The store completes the order without the discount. |
