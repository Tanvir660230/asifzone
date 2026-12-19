# Module dependency map

Arrows read "depends on". Only domain services own writes; modules call them.

```
Installation / config ──► everything
Auth & RBAC ──► every admin route
Catalog ──► Pricing ──► Orders ──► Payments ──► Finance
                  │          │
                  ▼          ▼
               Stock ◄── Fulfilment (courier, parcel scans, returns)
                  ▲
Purchasing ───────┘──► Finance (supplier bills, payables)
Production ──► Stock (materials out, finished goods in) ──► Finance (costing)
CRM / Inbox / Calls ──► Orders (read), Customers
Marketing (campaigns, LP, pixels) ──► Orders (attribution), Catalog
Analytics / BI / Reports ──► read models over Orders, Stock, Finance (never write)
Automation rules ──► Orders (hold, note), Tasks, Alerts. Never price, stock or courier booking
Outbox ──► Providers (SMS, Meta CAPI, courier webhooks)
```

The order of work follows this graph: configuration and audit first (everything reads them), then the operational modules,
then the read-only layers.
