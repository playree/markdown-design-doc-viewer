---
type: design_doc
title: Coupon Redemption Design
version: 0.1
product: Example
status: Draft
updated: 2026-12-05
owner: order-team
---

# Coupon Redemption Design

A sequence diagram shows who calls whom, but a process with many branches reads as a long line of arrows. Written right after it, a flowchart of the same process shows where it branches and joins. The two diagrams share the steps below: switch between them with the tabs above the diagram.

## Process

```mermaid
%% @link-headings
sequenceDiagram
    title Calls
    autonumber
    actor User
    participant API as API Server
    participant DB as Database

    User->>API: Apply coupon
    API->>DB: Look up coupon
    alt Coupon not found or expired
        API-->>User: 404 Not Found
    else Coupon found
        opt Limited to new customers
            API->>DB: Count past orders
        end
        API->>API: Calculate discount
        API->>DB: Reserve coupon
        API-->>User: 200 OK
    end
```

```mermaid
---
title: Branches
---
%% @link-headings
flowchart TD
    Apply[Apply coupon] --> Lookup[Look up coupon]
    Lookup --> Valid{Coupon valid?}
    Valid -->|No| NotFound([404 Not Found])
    Valid -->|Yes| NewOnly{New customers only?}
    NewOnly -->|Yes| Count[Count past orders]
    Count --> First{First order?}
    First -->|No| NotFound
    First -->|Yes| Calc[Calculate discount]
    NewOnly -->|No| Calc
    Calc --> Reserve[Reserve coupon]
    Reserve --> Done([200 OK])
```

### Apply coupon

The user enters a coupon code on the checkout page. The code is trimmed and compared without case.

### Look up coupon

Finds the coupon by its code, with its period and the number of times it can still be used.

### Coupon valid?

A coupon is valid when it exists, its period includes today, and it can still be used.

### 404 Not Found

The page shows "This coupon cannot be used." The reason is not told, so that codes cannot be guessed.

### New customers only?

Some coupons are only for the first order of a customer.

### Count past orders

Counts the orders of the customer that were not cancelled.

### First order?

The coupon can be used when the customer has no such order.

### Calculate discount

Applies the rate or the amount of the coupon to the items it covers, up to its maximum.

### Reserve coupon

Takes one use of the coupon for the order for 30 minutes, so that two orders cannot take its last use.

### 200 OK

Returns the order with the discount.

<!-- link-headings:end -->
