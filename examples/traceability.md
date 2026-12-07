---
type: design_doc
product: Example
title: Order processing traceability
version: 1.0
status: Draft
updated: 2026-12-04
requirements: [R-02, R-14]
trace-sources: [order-processes.tsv]
---

# Order processing traceability

```mermaid
sequenceDiagram
    %% @link-headings
    participant Storefront
    participant Orders
    Storefront->>Orders: Fetch pending order
```

## Fetch pending order
<!-- trace: req=R-02,R-14 src=A-1-3 change="Updated for checkout" -->

Return the saved order to the storefront before it starts checkout.

> [!TODO]
> Confirm the lookup timeout with the operations team.

<!-- link-headings:end -->

## Set cookie
<!-- trace: src=A-1-4 -->

> [!OMIT]
> The UI layer sets the cookie, so this document omits it.
